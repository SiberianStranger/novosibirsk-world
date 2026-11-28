"""Inspect a PastVu archive without acquiring its single-writer lock."""
import argparse
import datetime as dt
import hashlib
import json
from pathlib import Path
import sqlite3

ROOT = Path(__file__).resolve().parents[2] / 'local/research/pastvu'
BUDGET = 3_000_000_000
PILOT_RADIUS = 1000
LABEL_BYTES_PER_CID = 3000


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--all', action='store_true', help='verify every file, instead of a spread of up to 100')
    parser.add_argument('--coverage', action='store_true', help='independently reconstruct tile coverage and check every stored coordinate')
    args = parser.parse_args()
    with sqlite3.connect((ROOT / 'manifest.sqlite').as_uri() + '?mode=ro', uri=True, timeout=15) as db:
        db.row_factory = sqlite3.Row
        db.execute('BEGIN')
        health = db.execute('PRAGMA quick_check').fetchone()[0]
        info = dict(db.execute('SELECT * FROM info'))
        nearest_missing = db.execute("SELECT min(distance_m) FROM asset WHERE state!='ok'").fetchone()[0]
        by_state = dict(db.execute('SELECT state,count(*) FROM asset GROUP BY state'))
        rows = db.execute("SELECT cid, path, sha256, bytes, raw_history IS NULL AS history_missing, distance_m "
                          "FROM asset WHERE state='ok' ORDER BY distance_m IS NULL,distance_m,cid").fetchall()
        issues = dict(db.execute('SELECT stage,count(*) FROM issue GROUP BY stage'))
        by_kind = dict(db.execute("SELECT kind,count(*) FROM asset WHERE state='ok' GROUP BY kind"))
        located_by_kind = dict(db.execute('SELECT kind,count(*) FROM asset WHERE distance_m IS NOT NULL GROUP BY kind'))
        farthest_known = db.execute('SELECT max(distance_m) FROM asset').fetchone()[0]
        unlocated_count = db.execute('SELECT count(*) FROM asset WHERE distance_m IS NULL').fetchone()[0]
        tile_info = dict(db.execute('SELECT state,count(*) FROM tile GROUP BY state'))
        metadata_bytes = db.execute('SELECT coalesce(sum(length(raw_photo)+length(raw_comments)+coalesce(length(raw_history),0)),0) FROM asset WHERE state=\'ok\'').fetchone()[0]
        hash_rows = rows if args.all or len(rows) <= 100 else rows[::max(1, len(rows)//98)][:98]+rows[-2:]
        db.commit()
    errors = []
    geographic_check = None
    if args.coverage:
        from shapely.geometry import Point, box, shape
        from shapely.ops import unary_union
        from shapely.prepared import prep

        raw = db.execute("SELECT raw FROM source WHERE key='oblast'").fetchone()[0]
        region = shape(json.loads(raw)[0]['geojson'])
        geo = prep(region)
        geographic_check = {'uncovered_fraction_by_kind': {}}
        for kind in (1, 2):
            terminal = db.execute("SELECT box FROM tile WHERE state='done' AND key LIKE 'grid-%' AND kind=?", (kind,)).fetchall()
            rectangular_union = unary_union([box(*json.loads(row[0])) for row in terminal])
            uncovered = region.difference(rectangular_union).area / region.area
            geographic_check['uncovered_fraction_by_kind'][kind] = uncovered
            if 'regional_inventory_complete' in info and uncovered > 1e-10:
                errors.append(f'tile ledger reports a complete inventory but kind {kind} has a geometric gap')
        geographic_check['coordinates_outside_boundary'] = sum(
            not geo.covers(Point(lon, lat)) for lat,lon in db.execute('SELECT lat,lon FROM asset WHERE distance_m IS NOT NULL').fetchall())
        if geographic_check['coordinates_outside_boundary']:
            errors.append('asset coordinates outside the saved boundary')
    with db:
        for row in hash_rows:
            cid = row['cid']
            path = (ROOT / row['path']).resolve()
            if not path.is_relative_to((ROOT / 'images').resolve()) or not path.is_file():
                errors.append(f'missing or out-of-root file for {cid}')
            else:
                with path.open('rb') as f:
                    actual_hash = hashlib.file_digest(f, 'sha256').hexdigest()
                if path.stat().st_size != row['bytes'] or actual_hash != row['sha256']:
                    errors.append(f'file length or hash mismatch for {cid}')
            try:
                raw_card, raw_comments, raw_history = db.execute(
                    'SELECT raw_photo,raw_comments,raw_history FROM asset WHERE cid=?', (cid,)).fetchone()
                card = json.loads(raw_card)['result']['photo']
                comments = json.loads(raw_comments)['result']
                history = json.loads(raw_history)['result'] if raw_history else None
                if card['cid'] != cid or comments['cid'] != cid or history is not None and not isinstance(history['hists'], list):
                    errors.append(f'inconsistent metadata for {cid}')
            except (TypeError, ValueError, KeyError):
                errors.append(f'invalid metadata for {cid}')
    snapshot = {}
    for path in ROOT.rglob('*'):
        try:
            if path.is_file():
                snapshot[path.relative_to(ROOT).as_posix()] = path.stat().st_size
        except FileNotFoundError:
            pass  # a running writer may release its transient journal or image
    archive_bytes = sum(snapshot.values())
    label_bytes = sum(size for path,size in snapshot.items() if path.split('/')[0] == 'labels' or path.split('/')[0].startswith('labels.'))
    if archive_bytes > BUDGET:
        errors.append('archive exceeds byte budget')
    if health != 'ok':
        errors.append(f'SQLite quick_check: {health}')
    complete_inventory = 'regional_inventory_complete' in info
    complete_radius = nearest_missing if complete_inventory else min(nearest_missing or PILOT_RADIUS, PILOT_RADIUS) if 'pilot_complete' in info else 0
    image_paths = {row['path'] for row in rows}
    extra_files = sorted(p for p in snapshot if p.startswith('images/') and p not in image_paths and not p.endswith('.part')
                         and not db.execute("SELECT 1 FROM asset WHERE path=? AND state='ok'", (p,)).fetchone())
    farthest = max((row['distance_m'] for row in rows if row['distance_m'] is not None), default=None)
    result = dict(checked_at_utc=dt.datetime.now(dt.timezone.utc).isoformat(timespec='seconds'),
                  sqlite_health=health, by_state=by_state, by_kind_saved=by_kind, located_by_kind=located_by_kind,
                  archive_bytes=archive_bytes, image_bytes=sum(row['bytes'] for row in rows),
                  label_bytes=label_bytes, remaining_label_reserve=max(0,LABEL_BYTES_PER_CID*len(rows)-label_bytes),
                  raw_metadata_bytes=metadata_bytes, files_verified=len(hash_rows),
                  history_missing=sum(row['history_missing'] for row in rows),
                  unlisted_image_files=extra_files, located_unique=sum(by_state.values())-unlocated_count,
                  region_tagged_unlocated=unlocated_count if 'unlocated_complete' in info else None,
                  unlocated_saved=sum(row['distance_m'] is None for row in rows),
                  regional_inventory_complete=complete_inventory, complete_coordinate_radius_exclusive_m=complete_radius,
                  located_gallery_check={k:v for k,v in json.loads(info.get('located_gallery_check','{}')).items() if k != 'page_rids'},
                  first_known_unsaved_radius_m=nearest_missing, farthest_saved_m=farthest, farthest_known_m=farthest_known,
                  inventory_tiles=tile_info, geographic_check=geographic_check, issues=issues, errors=errors)
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return bool(errors)


if __name__ == '__main__':
    raise SystemExit(main())
