"use strict";

const byId = (id) => document.getElementById(id);
const number = new Intl.NumberFormat("ru-RU");
const form = byId("search");
const grid = byId("cards");
const template = byId("card-template");
const dialog = byId("detail");
const cardNodes = new Map();
byId("filters").open = !window.matchMedia("(max-width: 720px)").matches;
const classes = {
  street_exterior: "Улица и фасады", interior: "Интерьер", aerial: "Вид сверху",
  portrait: "Портрет", map_or_drawing: "Карта или рисунок", other: "Другая сцена",
  unknown: "Сцена не определена",
};
const confidence = { high: "Высокая", medium: "Средняя", low: "Низкая" };
const kind = { photo: "Фотография", drawing: "Рисунок", unknown: "Тип не указан" };
const scenes = { indoor: "В помещении", outdoor: "Снаружи", unknown: "Не определено" };
const compass = {
  n: "Север", ne: "Северо-восток", e: "Восток", se: "Юго-восток", s: "Юг",
  sw: "Юго-запад", w: "Запад", nw: "Северо-запад", aero: "Аэросъёмка",
};
const use = {
  geometry: "Геометрия", appearance: "Внешний вид", history: "Исторический контекст",
  none: "Ограниченная пригодность",
};

let filters = new URLSearchParams();
let page = 1;
let pages = 1;
let revision = null;
let detailRevision = null;
let activeRequest = 0;
let wantedPage = 1;
let listNeedsRetry = false;
let loadingPage = false;
let detailRequest = 0;
let activeCid = null;
let polling = false;

function setText(element, text) {
  if (element.textContent !== text) element.textContent = text;
}

async function getJson(path) {
  const response = await fetch(path, { cache: "no-store" });
  if (!response.ok) throw new Error("HTTP " + response.status);
  return response.json();
}

function yearLabel(card) {
  if (card.year === null) return "Год неизвестен";
  return card.year === card.year_end ? String(card.year) : card.year + "–" + card.year_end;
}

function imageFallback(image, note) {
  image.addEventListener("error", () => {
    image.hidden = true;
    note.hidden = false;
  });
  image.addEventListener("load", () => {
    image.hidden = false;
    note.hidden = true;
  });
}

function cardNode(card) {
  let node = cardNodes.get(card.cid);
  if (!node) {
    node = template.content.firstElementChild.cloneNode(true);
    node.dataset.cid = card.cid;
    node.querySelector("button").addEventListener("click", () => openDetail(card.cid));
    imageFallback(node.querySelector("img"), node.querySelector(".image-missing"));
    cardNodes.set(card.cid, node);
  }
  const image = node.querySelector("img");
  if (image.getAttribute("src") !== card.image) image.src = card.image;
  setText(node.querySelector(".stamp"), yearLabel(card));
  setText(node.querySelector(".card-id"), "№ " + card.cid);
  setText(node.querySelector(".title"), card.title);
  const context = [];
  if (card.type === "drawing") context.push(kind.drawing);
  if (card.view_class && classes[card.view_class]) context.push(classes[card.view_class]);
  if (!card.annotated) context.push("Без разметки");
  if (card.address) context.push(card.address);
  setText(node.querySelector(".card-detail"), context.join(", "));
  return node;
}

