"""Windows controls for the local satellite survey utility."""

from contextlib import closing
import io
import os
from pathlib import Path
import queue
import sqlite3
import threading
import tkinter as tk
from tkinter import filedialog, messagebox, simpledialog, ttk

from satellite_survey import (
    DEFAULT_OUTPUT, DEFAULT_ZONE, MAX_FRAME, REGIONS, ZONE_CAP, LicensedChrome, LicensedWms, Plan, SurveyArchive, SurveyChrome,
    box_polygon, frame_metadata, log_for, original_image, read_polygons, save_zone, survey_batch, zone_directory, zone_names, zone_polygons,
)
from satellite_zone_map import ZoneMap


REGION_CHOICES = {
    "Lenin Square and Opera House": "center",
    "City and named corridors": "all",
    "Novosibirsk municipal boundary": "city",
    "Ob and Tolmachevo approach": "airport",
    "Northern bypass and Pashino": "north",
    "Krasnoobsk, Akademgorodok and Berdsk": "south",
    "Koltsovo and approach": "koltsovo",
    "Custom bounds": "bbox",
    "GeoJSON file": "geojson",
}


def source_area(workspace, name, custom):
    source = REGION_CHOICES.get(name)
    if source == "bbox":
        return box_polygon(custom)
    if source == "geojson":
        return read_polygons(Path(custom))
    if source:
        return read_polygons(REGIONS, None if source == "all" else source)
    return zone_polygons(workspace, name)


def plan_from(values):
    workspace, name, custom, width, height, overlap = values
    return Plan(source_area(workspace, name, custom), int(width), int(height), int(overlap))


def read_original(path):
    with path.open("rb") as stream:
        body = stream.read(MAX_FRAME + 1)
    original_image(body)
    return body


