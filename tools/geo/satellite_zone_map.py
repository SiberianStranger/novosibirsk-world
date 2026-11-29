"""Draw a survey area over an interactive street map."""

import io
import json
import math
import queue
import sqlite3
import threading
import tkinter as tk
from tkinter import messagebox, simpledialog, ttk
import webbrowser

from PIL import Image, ImageTk

from satellite_basemap import MAX_MAP_ZOOM, MIN_MAP_ZOOM, TileCache, TILE_SIZE, map_lonlat, map_point, visible_tiles
from satellite_survey import BASEMAP, REGIONS, WORLD_PIXELS, Y_CAP, forward, inverse, read_polygons


def size_window(window, width, height, min_width, min_height):
    screen_w, screen_h = window.winfo_screenwidth(), window.winfo_screenheight()
    width, height = min(width, round(screen_w * .88)), min(height, round(screen_h * .85))
    window.geometry(f"{width}x{height}+{(screen_w - width) // 2}+{(screen_h - height) // 2}")
    window.minsize(min(width, min_width), min(height, min_height))


def drawn_polygon(points):
    if not 3 <= len(points) <= 120 or len(set(points)) != len(points):
        raise ValueError("Поставьте от 3 до 120 разных точек.")
    ring = [*points, points[0]]

    def turn(a, b, c):
        return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])

    edges = list(zip(ring, ring[1:]))
    for i, (a, b) in enumerate(edges):
        for j in range(i + 2, len(edges)):
            if i == 0 and j == len(edges) - 1:
                continue
            c, d = edges[j]
            if not (max(a[0], b[0]) < min(c[0], d[0]) or max(c[0], d[0]) < min(a[0], b[0])
                    or max(a[1], b[1]) < min(c[1], d[1]) or max(c[1], d[1]) < min(a[1], b[1])):
                if turn(a, b, c) * turn(a, b, d) <= 0 and turn(c, d, a) * turn(c, d, b) <= 0:
                    raise ValueError("Линии пересекаются. Отмените последнюю точку и обведите участок по порядку.")
    if not any(turn(*ring[i:i + 3]) for i in range(len(ring) - 2)):
        raise ValueError("Точки лежат на одной линии. Обведите участок.")
    return [[[inverse(x, y) for x, y in ring]]]


def rings(polygons):
    return [[map_point(*p[:2]) for p in ring] for polygon in polygons for ring in polygon]