function render(data, keepScroll) {
  const incoming = new Set(data.cards.map((card) => card.cid));
  let anchor;
  let top;
  if (keepScroll && window.scrollY > 0) {
    for (const node of grid.children) {
      const rect = node.getBoundingClientRect();
      if (rect.bottom > 0 && rect.top < window.innerHeight && incoming.has(Number(node.dataset.cid))) {
        anchor = node;
        top = rect.top;
        break;
      }
    }
  }
  for (const [cid, node] of cardNodes) {
    if (!incoming.has(cid)) {
      node.remove();
      cardNodes.delete(cid);
    }
  }
  data.cards.forEach((card, index) => {
    const node = cardNode(card);
    if (grid.children[index] !== node) grid.insertBefore(node, grid.children[index] || null);
  });
  setText(byId("saved"), number.format(data.saved));
  setText(byId("annotated"), number.format(data.annotated));
  setText(byId("results"), "Найдено " + number.format(data.total));
  byId("empty").hidden = data.total !== 0;
  pages = data.pages;
  page = data.page;
  revision = data.revision;
  byId("pages").hidden = pages <= 1;
  byId("previous").disabled = page <= 1;
  byId("next").disabled = page >= pages;
  const pageInput = byId("page-number");
  pageInput.max = pages;
  if (!keepScroll || document.activeElement !== pageInput) pageInput.value = page;
  setText(byId("page-total"), "из " + number.format(pages));
  if (anchor) window.scrollBy(0, anchor.getBoundingClientRect().top - top);
}

function connection(ok) {
  byId("connection").hidden = ok;
  if (!ok) {
    setText(byId("connection"), "Архив временно недоступен. Подключение будет проверено снова.");
  }
}

async function loadPage(wanted, keepScroll = false) {
  const ticket = ++activeRequest;
  wantedPage = wanted;
  loadingPage = true;
  const params = new URLSearchParams(filters);
  params.set("page", wanted);
  try {
    const data = await getJson("/api/cards?" + params);
    if (ticket !== activeRequest) return;
    render(data, keepScroll);
    listNeedsRetry = false;
    connection(true);
    if (!keepScroll) window.scrollTo(0, 0);
  } catch {
    if (ticket !== activeRequest) return;
    listNeedsRetry = true;
    if (revision === null) setText(byId("results"), "Карточки пока недоступны");
    connection(false);
  } finally {
    if (ticket === activeRequest) loadingPage = false;
  }
}

function search() {
  const first = form.elements.from;
  const last = form.elements.to;
  last.setCustomValidity(first.value && last.value && Number(first.value) > Number(last.value)
    ? "Конечный год должен совпадать с начальным или идти после него." : "");
  if (!form.reportValidity()) return;
  const entries = [...new FormData(form)].filter(([key, value]) => value.trim() && (key !== "sort" || value !== "near"));
  const count = entries.filter(([key]) => !["q", "landmark", "sort"].includes(key)).length;
  filters = new URLSearchParams(entries);
  byId("active-filters").hidden = count === 0;
  setText(byId("active-filters"), String(count));
  byId("reset").hidden = entries.length === 0;
  loadPage(1);
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  search();
});
form.addEventListener("change", (event) => {
  if (event.target.type !== "search") search();
});
form.addEventListener("input", (event) => {
  if (event.target.name === "from" || event.target.name === "to") form.elements.to.setCustomValidity("");
});
form.addEventListener("reset", () => setTimeout(search, 0));
byId("previous").addEventListener("click", () => loadPage(page - 1));
byId("next").addEventListener("click", () => loadPage(page + 1));
const pageInput = byId("page-number");
pageInput.addEventListener("change", () => {
  const wanted = Math.trunc(pageInput.valueAsNumber);
  if (Number.isFinite(wanted)) loadPage(Math.max(1, Math.min(wanted, pages)));
});
pageInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") pageInput.blur();
});

function details(target, fields) {
  const rows = [];
  for (const [name, value] of fields) {
    if (value == null || value === "") continue;
    const row = document.createElement("div");
    const term = document.createElement("dt");
    const text = document.createElement("dd");
    term.textContent = name;
    text.textContent = value;
    row.append(term, text);
    rows.push(row);
  }
  target.replaceChildren(...rows);
}

function referenceLabel(value, note) {
  const [code, ...rest] = (value || "").split(":");
  const explanation = rest.join(":").trim();
  const label = use[code] || code;
  return explanation && explanation !== note ? [label, explanation].filter(Boolean).join(". ") : label;
}

