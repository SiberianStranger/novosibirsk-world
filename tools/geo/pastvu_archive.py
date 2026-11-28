"""Resumable, sequential archive of publicly displayed PastVu material."""
import argparse
import contextlib
import datetime as dt
import hashlib
import json
import math
import os
from pathlib import Path
import sqlite3
import time
from urllib.parse import urlsplit

import requests

ROOT = Path(__file__).resolve().parents[2] / 'local/research/pastvu'
API = 'https://api.pastvu.com/api2'
IMG = 'https://img.pastvu.com/d/'
OBLAST = 'https://nominatim.openstreetmap.org/lookup?osm_ids=R140294&format=jsonv2&polygon_geojson=1'
MONUMENT = 'https://api.openstreetmap.org/api/0.6/way/1254292477/full.json'
BUDGET = 3_000_000_000
RESERVE = 8 * 1024 * 1024
LABEL_BYTES_PER_CID = 3000
MAX_RESPONSE = 12 * 1024 * 1024
OVERLAP = 0.00002
PILOT_RADIUS = 1000
PILOT_BOX = (82.900, 55.018, 82.943, 55.042)
PACE = 1.1


class Stop(RuntimeError):
    pass


class TooLarge(RuntimeError):
    pass


class Missing(RuntimeError):
    pass


def utc():
    return dt.datetime.now(dt.timezone.utc).isoformat(timespec='seconds')


def dump(obj):
    return json.dumps(obj, ensure_ascii=False, separators=(',', ':'))


def bytes_used():
    total = 0
    for p in ROOT.rglob('*'):
        try:
            if p.is_file():
                total += p.stat().st_size
        except FileNotFoundError:
            continue
    return total


@contextlib.contextmanager
def writer_lock():
    with (ROOT / '.writer.lock').open('a+b') as f:
        if not f.tell():
            f.write(b'0')
            f.flush()
        f.seek(0)
        if os.name == 'nt':
            import msvcrt
            lock = lambda: msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl
            lock = lambda: fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
        try:
            lock()
        except OSError as e:
            raise Stop('another writer is active') from e
        yield  # closing the file releases the lock, including after a crash