class ZoneMap:
    def __init__(self, parent, reference, save, workspace):
        self.window = tk.Toplevel(parent)
        self.window.title("Выбор зоны на карте")
        size_window(self.window, 870, 650, 570, 420)
        self.window.transient(parent)
        self.window.columnconfigure(0, weight=1)
        self.window.rowconfigure(1, weight=1)
        self.save = save
        self.vertices = []
        self.reference = rings(reference)
        self.city = rings(read_polygons(REGIONS, "city"))
        self.layers = []
        for item in json.loads(BASEMAP.read_bytes())["features"]:
            layer, shape = item["properties"], item["geometry"]
            kind, coords = shape["type"], shape["coordinates"]
            if kind in {"Polygon", "MultiPolygon"}:
                parts = [part[0] for part in coords] if kind == "MultiPolygon" else [coords[0]]
            else:
                parts = coords if kind == "MultiLineString" else [coords]
            self.layers.extend((layer, [map_point(*p[:2]) for p in part]) for part in parts)
        order = {"surfaces": 0, "buildings": 1, "roads": 2}
        self.layers.sort(key=lambda entry: order[entry[0]["layer"]])
        self.cache_path = workspace / ".map-cache" / "osm.sqlite3"
        self.tile_condition = threading.Condition()
        self.tile_queue = []
        self.inflight = None
        self.tile_events = queue.SimpleQueue()
        self.photos = {}
        self.failed = set()
        self.closed = False
        self.load_timer = None

        ttk.Label(self.window, text="Щелчок ставит точку. Перетаскивайте карту мышью. Колесо меняет масштаб.").grid(
            row=0, sticky="w", padx=12, pady=8)
        self.canvas = tk.Canvas(self.window, background="#eef0eb", highlightthickness=0, cursor="crosshair")
        self.canvas.grid(row=1, sticky="nsew", padx=12)
        controls = ttk.Frame(self.window, padding=(12, 6))
        controls.grid(row=2, sticky="ew")
        for text, command in (
            ("−", lambda: self.zoom(-1)), ("+", lambda: self.zoom(1)), ("Весь город", lambda: self.fit(self.city)),
            ("К зоне", lambda: self.fit(self.reference)), ("Отменить точку", self.undo),
        ):
            ttk.Button(controls, text=text, command=command, width=3 if len(text) == 1 else None).pack(side="left", padx=(0, 4))
        self.finish_button = ttk.Button(controls, text="Сохранить зону", command=self.finish, state="disabled")
        self.finish_button.pack(side="right")
        footer = ttk.Frame(self.window, padding=(12, 0, 12, 8))
        footer.grid(row=3, sticky="ew")
        self.status = tk.StringVar(value="Загружается карта")
        ttk.Label(footer, textvariable=self.status).pack(side="left")
        self.retry_button = ttk.Button(footer, text="Повторить", command=self.retry)
        credit = ttk.Label(footer, text="© OpenStreetMap contributors", foreground="#245c79", cursor="hand2")
        credit.pack(side="right")
        credit.bind("<Button-1>", lambda _event: webbrowser.open("https://www.openstreetmap.org/copyright"))
        self.zoom_level, self.cx, self.cy = 15, 0.0, 0.0
        self.drag_origin = self.drag_point = None
        self.fitted = False
        self.canvas.bind("<Configure>", self.resize)
        self.canvas.bind("<ButtonPress-1>", self.begin_pan)
        self.canvas.bind("<B1-Motion>", self.pan)
        self.canvas.bind("<ButtonRelease-1>", self.release)
        self.canvas.bind("<ButtonPress-2>", self.begin_pan)
        self.canvas.bind("<B2-Motion>", self.pan)
        self.canvas.bind("<ButtonRelease-2>", self.end_pan)
        self.canvas.bind("<Button-3>", lambda _event: self.undo())
        self.canvas.bind("<MouseWheel>", lambda event: self.zoom(1 if event.delta > 0 else -1, event.x, event.y))
        self.window.bind("<Control-z>", lambda _event: self.undo())
        self.window.bind("<Escape>", lambda _event: self.close())
        self.window.protocol("WM_DELETE_WINDOW", self.close)
        self.window.bind("<Destroy>", self.destroyed)
        threading.Thread(name="satellite-map-tiles", target=self.load_tiles, daemon=True).start()
        self.window.after(90, self.consume_tiles)

    @property
    def scale(self):
        return 2 ** (self.zoom_level - 20)

    def fit(self, target):
        xs, ys = zip(*(point for ring in target for point in ring))
        left, top, right, bottom = min(xs), min(ys), max(xs), max(ys)
        self.cx, self.cy = (left + right) / 2, (top + bottom) / 2
        scale = min((self.canvas.winfo_width() - 60) / max(1, right - left),
                    (self.canvas.winfo_height() - 60) / max(1, bottom - top))
        if scale > 0:
            self.zoom_level = max(MIN_MAP_ZOOM, min(MAX_MAP_ZOOM, math.floor(20 + math.log2(scale))))
        self.fitted = True
        self.redraw()

    def resize(self, _event):
        self.redraw() if self.fitted else self.fit(self.reference)

    def screen(self, x, y):
        return ((x - self.cx) * self.scale + self.canvas.winfo_width() / 2,
                (y - self.cy) * self.scale + self.canvas.winfo_height() / 2)

    def world(self, x, y):
        return (self.cx + (x - self.canvas.winfo_width() / 2) / self.scale,
                self.cy + (y - self.canvas.winfo_height() / 2) / self.scale)

    def xy(self, part):
        return [coord for point in part for coord in self.screen(*point)]

    def tile_view(self):
        width, height = self.canvas.winfo_width(), self.canvas.winfo_height()
        left, top = self.cx * self.scale - width / 2, self.cy * self.scale - height / 2
        return left, top, visible_tiles(self.zoom_level, left, top, width, height)

    def redraw(self):
        self.paint()
        with self.tile_condition:
            self.tile_queue.clear()
        if self.load_timer is not None:
            self.window.after_cancel(self.load_timer)
        self.load_timer = self.window.after(170, self.request_tiles)

    def request_tiles(self):
        self.load_timer = None
        _, _, visible = self.tile_view()
        current = set(visible)
        self.photos = {key: image for key, image in self.photos.items() if key in current}
        self.failed &= current
        with self.tile_condition:
            self.tile_queue = [key for key in visible if key not in self.photos and key not in self.failed and key != self.inflight]
            self.tile_condition.notify()

    def load_tiles(self):
        cache = None
        try:
            while True:
                with self.tile_condition:
                    self.tile_condition.wait_for(lambda: self.closed or self.tile_queue)
                    if self.closed:
                        return
                    key = self.inflight = self.tile_queue.pop(0)
                image = None
                try:
                    if cache is None:
                        cache = TileCache(self.cache_path)
                    image = cache.load(key)
                except (OSError, ValueError, sqlite3.Error):
                    pass
                with self.tile_condition:
                    self.inflight = None
                    self.tile_events.put((key, image))
        finally:
            if cache is not None:
                cache.close()

    def consume_tiles(self):
        _, _, visible = self.tile_view()
        current = set(visible)
        changed = False
        while not self.tile_events.empty():
            key, body = self.tile_events.get()
            if key not in current:
                continue
            changed = True
            if body is None:
                self.failed.add(key)
            else:
                with Image.open(io.BytesIO(body)) as image:
                    self.photos[key] = ImageTk.PhotoImage(image, master=self.canvas)
        if changed:
            self.paint()
        self.window.after(90, self.consume_tiles)

    def paint(self):
        left, top, visible = self.tile_view()
        self.canvas.delete("all")
        for key in visible:
            if image := self.photos.get(key):
                _, x, y = key
                self.canvas.create_image(round(x * TILE_SIZE - left), round(y * TILE_SIZE - top), image=image, anchor="nw")
        if self.zoom_level >= 15 and not any(key in self.photos for key in visible):
            for item, part in self.layers:
                coords = self.xy(part)
                layer = item["layer"]
                if layer == "roads":
                    self.canvas.create_line(*coords, fill="#a09c8c", width=2 if item["kind"] in {"primary", "secondary"} else 1)
                else:
                    fill = "#b8d6a3" if layer == "surfaces" else "#c9bba7"
                    self.canvas.create_polygon(*coords, fill=fill, outline="")
        if self.zoom_level <= 13:
            for ring in self.city:
                self.canvas.create_line(*self.xy(ring), fill="#5a7483", dash=(4, 4), width=1)
        for ring in self.reference:
            self.canvas.create_line(*self.xy(ring), fill="#397196", dash=(4, 4), width=2)
        if self.zoom_level >= 17:
            for item, part in self.layers:
                if item.get("role"):
                    x, y = self.screen(sum(x for x, _ in part) / len(part), sum(y for _, y in part) / len(part))
                    self.canvas.create_text(x, y, text=item["name"], fill="#543721", font=("Segoe UI", 9, "bold"))
        if len(self.vertices) > 1:
            self.canvas.create_line(*self.xy(self.vertices), fill="#00739e", width=3)
        if len(self.vertices) > 2:
            self.canvas.create_line(*self.xy([self.vertices[-1], self.vertices[0]]), fill="#00739e", width=2, dash=(3, 4))
        for vertex in self.vertices:
            x, y = self.screen(*vertex)
            self.canvas.create_oval(x - 4, y - 4, x + 4, y + 4, fill="#00739e", outline="white")
        failed = any(key in self.failed for key in visible)
        if failed:
            self.retry_button.pack(side="right", padx=(4, 8))
        else:
            self.retry_button.pack_forget()
        status = "Карта недоступна" if failed else (
            "Загружается карта" if any(key not in self.photos for key in visible) else "Правая кнопка отменяет точку")
        lat = map_lonlat(self.cx, self.cy)[1]
        step = math.cos(math.radians(lat)) * 2 * math.pi * 6378137 / (TILE_SIZE * 2 ** self.zoom_level)
        distance = round(step * 100)
        scale = f"{distance} м" if distance < 1000 else f"{distance / 1000:.1f} км"
        self.status.set(f"{status}    Точек: {len(self.vertices)}    100 пикселей ≈ {scale}")
        self.finish_button.configure(state="normal" if len(self.vertices) >= 3 else "disabled")

    def retry(self):
        self.failed.clear()
        self.redraw()

    def undo(self):
        if self.vertices:
            self.vertices.pop()
            self.paint()

    def zoom(self, direction, x=None, y=None):
        x = self.canvas.winfo_width() / 2 if x is None else x
        y = self.canvas.winfo_height() / 2 if y is None else y
        anchor = self.world(x, y)
        self.zoom_level = max(MIN_MAP_ZOOM, min(MAX_MAP_ZOOM, self.zoom_level + direction))
        after = self.world(x, y)
        self.cx += anchor[0] - after[0]
        self.cy += anchor[1] - after[1]
        self.clamp_center()
        self.redraw()

    def clamp_center(self):
        top = map_point(0, Y_CAP)[1]
        self.cx = min(WORLD_PIXELS, max(0, self.cx))
        self.cy = min(WORLD_PIXELS - top, max(top, self.cy))

    def begin_pan(self, event):
        self.drag_origin = self.drag_point = event.x, event.y

    def pan(self, event):
        if self.drag_point is None:
            return
        if self.drag_point == self.drag_origin and math.hypot(
                event.x - self.drag_origin[0], event.y - self.drag_origin[1]) < 4:
            return
        self.cx -= (event.x - self.drag_point[0]) / self.scale
        self.cy -= (event.y - self.drag_point[1]) / self.scale
        self.clamp_center()
        self.drag_point = event.x, event.y
        self.redraw()

    def end_pan(self, _event):
        self.drag_origin = self.drag_point = None

    def release(self, event):
        if self.drag_origin is not None and self.drag_point == self.drag_origin and len(self.vertices) < 120:
            x, y = self.world(event.x, event.y)
            lon, lat = map_lonlat(x, y)
            if -180 <= lon <= 180 and -Y_CAP <= lat <= Y_CAP:
                self.vertices.append((x, y))
                self.paint()
        self.end_pan(event)

    def finish(self):
        try:
            polygon = drawn_polygon([forward(*map_lonlat(x, y)) for x, y in self.vertices])
            if name := simpledialog.askstring("Сохранить зону", "Название зоны", parent=self.window):
                self.save(name.strip(), polygon)
                self.close()
        except (OSError, ValueError) as error:
            messagebox.showerror("Сохранение зоны", str(error), parent=self.window)

    def close(self):
        self.window.destroy()

    def destroyed(self, event):
        if event.widget != self.window:
            return
        with self.tile_condition:
            self.closed = True
            self.tile_condition.notify()