const full = byId("detail-image");
imageFallback(full, byId("detail-image-error"));

function renderDetail(card) {
  setText(byId("detail-title"), card.title);
  if (full.getAttribute("src") !== card.image) full.src = card.image;
  full.alt = card.title;
  byId("full-image").href = card.image;
  byId("original").href = card.original;
  const hasCoordinates = Number.isFinite(card.lat) && Number.isFinite(card.lon);
  details(byId("metadata"), [
    ["Годы", yearLabel(card)],
    ["Тип источника", kind[card.type]],
    ["Адрес", card.address],
    ["Местность", card.regions.length ? card.regions.join(", ") : null],
    ["Отметка на карте", hasCoordinates ? card.lat + ", " + card.lon : "Координат нет"],
    ["До памятника Ленину", Number.isFinite(card.distance_m) ? number.format(Math.round(card.distance_m)) + " м" : null],
    ["Направление PastVu", compass[card.direction] || card.direction || "Не указано"],
    ["Автор", card.author],
    ["Источник", card.source],
    ["Добавил на PastVu", card.contributor],
    ["Лицензия", card.license || "В карточке не указана"],
  ]);
  byId("coordinates-note").hidden = !hasCoordinates;
  byId("description").hidden = !card.description;
  setText(byId("description"), card.description);
  const label = card.annotation;
  byId("annotation-empty").hidden = Boolean(label);
  const note = label?.reference_suitability || label?.notes_ru || "";
  details(byId("annotations"), label ? [
    ["Сцена", classes[label.view_class] || label.view_class],
    ["Место съёмки", scenes[card.scene]],
    ["Уверенность", confidence[label.confidence] || "Не указана"],
    ["Что в кадре", label.subjects_ru],
    ["Ракурс и точка съёмки", label.camera_position_note],
    ["Условный азимут", Number.isFinite(label.heading_deg) ? label.heading_deg + "°, по сектору PastVu" : null],
    ["Основание направления", label.heading_basis],
    ["Для исследования", referenceLabel(label.reference_use, note)],
    ["Примечание", note],
    ["О данных PastVu", label.meta_notes_ru],
    ["Происхождение разметки", label.provenance],
  ] : []);
  byId("detail-error").hidden = true;
  byId("detail-content").hidden = false;
}

async function loadDetail(cid, version) {
  const ticket = ++detailRequest;
  try {
    const card = await getJson("/api/cards/" + cid);
    if (!dialog.open || ticket !== detailRequest) return;
    renderDetail(card);
    detailRevision = version;
  } catch {
    if (!dialog.open || ticket !== detailRequest) return;
    byId("detail-error").hidden = false;
    setText(byId("detail-error"), "Карточка временно недоступна.");
  }
}

function openDetail(cid) {
  activeCid = cid;
  detailRevision = null;
  setText(byId("detail-id"), "Карточка № " + cid);
  setText(byId("detail-title"), "Загрузка…");
  byId("detail-error").hidden = true;
  byId("detail-content").hidden = true;
  dialog.showModal();
  dialog.scrollTop = 0;
  loadDetail(cid, revision);
}
dialog.addEventListener("click", (event) => {
  if (event.target === dialog) dialog.close();
});
dialog.addEventListener("close", () => {
  activeCid = null;
  full.removeAttribute("src");
});

async function poll() {
  if (polling || document.hidden) return;
  polling = true;
  try {
    const status = await getJson("/api/status");
    if (!loadingPage) {
      if (listNeedsRetry) await loadPage(wantedPage, wantedPage === page);
      else if (status.revision !== revision) await loadPage(page, true);
      else connection(true);
    }
    if (dialog.open && activeCid !== null && detailRevision !== revision) {
      await loadDetail(activeCid, revision);
    }
  } catch {
    connection(false);
  } finally {
    polling = false;
  }
}

window.setInterval(poll, 8000);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) poll();
});
loadPage(1);
