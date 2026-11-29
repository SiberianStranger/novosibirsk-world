"""Index saved panorama views and collect licensed files into a local archive."""

from __future__ import annotations

import argparse
from contextlib import closing
from dataclasses import dataclass
import hashlib
from html import unescape
from html.parser import HTMLParser
import json
import logging
from logging.handlers import RotatingFileHandler
import math
import os
from pathlib import Path
import queue
import re
import shutil
import sqlite3
import threading
import time
import webbrowser
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urlsplit, urlunsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener


ROOT = Path(__file__).resolve().parents[2]
DEFAULT_OUTPUT = ROOT / "local/screenshots/panorama-archive"
MIB = 1024 * 1024
CHUNK = 64 * 1024
MAX_IMAGE_BYTES = 32 * MIB
COMMONS_API = "https://commons.wikimedia.org/w/api.php"
USER_AGENT = "SiberianKinoPanoramaArchive/1.0 (https://github.com/SiberianStranger/novosibirsk-world)"
PANO_ID = re.compile(r"\d{1,20}(?:_\d{1,20}){2,5}\Z")
LICENSE = re.compile(r"CC (?:BY(?:-SA)? [1-4]\.\d|0)|CC0|Public domain", re.IGNORECASE)


class Paused(Exception):
    pass


class ArchiveLimit(Exception):
    pass


@dataclass(frozen=True)
class Area:
    lat: float
    lon: float
    radius_m: int

    def __post_init__(self):
        if not (-90 <= self.lat <= 90 and -180 <= self.lon <= 180 and 1 <= self.radius_m <= 50_000):
            raise ValueError("Enter valid latitude and longitude and a radius of 1–50,000 metres.")

    def distance(self, lat, lon):
        north, east = math.radians(lat - self.lat), math.radians(lon - self.lon)
        a = math.sin(north / 2) ** 2 + math.cos(math.radians(self.lat)) * math.cos(math.radians(lat)) * math.sin(east / 2) ** 2
        return 12_742_000 * math.asin(math.sqrt(min(1, a)))


def stop_if_requested(stop):
    if stop.is_set():
        raise Paused()


def number(value):
    result = float(value)
    if not math.isfinite(result):
        raise ValueError("Coordinates and angles must be finite.")
    return result


def pair(value):
    if isinstance(value, (list, tuple)) and len(value) == 2:
        try:
            return [number(v) for v in value]
        except (ValueError, TypeError):
            pass
    return None


def readable_url(value):
    parts = urlsplit(value)
    if parts.scheme not in ("http", "https") or not parts.hostname or parts.username or parts.password:
        raise ValueError("Source and license links must be HTTP(S) links.")
    return urlunsplit((parts.scheme, parts.netloc, parts.path, "", ""))


def image_suffix(header):
    if header.startswith(b"\xff\xd8\xff"):
        return ".jpg"
    if header.startswith(b"\x89PNG\r\n\x1a\n"):
        return ".png"
    if header[:4] == b"RIFF" and header[8:12] == b"WEBP":
        return ".webp"
    return None


class CaptureParser(HTMLParser):
    """Read JSON blocks from an already saved page without executing its scripts."""

    def __init__(self):
        super().__init__()
        self.in_json = False
        self.documents = []

    def handle_starttag(self, tag, attrs):
        if tag == "script":
            self.in_json = dict(attrs).get("type") == "application/json"

    def handle_endtag(self, tag):
        if tag == "script":
            self.in_json = False

    def handle_data(self, data):
        if self.in_json:
            try:
                document = json.loads(data)
            except ValueError:
                return
            if isinstance(document, dict):
                self.documents.append(document)


def bounded_read(path, limit):
    with path.open("rb") as source:
        data = source.read(limit + 1)
    if len(data) > limit:
        raise ValueError(f"Input exceeds {limit // MIB} MiB.")
    return data


