"""Draw a survey area on the local OpenStreetMap basemap."""

import json
import math
import tkinter as tk
from tkinter import messagebox, simpledialog, ttk

from satellite_survey import BASEMAP, forward, inverse


def drawn_polygon(points):
    if not 3 <= len(points) <= 120 or len(set(points)) != len(points):
        raise ValueError("Draw 3–120 distinct corners.")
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
                    raise ValueError("The polygon edges cross or touch. Undo a corner and draw around the area.")
    if not any(turn(*ring[i:i + 3]) for i in range(len(ring) - 2)):
        raise ValueError("Draw a polygon with a nonzero area.")
    return [[[inverse(x, y) for x, y in ring]]]


class ZoneMap:
    def __init__(self, parent, reference, save):
        self.window = tk.Toplevel(parent)
        self.window.title("Draw a satellite survey zone")
        self.window.geometry("830x680")
        self.window.minsize(650, 480)
        self.window.columnconfigure(0, weight=1)
        self.window.rowconfigure(1, weight=1)
        self.save = save
        self.vertices = []
        self.reference = [[forward(*point[:2]) for point in ring] for polygon in reference for ring in polygon]
        self.layers = []
        raw = json.loads(BASEMAP.read_bytes())
        for item in raw["features"]:
            layer = item["properties"]
            shape = item["geometry"]
            key, coords = shape["type"], shape["coordinates"]
            if key in {"Polygon", "MultiPolygon"}:
                parts = [part[0] for part in coords] if key == "MultiPolygon" else [coords[0]]
            else:
                parts = coords if key == "MultiLineString" else [coords]
            self.layers.extend((layer, [forward(*p[:2]) for p in part]) for part in parts)
        ttk.Label(self.window, text="Click to add corners · right-click to undo · wheel to zoom · middle-drag to pan").grid(row=0, sticky="w", padx=12, pady=8)
        self.canvas = tk.Canvas(self.window, background="#edf0e9", highlightthickness=0)
        self.canvas.grid(row=1, sticky="nsew", padx=12)
        controls = ttk.Frame(self.window, padding=(12, 8))
        controls.grid(row=2, sticky="ew")
        ttk.Button(controls, text="Undo corner", command=self.undo).pack(side="left")
        ttk.Button(controls, text="Clear outline", command=self.clear).pack(side="left", padx=8)
        ttk.Button(controls, text="Fit study area", command=self.fit).pack(side="left")
        ttk.Button(controls, text="Save polygon as zone…", command=self.finish).pack(side="right")
        ttk.Label(self.window, text="© OpenStreetMap contributors · local central Novosibirsk street and building data").grid(row=3, sticky="w", padx=12, pady=(0, 8))
        self.scale = 1
        self.cx, self.cy = 0.0, 0.0
        self.drag_point = None
        self.fitted = False
        self.canvas.bind("<Configure>", self.resize)
        self.canvas.bind("<Button-1>", self.add)
        self.canvas.bind("<Button-3>", lambda _event: self.undo())
        self.canvas.bind("<MouseWheel>", self.zoom)
        self.canvas.bind("<Button-2>", self.begin_pan)
        self.canvas.bind("<B2-Motion>", self.pan)

    def extents(self):
        xs, ys = zip(*(point for _, part in self.layers for point in part))
        return min(xs), min(ys), max(xs), max(ys)

    def fit(self):
        left, top, right, bottom = self.extents()
        self.cx, self.cy = (left + right) / 2, (top + bottom) / 2
        self.scale = min((self.canvas.winfo_width() - 35) / (right - left), (self.canvas.winfo_height() - 35) / (bottom - top))
        self.scale = max(self.scale, 0.005)
        self.fitted = True
        self.paint()

    def resize(self, _event):
        self.paint() if self.fitted else self.fit()

    def screen(self, x, y):
        return ((x - self.cx) * self.scale + self.canvas.winfo_width() / 2,
                (y - self.cy) * self.scale + self.canvas.winfo_height() / 2)

    def world(self, x, y):
        return (self.cx + (x - self.canvas.winfo_width() / 2) / self.scale,
                self.cy + (y - self.canvas.winfo_height() / 2) / self.scale)

    def xy(self, part):
        return [coord for point in part for coord in self.screen(*point)]

    def paint(self):
        self.canvas.delete("all")
        labels = []
        order = {"surfaces": 0, "buildings": 1, "roads": 2}
        for item, points in sorted(self.layers, key=lambda entry: order[entry[0]["layer"]]):
            coords = self.xy(points)
            role, layer = item.get("role"), item["layer"]
            if layer == "roads":
                prominent = item["kind"] in {"primary", "secondary", "tertiary"}
                self.canvas.create_line(*coords, fill="#c69a53" if prominent else "#a8aca7", width=3 if prominent else 1)
                if item.get("name") in {"Красный проспект", "улица Ленина"} and len(points) >= 2:
                    labels.append((item["name"], points[len(points) // 2]))
            else:
                fill = "#b7d5a2" if layer == "surfaces" else "#c4b9a8"
                if role:
                    fill = "#ba694f" if role == "bank" else "#aa782e"
                    labels.append((item["name"], (sum(x for x, _ in points) / len(points), sum(y for _, y in points) / len(points))))
                self.canvas.create_polygon(*coords, fill=fill, outline="#857663" if role else "")
        for ring in self.reference:
            self.canvas.create_line(*self.xy(ring), width=2, fill="#3a6a8e", dash=(4, 3))
        for label, point in dict(labels).items():
            x, y = self.screen(*point)
            self.canvas.create_text(x, y - 7, text=label, fill="#272820", font=("Segoe UI", 9, "bold"))
        if len(self.vertices) > 1:
            self.canvas.create_line(*self.xy(self.vertices), fill="#006a9f", width=3)
        if len(self.vertices) > 2:
            self.canvas.create_line(*self.xy([self.vertices[-1], self.vertices[0]]), fill="#006a9f", width=2, dash=(3, 4))
        for vertex in self.vertices:
            x, y = self.screen(*vertex)
            self.canvas.create_oval(x - 4, y - 4, x + 4, y + 4, fill="#006a9f", outline="white")

    def add(self, event):
        if len(self.vertices) < 120:
            self.vertices.append(self.world(event.x, event.y))
            self.paint()

    def undo(self):
        if self.vertices:
            self.vertices.pop()
            self.paint()

    def clear(self):
        self.vertices.clear()
        self.paint()

    def zoom(self, event):
        anchor = self.world(event.x, event.y)
        self.scale = max(.005, min(4, self.scale * math.pow(1.22, event.delta / 120)))
        after = self.world(event.x, event.y)
        self.cx += anchor[0] - after[0]
        self.cy += anchor[1] - after[1]
        self.paint()

    def begin_pan(self, event):
        self.drag_point = event.x, event.y

    def pan(self, event):
        if self.drag_point:
            self.cx -= (event.x - self.drag_point[0]) / self.scale
            self.cy -= (event.y - self.drag_point[1]) / self.scale
            self.drag_point = event.x, event.y
            self.paint()

    def finish(self):
        try:
            polygon = drawn_polygon(self.vertices)
            if name := simpledialog.askstring("Save zone", "Zone name", parent=self.window):
                self.save(name.strip(), polygon)
                self.window.destroy()
        except (OSError, ValueError) as error:
            messagebox.showerror("Save zone", str(error), parent=self.window)
