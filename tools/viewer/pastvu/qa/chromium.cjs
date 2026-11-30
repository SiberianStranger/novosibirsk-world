const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawn, execFileSync } = require("node:child_process");
const readline = require("node:readline");
const { once } = require("node:events");
const { chromium } = require("playwright");

const fixture = "tools/viewer/pastvu/qa/fixture.py";
const archive = "local/qa/synthetic-pastvu";
const evidence = "local/screenshots/pastvu-viewer";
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
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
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

    const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    mobile.on("pageerror", error => errors.push(error.message));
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
    assert.deepEqual(errors, []);

    fs.writeFileSync(path.join(evidence, "proof.json"), JSON.stringify({
      chromium: browser.version(), geometry: ["1280x900", "390x844"],
      catalogue: "29 initial cards, 33 after committed append",
      assertions: ["two pages", "text and landmark search", "year overlap", "indoor filter",
        "type and geotag", "real image decode", "plain-text source", "modal and PastVu link",
        "live label update", "preserved node and viewport anchor", "narrow and wide"],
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