def inspect_capture(path):
    page = bounded_read(path, 8 * MIB)
    parser = CaptureParser()
    parser.feed(page.decode("utf-8-sig"))
    sha = hashlib.sha256(page).hexdigest()
    companions = path.with_name(path.stem + "_files")
    sidecars = {"files": 0, "bytes": 0, "raster_candidates": 0}
    if companions.is_dir():
        for attachment in companions.iterdir():
            if not attachment.is_file() or attachment.is_symlink():
                continue
            if sidecars["files"] >= 10_000:
                raise ValueError("Capture sidecar folder contains more than 10,000 files.")
            sidecars["files"] += 1
            sidecars["bytes"] += attachment.stat().st_size
            with attachment.open("rb") as source:
                sidecars["raster_candidates"] += image_suffix(source.read(12)) is not None
    rows = []
    for document in parser.documents:
        query = document.get("config", {}).get("query", {}).get("panorama", {})
        pano_id = query.get("id") if isinstance(query, dict) else None
        pano_id = pano_id if isinstance(pano_id, str) and PANO_ID.fullmatch(pano_id) else None
        stack = document.get("stack", [])
        for entry in stack if isinstance(stack, list) else []:
            current = entry.get("currentPanorama") if isinstance(entry, dict) else None
            if not isinstance(current, dict) or not (point := pair(current.get("point"))):
                continue
            lon, lat = point
            if not (-90 <= lat <= 90 and -180 <= lon <= 180):
                continue
            url_params = {"l": "stv", "ll": f"{lon:.7f},{lat:.7f}", "panorama[point]": f"{lon:.7f},{lat:.7f}"}
            direction = pair(current.get("direction"))
            if direction:
                url_params["panorama[direction]"] = ",".join(map(str, direction))
            if pano_id:
                url_params["panorama[id]"] = pano_id
            versions = current.get("historicalPanoramas")
            rows.append({"id": "saved-yandex:" + sha + f":{len(rows)}", "provider": "Yandex Maps",
                         "kind": "saved-view-metadata", "title": "Yandex Maps saved panorama view",
                         "lat": lat, "lon": lon, "direction_deg": direction,
                         "field_of_view_deg": pair(current.get("span")), "aerial": current.get("isAir") is True,
                         "historical_entries": len(versions) if isinstance(versions, (dict, list)) else None,
                         "provider_pano_id": pano_id, "capture_html_sha256": sha, "capture_sidecars": sidecars,
                         "source_url": "https://yandex.ru/maps/65/novosibirsk/?" + urlencode(url_params)})
    return rows


