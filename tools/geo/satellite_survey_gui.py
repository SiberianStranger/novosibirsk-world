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
    DEFAULT_OUTPUT, DEFAULT_ZONE, MAX_FRAME, REGIONS, YANDEX_LAYERS, ZONE_CAP, LicensedChrome, LicensedWms, Plan, SurveyArchive, SurveyChrome,
    box_polygon, expand_zone, frame_metadata, log_for, original_image, read_polygons, save_zone, survey_batch, zone_directory, zone_names, zone_polygons,
)
from satellite_zone_map import ZoneMap, size_window


REGION_CHOICES = {
    "Площадь Ленина и Оперный театр": "center",
    "Город и транспортные коридоры": "all",
    "Новосибирск в границах города": "city",
    "Обь и Толмачёво": "airport",
    "Северный обход и Пашино": "north",
    "Краснообск, Академгородок и Бердск": "south",
    "Кольцово и окрестности": "koltsovo",
    "По координатам": "bbox",
    "Файл GeoJSON": "geojson",
}
DEFAULT_ZONE_LABEL = "Госбанк и Деловой дом"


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
        self.region = tk.StringVar(value=DEFAULT_ZONE_LABEL if initial_zone == DEFAULT_ZONE else initial_zone)
        self.custom = tk.StringVar(value="82.9176,55.0267,82.9282,55.0344")
        self.directory = tk.StringVar(value=str(workspace))
        self.width, self.height, self.overlap = [tk.StringVar(value=str(value)) for value in view]
        self.budget, self.batch = tk.StringVar(value=str(ZONE_CAP)), tk.StringVar(value="20")
        self.endpoint, self.layer, self.credit = (tk.StringVar() for _ in range(3))
        self.wms_crs = tk.StringVar(value="EPSG:3395")
        self.browser_license = tk.BooleanVar()
        self.browser_layer = tk.StringVar(value="satellite")
        self.status = tk.StringVar(value="Выберите зону и откройте первый кадр.")
        self.position = tk.StringVar(value="Кадр не выбран")
        self.estimate_text = tk.StringVar()
        self.history = []
        self.log = self.settings_window = self.zone_map = None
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
        win.title("Спутниковая съёмка")
        size_window(win, 835, 555, 630, 465)
        win.columnconfigure(0, weight=1)
        win.rowconfigure(0, weight=1)
        panel = ttk.Frame(win, padding=14)
        panel.grid(sticky="nsew")
        panel.columnconfigure(0, weight=1)
        panel.columnconfigure(1, weight=1)
        panel.rowconfigure(2, weight=1)

        ttk.Label(panel, text="Спутниковая съёмка", font=("Segoe UI", 16, "bold")).grid(row=0, column=0, sticky="w")
        self.action(panel, "Настройки…", self.settings, 0, 1).grid(sticky="e")
        zone = ttk.Frame(panel)
        zone.grid(row=1, columnspan=2, sticky="ew", pady=(10, 8))
        zone.columnconfigure(1, weight=1)
        ttk.Label(zone, text="Зона").grid(row=0, column=0, sticky="w", padx=(0, 8))
        self.region_control = ttk.Combobox(zone, state="readonly", textvariable=self.region, postcommand=self.refresh_names)
        self.region_control.grid(row=0, column=1, sticky="ew", padx=(0, 8))
        self.region_control.bind("<<ComboboxSelected>>", self.changed_zone)
        self.refresh_names()
        self.action(zone, "Выбрать на карте…", self.draw_on_map, 0, 2)
        self.action(zone, "Оценить", self.estimate, 0, 3)
        ttk.Label(zone, textvariable=self.estimate_text, wraplength=610).grid(row=1, columnspan=4, sticky="w", pady=(3, 0))

        capture = ttk.LabelFrame(panel, text="Съёмка", padding=10)
        capture.grid(row=2, column=0, sticky="nsew", padx=(0, 10))
        capture.columnconfigure(0, weight=1)
        for row, text, command in (
            (0, "1. Открыть кадр в Chrome", self.open_frame),
            (2, "2. Проверить кадр", self.capture),
            (3, "3. Сохранить кадр", self.save),
            (5, "Загрузить PNG или JPEG…", self.import_image),
        ):
            self.action(capture, text, command, row, 0)
        layers = ttk.Frame(capture)
        layers.grid(row=1, sticky="w", pady=(2, 8))
        ttk.Label(layers, text="Слой").pack(side="left", padx=(0, 8))
        for layer, label in YANDEX_LAYERS.items():
            option = ttk.Radiobutton(layers, text=label, value=layer, variable=self.browser_layer,
                                     command=self.changed_zone)
            option.pack(side="left", padx=(0, 8))
            self.actions.append(option)
        ttk.Separator(capture).grid(row=4, sticky="ew", pady=6)

        show = ttk.LabelFrame(panel, text="Предпросмотр", padding=10)
        show.grid(row=2, column=1, sticky="nsew")
        show.columnconfigure(0, weight=1)
        show.rowconfigure(1, weight=1)
        ttk.Label(show, textvariable=self.position, wraplength=350).grid(row=0, sticky="w")
        self.thumbnail = ttk.Label(show, text="Здесь появится снимок", anchor="center")
        self.thumbnail.grid(row=1, sticky="nsew")

        controls = ttk.Frame(panel)
        controls.grid(row=3, columnspan=2, sticky="ew", pady=(8, 0))
        controls.columnconfigure(0, weight=1)
        ttk.Label(controls, textvariable=self.status, wraplength=520, justify="left").grid(row=0, column=0, rowspan=2, sticky="w")
        self.pause_button = ttk.Button(controls, text="Остановить", command=self.pause, state="disabled")
        self.pause_button.grid(row=0, column=1, sticky="e")
        self.bar = ttk.Progressbar(controls, maximum=100, length=100)
        self.bar.grid(row=1, column=1, sticky="e", pady=(4, 0))

    def settings(self):
        if self.settings_window is not None:
            self.settings_window.lift()
            return
        win = self.settings_window = tk.Toplevel(self.window)
        win.title("Настройки съёмки")
        win.transient(self.window)
        size_window(win, 690, 550, 590, 470)
        win.columnconfigure(0, weight=1)
        win.rowconfigure(0, weight=1)
        book = ttk.Notebook(win)
        book.grid(sticky="nsew", padx=10, pady=10)
        settings = ttk.Frame(book, padding=10)
        providers = ttk.Frame(book, padding=10)
        log_panel = ttk.Frame(book, padding=8)
        book.add(settings, text="Зона и архив")
        book.add(providers, text="Пакетная съёмка")
        book.add(log_panel, text="Журнал")
        settings.columnconfigure(1, weight=1)

        ttk.Label(settings, text="Папка съёмки").grid(row=0, column=0, sticky="w")
        ttk.Entry(settings, textvariable=self.directory).grid(row=0, column=1, sticky="ew", padx=6, pady=4)
        ttk.Button(settings, text="Выбрать…", command=self.pick_directory).grid(row=0, column=2, sticky="ew")
        ttk.Label(settings, text="Границы или GeoJSON").grid(row=1, column=0, sticky="w")
        ttk.Entry(settings, textvariable=self.custom).grid(row=1, column=1, sticky="ew", padx=6, pady=4)
        ttk.Button(settings, text="Файл…", command=self.pick_geojson).grid(row=1, column=2, sticky="ew")
        ttk.Label(settings, text="Для координат выберите «По координатам» в списке зон.").grid(
            row=2, columnspan=3, sticky="w", pady=(0, 6))
        sizes = ttk.Frame(settings)
        sizes.grid(row=3, columnspan=3, sticky="w")
        for i, (label, var) in enumerate(zip(("Ширина, пикс.", "Высота, пикс.", "Перекрытие, %", "Лимит зоны, байт", "Кадров в пакете"),
                                           (self.width, self.height, self.overlap, self.budget, self.batch))):
            ttk.Label(sizes, text=label).grid(row=0, column=i, sticky="w", padx=(0, 8))
            ttk.Entry(sizes, width=13 if i == 3 else 9, textvariable=var).grid(row=1, column=i, sticky="w", padx=(0, 8))
        actions = ttk.Frame(settings)
        actions.grid(row=4, columnspan=3, sticky="ew", pady=12)
        settings_actions = []
        for index, (label, command) in enumerate((
            ("Сохранить как зону…", self.save_area), ("Папка зоны", self.open_folder),
            ("Выгрузить границы кадров", self.export), ("Закрыть Chrome", self.close_chrome),
            ("Завершить работу с зоной…", self.retire),
        )):
            button = self.action(actions, label, command, index // 2, index % 2)
            settings_actions.append(button)

        providers.columnconfigure(1, weight=1)
        for row, (label, var) in enumerate((("Адрес WMS 1.1.1", self.endpoint), ("Слой", self.layer),
                                           ("Источник и разрешение", self.credit))):
            ttk.Label(providers, text=label).grid(row=row, column=0, sticky="w", padx=(0, 8))
            ttk.Entry(providers, textvariable=var, show="•" if row == 0 else "").grid(row=row, column=1, sticky="ew", pady=4)
        ttk.Label(providers, text="Система координат WMS").grid(row=3, column=0, sticky="w")
        ttk.Combobox(providers, values=("EPSG:3395", "EPSG:3857", "EPSG:4326"), state="readonly",
                     textvariable=self.wms_crs).grid(row=3, column=1, sticky="w", pady=4)
        settings_actions.append(self.action(providers, "Начать или продолжить WMS", self.wms, 4, 0, 2))
        ttk.Checkbutton(providers, text="Разрешение покрывает автоматическую съёмку через браузер",
                        variable=self.browser_license).grid(row=5, columnspan=2, sticky="w", pady=(10, 2))
        settings_actions.append(self.action(providers, "Начать или продолжить съёмку в Chrome", self.browser_batch, 6, 0, 2))

        log_panel.columnconfigure(0, weight=1)
        log_panel.rowconfigure(0, weight=1)
        self.log = tk.Text(log_panel, height=9, wrap="word", font=("Consolas", 10))
        self.log.grid(sticky="nsew")
        self.log.insert("end", "\n".join(self.history) + "\n")
        self.log.configure(state="disabled")
        self.log.see("end")

        def close_settings():
            for button in settings_actions:
                self.actions.remove(button)
            self.settings_window, self.log = None, None
            win.destroy()
        win.protocol("WM_DELETE_WINDOW", close_settings)
        win.bind("<Escape>", lambda _event: close_settings())


    def pick_geojson(self):
        if path := filedialog.askopenfilename(parent=self.window, filetypes=[("GeoJSON", "*.geojson *.json")]):
            self.region.set("Файл GeoJSON")
            self.custom.set(path)
            self.changed_zone()

    def pick_directory(self):
        if folder := filedialog.askdirectory(parent=self.window):
            self.directory.set(folder)
            self.refresh_names()
            self.changed_zone()

    def workspace(self):
        if not self.directory.get().strip():
            raise ValueError("Выберите папку съёмки.")
        return Path(self.directory.get()).expanduser().resolve()

    def active_zone(self):
        name = self.region.get()
        return DEFAULT_ZONE if name == DEFAULT_ZONE_LABEL else name

    def changed_zone(self, _event=None):
        self.current = self.preview = self.tk_image = None
        self.thumbnail.configure(image="", text="Здесь появится снимок")
        self.position.set("Кадр не выбран")
        self.estimate_text.set("")
        self.status.set("Откройте кадр или оцените объём съёмки.")

    def refresh_names(self):
        try:
            names = zone_names(self.workspace())
        except (ValueError, OSError):
            names = [DEFAULT_ZONE]
        choices = [DEFAULT_ZONE_LABEL if name == DEFAULT_ZONE else name for name in names]
        self.region_control.configure(values=[*choices, *(name for name in REGION_CHOICES if name not in choices)])

    def new_zone(self, name, polygons):
        if name in REGION_CHOICES or name == DEFAULT_ZONE_LABEL:
            raise ValueError("Укажите другое название зоны.")
        workspace = self.workspace()
        if name in zone_names(workspace) and name != DEFAULT_ZONE:
            expand_zone(workspace, name, polygons)
            message = f"Границы зоны «{name}» обновлены."
        else:
            save_zone(workspace, name, polygons)
            message = f"Зона «{name}» сохранена."
        self.region.set(DEFAULT_ZONE_LABEL if name == DEFAULT_ZONE else name)
        self.refresh_names()
        self.changed_zone()
        self.note(message)
        self.estimate()

    def draw_on_map(self):
        try:
            if self.zone_map and self.zone_map.window.winfo_exists():
                self.zone_map.window.lift()
                return
            workspace = self.workspace()
            try:
                reference = source_area(workspace, self.active_zone(), self.custom.get())
            except (ValueError, OSError, TypeError, KeyError):
                reference = zone_polygons(workspace, DEFAULT_ZONE)
            self.zone_map = ZoneMap(self.window, reference, self.new_zone, workspace)
        except (ValueError, OSError) as error:
            self.note(str(error))

    def save_area(self):
        name = simpledialog.askstring("Сохранить зону", "Название зоны", parent=self.window)
        if name:
            try:
                self.new_zone(name.strip(), source_area(self.workspace(), self.active_zone(), self.custom.get()))
            except (ValueError, OSError) as error:
                self.note(str(error))

    def plan_values(self):
        return self.workspace(), self.active_zone(), self.custom.get(), self.width.get(), self.height.get(), self.overlap.get()

    def storage(self):
        workspace, name = self.workspace(), self.active_zone()
        if name in REGION_CHOICES:
            raise ValueError("Перед съёмкой сохраните участок под новым названием. Это можно сделать в настройках.")
        limit = self.zone_budget()
        directory = zone_directory(workspace, name)
        if not (directory / "zone.geojson").exists():
            save_zone(workspace, name, zone_polygons(workspace, name))
        return directory, limit

    def zone_budget(self):
        limit = int(self.budget.get())
        if not 256 * 1024 <= limit <= ZONE_CAP:
            raise ValueError(f"Задайте общий лимит зоны от 256 КиБ до {ZONE_CAP // 10**9} ГБ.")
        return limit

    def note(self, text):
        self.status.set(text)
        self.history.append(text)
        del self.history[:-300]
        if self.log is None:
            return
        self.log.configure(state="normal")
        self.log.insert("end", text + "\n")
        if int(self.log.index("end-1c").split(".")[0]) > 500:
            self.log.delete("1.0", "80.0")
        self.log.see("end")
        self.log.configure(state="disabled")

    def start(self, task, finished, logged_root=None):
        if self.worker is not None:
            return
        self.stop.clear()
        self.final_action = finished
        self.bar.configure(value=0)
        self.status.set("Выполняется…")
        for button in self.actions:
            button.configure(state="disabled")
        self.pause_button.configure(state="normal")
        self.region_control.configure(state="disabled")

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
                text = "Ошибка. " + " ".join(str(error).splitlines())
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
                try:
                    self.final_action(data)
                except (OSError, ValueError, KeyError, tk.TclError) as error:
                    self.note(f"Ошибка. {error}")
            elif kind == "done":
                self.worker = None
                self.final_action = None
                self.pause_button.configure(state="disabled")
                self.region_control.configure(state="readonly")
                for button in self.actions:
                    button.configure(state="normal")
                if self.close_on_done:
                    self.close_on_done = False
                    self.close()
                    return
        self.window.after(100, self.consume)

    def pause(self):
        self.stop.set()
        self.status.set("Остановка после текущей операции…")
        self.pause_button.configure(state="disabled")

    def estimate(self):
        try:
            values = self.plan_values()
            limit = self.zone_budget()
        except (ValueError, OSError) as error:
            self.note(str(error))
            return

        def work(report):
            plan = plan_from(values)
            count = plan.count
            complete = {layer: 0 for layer in YANDEX_LAYERS}
            path = zone_directory(values[0], values[1])
            if (path / "survey.sqlite3").is_file():
                with closing(SurveyArchive(path, limit)) as archive:
                    complete = archive.yandex_coverage(plan)
            budget_gb = f"{limit / 10**9:.3f}".rstrip("0").rstrip(".")
            budget_label = f"{budget_gb} ГБ" if limit >= 10**8 else f"{limit / 1024**2:g} МиБ"
            text = (f"Спутник: {complete['satellite']:,}/{count:,}. Карта: {complete['map']:,}/{count:,}. "
                    f"Оба слоя: {2 * count:,} кадров, {count / 1024:,.2f}–{count / 256:,.2f} ГиБ. Общий лимит: {budget_label}.")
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
                identity = frame.yandex_identity(provider) if provider in YANDEX_LAYERS else f"{provider}:{frame.token}"
                if not archive.recorded(identity):
                    return frame
        return None

    def open_frame(self):
        try:
            storage, values = self.storage(), self.plan_values()
        except (ValueError, OSError) as error:
            self.note(str(error))
            return
        self.changed_zone()
        layer = self.browser_layer.get()
        label = YANDEX_LAYERS[layer]

        def work(report):
            frame = self.first_frame(values, storage, layer)
            if not frame:
                report("Съёмка остановлена." if self.stop.is_set() else f"Все кадры слоя «{label}» для этой зоны уже сохранены.")
                return
            self.chrome.launch(frame, self.stop, layer)
            report(f"Chrome открыт. Дождитесь слоя «{label}» и нажмите «Проверить кадр».")
            return storage, frame, layer

        def done(result):
            if result:
                self.current = result
                _, frame, _ = result
                lon, lat = frame.center
                self.position.set(f"Яндекс Карты · {label}, {lat:.7f}, {lon:.7f}, масштаб 20")

        self.start(work, done, storage[0])

    def capture(self):
        if self.current is None:
            self.note("Сначала откройте кадр в Chrome.")
            return
        storage, frame, layer = self.current
        self.preview = self.tk_image = None
        self.thumbnail.configure(image="", text="Здесь появится снимок")

        def work(report):
            body, note = self.chrome.capture(frame, layer)
            if self.stop.is_set():
                report("Проверка кадра остановлена.")
                return
            report("Проверьте снимок и подпись источника, затем сохраните кадр.", 100)
            return storage, frame.yandex_identity(layer), body, note

        self.start(work, self.show_preview, storage[0])

    def import_image(self):
        filename = filedialog.askopenfilename(parent=self.window, filetypes=[("Снимок PNG или JPEG", "*.png *.jpg *.jpeg")])
        if not filename:
            return
        try:
            storage, values = self.storage(), self.plan_values()
        except (ValueError, OSError) as error:
            self.note(str(error))
            return

        def work(report):
            frame = self.first_frame(values, storage, "local")
            if not frame:
                report("Съёмка остановлена." if self.stop.is_set() else "Все местные кадры для этой зоны уже сохранены.")
                return
            body = read_original(Path(filename))
            report("Сверьте снимок с указанным местом, затем сохраните кадр.", 100)
            return storage, "local:" + frame.token, body, {**frame_metadata(frame.pixel_bounds),
                "provider": "Local file", "center_lonlat": frame.center, "camera_basis": "operator assigned planned footprint",
                "attribution": "As shown in the unmodified original; supplied by the operator"}

        self.start(work, self.show_preview, storage[0])

    def show_preview(self, result):
        if result is None:
            return
        _, _, data, metadata = result
        self.show_frame(data, metadata)
        self.preview = result

    def show_frame(self, data, metadata):
        from PIL import Image, ImageTk
        with Image.open(io.BytesIO(data)) as image:
            image.thumbnail((max(140, self.thumbnail.winfo_width() - 6),
                             max(100, self.thumbnail.winfo_height() - 6)))
            self.tk_image = ImageTk.PhotoImage(image)
        self.thumbnail.configure(image=self.tk_image, text="")
        lon, lat = metadata["center_lonlat"]
        source = {"Yandex Maps": "Яндекс Карты", "Local file": "Файл", "Licensed WMS": "WMS"}
        label = source.get(metadata["provider"], metadata["provider"])
        layer = YANDEX_LAYERS.get(metadata.get("capture_layer"))
        if layer:
            label += f" · {layer}"
        self.position.set(f"{label}, {lat:.7f}, {lon:.7f}, масштаб {metadata['zoom']}")

    def save(self):
        if self.preview is None:
            self.note("Сначала проверьте кадр или загрузите снимок из файла.")
            return
        storage, identity, data, metadata = self.preview

        def work(report):
            with closing(SurveyArchive(*storage)) as archive:
                archive.store(identity, data, metadata)
                report(f"Кадр сохранён. Зона занимает {archive.usage():,} байт.", 100)

        def done(_result):
            self.preview = None
            self.current = None

        self.start(work, done, storage[0])

    def batch(self, make_provider, name):
        try:
            storage, values, limit = self.storage(), self.plan_values(), int(self.batch.get())
            provider = make_provider()
        except (ValueError, OSError) as error:
            self.note(str(error))
            return

        def work(report):
            plan = plan_from(values)
            report(f"{name}. В плане {plan.count:,} кадров. В этом пакете до {limit} новых.")
            with closing(SurveyArchive(*storage)) as archive:
                last = None

                def saved_frame(saved, state, frame, path):
                    nonlocal last
                    last = path, archive.recorded(provider.identity(frame))
                    report(f"Сохранено {saved} из {limit}. Кадр {frame.token}.", 100 * saved / limit)

                count = survey_batch(provider, archive, plan, limit, self.stop,
                                     saved_frame)
                status = "Съёмка остановлена." if self.stop.is_set() else "Пакет готов."
                report(f"{status} Добавлено {count} кадров. Зона занимает {archive.usage():,} байт.",
                       None if self.stop.is_set() else 100)
                return last

        def done(result):
            self.current, self.preview = None, None
            if result:
                path, metadata = result
                self.show_frame(read_original(path), metadata)

        self.start(work, done, storage[0])

    def wms(self):
        self.batch(lambda: LicensedWms(self.endpoint.get(), self.layer.get(), self.credit.get(), self.wms_crs.get()), "Съёмка WMS")

    def browser_batch(self):
        if not self.browser_license.get():
            self.note("Для пакетной съёмки в Chrome подтвердите разрешение поставщика снимков.")
            return
        if not self.chrome.page:
            self.note("Сначала откройте первый кадр в Chrome и войдите в сервис, если он попросит.")
            return
        layer = self.browser_layer.get()
        self.batch(lambda: LicensedChrome(self.chrome, self.credit.get(), layer),
                   f"Съёмка через Chrome · {YANDEX_LAYERS[layer]}")

    def export(self):
        try:
            storage = self.storage()
        except (ValueError, OSError) as error:
            self.note(str(error))
            return

        def work(report):
            with closing(SurveyArchive(*storage)) as archive:
                path = archive.export()
                report(f"Границы кадров сохранены в {path.name}.", 100)

        self.start(work, None, storage[0])

    def open_folder(self):
        try:
            workspace = self.workspace()
            directory = zone_directory(workspace, self.active_zone())
        except ValueError as error:
            self.note(str(error))
            return
        if directory.is_dir() and os.name == "nt":
            os.startfile(directory)
        else:
            self.note("Папка зоны появится после её сохранения.")

    def retire(self):
        name = self.active_zone()
        try:
            directory = zone_directory(self.workspace(), name)
            if not (directory / "zone.geojson").is_file() or not (directory / "survey.sqlite3").is_file():
                raise ValueError("Выберите зону с сохранёнными кадрами.")
        except ValueError as error:
            self.note(str(error))
            return
        if not messagebox.askyesno("Завершить работу с зоной", f"Удалить исходные снимки зоны «{name}»?\n\nГраницы кадров, указатель и отчёт сохранятся.", parent=self.window):
            return

        def work(report):
            with closing(SurveyArchive(directory)) as archive:
                target = archive.retire()
                report(f"Работа с зоной «{name}» завершена. Границы кадров и {target.name} сохранены.", 100)

        self.start(work, None, directory)

    def close_chrome(self):
        def work(report):
            self.chrome.close()
            report("Окно Chrome закрыто, временный профиль удалён.")

        self.start(work, None)

    def close(self):
        if self.worker and self.worker.is_alive():
            self.close_on_done = True
            self.pause()
            return
        try:
            self.chrome.close()
        except (ValueError, OSError) as error:
            messagebox.showerror("Спутниковая съёмка", str(error), parent=self.window)
            return
        if self.zone_map and self.zone_map.window.winfo_exists():
            self.zone_map.close()
        self.window.destroy()


def gui(workspace=DEFAULT_OUTPUT, initial_zone=DEFAULT_ZONE, view=(880, 500, 15)):
    try:
        import PIL.ImageTk
        import websocket
    except ImportError:
        raise SystemExit("Установите зависимости командой python -m pip install -r tools/geo/requirements-satellite-survey.txt") from None
    window = tk.Tk()
    SurveyWindow(window, workspace, initial_zone, view)
    window.mainloop()
