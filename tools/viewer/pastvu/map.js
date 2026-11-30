"use strict";

const MAP_HOME = [55.030106, 82.921235];
const MAP_MAX_LAT = 85.05112878;
const MAP_MAX_ZOOM = 19;
const OSM_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const OSM_CREDIT = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>';

class PastVuMap {
  constructor({ canvas, scope, message, tiles, fit, request, onData, onError, onCard }) {
    Object.assign(this, { canvas, scope, message, tiles, fit, request, onData, onError, onCard });
    this.active = false;
    this.filters = new URLSearchParams();
    this.token = 0;
    this.pending = false;
    this.focus = null;
    this.number = new Intl.NumberFormat("ru-RU");
    fit.addEventListener("click", () => this.fitArchive(this.extent));
    tiles.addEventListener("change", () => this.applyTilePreference());
  }

  initialize() {
    this.map = L.map(this.canvas, {
      minZoom: 3, maxZoom: MAP_MAX_ZOOM, zoomControl: false, zoomAnimation: false, fadeAnimation: false,
      maxBounds: [[-MAP_MAX_LAT, -180], [MAP_MAX_LAT, 180]], maxBoundsViscosity: 1,
    }).setView(MAP_HOME, 13);
    L.control.zoom({ zoomInTitle: "Приблизить", zoomOutTitle: "Отдалить" }).addTo(this.map);
    L.control.scale({ imperial: false }).addTo(this.map);
    this.map.attributionControl.setPrefix(false);
    this.map.attributionControl.addAttribution(OSM_CREDIT);

    const grid = L.gridLayer({ noWrap: true, keepBuffer: 0, maxZoom: MAP_MAX_ZOOM });
    grid.createTile = (coords) => {
      const tile = document.createElement("div");
      tile.className = "map-grid-tile";
      tile.setAttribute("aria-hidden", "true");
      const size = grid.getTileSize();
      const corner = this.map.unproject([coords.x * size.x, coords.y * size.y], coords.z);
      const precision = Math.max(0, Math.ceil((coords.z - 4) / 4));
      tile.textContent = corner.lat.toFixed(precision) + "°, " + corner.lng.toFixed(precision) + "°";
      return tile;
    };
    grid.addTo(this.map);
    this.basemap = L.tileLayer(OSM_URL, {
      noWrap: true, maxNativeZoom: MAP_MAX_ZOOM, maxZoom: MAP_MAX_ZOOM,
      keepBuffer: 0, updateWhenIdle: true, referrerPolicy: "origin",
    });
    this.basemap.on("loading", () => {
      this.tileErrors = 0;
      this.tileSuccesses = 0;
    });
    this.basemap.on("tileload", () => this.tileSuccesses++);
    this.basemap.on("tileerror", () => this.tileErrors++);
    this.basemap.on("load", () => {
      if (!this.tiles.checked) return;
      this.message.textContent = this.tileErrors
        ? (this.tileSuccesses ? "Часть подложки недоступна. Видны метки и координатная сетка."
          : "Подложка недоступна. Видны метки и координатная сетка.")
        : "";
    });
    this.layer = L.layerGroup().addTo(this.map);
    this.map.on("moveend", () => this.queueRefresh());
    this.request("/api/map/outline").then(({ outline }) => {
      if (!outline) return;
      L.geoJSON(outline, { interactive: false, style: {
        color: "#768474", dashArray: "6 5", weight: 2, fillColor: "#a3ac96", fillOpacity: .13,
      } }).addTo(this.map);
    }).catch(() => { /* The coordinate grid remains available. */ });
  }

  show(filters, focus) {
    this.active = true;
    if (!this.map) {
      this.initialize();
      this.fitFirst = !focus;
    }
    this.filters = new URLSearchParams(filters);
    this.map.invalidateSize({ pan: false });
    if (focus) {
      this.focus = focus.cid;
      this.fitFirst = false;
      this.map.setView([focus.lat, focus.lon], 17);
    }
    this.queueRefresh(0);
  }

  hide() {
    this.active = false;
    this.token++;
    this.pending = false;
    clearTimeout(this.timer);
    if (this.map) {
      this.map.closePopup();
      this.map.removeLayer(this.basemap);
    }
  }

  setFilters(filters) {
    this.filters = new URLSearchParams(filters);
    this.focus = null;
    this.map.closePopup();
    this.queueRefresh(0);
  }

  applyTilePreference() {
    if (!this.active) return;
    if (this.tiles.checked) {
      this.message.textContent = "";
      if (!this.map.hasLayer(this.basemap)) this.basemap.addTo(this.map);
    } else {
      this.map.removeLayer(this.basemap);
      this.message.textContent = "Координатная сетка без подложки OpenStreetMap.";
    }
  }