class Archive:
    def __init__(self, root, maximum_bytes):
        self.root, self.maximum_bytes = root, maximum_bytes
        root.mkdir(parents=True, exist_ok=True)
        self.images = root / "images"
        self.images.mkdir(exist_ok=True)
        self.db = sqlite3.connect(root / "index.sqlite3", timeout=2)
        self.db.execute("CREATE TABLE IF NOT EXISTS observations (id TEXT PRIMARY KEY, metadata TEXT NOT NULL)")

    def close(self):
        self.db.close()

    def contains(self, identity):
        raw = self.db.execute("SELECT metadata FROM observations WHERE id = ?", (identity,)).fetchone()
        if raw is None:
            return False
        row = json.loads(raw[0])
        if "image" not in row:
            return True
        file = self.images / Path(row["image"]).name
        return file.is_file() and file.stat().st_size == row["bytes"]

    def total_bytes(self):
        return sum(path.stat().st_size for path in self.images.iterdir() if path.is_file() and path.suffix != ".part")

    def save(self, row, opener, stop):
        identity = row["id"]
        with self.db:
            self.db.execute("BEGIN IMMEDIATE")
            if self.contains(identity):
                return "already archived"
            stop_if_requested(stop)
            if opener is not None:
                scratch = self.images / ".panorama-archive-incoming.part"
                scratch.unlink(missing_ok=True)
                if (available := self.maximum_bytes - self.total_bytes()) <= 0:
                    raise ArchiveLimit("Image storage limit reached. Raise the limit or choose a new archive.")
                disk_budget = shutil.disk_usage(self.root).free - 64 * MIB
                if disk_budget <= 0:
                    raise ArchiveLimit("Less than 64 MiB remains free on the archive drive.")
                limit = min(available, disk_budget, MAX_IMAGE_BYTES)
                if row.get("source_bytes", 0) > limit:
                    raise ArchiveLimit("Image exceeds the remaining storage or per-file limit.")
                digest = hashlib.sha256()
                try:
                    with opener() as source, scratch.open("wb") as destination:
                        header = source.read(12)
                        suffix = image_suffix(header)
                        if suffix is None:
                            raise ValueError("Input is not a supported JPEG, PNG, or WebP image.")
                        written = 0
                        block = header
                        while block:
                            stop_if_requested(stop)
                            written += len(block)
                            if written > limit:
                                raise ArchiveLimit("Image exceeds the remaining storage or per-file limit.")
                            digest.update(block)
                            destination.write(block)
                            block = source.read(CHUNK)
                    if "source_bytes" in row and row["source_bytes"] != written:
                        raise ValueError("The image byte count changed. Check the source and resume.")
                    sha = digest.hexdigest()
                    target = self.images / (sha + suffix)
                    scratch.replace(target)
                    row.update(image=f"images/{target.name}", sha256=sha, bytes=written)
                finally:
                    scratch.unlink(missing_ok=True)
            self.db.execute("INSERT OR REPLACE INTO observations VALUES (?, ?)", (identity, json.dumps(row, ensure_ascii=False)))
        return "archived" if opener is not None else "indexed metadata"

    def count(self):
        return self.db.execute("SELECT COUNT(*) FROM observations").fetchone()[0]

    def export(self):
        target = self.root / "manifest.jsonl"
        scratch = self.root / "manifest.jsonl.part"
        with self.db:
            self.db.execute("BEGIN IMMEDIATE")
            with scratch.open("w", encoding="utf-8", newline="\n") as stream:
                for (metadata,) in self.db.execute("SELECT metadata FROM observations ORDER BY id"):
                    stream.write(metadata + "\n")
            scratch.replace(target)


def local_jobs(path):
    data = json.loads(bounded_read(path, 4 * MIB))
    if not isinstance(data, list):
        raise ValueError("Local manifest must be a JSON list of observations.")
    for entry in data:
        relative = Path(entry["file"])
        folder = path.parent.resolve()
        file = (folder / relative).resolve()
        if relative.is_absolute() or not file.is_relative_to(folder):
            raise ValueError("Image paths must stay in the local manifest folder.")
        lat, lon = number(entry["lat"]), number(entry["lon"])
        if not (-90 <= lat <= 90 and -180 <= lon <= 180):
            raise ValueError("A manifest item has invalid coordinates.")
        rights = str(entry["license"]).strip()
        if not rights:
            raise ValueError("Provide the license or owner permission for each local file.")
        allowed = ("author", "date", "direction_deg", "kind", "title")
        row = {key: entry[key] for key in allowed if key in entry}
        info = file.stat()
        row.update(lat=lat, lon=lon, provider="Local manifest", license=rights, source_bytes=info.st_size,
                   source_url=readable_url(entry["source_url"]) if entry.get("source_url") else None)
        basis = [row, relative.as_posix(), info.st_size, info.st_mtime_ns]
        row["id"] = "local:" + hashlib.sha256(json.dumps(basis, ensure_ascii=False, sort_keys=True).encode()).hexdigest()
        yield row, lambda f=file: f.open("rb")


def commons_url(url):
    parts = urlsplit(url)
    if parts.scheme != "https" or parts.netloc not in {"commons.wikimedia.org", "upload.wikimedia.org"}:
        raise ValueError("Unexpected Wikimedia network endpoint.")
    if parts.path != "/w/api.php" and not parts.path.startswith("/wikipedia/commons/"):
        raise ValueError("Unexpected Wikimedia request path.")
    return url


class CommonsRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return super().redirect_request(req, fp, code, msg, headers, commons_url(newurl))


class Commons:
    def __init__(self, stop):
        self.stop = stop
        self.opener = build_opener(CommonsRedirect())
        self.next_request = 0.0

    def open(self, url):
        self.stop.wait(max(0, self.next_request - time.monotonic()))
        stop_if_requested(self.stop)
        self.next_request = time.monotonic() + 1.0
        try:
            return self.opener.open(Request(commons_url(url), headers={"User-Agent": USER_AGENT}), timeout=12)
        except HTTPError as error:
            raise ValueError(f"Wikimedia HTTP {error.code}. Resume after service access recovers.") from None
        except URLError:
            raise ValueError("Wikimedia could not be reached. Check the connection and resume.") from None

    def query(self, **params):
        params.update(action="query", format="json", formatversion=2, maxlag=5)
        with self.open(COMMONS_API + "?" + urlencode(params)) as response:
            body = response.read(4 * MIB + 1)
        if len(body) > 4 * MIB:
            raise ValueError("Wikimedia metadata exceeded the input limit.")
        result = json.loads(body)
        if result.get("error"):
            raise ValueError("Wikimedia could not complete the search. Resume after service access recovers.")
        return result

    def jobs(self, area, limit, progress, title=None):
        if area.radius_m > 10_000:
            raise ValueError("Wikimedia radius must be 10,000 metres or less.")
        found = self.query(list="geosearch", gscoord=f"{area.lat}|{area.lon}", gsradius=area.radius_m,
                           gslimit=limit, gsnamespace=6, gsprimary="all").get("query", {}).get("geosearch", [])
        progress(f"Wikimedia returned {len(found)} nearby candidates, with a scan limit of {limit}.")
        if title:
            found = [item for item in found if item["title"] == title]
            if not found:
                raise ValueError("The requested Commons title was absent from the current search results.")
        for start in range(0, len(found), 16):
            candidates = {int(p["pageid"]): p for p in found[start:start + 16]}
            reply = self.query(pageids="|".join(map(str, candidates)), prop="imageinfo",
                               iiprop="url|mime|size|sha1|extmetadata",
                               iiextmetadatafilter="Artist|Credit|LicenseShortName|LicenseUrl|DateTimeOriginal|Categories")
            for page in reply.get("query", {}).get("pages", []):
                for info in page.get("imageinfo", [])[:1]:
                    mime = info.get("mime")
                    if mime not in {"image/jpeg", "image/png", "image/webp"} or info.get("size", 0) > MAX_IMAGE_BYTES:
                        continue
                    def meta(key):
                        text = info.get("extmetadata", {}).get(key, {}).get("value", "")
                        return " ".join(unescape(re.sub(r"<[^>]*>", " ", text)).split())
                    license_name, artist = meta("LicenseShortName"), meta("Artist")
                    if not LICENSE.fullmatch(license_name) or (license_name.lower().startswith("cc by") and not artist):
                        continue
                    categories = meta("Categories").lower()
                    sphere = any(label in categories for label in ("equirectangular", "photospheres", "360° panoramas"))
                    if not sphere and info["width"] < 2.4 * info["height"]:
                        continue
                    located = candidates[page["pageid"]]
                    row = {"id": f"commons:{page['pageid']}:{info['sha1']}", "provider": "Wikimedia Commons",
                           "kind": "labeled spherical panorama" if sphere else "wide-format candidate",
                           "title": page["title"], "lat": located["lat"], "lon": located["lon"],
                           "coordinate_basis": "Commons GeoData location", "source_url": readable_url(info["descriptionurl"]),
                           "license": license_name,
                           "license_url": readable_url("https:" + url if url.startswith("//") else url) if (url := meta("LicenseUrl")) else None,
                           "author": artist, "credit": meta("Credit"), "date": meta("DateTimeOriginal"),
                           "width": info["width"], "height": info["height"], "source_bytes": info["size"]}
                    yield row, lambda image=info["url"]: self.open(image)