class SurveyWindow:
    def __init__(self, window, workspace=DEFAULT_OUTPUT, initial_zone=DEFAULT_ZONE, view=(880, 500, 15)):
        self.window = window
        self.chrome = SurveyChrome()
        self.events = queue.SimpleQueue()
        self.stop = threading.Event()
        self.worker = None
        self.final_action = None
        self.current = None
        self.preview = None
        self.tk_image = None
        self.close_on_done = False
        self.actions = []
        self.region = tk.StringVar(value=initial_zone)
        self.custom = tk.StringVar(value="82.9176,55.0267,82.9282,55.0344")
        self.directory = tk.StringVar(value=str(workspace))
        self.width, self.height, self.overlap = [tk.StringVar(value=str(value)) for value in view]
        self.budget, self.batch = tk.StringVar(value=str(ZONE_CAP)), tk.StringVar(value="20")
        self.endpoint, self.layer, self.credit = (tk.StringVar() for _ in range(3))
        self.wms_crs = tk.StringVar(value="EPSG:3395")
        self.browser_license = tk.BooleanVar()
        self.status = tk.StringVar(value="Draw a zone or select the State Bank block.")
        self.position = tk.StringVar(value="No selected frame")
        self.estimate_text = tk.StringVar()
        self.layout()
        self.window.protocol("WM_DELETE_WINDOW", self.close)
        self.window.after(100, self.consume)

    def action(self, frame, text, command, row, column, columnspan=1):
        button = ttk.Button(frame, text=text, command=command)
        button.grid(row=row, column=column, columnspan=columnspan, sticky="ew", padx=(0, 7), pady=4)
        self.actions.append(button)
        return button

    def layout(self):
        win = self.window
        win.title("Satellite Survey · z20")
        win.geometry("1100x740")
        win.minsize(880, 640)
        win.columnconfigure(0, weight=1)
        win.rowconfigure(0, weight=1)
        panel = ttk.Frame(win, padding=16)
        panel.grid(sticky="nsew")
        panel.columnconfigure(0, weight=1)
        panel.columnconfigure(1, weight=1)
        panel.rowconfigure(4, weight=1)
        ttk.Label(panel, text="Satellite Survey", font=("Segoe UI", 19, "bold")).grid(row=0, columnspan=2, sticky="w", pady=(0, 10))

        fields = ttk.LabelFrame(panel, text="Survey area and archive", padding=10)
        fields.grid(row=1, column=0, sticky="nsew", padx=(0, 9))
        fields.columnconfigure(1, weight=1)
        ttk.Label(fields, text="Zone or preset").grid(row=0, column=0, sticky="w")
        self.region_control = ttk.Combobox(fields, state="readonly", textvariable=self.region, postcommand=self.refresh_names)
        self.region_control.grid(row=0, column=1, columnspan=2, sticky="ew", pady=3)
        self.refresh_names()
        ttk.Label(fields, text="Bounds or GeoJSON").grid(row=1, column=0, sticky="w", padx=(0, 8))
        ttk.Entry(fields, textvariable=self.custom).grid(row=1, column=1, sticky="ew", pady=3)
        ttk.Button(fields, text="Browse…", command=self.pick_geojson).grid(row=1, column=2, padx=(5, 0))
        ttk.Label(fields, text="Survey workspace").grid(row=2, column=0, sticky="w", padx=(0, 8))
        ttk.Entry(fields, textvariable=self.directory).grid(row=2, column=1, sticky="ew", pady=3)
        ttk.Button(fields, text="Browse…", command=self.pick_directory).grid(row=2, column=2, padx=(5, 0))
        sizes = ttk.Frame(fields)
        sizes.grid(row=3, columnspan=3, sticky="w", pady=5)
        for i, (label, var) in enumerate(zip(("Width (px)", "Height (px)", "Overlap (%)", "Zone cap (bytes)", "Batch limit"),
                                           (self.width, self.height, self.overlap, self.budget, self.batch))):
            ttk.Label(sizes, text=label).grid(row=0, column=i, sticky="w", padx=(0, 10))
            ttk.Entry(sizes, width=13 if i == 3 else 8, textvariable=var).grid(row=1, column=i, sticky="w", padx=(0, 10))
        self.action(fields, "Estimate", self.estimate, 4, 0)
        self.action(fields, "Draw on map…", self.draw_on_map, 4, 1)
        self.action(fields, "Save as zone…", self.save_area, 4, 2)
        ttk.Label(fields, textvariable=self.estimate_text, wraplength=465).grid(row=5, columnspan=3, sticky="w")

        imagery = ttk.LabelFrame(panel, text="Source", padding=10)
        imagery.grid(row=2, column=0, sticky="nsew", padx=(0, 9), pady=(8, 0))
        for i in range(3):
            imagery.columnconfigure(i, weight=1)
        self.action(imagery, "Open next Yandex frame", self.open_frame, 0, 0, 2)
        self.action(imagery, "Read visible frame", self.capture, 0, 2)
        self.action(imagery, "Import local frame…", self.import_image, 1, 0, 2)
        self.action(imagery, "Save preview", self.save, 1, 2)
        ttk.Label(imagery, text="Licensed WMS 1.1.1 endpoint").grid(row=2, columnspan=3, sticky="w", pady=(8, 0))
        ttk.Entry(imagery, textvariable=self.endpoint, show="•").grid(row=3, columnspan=3, sticky="ew", pady=3)
        ttk.Label(imagery, text="Layer").grid(row=4, column=0, sticky="w")
        ttk.Entry(imagery, textvariable=self.layer).grid(row=4, column=1, sticky="ew", pady=3)
        ttk.Combobox(imagery, values=("EPSG:3395", "EPSG:3857", "EPSG:4326"), state="readonly",
                     textvariable=self.wms_crs, width=11).grid(row=4, column=2, sticky="ew", padx=(6, 0))
        ttk.Label(imagery, text="Attribution / license").grid(row=5, column=0, sticky="w")
        ttk.Entry(imagery, textvariable=self.credit).grid(row=5, column=1, columnspan=2, sticky="ew", pady=3)
        self.action(imagery, "Start / Resume WMS batch", self.wms, 6, 0, 3)
        ttk.Checkbutton(imagery, text="My license permits automated browser collection",
                        variable=self.browser_license).grid(row=7, columnspan=3, sticky="w", pady=(8, 0))
        self.action(imagery, "Start / Resume authorized Chrome batch", self.browser_batch, 8, 0, 3)

        show = ttk.LabelFrame(panel, text="Frame review", padding=10)
        show.grid(row=1, column=1, rowspan=2, sticky="nsew")
        show.columnconfigure(0, weight=1)
        show.rowconfigure(1, weight=1)
        ttk.Label(show, textvariable=self.position, wraplength=400).grid(row=0, sticky="w")
        self.thumbnail = ttk.Label(show, text="Read or import a frame to review it here.", anchor="center")
        self.thumbnail.grid(row=1, sticky="nsew")
        ttk.Label(show, text="Check the satellite layer, full render and credits before saving.", wraplength=400).grid(row=2, sticky="w")

        controls = ttk.Frame(panel)
        controls.grid(row=3, columnspan=2, sticky="ew", pady=(10, 4))
        self.action(controls, "Export footprints", self.export, 0, 0)
        self.action(controls, "Open archive folder", self.open_folder, 0, 1)
        self.action(controls, "Close survey Chrome", self.close_chrome, 0, 2)
        self.action(controls, "Retire a zone…", self.retire, 1, 0, 3)
        self.pause_button = ttk.Button(controls, text="Pause / stop", command=self.pause, state="disabled")
        self.pause_button.grid(row=0, column=3, padx=6)
        self.bar = ttk.Progressbar(controls, maximum=100, length=130)
        self.bar.grid(row=0, column=4, padx=6)
        ttk.Label(controls, textvariable=self.status, wraplength=360).grid(row=0, column=5, sticky="w", padx=5)
        self.log = tk.Text(panel, height=8, wrap="word", state="disabled", font=("Consolas", 10))
        self.log.grid(row=4, columnspan=2, sticky="nsew")

    def pick_geojson(self):
        if path := filedialog.askopenfilename(parent=self.window, filetypes=[("GeoJSON", "*.geojson *.json")]):
            self.region.set("GeoJSON file")
            self.custom.set(path)

    def pick_directory(self):
        if folder := filedialog.askdirectory(parent=self.window):
            self.directory.set(folder)
            self.refresh_names()

    def workspace(self):
        if not self.directory.get().strip():
            raise ValueError("Choose a survey workspace.")
        return Path(self.directory.get()).expanduser().resolve()

    def refresh_names(self):
        try:
            names = zone_names(self.workspace())
        except (ValueError, OSError):
            names = [DEFAULT_ZONE]
        self.region_control.configure(values=[*names, *(name for name in REGION_CHOICES if name not in names)])

    def new_zone(self, name, polygons):
        if name in REGION_CHOICES:
            raise ValueError("Choose a distinct name for this zone.")
        save_zone(self.workspace(), name, polygons)
        self.region.set(name)
        self.refresh_names()
        self.current, self.preview = None, None
        self.note(f"Saved zone · {name}")
        self.estimate()

    def draw_on_map(self):
        try:
            reference = zone_polygons(self.workspace(), DEFAULT_ZONE)
            ZoneMap(self.window, reference, self.new_zone)
        except (ValueError, OSError) as error:
            self.note(str(error))

    def save_area(self):
        name = simpledialog.askstring("Save zone", "Zone name", parent=self.window)
        if name:
            try:
                self.new_zone(name.strip(), source_area(self.workspace(), self.region.get(), self.custom.get()))
            except (ValueError, OSError) as error:
                self.note(str(error))

    def plan_values(self):
        return self.workspace(), self.region.get(), self.custom.get(), self.width.get(), self.height.get(), self.overlap.get()

    def storage(self):
        workspace, name = self.workspace(), self.region.get()
        if name in REGION_CHOICES:
            raise ValueError("Save this area under a zone name before capturing frames.")
        limit = int(self.budget.get())
        if not 256 * 1024 <= limit <= ZONE_CAP:
            raise ValueError("The aggregate zone cap cannot exceed 1,000,000,000 bytes.")
        directory = zone_directory(workspace, name)
        if not (directory / "zone.geojson").exists():
            save_zone(workspace, name, zone_polygons(workspace, name))
        return directory, limit

    def note(self, text):
        self.status.set(text)
        self.log.configure(state="normal")
        self.log.insert("end", text + "\n")
        if int(self.log.index("end-1c").split(".")[0]) > 500:
            self.log.delete("1.0", "80.0")
        self.log.see("end")
        self.log.configure(state="disabled")

    def start(self, task, finished, logged_root=None):
        self.stop.clear()
        self.final_action = finished
        self.bar.configure(value=0)
        self.status.set("Working…")
        for button in self.actions:
            button.configure(state="disabled")
        self.pause_button.configure(state="normal")

        def work():
            logger = handler = None
            try:
                if logged_root:
                    logger, handler = log_for(logged_root)

                def report(text, percent=None):
                    if logger:
                        logger.info(text)
                    self.events.put(("log", (text, percent)))

                result = task(report)
                self.events.put(("result", result))
            except (ValueError, OSError, KeyError, TypeError, RuntimeError, sqlite3.Error) as error:
                text = "Error · " + " ".join(str(error).splitlines())
                if logger:
                    logger.info(text)
                self.events.put(("log", (text, None)))
            finally:
                if handler:
                    handler.close()
                self.events.put(("done", None))

        self.worker = threading.Thread(name="satellite-survey", target=work)
        self.worker.start()

    def consume(self):
        while not self.events.empty():
            kind, data = self.events.get()
            if kind == "log":
                text, percent = data
                self.note(text)
                if percent is not None:
                    self.bar.configure(value=percent)
            elif kind == "result" and self.final_action:
                self.final_action(data)
            elif kind == "done":
                self.worker = None
                self.final_action = None
                self.pause_button.configure(state="disabled")
                for button in self.actions:
                    button.configure(state="normal")
                if self.close_on_done:
                    self.close_on_done = False
                    self.close()
                    return
        self.window.after(100, self.consume)

    def pause(self):
        self.stop.set()
        self.status.set("Stopping after the current read…")
        self.pause_button.configure(state="disabled")

    def estimate(self):
        try:
            values = self.plan_values()
        except ValueError as error:
            self.note(str(error))
            return

        def work(report):
            plan = plan_from(values)
            text = f"{plan.count:,} frames · {plan.count / 2048:,.2f}–{plan.count / 512:,.2f} GiB estimated · cap 1 GB"
            report(text, 100)
            return text

        self.start(work, self.estimate_text.set)

    def first_frame(self, values, storage, provider):
        plan = plan_from(values)
        with closing(SurveyArchive(*storage)) as archive:
            archive.ensure_writable()
            for frame in plan:
                if self.stop.is_set():
                    return None
                if not archive.recorded(f"{provider}:{frame.token}"):
                    return frame
        return None

    def open_frame(self):
        try:
            storage, values = self.storage(), self.plan_values()
        except ValueError as error:
            self.note(str(error))
            return
        self.current, self.preview = None, None

        def work(report):
            frame = self.first_frame(values, storage, "yandex")
            if not frame:
                report("Paused." if self.stop.is_set() else "All planned Yandex frames are already recorded.")
                return
            self.chrome.launch(frame, self.stop)
            report("Dedicated Chrome opened. Sign in there if needed, then inspect Satellite before reading the frame.")
            return storage, frame

        def done(result):
            if result:
                self.current = result
                _, frame = result
                lon, lat = frame.center
                self.position.set(f"Yandex Maps · {lat:.7f}, {lon:.7f} · z20")

        self.start(work, done, storage[0])

    def capture(self):
        if self.current is None:
            self.note("Open a Yandex frame first.")
            return
        storage, frame = self.current

        def work(report):
            body, note = self.chrome.capture(frame)
            if self.stop.is_set():
                report("Paused before review.")
                return
            report("Frame ready. Check that imagery and attribution are visible, then save the preview.", 100)
            return storage, "yandex:" + frame.token, body, note

        self.start(work, self.show_preview, storage[0])

    def import_image(self):
        filename = filedialog.askopenfilename(parent=self.window, filetypes=[("Original screenshot", "*.png *.jpg *.jpeg")])
        if not filename:
            return
        try:
            storage, values = self.storage(), self.plan_values()
        except ValueError as error:
            self.note(str(error))
            return

        def work(report):
            frame = self.first_frame(values, storage, "local")
            if not frame:
                report("Paused." if self.stop.is_set() else "All planned local frames are already recorded.")
                return
            body = read_original(Path(filename))
            report("Verify this original belongs to the displayed planned location before saving.", 100)
            return storage, "local:" + frame.token, body, {**frame_metadata(frame.pixel_bounds),
                "provider": "Local file", "center_lonlat": frame.center, "camera_basis": "operator assigned planned footprint",
                "attribution": "As shown in the unmodified original; supplied by the operator"}

        self.start(work, self.show_preview, storage[0])

    def show_preview(self, result):
        if result is None:
            return
        self.preview = result
        _, _, data, metadata = result
        self.show_frame(data, metadata)

    def show_frame(self, data, metadata):
        from PIL import Image, ImageTk
        with Image.open(io.BytesIO(data)) as image:
            image.thumbnail((420, 320))
            self.tk_image = ImageTk.PhotoImage(image)
        self.thumbnail.configure(image=self.tk_image, text="")
        lon, lat = metadata["center_lonlat"]
        self.position.set(f"{metadata['provider']} · {lat:.7f}, {lon:.7f} · z20")

    def save(self):
        if self.preview is None:
            self.note("Read or import a frame before saving.")
            return
        storage, identity, data, metadata = self.preview

        def work(report):
            with closing(SurveyArchive(*storage)) as archive:
                state, _ = archive.store(identity, data, metadata)
                report(f"Frame {state} · {archive.usage():,} bytes in the zone.", 100)

        def done(_result):
            self.preview = None
            self.current = None

        self.start(work, done, storage[0])

    def batch(self, make_provider, name):
        try:
            storage, values, limit = self.storage(), self.plan_values(), int(self.batch.get())
            provider = make_provider()
        except ValueError as error:
            self.note(str(error))
            return

        def work(report):
            plan = plan_from(values)
            report(f"{name} · {plan.count:,} planned frames · up to {limit} new frames this batch.")
            with closing(SurveyArchive(*storage)) as archive:
                last = None

                def saved_frame(saved, state, frame, path):
                    nonlocal last
                    last = path, archive.recorded(provider.identity(frame))
                    report(f"{saved}/{limit} · {state} · {frame.token}", 100 * saved / limit)

                count = survey_batch(provider, archive, plan, limit, self.stop,
                                     saved_frame)
                report(f"{'Paused' if self.stop.is_set() else 'Batch complete'} · {count} new records · {archive.usage():,} bytes in the zone.",
                       None if self.stop.is_set() else 100)
                return last

        def done(result):
            self.current, self.preview = None, None
            if result:
                path, metadata = result
                self.show_frame(read_original(path), metadata)

        self.start(work, done, storage[0])

    def wms(self):
        self.batch(lambda: LicensedWms(self.endpoint.get(), self.layer.get(), self.credit.get(), self.wms_crs.get()), "Licensed WMS")

    def browser_batch(self):
        if not self.browser_license.get():
            self.note("Use a browser license that permits automated collection. Individual references can be saved above.")
            return
        if not self.chrome.page:
            self.note("Open the first survey frame in dedicated Chrome and sign in if needed before starting the batch.")
            return
        self.batch(lambda: LicensedChrome(self.chrome, self.credit.get()), "Authorized Chrome")

    def export(self):
        try:
            storage = self.storage()
        except ValueError as error:
            self.note(str(error))
            return

        def work(report):
            with closing(SurveyArchive(*storage)) as archive:
                path = archive.export()
                report(f"Exported {path.name}.", 100)

        self.start(work, None, storage[0])

    def open_folder(self):
        try:
            directory = zone_directory(self.workspace(), self.region.get())
        except ValueError as error:
            self.note(str(error))
            return
        if directory.is_dir() and os.name == "nt":
            os.startfile(directory)

    def retire(self):
        name = self.region.get()
        try:
            directory = zone_directory(self.workspace(), name)
            if not (directory / "zone.geojson").is_file() or not (directory / "survey.sqlite3").is_file():
                raise ValueError("Select a zone with frames already recorded.")
        except ValueError as error:
            self.note(str(error))
            return
        if not messagebox.askyesno("Retire survey zone", f"Remove the stored original images from {name}?\n\nThe footprints, index and retirement report will be kept.", parent=self.window):
            return

        def work(report):
            with closing(SurveyArchive(directory)) as archive:
                target = archive.retire()
                report(f"Retired {name} · kept {target.name} and camera-footprints.geojson.", 100)

        self.start(work, None, directory)

    def close_chrome(self):
        def work(report):
            self.chrome.close()
            report("Dedicated Chrome closed. Its temporary profile was removed.")

        self.start(work, None)

    def close(self):
        if self.worker and self.worker.is_alive():
            self.close_on_done = True
            self.pause()
            return
        try:
            self.chrome.close()
        except (ValueError, OSError) as error:
            messagebox.showerror("Satellite Survey", str(error), parent=self.window)
            return
        self.window.destroy()


def gui(workspace=DEFAULT_OUTPUT, initial_zone=DEFAULT_ZONE, view=(880, 500, 15)):
    try:
        import PIL.ImageTk
        import websocket
    except ImportError:
        raise SystemExit("Install the dependencies with python -m pip install -r tools/geo/requirements-satellite-survey.txt") from None
    window = tk.Tk()
    SurveyWindow(window, workspace, initial_zone, view)
    window.mainloop()
