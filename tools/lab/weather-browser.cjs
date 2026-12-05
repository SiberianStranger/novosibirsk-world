const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const base = process.env.NSK_WEATHER_URL || 'http://127.0.0.1:5173/';
const out = path.resolve('local/screenshots/058-weather');
const square = { x: 14, z: -117, height: 4, heading: 101, pitch: 3, hfov: 82 };
const cases = [
  ['day', 780, 'clear', square],
  ['dawn', 309, 'clear', { ...square, heading: 63 }],
  ['dusk', 1305, 'cloudy', { ...square, x: 132, z: -164, heading: 305 }],
  ['night', 77, 'clear', square],
  ['rain', 1120, 'rain', square],
  ['fog', 108, 'fog', square],
  ['lamplight', 77, 'clear', { x: -38, z: -110, height: 2, heading: 24, pitch: -4, hfov: 84 }, 'high'],
];
const queries = pose => Object.fromEntries(Object.entries(pose).map(([k, v]) => [k, String(v)]));
(async () => {
  const browser = await chromium.launch({
    headless: true, executablePath: process.env.CHROME_BIN || undefined,
    args: ['--disable-extensions', '--no-first-run',
      ...(process.env.NSK_WEATHER_HARDWARE === '1' ? [] : ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'])],
  });
  try {
    await fs.mkdir(out, { recursive: true });
    const page = await browser.newPage({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 1 });
    const failures = [];
    page.on('pageerror', error => failures.push(String(error)));
    page.on('console', entry => {
      if (entry.type() === 'error' && /WebGL|shader|VALIDATE_STATUS/i.test(entry.text())) failures.push(entry.text());
    });
    const url = new URL(base);
    for (const [k,v] of Object.entries({ survey: 1, ...square })) url.searchParams.set(k, String(v));
    await page.goto(url.href, { timeout: 120000 });
    await page.waitForFunction(() => document.documentElement.dataset.survey === 'ready', null, { timeout: 150000 });
    const backend = await page.evaluate(() => {
      const gl = document.querySelector('#world').getContext('webgl2');
      const extension = gl.getExtension('WEBGL_debug_renderer_info');
      return gl.getParameter(extension?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
    });
    if (process.env.NSK_WEATHER_HARDWARE !== '1') assert.match(backend, /SwiftShader/i);
    const metrics = { backend };
    const baseline = process.env.NSK_WEATHER_BASELINE_URL;
    if (baseline) {
      const control = await browser.newPage({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 1 });
      await control.goto(new URL(url.search, baseline).href, { timeout: 120000 });
      await control.waitForFunction(() => document.documentElement.dataset.survey === 'ready', null, { timeout: 150000 });
      const fixed = queries(square);
      metrics.samePose = {};
      for (const [name, tab] of [['baseline057', control], ['candidate058', page]]) {
        const result = await tab.evaluate(async pose => {
          for (let i = 0; i < 3; i++) await window.nskSetSurveyPose(pose);
          const ms = [], stats = [];
          for (let i = 0; i < 12; i++) {
            const time = performance.now();
            stats.push((await window.nskSetSurveyPose(pose)).stats);
            ms.push(performance.now() - time);
          }
          ms.sort((a, b) => a - b);
          return { medianSubmitMs: (ms[5] + ms[6]) / 2, maxSubmitMs: ms.at(-1),
            tracks: stats.map(frame => ({ calls: frame.calls, triangles: frame.triangles })) };
        }, fixed);
        metrics.samePose[name] = result;
        await tab.screenshot({ path: path.join(out, name + '.png'), timeout: 120000 });
      }
      await control.close();
    }
    for (const [name, minuteOfDay, mode, pose, quality = 'medium'] of cases) {
      await page.evaluate(p => window.nskSetSurveyPose(p), queries(pose));
      const stats = await page.evaluate(config => window.nskSetSurveyEnvironment(config),
        { minuteOfDay, mode, quality, running: false });
      metrics[name] = stats;
      await page.screenshot({ path: path.join(out, name + '.png'), timeout: 120000 });
    }
    assert.ok(metrics.day.environment.solarAltitude > 50);
    assert.ok(metrics.night.environment.solarAltitude < -10);
    assert.equal(metrics.rain.environment.rainStrokes, 600);
    assert.ok(metrics.night.environment.localLights.active >= 1);
    assert.ok(metrics.night.environment.localLights.active <= 3);
    assert.ok(metrics.night.environment.localLights.shadowUpdates > 0);
    assert.ok(metrics.night.environment.emissiveMaterials >= 5);
    await page.evaluate(p => window.nskSetSurveyPose(p), queries(square));
    const before = await page.evaluate(() => window.nskSetSurveyEnvironment({ minuteOfDay: 990, mode: 'cloudy', running: true }));
    const after = await page.evaluate(() => window.nskSetSurveyEnvironment({}, 24, false));
    assert.ok(after.environment.minuteOfDay > before.environment.minuteOfDay);
    assert.ok(after.environment.solarAzimuth > before.environment.solarAzimuth);
    assert.ok(after.environment.sunShadowUpdates > before.environment.sunShadowUpdates);
    assert.notDeepEqual(after.environment.cloudDrift, before.environment.cloudDrift);
    assert.ok(metrics.lamplight.environment.localLights.shadowed >= 1);
    assert.ok(metrics.lamplight.environment.localLights.shadowed <= 2);
    await page.screenshot({ path: path.join(out, 'moving-sun.png'), timeout: 120000 });
    await page.evaluate(p => window.nskSetSurveyPose(p), queries({ ...square, metro: 'lenin' }));
    const tunnel = await page.evaluate(() => window.nskSetSurveyEnvironment({ mode: 'rain', minuteOfDay: 77 }));
    assert.equal(tunnel.environment.outdoor, false);
    assert.equal(tunnel.environment.rainStrokes, 0);
    assert.equal(tunnel.environment.localLights.active, 0);
    assert.deepEqual(failures, []);
    metrics.movingSun = { before: before.environment, after: after.environment };
    metrics.tunnel = tunnel;
    await fs.writeFile(path.join(out, 'metrics.json'), JSON.stringify(metrics, null, 2) + '\n');
    console.log(JSON.stringify(Object.fromEntries(Object.entries(metrics).map(([key, value]) =>
      [key, value.environment ?? value])), null, 2));
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