def archive_job(mode, source, output, area, maximum_mib, limit, stop, progress):
    if mode not in MODES.values():
        raise ValueError("Choose a supported archive source.")
    if not 1 <= maximum_mib <= 102_400 or not 1 <= limit <= 500:
        raise ValueError("Enter a storage limit of 1–102,400 MiB and a candidate limit of 1–500.")
    output.mkdir(parents=True, exist_ok=True)
    logger = logging.getLogger("panorama-archive")
    handler = RotatingFileHandler(output / "archive.log", maxBytes=MIB, backupCount=2, encoding="utf-8")
    handler.setFormatter(logging.Formatter("%(asctime)s %(message)s"))
    logger.addHandler(handler)
    logger.setLevel(logging.INFO)

    def report(message):
        message = " ".join(message.splitlines())
        logger.info(message)
        progress(message)

    try:
        with closing(Archive(output, maximum_mib * MIB)) as archive:
            report(f"Started {mode} within {area.radius_m} m of {area.lat:.6f}, {area.lon:.6f}.")
            if mode == "Saved Yandex page":
                results = inspect_capture(source)
                report(f"Found {len(results)} saved panorama views. This source indexes pose and provenance.")
                jobs = ((row, None) for row in results)
            elif mode == "Local manifest":
                jobs = local_jobs(source)
            else:
                jobs = Commons(stop).jobs(area, limit, report, source)
            selected = 0
            try:
                for row, opener in jobs:
                    stop_if_requested(stop)
                    distance = area.distance(row["lat"], row["lon"])
                    if distance > area.radius_m:
                        report(f"Outside radius · {row.get('title', row['id'])} · {distance:.0f} m")
                        continue
                    if selected >= limit:
                        report(f"Reached the current limit of {limit} matching records.")
                        break
                    selected += 1
                    row["distance_m"] = round(distance, 2)
                    result = archive.save(row, opener, stop)
                    report(f"{selected}/{limit} · {result} · {row.get('title', row['id'])} · {distance:.0f} m")
            except Paused:
                state = "Paused"
            except ArchiveLimit as error:
                state = f"Limit · {error}"
            else:
                state = "Finished"
            finally:
                archive.export()
            report(f"{state} · {archive.count()} archive records · {archive.total_bytes() / MIB:.2f} MiB of images.")
            return state
    except (ValueError, OSError, KeyError, TypeError, sqlite3.Error) as error:
        report(f"Error · {error}")
        raise
    finally:
        logger.removeHandler(handler)
        handler.close()


MODES = {"capture": "Saved Yandex page", "local": "Local manifest", "commons": "Wikimedia Commons"}


def default_capture():
    downloads = Path.home() / "Downloads"
    return next(downloads.glob("Карта Новосибирска с улицами и номерами домов*Карты.html"), None)