  queueRefresh(delay = 110) {
    if (!this.active) return;
    this.token++;
    this.pending = true;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.refresh(this.token), delay);
  }

  async refresh(ticket) {
    const current = this.map.getBounds();
    const bbox = [Math.max(-180, current.getWest()), Math.max(-MAP_MAX_LAT, current.getSouth()),
      Math.min(180, current.getEast()), Math.min(MAP_MAX_LAT, current.getNorth())];
    const query = new URLSearchParams(this.filters);
    query.set("bbox", bbox.join(","));
    query.set("zoom", this.map.getZoom());
    if (this.focus) query.set("focus", this.focus);
    try {
      const data = await this.request("/api/map?" + query);
      if (!this.active || ticket !== this.token) return;
      this.extent = data.bounds;
      this.fit.disabled = !data.bounds;
      this.onData(data);
      this.updateScope(data);
      this.render(data.markers);
      if (this.fitFirst) {
        this.fitFirst = false;
        this.fitArchive(data.bounds);
      }
      if (!this.map.hasLayer(this.basemap)) this.applyTilePreference();
    } catch {
      if (this.active && ticket === this.token) this.onError();
    } finally {
      if (ticket === this.token) this.pending = false;
    }
  }

  updateScope(data) {
    this.scope.textContent = "В поле зрения " + this.number.format(data.visible) +
      " из " + this.number.format(data.located) + " с координатами. Без координат " +
      this.number.format(data.unlocated) + (data.unlocated ? ", видны в списке карточек." : ".");
  }

  asBounds(bounds) {
    const [west, south, east, north] = bounds;
    return L.latLngBounds([south, west], [north, east]);
  }

  fitArchive(bounds) {
    if (!bounds) return;
    this.map.fitBounds(this.asBounds(bounds), { padding: [42, 42], maxZoom: 15, animate: false });
  }

  render(markers) {
    this.layer.clearLayers();
    for (const item of markers) {
      const label = item.cid ? item.title : "Карточек " + this.number.format(item.count);
      const selected = Boolean(item.cid && item.cid === this.focus);
      const size = item.cid ? (selected ? 28 : 18) : 38;
      const className = "map-marker " + (item.cid ? "map-point" : "map-cluster") +
        (selected ? " map-marker-focus" : "") + (item.type === "drawing" ? " map-drawing" : "");
      const marker = L.marker([item.lat, item.lon], {
        title: label, riseOnHover: true, zIndexOffset: selected ? 1100 : 0,
        icon: L.divIcon({
          className, html: item.cid ? false : this.number.format(item.count),
          iconSize: [size, size], iconAnchor: [size / 2, size / 2],
        }),
      }).addTo(this.layer);
      const icon = marker.getElement();
      icon.setAttribute("aria-label", label);
      if (item.cid) icon.dataset.cid = item.cid;
      marker.on("click", () => {
        if (item.cid) this.onCard(item.cid);
        else this.expand(item, marker.getLatLng());
      });
    }
  }

  expand(item, center) {
    const bounds = this.asBounds(item.bounds);
    const samePosition = bounds.getSouthWest().equals(bounds.getNorthEast(), 0);
    if (this.map.getZoom() < MAP_MAX_ZOOM && !samePosition) {
      const zoom = this.map.getBoundsZoom(bounds, false, L.point(80, 80));
      if (zoom > this.map.getZoom()) this.map.fitBounds(bounds, { padding: [40, 40], animate: false });
      else this.map.setView(center, this.map.getZoom() + 1);
      return;
    }
    const panel = document.createElement("div");
    panel.className = "map-group";
    const popup = L.popup({ maxWidth: 310, minWidth: 175, maxHeight: 280, closeButton: false })
      .setLatLng(center).setContent(panel).openOn(this.map);
    this.listGroup(item.bounds, panel, popup);
  }

  async listGroup(bounds, panel, popup, page = 1) {
    panel.textContent = "Загрузка карточек…";
    const query = new URLSearchParams(this.filters);
    query.set("bbox", bounds.join(","));
    query.set("page", page);
    try {
      const data = await this.request("/api/cards?" + query);
      if (!this.map.hasLayer(popup)) return;
      const title = document.createElement("h3");
      title.textContent = "Карточек " + this.number.format(data.total);
      const list = document.createElement("ul");
      for (const card of data.cards) {
        const item = document.createElement("li");
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = card.title;
        button.addEventListener("click", () => this.onCard(card.cid));
        item.append(button);
        list.append(item);
      }
      panel.replaceChildren(title, list);
      if (data.pages > 1) {
        for (const [text, target] of [["Назад", data.page - 1], ["Далее", data.page + 1]]) {
          const button = document.createElement("button");
          button.type = "button";
          button.textContent = text;
          button.disabled = target < 1 || target > data.pages;
          button.addEventListener("click", () => this.listGroup(bounds, panel, popup, target));
          panel.append(button);
        }
      }
      popup.update();
    } catch {
      panel.textContent = "Карточки временно недоступны.";
    }
  }
}