class Archive:
    def __init__(self):
        self.db = sqlite3.connect(ROOT / 'manifest.sqlite', timeout=10)
        self.db.executescript('''
          PRAGMA journal_mode=DELETE;
          PRAGMA synchronous=FULL;
          CREATE TABLE IF NOT EXISTS source(key TEXT PRIMARY KEY, url TEXT, stamp TEXT, raw BLOB);
          CREATE TABLE IF NOT EXISTS tile(key TEXT PRIMARY KEY, kind INTEGER, box TEXT, state TEXT,
            stamp TEXT, returned INTEGER, admitted INTEGER, rid TEXT);
          CREATE TABLE IF NOT EXISTS asset(cid INTEGER PRIMARY KEY, kind INTEGER, lat REAL, lon REAL,
            distance_m REAL, map_json TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'pending',
            raw_photo BLOB, raw_comments BLOB, raw_history BLOB, downloaded_at TEXT, image_url TEXT, path TEXT,
            sha256 TEXT, bytes INTEGER, error TEXT);
          CREATE INDEX IF NOT EXISTS asset_distance ON asset(distance_m, cid);
          CREATE TABLE IF NOT EXISTS issue(stamp TEXT, stage TEXT, item TEXT, message TEXT);
          CREATE TABLE IF NOT EXISTS info(key TEXT PRIMARY KEY, value TEXT);
        ''')
        if 'raw_history' not in {r[1] for r in self.db.execute('PRAGMA table_info(asset)')}:
            self.db.execute('ALTER TABLE asset ADD COLUMN raw_history BLOB')
        self.session = requests.Session()
        self.session.headers['User-Agent'] = 'NovosibirskWorld-local-research/1.0 (sequential; public display copies)'
        self.last = -math.inf
        self.photos = ROOT / 'images'
        self.photos.mkdir(exist_ok=True)
        self.temp = self.photos / '.incomplete.part'
        self.temp.unlink(missing_ok=True)
        self.image_sizes = {p.name: p.stat().st_size for p in self.photos.iterdir() if p.is_file()}
        self.image_bytes = sum(self.image_sizes.values())
        self.saved = self.db.execute("SELECT count(*) FROM asset WHERE state='ok'").fetchone()[0]
        self.boundary = self.origin = None

    def request(self, url, *, capture, params=None, dest=None, max_size=MAX_RESPONSE):
        for delay in (0, 8, 30):
            self.check_stop()
            time.sleep(max(delay, PACE - (time.monotonic() - self.last)))
            self.last = time.monotonic()
            try:
                with self.session.get(url, params=params, timeout=(12, 35), stream=True, allow_redirects=False) as r:
                    if r.status_code in {401, 403, 429, 451} or 300 <= r.status_code < 400:
                        raise Stop(f'HTTP {r.status_code} at {capture}; Retry-After={r.headers.get("Retry-After", "not set")}')
                    if r.status_code in {404, 410}:
                        raise Missing(f'HTTP {r.status_code} at {capture}')
                    r.raise_for_status()
                    content_type = r.headers.get('Content-Type', '').split(';')[0].lower()
                    is_json = content_type in {'application/json', 'text/json', 'application/geo+json'}
                    if content_type == 'text/html' or (dest is None and not is_json):
                        raise Stop(f'unexpected response type {content_type} at {capture}')
                    length = r.headers.get('Content-Length')
                    if length and int(length) > max_size:
                        raise TooLarge(f'{capture}: declared {length} bytes exceeds {max_size}')
                    data = bytearray()
                    sha = hashlib.sha256()
                    count = 0
                    with (dest.open('wb') if dest else contextlib.nullcontext()) as f:
                        for chunk in r.iter_content(65536):
                            count += len(chunk)
                            if count > max_size:
                                raise TooLarge(f'{capture}: response exceeds {max_size} bytes')
                            if f:
                                if count == len(chunk):
                                    data.extend(chunk[:16])
                                f.write(chunk)
                                sha.update(chunk)
                            else:
                                data.extend(chunk)
                    if dest:
                        if data.startswith(b'\xff\xd8\xff') and content_type == 'image/jpeg':
                            ext = 'jpg'
                        elif data.startswith(b'\x89PNG\r\n\x1a\n') and content_type == 'image/png':
                            ext = 'png'
                        elif data[:4] == b'RIFF' and data[8:12] == b'WEBP' and content_type == 'image/webp':
                            ext = 'webp'
                        elif data[:6] in {b'GIF87a', b'GIF89a'} and content_type == 'image/gif':
                            ext = 'gif'
                        else:
                            raise Stop(f'unrecognized image format at {capture}: {content_type}')
                        return sha.hexdigest(), count, ext
                    return bytes(data)
            except requests.RequestException as e:
                last_err = type(e).__name__ + (f' HTTP {e.response.status_code}' if e.response is not None else '')
                if e.response is not None and not 500 <= e.response.status_code < 600 and e.response.status_code != 408:
                    break
                self.issue('retry', capture, last_err)
        raise Stop(f'transient or unexpected failure at {capture}: {last_err}')

    def issue(self, stage, item, message):
        with self.db:
            self.db.execute('INSERT INTO issue VALUES (?,?,?,?)', (utc(), stage, str(item), str(message)))

    def api(self, method, params):
        raw = self.request(API, capture=f'{method} {params.get("cid", "tile")}',
                           params={'method': method, 'params': dump(params)})
        try:
            obj = json.loads(raw)
            if 'code' in obj:
                err = f'{method}: {obj["code"]} rid={obj.get("rid")}'
                if obj['code'] == 'NO_SUCH_PHOTO':
                    raise Missing(err)
                raise Stop(err)
            return raw, obj['result'], obj.get('rid')
        except (ValueError, TypeError, KeyError) as e:
            raise Stop(f'invalid API response at {method}') from e

    def source(self, key, url):
        row = self.db.execute('SELECT raw FROM source WHERE key=?', (key,)).fetchone()
        if row:
            return json.loads(row[0])
        raw = self.request(url, capture=key)
        data = json.loads(raw)
        with self.db:
            self.db.execute('INSERT INTO source VALUES (?,?,?,?)', (key, url, utc(), raw))
        return data

    def geo(self):
        from shapely.geometry import Polygon, shape
        from shapely.prepared import prep
        oblast = self.source('oblast', OBLAST)
        if len(oblast) != 1 or oblast[0]['osm_id'] != 140294:
            raise Stop('unexpected OSM boundary object')
        boundary = shape(oblast[0]['geojson'])
        if not boundary.is_valid or boundary.geom_type not in {'Polygon', 'MultiPolygon'}:
            raise Stop('unexpected OSM boundary geometry')
        self.boundary = prep(boundary)
        self.bounds = boundary.bounds
        elements = self.source('monument', MONUMENT)['elements']
        w = next(x for x in elements if x['type'] == 'way' and x['id'] == 1254292477)
        coords = {x['id']: (x['lon'], x['lat']) for x in elements if x['type'] == 'node'}
        center = Polygon([coords[n] for n in w['nodes']]).centroid
        self.origin = (center.y, center.x)
        if not boundary.contains(center):
            raise Stop('origin is outside the regional boundary')
        with self.db:
            self.db.execute('INSERT OR REPLACE INTO info VALUES (?,?)', ('origin_latlon', dump(self.origin)))

    def distance(self, lat, lon):
        from geographiclib.geodesic import Geodesic
        return Geodesic.WGS84.Inverse(*self.origin, lat, lon, Geodesic.DISTANCE)['s12']

    def tile(self, key, bounds, kind, depth=0):
        from shapely.geometry import box, Point
        old = self.db.execute('SELECT state FROM tile WHERE key=?', (key,)).fetchone()
        if old and old[0] == 'done':
            return
        west, south, east, north = bounds
        if not self.boundary.intersects(box(*bounds)):
            return
        if not (old and old[0] == 'split'):
            w, s, e, n = west - OVERLAP, south - OVERLAP, east + OVERLAP, north + OVERLAP
            # MongoDB GeoJSON uses geodesic edges. Shorten horizontal segments so
            # their northward bow is much smaller than the overlap at a tile seam.
            steps = max(1, math.ceil((e-w) / 0.04))
            xs = [w + (e-w)*i/steps for i in range(steps)] + [e]
            ring = [[x,s] for x in xs] + [[x,n] for x in reversed(xs)] + [[w,s]]
            geom = {'type': 'Polygon', 'coordinates': [ring]}
            try:
                _, payload, rid = self.api('photo.getByBounds', {'geometry': geom, 'z': 17,
                                     'localWork': True, 'isPainting': kind == 2})
                photos = payload.get('photos')
                if not isinstance(photos, list) or 'clusters' in payload:
                    raise Stop(f'unexpected direct lookup result {key}, rid={rid}')
                if len(photos) >= 3500 and depth < 8:
                    raise TooLarge(f'tile {key} returned {len(photos)} rows')
            except TooLarge as e:
                if depth >= 8:
                    raise Stop(str(e)) from e
                with self.db:
                    self.db.execute('INSERT OR REPLACE INTO tile VALUES (?,?,?,?,?,?,?,?)',
                                    (key, kind, dump(bounds), 'split', utc(), None, None, None))
            else:
                values = []
                for p in photos:
                    geo = p.get('geo')
                    if not geo or len(geo) != 2 or not all(isinstance(v, (int, float)) and math.isfinite(v) for v in geo):
                        self.issue('map_unlocated', p.get('cid'), f'{key}: unavailable or malformed map coordinate')
                        continue
                    lat, lon = geo
                    if not s-OVERLAP <= lat <= n+OVERLAP or not w-OVERLAP <= lon <= e+OVERLAP:
                        raise Stop(f'out-of-query coordinates for {p.get("cid")} in {key}; rid={rid}')
                    if self.boundary.covers(Point(lon, lat)):
                        values.append((p['cid'], kind, lat, lon, self.distance(lat, lon), dump(p)))
                self.room(sum(len(val[-1].encode('utf-8')) + 512 for val in values)*3)
                with self.db:
                    self.db.executemany('INSERT OR IGNORE INTO asset(cid,kind,lat,lon,distance_m,map_json) VALUES (?,?,?,?,?,?)', values)
                    self.db.execute('INSERT OR REPLACE INTO tile VALUES (?,?,?,?,?,?,?,?)',
                                    (key, kind, dump(bounds), 'done', utc(), len(photos), len(values), rid))
                print(f'{utc()} tile {key}: {len(values)}/{len(photos)} in region', flush=True)
                return
        mx, my = (west + east)/2, (south + north)/2
        for i, sub in enumerate(((west,south,mx,my),(mx,south,east,my),(west,my,mx,north),(mx,my,east,north))):
            self.tile(f'{key}.{i}', sub, kind, depth+1)

    def inventory(self, *, pilot=False):
        if pilot:
            for kind in (1, 2):
                self.tile(f'pilot-{kind}', PILOT_BOX, kind)
            with self.db:
                self.db.execute('INSERT OR REPLACE INTO info VALUES (?,?)', ('pilot_complete', utc()))
            return
        w,s,e,n = self.bounds
        grid = [(i,j,(x/2,y/2,(x+1)/2,(y+1)/2))
                for i,x in enumerate(range(math.floor(w*2),math.ceil(e*2)))
                for j,y in enumerate(range(math.floor(s*2),math.ceil(n*2)))]
        grid.sort(key=lambda q:self.distance((q[2][1]+q[2][3])/2,(q[2][0]+q[2][2])/2))
        for i,j,b in grid:
            for kind in (1,2):
                self.tile(f'grid-{kind}-{i}-{j}', b, kind)
        with self.db:
            self.db.execute('INSERT OR REPLACE INTO info VALUES (?,?)', ('regional_inventory_complete', utc()))

    def unlocated(self):
        # Same anonymous gallery method as the official frontend. These items
        # have a PastVu regional assignment, not an independently known location.
        if self.db.execute("SELECT 1 FROM info WHERE key='unlocated_complete'").fetchone():
            return
        skip, expected, known = 0, None, set()
        while True:
            raw, result, rid = self.api('photo.givePS', {'filter': 'geo!0_r!331', 'limit': 30, 'skip': skip})
            photos, count = result.get('photos'), result.get('count')
            if expected is None:
                expected = count
            if result.get('skip') != skip or count != expected or not isinstance(expected, int) or not isinstance(photos, list):
                raise Stop(f'gallery pagination changed at {skip}; rid={rid}')
            if not photos and skip < expected:
                raise Stop(f'gallery incomplete at {skip}; rid={rid}')
            if any(p.get('geo') for p in photos) or len({p['cid'] for p in photos} - known) != len(photos):
                raise Stop(f'unexpected coordinates or duplicates in gallery at {skip}; rid={rid}')
            known.update(p['cid'] for p in photos)
            self.room(len(raw)*3)
            with self.db:
                self.db.executemany('INSERT OR IGNORE INTO asset(cid,kind,map_json) VALUES (?,NULL,?)',
                                    [(p['cid'], dump(p)) for p in photos])
                self.db.execute('INSERT OR REPLACE INTO source VALUES (?,?,?,?)',
                                (f'unlocated-gallery-{skip}', API, utc(), raw))
            skip += len(photos)
            if skip >= expected:
                break
        archived = {r[0] for r in self.db.execute('SELECT cid FROM asset WHERE distance_m IS NULL')}
        if known != archived:
            raise Stop('regional gallery overlaps located data or changed during a resumed enumeration')
        with self.db:
            self.db.execute('INSERT OR REPLACE INTO info VALUES (?,?)', ('unlocated_complete', utc()))
        print(f'{utc()} regional gallery without coordinates: {len(known)}', flush=True)

    def compare_region_gallery(self):
        from shapely.geometry import Point
        if self.db.execute("SELECT 1 FROM info WHERE key='located_gallery_check'").fetchone():
            return
        skip, expected, seen = 0, None, set()
        outside, intersecting, unavailable, rids = 0, 0, 0, []
        existing = {row[0] for row in self.db.execute('SELECT cid FROM asset WHERE distance_m IS NOT NULL')}
        possible_additions = []
        while True:
            _, result, rid = self.api('photo.givePS', {'filter': 'geo!1_r!331', 'limit': 100, 'skip': skip})
            photos, count = result.get('photos'), result.get('count')
            if expected is None:
                expected = count
            if result.get('skip') != skip or count != expected or not isinstance(expected, int) or not isinstance(photos, list):
                self.issue('regional_gallery_comparison', skip, f'pagination or count changed; rid={rid}')
                return
            if not photos and skip < expected:
                self.issue('regional_gallery_comparison', skip, f'empty page; rid={rid}')
                return
            rids.append(rid)
            for p in photos:
                cid = p['cid']
                if cid in seen:
                    self.issue('regional_gallery_comparison', cid, f'duplicate across gallery pages; rid={rid}')
                    return
                seen.add(cid)
                if cid in existing:
                    intersecting += 1
                else:
                    possible_additions.append(p)
            skip += len(photos)
            if skip >= expected:
                break
            if skip % 2000 == 0:
                print(f'{utc()} checked {skip}/{expected} regional gallery coordinates', flush=True)
        print(f'{utc()} regional gallery has {expected} located, {len(possible_additions)} absent from direct map', flush=True)
        additional = []
        for idx, p in enumerate(possible_additions, 1):
            cid = p['cid']
            try:
                raw, card, _ = self.api('photo.giveForPage', {'cid': cid})
            except Missing as e:
                self.issue('comparison_card_unavailable', cid, str(e))
                unavailable += 1
                continue
            photo = card.get('photo', {})
            coord = photo.get('geo')
            if photo.get('cid') != cid or photo.get('type') not in (1,2) or not isinstance(coord, list) or len(coord) != 2 or not all(isinstance(v, (int,float)) and math.isfinite(v) for v in coord):
                self.issue('comparison_card_unavailable', cid, 'missing or changed identity, type or geolocation')
                unavailable += 1
                continue
            lat, lon = coord
            if not self.boundary.covers(Point(lon, lat)):
                outside += 1
            else:
                entry = dict(p, geo=coord, geo_source='photo.giveForPage')
                additional.append((cid, photo['type'], lat, lon, self.distance(lat, lon), dump(entry), raw))
            if idx % 100 == 0:
                print(f'{utc()} verified {idx}/{len(possible_additions)} gallery cards absent from the map', flush=True)
        result = dict(count=expected, count_on_map=intersecting, count_outside_boundary=outside,
                      count_added=len(additional), count_unavailable=unavailable,
                      map_without_region_tag=len(existing)-intersecting, page_rids=rids)
        self.room(sum(len(r[-2].encode('utf-8'))+len(r[-1])+512 for r in additional)*3)
        with self.db:
            self.db.executemany('INSERT OR IGNORE INTO asset(cid,kind,lat,lon,distance_m,map_json,raw_photo) VALUES (?,?,?,?,?,?,?)', additional)
            self.db.execute('INSERT OR REPLACE INTO info VALUES (?,?)', ('located_gallery_check', dump(result)))
        print(f'{utc()} located regional gallery: compared {expected}, added {len(additional)}, outside {outside}', flush=True)

    def check_stop(self):
        if (ROOT / '.stop').exists():
            raise Stop('operator requested clean stop via .stop')

    def room(self, extra=0):
        self.disk = self.image_bytes
        label_bytes = 0
        for p in ROOT.iterdir():
            if p == self.photos:
                continue
            paths = [p] if p.is_file() else p.rglob('*')
            for file in paths:
                try:
                    if file.is_file():
                        size = file.stat().st_size
                        self.disk += size
                        if p.name == 'labels' or p.name.startswith('labels.'):
                            label_bytes += size
                except FileNotFoundError:
                    continue  # atomic updates by the separate annotation readers
        self.label_reserve = max(0, LABEL_BYTES_PER_CID*(self.saved+1) - label_bytes)
        if self.disk + extra > BUDGET - RESERVE - self.label_reserve:
            raise Stop('byte cap: insufficient room for next object and bounded SQLite overhead')

    def history(self, cid):
        raw, result, _ = self.api('photo.giveObjHist', {'cid': cid, 'fetchId': 1})
        if result.get('fetchId') != 1 or not isinstance(result.get('hists'), list):
            raise Stop(f'unexpected edit history: {cid}')
        return raw

    def history_backfill(self, limit=None):
        rows = self.db.execute("SELECT cid FROM asset WHERE state='ok' AND raw_history IS NULL ORDER BY distance_m,cid LIMIT ?",
                               (-1 if limit is None else limit,)).fetchall()
        for (cid,) in rows:
            raw = self.history(cid)
            self.room(3*len(raw))
            with self.db:
                self.db.execute('UPDATE asset SET raw_history=? WHERE cid=?', (raw, cid))
        return len(rows)

    def capture(self, cid, map_json, kind):
        raw_card = self.db.execute('SELECT raw_photo FROM asset WHERE cid=?', (cid,)).fetchone()[0]
        if raw_card is None:
            raw_card, result, _ = self.api('photo.giveForPage', {'cid': cid})
        else:
            result = json.loads(raw_card)['result']
        p = result.get('photo', {})
        if p.get('cid') != cid or p.get('type') not in (1,2) or kind is not None and p.get('type') != kind:
            raise Stop(f'photo identity changed or method returned wrong object: {cid}')
        m = json.loads(map_json)
        if p.get('geo') != m.get('geo'):
            raise Stop(f'coordinate changed since enumeration: {cid}; reconcile inventory before resuming')
        raw_comments, comments, _ = self.api('comment.giveForObj', {'cid': cid, 'type': 'photo'})
        if comments.get('cid') != cid or not isinstance(comments.get('comments'), list):
            raise Stop(f'unexpected comment result: {cid}')
        raw_history = self.history(cid)
        raw_path = p.get('file')
        if not isinstance(raw_path, str):
            raise Missing(f'no image path for {cid}')
        path = urlsplit(raw_path)
        if path.netloc or path.scheme or path.fragment or path.path.startswith('/') or '..' in path.path.split('/'):
            raise Stop(f'unexpected media path for {cid}')
        url = IMG + raw_path
        overhead = 3*(len(raw_card) + len(raw_comments) + len(raw_history))
        self.room(overhead)
        available = BUDGET - RESERVE - self.label_reserve - self.disk - overhead
        try:
            sha, count, ext = self.request(url, capture=f'display image {cid}', dest=self.temp, max_size=available)
            filename = f'{cid}.{ext}'
            relpath = f'images/{filename}'
            self.temp.replace(ROOT / relpath)
            self.image_bytes += count - self.image_sizes.get(filename, 0)
            self.image_sizes[filename] = count
            with self.db:
                self.db.execute('''UPDATE asset SET state='ok',kind=?,raw_photo=?,raw_comments=?,raw_history=?,downloaded_at=?,
                                image_url=?,path=?,sha256=?,bytes=?,error=NULL WHERE cid=?''',
                                (p['type'], raw_card, raw_comments, raw_history, utc(), url, relpath, sha, count, cid))
            self.saved += 1
        except TooLarge as e:
            raise Stop(f'byte cap at {cid}: {e}') from e
        finally:
            self.temp.unlink(missing_ok=True)

    def download(self, limit=None, radius=None, *, retry_missing=True):
        condition = "state IN ('pending','missing')" if retry_missing else "state='pending'"
        args = ()
        if radius is not None:
            condition += ' AND distance_m<=?'
            args = (radius,)
        # Keep only compact IDs in the ordered snapshot. Do not retain 20k
        # decoded metadata objects while the worker is waiting for the network.
        ids = [r[0] for r in self.db.execute(
            f'SELECT cid FROM asset WHERE {condition} ORDER BY distance_m IS NULL,distance_m,cid LIMIT ?',
            (*args, -1 if limit is None else limit + 1))]
        for cid in ids[:limit]:
            self.check_stop()
            raw, kind, distance = self.db.execute(
                'SELECT map_json,kind,distance_m FROM asset WHERE cid=?', (cid,)).fetchone()
            try:
                self.room()
                self.capture(cid, raw, kind)
                offset = f'{distance:.1f} m' if distance is not None else 'unlocated'
                print(f'{utc()} image {cid} {offset}', flush=True)
            except Missing as e:
                self.issue('asset_unavailable', cid, str(e))
                with self.db:
                    self.db.execute("UPDATE asset SET state='missing',error=? WHERE cid=?", (str(e), cid))
        return limit is not None and len(ids) > limit

    def report(self, reason):
        q = lambda sql: self.db.execute(sql).fetchone()[0]
        info = dict(self.db.execute('SELECT * FROM info'))
        near_gap = q("SELECT min(distance_m) FROM asset WHERE state!='ok'")
        inventoried_radius = None if 'regional_inventory_complete' in info else (PILOT_RADIUS if 'pilot_complete' in info else 0)
        if inventoried_radius is None:
            complete = near_gap
        else:
            complete = min(inventoried_radius, near_gap) if near_gap is not None else inventoried_radius
        report = {
            'updated_utc': utc(), 'reason': reason, 'origin_latlon': json.loads(info.get('origin_latlon', 'null')),
            'budget_bytes': BUDGET, 'write_headroom_bytes': RESERVE,
            'planned_label_bytes_per_saved_cid': LABEL_BYTES_PER_CID,
            'located_gallery_check': {k:v for k,v in json.loads(info.get('located_gallery_check', '{}')).items() if k != 'page_rids'},
            'regional_inventory_complete': 'regional_inventory_complete' in info,
            'pilot_inventory_complete': 'pilot_complete' in info,
            'complete_coordinate_radius_exclusive_m': complete,
            'first_not_saved_radius_m': near_gap,
            'farthest_saved_m': q("SELECT max(distance_m) FROM asset WHERE state='ok'"),
            'located_unique_in_region': q('SELECT count(*) FROM asset WHERE distance_m IS NOT NULL'),
            'public_region_tagged_without_coordinates': q('SELECT count(*) FROM asset WHERE distance_m IS NULL') if 'unlocated_complete' in info else None,
            'unlocated_saved': q("SELECT count(*) FROM asset WHERE distance_m IS NULL AND state='ok'"),
            'inventory_coordinate_issues': q("SELECT count(*) FROM issue WHERE stage='map_unlocated'"),
            'unsaved_known': q("SELECT count(*) FROM asset WHERE state!='ok'"),
            'unavailable': q("SELECT count(*) FROM asset WHERE state='missing'"),
            'saved': q("SELECT count(*) FROM asset WHERE state='ok'"),
            'saved_by_kind': dict(self.db.execute("SELECT kind,count(*) FROM asset WHERE state='ok' GROUP BY kind")),
            'image_bytes': q("SELECT coalesce(sum(bytes),0) FROM asset WHERE state='ok'"),
            'successful_terminal_tiles': q("SELECT count(*) FROM tile WHERE state='done'"),
            'archive_bytes_before_report_update': bytes_used(),
            'issues_by_stage': dict(self.db.execute('SELECT stage,count(*) FROM issue GROUP BY stage')),
        }
        f = ROOT / 'report.json'
        tmp = f.with_suffix('.tmp')
        tmp.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
        tmp.replace(f)
        print(dump(report), flush=True)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('mode', choices=['pilot', 'run', 'resume', 'report'])
    p.add_argument('--pilot-count', type=int, default=40)
    p.add_argument('--compare-region-gallery', action='store_true')
    p.add_argument('--batch-count', type=int, help='maximum pending capture attempts in this resume invocation')
    args = p.parse_args()
    if args.batch_count is not None and (args.mode != 'resume' or args.batch_count < 1):
        p.error('--batch-count requires resume mode and a positive integer')
    if (args.mode != 'report' and os.name == 'nt' and not os.getenv('NSK_RESOURCE_JOB')
            and (ROOT.parents[2] / 'local/qa/host-policy.json').is_file()):
        import subprocess
        import sys
        guard = ROOT.parents[2] / 'tools/lab/host_budget.py'
        return subprocess.call([sys.executable, '-I', '-S', str(guard), 'run', 'pastvu-resume' if args.mode == 'resume' else 'pastvu', '--',
                                sys.executable, str(Path(__file__).resolve()), *sys.argv[1:]])

    ROOT.mkdir(parents=True, exist_ok=True)
    with writer_lock():
        a = Archive()
        reason = 'report requested'
        try:
            if args.mode == 'resume':
                needed = {'regional_inventory_complete', 'unlocated_complete'}
                existing = {r[0] for r in a.db.execute('SELECT key FROM info')}
                if not needed <= existing:
                    raise Stop('complete the regional inventory before resuming without GIS')
                a.check_stop()
                repaired = a.history_backfill(limit=args.batch_count)
                remaining = None if args.batch_count is None else args.batch_count - repaired
                more_pending = a.download(limit=remaining, retry_missing=args.batch_count is None)
                more_history = a.db.execute("SELECT 1 FROM asset WHERE state='ok' AND raw_history IS NULL LIMIT 1").fetchone()
                if more_pending or more_history:
                    reason = 'batch limit reached; pending queue remains'
                elif a.db.execute("SELECT 1 FROM asset WHERE state='missing' LIMIT 1").fetchone():
                    reason = 'pending queue exhausted; unavailable objects remain'
                else:
                    reason = 'known queue exhausted'
            elif args.mode != 'report':
                a.geo()
                a.inventory(pilot=True)
                if args.mode == 'pilot':
                    a.download(limit=args.pilot_count, radius=PILOT_RADIUS)
                    reason = 'pilot batch ended'
                else:
                    a.history_backfill()
                    a.inventory()
                    a.unlocated()
                    if args.compare_region_gallery:
                        a.compare_region_gallery()
                    a.download()
                    reason = 'known queue exhausted'
        except (Stop, Missing, TooLarge, KeyboardInterrupt) as e:
            reason = str(e) or 'interrupted'
            a.issue('stop', args.mode, reason)
            print(f'{utc()} STOP {reason}', flush=True)
            return 2
        finally:
            a.report(reason)
            a.db.close()
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