def graphical_app():
    import tkinter as tk
    from tkinter import filedialog, messagebox, ttk

    window = tk.Tk()
    window.title("Panorama Archive")
    window.geometry("760x575")
    window.minsize(680, 470)
    frame = ttk.Frame(window, padding=16)
    frame.grid(sticky="nsew")
    window.rowconfigure(0, weight=1)
    window.columnconfigure(0, weight=1)
    frame.columnconfigure(1, weight=1)
    frame.rowconfigure(11, weight=1)
    capture = default_capture()
    selected = tk.StringVar(value=MODES["capture"] if capture else MODES["local"])
    path = tk.StringVar(value=str(capture) if capture else "")
    output = tk.StringVar(value=str(DEFAULT_OUTPUT))
    lat, lon = tk.StringVar(value="55.0301"), tk.StringVar(value="82.9208")
    radius, budget, limit = tk.StringVar(value="1500"), tk.StringVar(value="512"), tk.StringVar(value="100")
    status = tk.StringVar(value="Ready")
    events = queue.SimpleQueue()
    stop = threading.Event()
    worker = None
    closing_window = False

    def browse_file():
        filter_type = ("Saved web page", "*.html *.htm") if selected.get() == MODES["capture"] else ("Local manifest", "*.json")
        if filename := filedialog.askopenfilename(filetypes=[filter_type], parent=window):
            path.set(filename)

    def browse_output():
        if directory := filedialog.askdirectory(parent=window):
            output.set(directory)

    def choose_mode(_event=None):
        active = selected.get() != MODES["commons"]
        source_entry.configure(state="normal" if active else "disabled")
        source_button.configure(state="normal" if active else "disabled")
        if selected.get() == MODES["capture"] and capture and Path(path.get()).suffix.lower() != ".html":
            path.set(str(capture))
        elif selected.get() == MODES["local"] and Path(path.get()).suffix.lower() in {".html", ".htm"}:
            path.set("")

    ttk.Label(frame, text="Panorama Archive", font=("Segoe UI", 18, "bold")).grid(row=0, columnspan=3, sticky="w", pady=(0, 12))
    ttk.Label(frame, text="Source").grid(row=1, column=0, sticky="w", padx=(0, 12))
    source_mode = ttk.Combobox(frame, values=list(MODES.values()), state="readonly", textvariable=selected)
    source_mode.grid(row=1, column=1, sticky="ew", pady=3)
    source_mode.bind("<<ComboboxSelected>>", choose_mode)

    def file_row(row, label, variable, browse):
        ttk.Label(frame, text=label).grid(row=row, column=0, sticky="w", padx=(0, 12))
        entry = ttk.Entry(frame, textvariable=variable)
        entry.grid(row=row, column=1, sticky="ew", pady=3)
        button = ttk.Button(frame, text="Browse…", command=browse)
        button.grid(row=row, column=2, padx=(8, 0))
        return entry, button

    source_entry, source_button = file_row(2, "Input file", path, browse_file)
    file_row(3, "Archive folder", output, browse_output)
    geometry = ttk.Frame(frame)
    geometry.grid(row=4, columnspan=3, sticky="ew", pady=8)
    for column, (label, variable, width) in enumerate((
        ("Latitude", lat, 12), ("Longitude", lon, 12), ("Radius (m)", radius, 8),
        ("Image limit (MiB)", budget, 8), ("Candidate limit", limit, 8),
    )):
        ttk.Label(geometry, text=label).grid(row=0, column=column, sticky="w", padx=(0, 13))
        ttk.Entry(geometry, width=width, textvariable=variable).grid(row=1, column=column, sticky="w", padx=(0, 13))
    ttk.Label(frame, text="Use the same archive folder when resuming. Completed records are skipped.").grid(row=5, columnspan=3, sticky="w")
    bar = ttk.Progressbar(frame, mode="determinate", maximum=100)
    bar.grid(row=7, columnspan=3, sticky="ew", pady=(12, 4))
    ttk.Label(frame, textvariable=status, wraplength=690).grid(row=8, columnspan=3, sticky="w", pady=(0, 8))
    log = tk.Text(frame, height=11, wrap="word", state="disabled", font=("Consolas", 10))
    log.grid(row=11, columnspan=2, sticky="nsew")
    scrollbar = ttk.Scrollbar(frame, orient="vertical", command=log.yview)
    scrollbar.grid(row=11, column=2, sticky="ns")
    log.configure(yscrollcommand=scrollbar.set)

    def launch():
        nonlocal worker
        try:
            area = Area(number(lat.get()), number(lon.get()), int(radius.get()))
            maximum_mib, candidates = int(budget.get()), int(limit.get())
            mode = selected.get()
            source = Path(path.get()).expanduser() if mode != MODES["commons"] and path.get().strip() else None
            if mode != MODES["commons"] and (source is None or not source.is_file()):
                raise ValueError("Choose an existing input file.")
            if not output.get().strip():
                raise ValueError("Choose an archive folder.")
            directory = Path(output.get()).expanduser().resolve()
        except (ValueError, OSError) as error:
            messagebox.showerror("Panorama Archive", str(error), parent=window)
            return
        stop.clear()
        start_button.configure(state="disabled")
        pause_button.configure(state="normal")
        status.set("Starting…")
        bar.configure(value=0)

        def run():
            try:
                archive_job(mode, source, directory, area, maximum_mib, candidates, stop,
                            lambda message: events.put(("message", message)))
            except (ValueError, OSError, KeyError, TypeError, sqlite3.Error) as error:
                events.put(("message", f"Could not finish · {error}"))
            finally:
                events.put(("done", None))

        worker = threading.Thread(target=run, name="panorama-archive")
        worker.start()

    def request_pause():
        stop.set()
        pause_button.configure(state="disabled")
        status.set("Pausing after the current read…")

    def close_window():
        nonlocal closing_window
        if worker and worker.is_alive():
            closing_window = True
            request_pause()
        else:
            window.destroy()

    def read_events():
        while not events.empty():
            event, text = events.get()
            if event == "done":
                if closing_window:
                    window.destroy()
                    return
                start_button.configure(state="normal")
                pause_button.configure(state="disabled")
                continue
            status.set(text)
            if match := re.match(r"(\d+)/(\d+) ·", text):
                bar.configure(value=100 * int(match[1]) / int(match[2]))
            elif text.startswith("Finished ·"):
                bar.configure(value=100)
            log.configure(state="normal")
            log.insert("end", text + "\n")
            if int(log.index("end-1c").split(".")[0]) > 700:
                log.delete("1.0", "100.0")
            log.see("end")
            log.configure(state="disabled")
        window.after(120, read_events)

    def open_archive():
        directory = Path(output.get()).expanduser().resolve()
        if directory.is_dir():
            if os.name == "nt":
                os.startfile(directory)
            else:
                webbrowser.open(directory.as_uri())

    controls = ttk.Frame(frame)
    controls.grid(row=12, columnspan=3, sticky="w", pady=(10, 0))
    start_button = ttk.Button(controls, text="Start / Resume", command=launch)
    pause_button = ttk.Button(controls, text="Pause", command=request_pause, state="disabled")
    start_button.pack(side="left", padx=(0, 8))
    pause_button.pack(side="left", padx=(0, 8))
    ttk.Button(controls, text="Open archive folder", command=open_archive).pack(side="left")
    window.protocol("WM_DELETE_WINDOW", close_window)
    window.after(120, read_events)
    window.mainloop()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--mode", choices=MODES, help="Run headless. Without --mode, open the desktop app.")
    parser.add_argument("--input", type=Path, help="Saved HTML page or local manifest JSON.")
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    parser.add_argument("--lat", type=float, default=55.0301)
    parser.add_argument("--lon", type=float, default=82.9208)
    parser.add_argument("--radius", type=int, default=1500)
    parser.add_argument("--max-mib", type=int, default=512)
    parser.add_argument("--limit", type=int, default=100)
    parser.add_argument("--commons-title", help="Collect one exact Wikimedia file title returned by the geographic search.")
    args = parser.parse_args()
    if not args.mode:
        graphical_app()
        return
    if args.mode == "capture" and args.input is None:
        args.input = default_capture()
    if args.mode != "commons" and not args.input:
        parser.error("Choose a saved capture or local manifest using --input.")
    if args.commons_title and args.mode != "commons":
        parser.error("--commons-title requires --mode commons.")
    source = args.commons_title if args.mode == "commons" else args.input
    try:
        state = archive_job(MODES[args.mode], source, args.output, Area(args.lat, args.lon, args.radius),
                            args.max_mib, args.limit, threading.Event(), print)
    except KeyboardInterrupt:
        print("Paused. Finished records remain in the index.")
        return 130
    except (ValueError, OSError, KeyError, TypeError, sqlite3.Error) as error:
        print(error)
        return 1
    return 0 if state == "Finished" else 2


if __name__ == "__main__":
    raise SystemExit(main())
