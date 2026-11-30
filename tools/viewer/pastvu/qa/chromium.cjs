const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawn, execFileSync } = require("node:child_process");
const readline = require("node:readline");
const { once } = require("node:events");
const { chromium } = require("playwright");

const fixture = "tools/viewer/pastvu/qa/fixture.py";
const archive = "local/qa/synthetic-pastvu";
const evidence = "local/screenshots/pastvu-map";
fs.mkdirSync(evidence, { recursive: true });
execFileSync("python3", [fixture, archive, "create"], { stdio: "inherit" });
const server = spawn("python3", ["-B", "tools/viewer/pastvu/server.py", "--archive", archive, "--port", "0"], {
  stdio: ["ignore", "pipe", "inherit"],
});
const out = readline.createInterface({ input: server.stdout });

async function shot(page, name) {
  await page.screenshot({ path: path.join(evidence, name + ".png"), animations: "disabled" });
}

async function inspect() {
  const [line] = await once(out, "line");
  const url = line.match(/http:\/\/127\.0\.0\.1:\d+\//)?.[0];
  assert.ok(url, line);
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.addInitScript(() => {
    window.cspErrors = [];
    document.addEventListener("securitypolicyviolation", event => {
      window.cspErrors.push({ directive: event.violatedDirective, blocked: event.blockedURI });
    });
  });
  const tiles = [];
  let tilesAvailable = true;
  await page.route("https://tile.openstreetmap.org/**", async route => {
    tiles.push(await route.request().allHeaders());
    if (tilesAvailable) await route.fulfill({ path: path.join(archive, "tile.png"), contentType: "image/png" });
    else await route.abort("failed");
  });
  try {
    await page.goto(url);
    const cards = page.locator("#cards .card");
    await cards.nth(23).waitFor();
    assert.equal(await cards.count(), 24);
    assert.ok(await page.locator("#filters").evaluate(node => node.open));
    await cards.first().locator("img").evaluate(image => image.decode());
    await shot(page, "desktop-catalog");
    await page.getByRole("button", { name: "Следующая" }).click();
    await page.getByText("Подъём к остановке", { exact: true }).waitFor();
    assert.equal(await cards.count(), 5);
    assert.equal(await page.locator("#page-number").inputValue(), "2");
    const suspect = page.getByText("Испытание заголовка", { exact: false });
    assert.equal(await suspect.count(), 1);
    await suspect.click();
    await page.getByText("Данные PastVu").waitFor();
    assert.equal(await page.locator("#qa-injected").count(), 0);
    assert.match(await page.locator("#detail-title").innerText(), /<img id=qa-injected/);
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Предыдущая" }).click();
    await page.getByText("Речной театр", { exact: true }).waitFor();

    const search = page.getByRole("searchbox");
    await search.fill("Речной театр");
    await page.getByRole("button", { name: "Найти" }).click();
    await page.getByText("Найдено 1", { exact: true }).waitFor();
    assert.equal(await cards.count(), 1);
    await page.getByText("Речной театр", { exact: true }).click();
    await page.locator("#full-image").waitFor();
    assert.equal(await page.locator("#original").getAttribute("href"), "https://pastvu.com/p/700001");
    assert.match(await page.locator("#coordinates-note").innerText(), /Точка съёмки может отличаться/);
    assert.match(await page.locator("#annotations").innerText(), /Синтетическая разметка/);
    await page.locator("#detail-image").evaluate(image => image.decode());
    await shot(page, "desktop-detail");
    await page.getByRole("button", { name: "Закрыть" }).click();
    await page.getByRole("button", { name: "Сбросить поиск" }).click();
    await cards.nth(23).waitFor();
    await page.locator("select[name=landmark]").selectOption("circus");
    await page.getByText("Цирк на площади", { exact: true }).waitFor();
    assert.equal(await cards.count(), 1);
    await page.getByRole("button", { name: "Сбросить поиск" }).click();
    await cards.nth(23).waitFor();
    await page.locator("select[name=scene]").selectOption("indoor");
    await page.getByText("Найдено 2", { exact: true }).waitFor();
    assert.equal(await cards.count(), 2);
    await page.locator("input[name=from]").fill("1901");
    await page.locator("input[name=from]").press("Tab");
    await page.locator("input[name=to]").fill("1902");
    await page.locator("input[name=to]").press("Tab");
    await page.getByText("Найдено 1", { exact: true }).waitFor();
    assert.equal(await cards.first().getAttribute("data-cid"), "700001");
    await page.getByRole("button", { name: "Сбросить поиск" }).click();
    await cards.nth(23).waitFor();
    await page.locator("select[name=type]").selectOption("drawing");
    await page.getByText("Схема квартала", { exact: true }).waitFor();
    await page.locator("select[name=geo]").selectOption("no");
    await page.getByText("Найдено 1", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Сбросить поиск" }).click();
    await cards.nth(23).waitFor();

    await page.evaluate(() => window.scrollTo(0, 640));
    const anchor = await page.evaluate(() => {
      const node = Array.from(document.querySelectorAll("[data-cid]")).find(card => {
        const rect = card.getBoundingClientRect();
        return rect.bottom > 0 && rect.top < innerHeight;
      });
      node._sameNode = "proof";
      return [node.dataset.cid, node.getBoundingClientRect().top, scrollY];
    });
    execFileSync("python3", [fixture, archive, "update"], { stdio: "inherit" });
    await page.getByText("Найдено 33", { exact: true }).waitFor({ timeout: 16000 });
    const refreshed = await page.locator('[data-cid="' + anchor[0] + '"]').evaluate(node =>
      [node.getBoundingClientRect().top, node._sameNode, scrollY]);
    assert.equal(refreshed[1], "proof");
    assert.ok(Math.abs(refreshed[0] - anchor[1]) <= 2, JSON.stringify({ anchor, refreshed }));
    assert.ok(refreshed[2] > anchor[2], "new row should move scroll to keep the visible card at its top");
    await page.locator('[data-cid="700002"] .card-detail').filter({ hasText: "Интерьер" }).waitFor();
    assert.deepEqual(errors, []);

    const mapResponses = [];
    page.on("response", response => {
      if (new URL(response.url()).pathname === "/api/map" && response.ok()) {
        mapResponses.push(new URL(response.url()).searchParams);
      }
    });
    assert.equal(tiles.length, 0, "card gallery must not load basemap tiles");
    await page.getByRole("button", { name: "Карта", exact: true }).click();
    const scope = page.locator("#map-scope");
    await scope.filter({ hasText: /32 из 32/ }).waitFor();
    assert.match(await scope.innerText(), /Без координат 1/);
    const map = page.locator("#map-canvas");
    await map.locator("img.leaflet-tile-loaded").first().waitFor();
    await map.getByRole("link", { name: "OpenStreetMap" }).waitFor();
    assert.ok(tiles.length > 0 && tiles.every(headers => headers.referer === url));
    await shot(page, "desktop-map");
    await search.fill("Совпадающие координаты");
    await page.getByRole("button", { name: "Найти" }).click();
    await scope.filter({ hasText: /4 из 4/ }).waitFor();
    const cluster = map.getByRole("button", { name: "Карточек 4", exact: true });
    await cluster.click();
    const group = map.locator(".map-group");
    await group.getByRole("button", { name: "Речной театр", exact: true }).waitFor();
    await group.getByRole("button", { name: "Речной театр", exact: true }).click();
    await page.getByRole("heading", { name: "Речной театр", exact: true }).waitFor();
    await page.getByRole("button", { name: "Закрыть" }).click();
    await page.getByRole("button", { name: "Сбросить поиск" }).click();
    await scope.filter({ hasText: /32 из 32/ }).waitFor();
    await page.getByRole("button", { name: "Показать все метки" }).click();

    const beforePan = mapResponses.at(-1).get("bbox");
    const viewport = await map.boundingBox();
    const panResult = page.waitForResponse(response => {
      const url = new URL(response.url());
      return url.pathname === "/api/map" && url.searchParams.get("bbox") !== beforePan;
    });
    await page.mouse.move(viewport.x + viewport.width * .84, viewport.y + 100);
    await page.mouse.down();
    await page.mouse.move(viewport.x + viewport.width * .84 - 155, viewport.y + 165, { steps: 7 });
    await page.mouse.up();
    assert.ok((await panResult).ok());
    const beforeZoom = Number(mapResponses.at(-1).get("zoom"));
    const zoomResult = page.waitForResponse(response => {
      const url = new URL(response.url());
      return url.pathname === "/api/map" && Number(url.searchParams.get("zoom")) > beforeZoom;
    });
    await map.getByRole("button", { name: "Приблизить" }).click();
    assert.ok((await zoomResult).ok());
    await page.getByRole("button", { name: "Показать все метки" }).click();
    await scope.filter({ hasText: /32 из 32/ }).waitFor();

    await page.locator("input[name=from]").fill("1901");
    await page.locator("input[name=from]").press("Tab");
    await page.locator("input[name=to]").fill("1902");
    await page.locator("input[name=to]").press("Tab");
    await page.locator("select[name=landmark]").selectOption("theatre");
    await scope.filter({ hasText: /1 из 1/ }).waitFor();
    const theatreMarker = map.locator('[data-cid="700001"]');
    await theatreMarker.click();
    await page.getByRole("heading", { name: "Речной театр", exact: true }).waitFor();
    assert.match(await page.locator("#coordinates-note").innerText(), /Точка съёмки может отличаться/);
    await page.getByRole("button", { name: "Закрыть" }).click();
    await page.getByRole("button", { name: "Карточки", exact: true }).click();
    await page.locator("#cards").getByText("Речной театр", { exact: true }).click();
    await page.getByRole("button", { name: "Показать на карте", exact: true }).click();
    await map.locator('[data-cid="700001"].map-marker-focus').waitFor();
    assert.equal(await page.locator("input[name=from]").inputValue(), "1901");
    assert.equal(await page.locator("select[name=landmark]").inputValue(), "theatre");

    await page.getByRole("button", { name: "Сбросить поиск" }).click();
    await scope.filter({ hasText: /Без координат 1/ }).waitFor();
    await page.getByRole("button", { name: "Показать все метки" }).click();
    await scope.filter({ hasText: /32 из 32/ }).waitFor();
    tilesAvailable = false;
    const basemap = page.getByRole("checkbox", { name: "Подложка OpenStreetMap" });
    await basemap.uncheck();
    await basemap.check();
    await page.getByText("Подложка недоступна. Видны метки и координатная сетка.", { exact: true }).waitFor();
    await map.locator(".map-grid-tile").first().waitFor();
    await map.locator(".leaflet-overlay-pane path").first().waitFor();
    await map.locator(".map-cluster").first().waitFor();
    await shot(page, "offline-map");
    assert.deepEqual(await page.evaluate(() => window.cspErrors), []);

    const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    mobile.on("pageerror", error => errors.push(error.message));
    await mobile.route("https://tile.openstreetmap.org/**", route =>
      route.fulfill({ path: path.join(archive, "tile.png"), contentType: "image/png" }));
    await mobile.goto(url);
    await mobile.getByText("Найдено 33", { exact: true }).waitFor();
    assert.ok(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.equal(await mobile.locator("#filters").evaluate(node => node.open), false);
    await mobile.locator("summary").click();
    await mobile.getByText("Годы съёмки", { exact: true }).waitFor();
    assert.ok(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await mobile.locator("summary").click();
    const preview = mobile.locator("#cards .card").first();
    await preview.locator("img").evaluate(image => image.decode());
    await shot(mobile, "mobile-catalog");
    await preview.getByRole("button").click();
    await mobile.locator("#full-image").waitFor();
    await mobile.locator("#detail-image").evaluate(image => image.decode());
    assert.ok(await mobile.locator("#detail").evaluate(node => node.scrollWidth <= node.clientWidth));
    await shot(mobile, "mobile-detail");
    await mobile.getByRole("button", { name: "Закрыть" }).click();
    await mobile.locator('[data-cid="700001"] button').click();
    const provenance = mobile.getByText("Синтетическая разметка", { exact: true });
    await provenance.scrollIntoViewIfNeeded();
    assert.ok(await mobile.locator(".detail-head").evaluate(header =>
      header.getBoundingClientRect().top <= document.querySelector("#detail").getBoundingClientRect().top + 2));
    await shot(mobile, "mobile-annotations");
    await mobile.getByRole("button", { name: "Закрыть" }).click();
    await mobile.getByRole("button", { name: "Карта", exact: true }).click();
    await mobile.locator("#map-scope").filter({ hasText: /32 из 32/ }).waitFor();
    await mobile.locator("#map-canvas .map-marker").first().waitFor();
    await mobile.locator("#map-canvas img.leaflet-tile-loaded").first().waitFor();
    const credit = await mobile.locator("#map-canvas").getByRole("link", { name: "OpenStreetMap" }).boundingBox();
    assert.ok(credit.y + credit.height <= 844, "map credit should be visible in the mobile viewport");
    assert.ok(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await shot(mobile, "mobile-map");
    assert.deepEqual(errors, []);

    fs.writeFileSync(path.join(evidence, "proof.json"), JSON.stringify({
      chromium: browser.version(), geometry: ["1280x900", "390x844"],
      catalogue: "29 initial cards, 33 after committed append",
      assertions: ["two pages", "text and landmark search", "year overlap", "indoor filter",
        "type and geotag", "real image decode", "plain-text source", "modal and PastVu link",
        "live label update", "preserved node and viewport anchor", "narrow and wide",
        "legitimate tile requests with origin referrer", "mapped and unmapped counts",
        "coincident marker group", "panning and zooming", "shared map and card filters",
        "bidirectional card and pin links", "offline grid and local outline"],
      scrollAnchor: { before: anchor, after: refreshed },
    }, null, 2) + "\n");
  } catch (error) {
    await shot(page, "failure");
    throw error;
  } finally {
    await browser.close();
  }
}

inspect().catch(error => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => server.kill());
