'use strict';

require('../lab/local-admission.cjs')('panorama');
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');

function publicViewer(raw, origin) {
  const url = new URL(raw);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if ((!local && url.protocol !== 'https:') || !['https:', 'http:'].includes(url.protocol) ||
      url.username || url.password || (origin && url.origin !== origin) ||
      /(?:^|\.)(?:yandex\.[a-z.]+|ya\.ru|maps\.google\.[a-z.]+|(?:www\.)?google\.[a-z.]+)$/i.test(url.hostname) ||
      [...url.searchParams.keys()].some(key => /token|api.?key|signature|auth|cookie|session/i.test(key))) {
    throw new Error('A rights-cleared viewer on one origin is required.');
  }
  url.hash = '';
  return url;
}

async function main() {
  const [rootUrl, profile, mode] = process.argv.slice(2);
  const start = mode === 'reference' ? new URL(rootUrl) : publicViewer(rootUrl);
  if (mode === 'reference' && (start.protocol !== 'https:' || start.hostname !== 'yandex.ru' ||
      start.username || start.password || !start.pathname.startsWith('/maps/'))) {
    throw new Error('Invalid Yandex Maps reference.');
  }
  const project = path.resolve(__dirname, '../..');
  const pinned = path.join(project, 'local', 'qa', 'playwright', 'node_modules', 'playwright');
  const modulePath = process.env.PLAYWRIGHT_MODULE || (fs.existsSync(pinned) ? pinned : 'playwright');
  let chromium;
  try {
    ({ chromium } = require(modulePath));
  } catch {
    throw new Error('Playwright is missing. Install it or set PLAYWRIGHT_MODULE.');
  }
  const context = await chromium.launchPersistentContext(profile, {
    executablePath: process.env.PANORAMA_CHROME || undefined,
    channel: process.env.PANORAMA_CHROME ? undefined : 'chrome',
    headless: !['setup', 'reference'].includes(mode),
    viewport: { width: 1100, height: 720 },
    deviceScaleFactor: 1,
    args: ['--disable-gpu'],
    acceptDownloads: false,
  });
  try {
    const page = context.pages()[0] ?? await context.newPage();
    if (mode === 'setup' || mode === 'reference') {
      await page.goto(start.href, { waitUntil: 'domcontentloaded', timeout: 20_000 });
      await new Promise(resolve => context.once('close', resolve));
      return;
    }
    const commands = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
    for await (const command of commands) {
      try {
        const request = JSON.parse(command);
        const target = publicViewer(request.url, start.origin);
        const response = await page.goto(target.href, { waitUntil: 'domcontentloaded', timeout: 14_000 });
        if (response?.status() === 429) {
          process.stdout.write(JSON.stringify({ error: 'Источник ограничил запросы (HTTP 429). Обход остановлен.' }) + '\n');
          break;
        }
        if (!response || response.status() >= 400) throw new Error('Viewer HTTP response ' + (response?.status() ?? '?'));
        const actual = publicViewer(page.url(), start.origin);
        const view = page.locator('[data-panorama-view][data-panorama-ready="true"]');
        await view.waitFor({ state: 'visible', timeout: 5_000 });
        const state = await view.evaluate(node => {
          const links = selector => [...document.querySelectorAll(selector)].filter(link =>
            link.getClientRects().length && getComputedStyle(link).visibility === 'visible'
          ).map(link => link.href);
          const { x, y, width, height } = node.getBoundingClientRect();
          return {
            ...node.dataset,
            bounds: [x, y, width, height],
            frames: links('a[data-panorama-frame][href]'),
            neighbors: links('a[data-panorama-neighbor][href]'),
          };
        });
        if (request.capture) {
          await view.evaluate(async node => {
            const ready = Promise.all([...node.querySelectorAll('img')].map(img => img.decode()));
            await Promise.race([ready, new Promise((_, reject) =>
              setTimeout(() => reject(new Error('View images did not finish loading.')), 5000))]);
            await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          });
          state.image = (await page.screenshot({ type: 'jpeg', quality: 83, timeout: 6000 })).toString('base64');
        }
        process.stdout.write(JSON.stringify({ ...state, url: actual.href }) + '\n');
      } catch {
        process.stdout.write(JSON.stringify({ error: 'Не удалось открыть готовый кадр. Проверьте вход и адрес просмотра.' }) + '\n');
        break;
      }
    }
  } finally {
    await context.close().catch(() => {});
  }
}

main().catch(error => {
  if (error.message.startsWith('Playwright is missing')) process.stderr.write(error.message + '\n');
  else process.stderr.write('Не удалось запустить изолированный Chrome. Проверьте установку и закройте окно входа.\n');
  process.exitCode = 1;
});
