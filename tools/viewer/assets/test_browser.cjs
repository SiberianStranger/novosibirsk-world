const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const [library, output, profile] = process.argv.slice(2);
if (!library || !output || (profile && profile !== 'public-fixture')) {
  throw new Error('Usage: node test_browser.cjs LIBRARY OUTPUT_DIRECTORY [public-fixture]');
}
const fixture = profile === 'public-fixture';
const texturedAsset = fixture ? 'browser-textured-cube' : 'old-soviet-chair';
const python = process.env.ASSET_VIEWER_PYTHON || 'python';
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

async function start(state) {
  const process = spawn(python, ['-B', path.join(__dirname, 'server.py'), '--library', library,
    '--state', state, '--port', '0'], { windowsHide: true });
  process.stderr.pipe(globalThis.process.stderr);
  const url = await new Promise((resolve, reject) => {
    let text = '';
    const deadline = setTimeout(() => { process.kill(); reject(new Error('Viewer server did not start')); }, 10000);
    process.stdout.on('data', chunk => {
      text += chunk;
      const match = text.match(/Local URL: (http:\/\/127\.0\.0\.1:\d+\/)/);
      if (match) {
        clearTimeout(deadline);
        resolve(match[1]);
      }
    });
    process.once('error', error => { clearTimeout(deadline); reject(error); });
    process.once('exit', code => { clearTimeout(deadline); reject(new Error(`Server exited ${code}`)); });
  });
  return {
    pid: process.pid, url,
    stop: () => new Promise(resolve => {
      if (process.exitCode !== null || process.signalCode !== null) return resolve();
      process.once('exit', resolve);
      process.kill();
    }),
  };
}

async function ready(page) {
  await page.locator('#stage[data-model-state="ready"]').waitFor({ timeout: 30000 });
  const canvas = page.locator('#model-stage canvas');
  await canvas.waitFor();
  assert.equal(await canvas.count(), 1);
  return canvas;
}

function glbTriangles(bytes) {
  assert.equal(bytes.toString('ascii', 0, 4), 'glTF');
  const gltf = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12)));
  const countNode = index => {
    const node = gltf.nodes[index];
    const primitives = gltf.meshes[node.mesh]?.primitives ?? [];
    const local = primitives.reduce((sum, primitive) => {
      const count = gltf.accessors[primitive.indices ?? primitive.attributes.POSITION].count;
      const mode = primitive.mode ?? 4;
      return sum + (mode === 4 ? count / 3 : ([5, 6].includes(mode) ? count - 2 : 0));
    }, 0);
    return local + (node.children ?? []).reduce((sum, child) => sum + countNode(child), 0);
  };
  return gltf.scenes[gltf.scene ?? 0].nodes.reduce((sum, index) => sum + countNode(index), 0);
}

async function checkMetrics(page, assetId) {
  const catalogue = JSON.parse(await fs.readFile(path.join(library, 'catalogue.json'), 'utf8'));
  const id = await page.locator('#variant').inputValue();
  const variant = catalogue.assets.find(asset => asset.id === assetId).variants.find(item => item.id === id);
  const triangles = glbTriangles(await fs.readFile(path.join(library, variant.path)));
  const metrics = await page.locator('#stats').getByText('Треугольники', { exact: true })
    .locator('xpath=following-sibling::dd[1]').textContent();
  assert.equal(Number(metrics.replace(/\s/g, '')), triangles);
  return triangles;
}

async function main() {
  await fs.mkdir(output, { recursive: true });
  const state = await fs.mkdtemp(path.join(output, 'comments-'));
  const restoreState = await fs.mkdtemp(path.join(output, 'restored-'));
  let server;
  let browser;
  const failures = [];
  try {
    server = await start(state);
    browser = await chromium.launch({
      executablePath: process.env.CHROME_BIN || undefined, headless: true,
      args: ['--disable-extensions', '--no-first-run', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    });
    const page = await browser.newPage({ viewport: { width: 1460, height: 960 }, acceptDownloads: true });
    page.on('pageerror', error => failures.push(error.message));
    page.on('console', message => {
      if (message.type() === 'error') failures.push(message.text());
    });
    await page.route('**/*', route => {
      const url = route.request().url();
      if (/^https?:/.test(url) && !url.startsWith('http://127.0.0.1:')) {
        failures.push(`Unexpected external request: ${url}`);
        return route.abort();
      }
      return route.continue();
    });
    await page.goto(`${server.url}#${texturedAsset}`);
    const canvas = await ready(page);
    assert.equal(await page.locator('#asset-id').textContent(), texturedAsset);
    await checkMetrics(page, texturedAsset);
    const before = digest(await canvas.screenshot());
    const box = await canvas.boundingBox();
    await page.mouse.move(box.x + box.width * .55, box.y + box.height * .43);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * .72, box.y + box.height * .49, { steps: 8 });
    await page.mouse.up();
    assert.notEqual(digest(await canvas.screenshot()), before, 'Orbit changes rendered pixels');
    await page.screenshot({ path: path.join(output, 'actual-model.png') });
    await page.locator('#mode-texture').click();
    await page.locator('#texture-canvas').waitFor();
    assert.match(await page.locator('#texture-info').textContent(), /\d+ × \d+ px/);
    await page.screenshot({ path: path.join(output, 'actual-texture.png') });
    await page.locator('#mode-model').click();
    await page.locator('#variant').selectOption({ label: 'Исходник, GLB' });
    await ready(page);

    const comment = 'Проверка каталога: исходник, обработанный GLB и текстура.';
    await page.locator('#comment-body').fill(comment);
    await page.locator('#comment-form button').click();
    await page.locator('#comment-list').getByText(comment).waitFor();
    await page.reload();
    await page.locator('#comment-list').getByText(comment).waitFor();
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('link', { name: 'Скачать комментарии' }).click(),
    ]);
    const backup = path.join(state, 'browser-backup.json');
    await download.saveAs(backup);
    const first = JSON.parse(await fs.readFile(backup, 'utf8'));
    assert.equal(first.comments.length, 1);
    assert.equal(first.comments[0].body, comment);
    await page.goto('about:blank');
    await server.stop();
    server = await start(state);
    await page.goto(`${server.url}#${texturedAsset}`);
    await page.locator('#comment-list').getByText(comment).waitFor();
    await page.goto('about:blank');
    await server.stop();
    server = await start(restoreState);
    await page.goto(`${server.url}#${texturedAsset}`);
    await page.locator('#asset-id').waitFor();
    assert.equal(await page.locator('#asset-id').textContent(), texturedAsset);
    await page.locator('#import').setInputFiles(backup);
    await page.locator('#comment-list').getByText(comment).waitFor();
    assert.match(await page.locator('#notice').textContent(), /Добавлено комментариев: 1/);
    await page.locator('#import').setInputFiles(backup);
    await page.getByText(/Добавлено комментариев: 0/).waitFor();
    assert.equal(await page.locator('#comment-list li').count(), 1);

    await page.locator('#search').fill('VAZ-2101');
    await page.locator('.result[data-id="vaz-2101"]').click();
    await ready(page);
    assert.match(await page.locator('#source').textContent(), /CC[ -]BY/i);
    const lod0 = await checkMetrics(page, 'vaz-2101');
    await page.screenshot({ path: path.join(output, 'actual-lod0.png') });
    await page.locator('#variant').selectOption('optimized-car-game-lod2');
    await ready(page);
    const lod2 = await checkMetrics(page, 'vaz-2101');
    assert.ok(lod2 < lod0, 'LOD 2 has fewer triangles than LOD 0');
    await page.screenshot({ path: path.join(output, 'actual-lod2.png') });
    await page.locator('#search').fill('VAZ 2114');
    await page.locator('.result[data-id="vaz-2114"]').click();
    await ready(page);
    await checkMetrics(page, 'vaz-2114');
    await page.screenshot({ path: path.join(output, 'vaz-2114-lod0.png') });
    const visited = [texturedAsset, 'vaz-2101', 'vaz-2114'];
    if (!fixture) {
      await page.locator('#search').fill('soviet bench 2');
      await page.locator('.result[data-id="soviet-bench-2"]').click();
      await ready(page);
      const benchOptimized = await checkMetrics(page, 'soviet-bench-2');
      await page.screenshot({ path: path.join(output, 'bench-optimized.png') });
      await page.locator('#variant').selectOption({ label: 'Нормализована, GLB' });
      await ready(page);
      const benchNormalized = await checkMetrics(page, 'soviet-bench-2');
      assert.ok(benchNormalized > benchOptimized, 'Optimized bench has fewer triangles');
      await page.screenshot({ path: path.join(output, 'bench-normalized.png') });
      visited.push('soviet-bench-2');
      await page.locator('#search').fill('brick');
      await page.locator('.result[data-id="brick"]').click();
      visited.push('brick');
    } else {
      await page.locator('#search').fill('fixture');
      await page.locator(`.result[data-id="${texturedAsset}"]`).click();
    }
    await page.locator('#variant').selectOption(fixture ? 'material-fixture' : 'material-brick');
    await page.locator('#texture-canvas').waitFor();
    assert.match(await page.locator('#texture-info').textContent(), /\d+ × \d+ px/);
    await page.screenshot({ path: path.join(output, 'prepared-material.png') });
    assert.deepEqual(failures.filter(message => !message.includes('favicon.ico')), []);
    const result = { serverPid: server.pid, assets: visited, profile: fixture ? 'public-fixture' : 'local-library',
      orbitChangedPixels: true, embeddedTexture: true, original: true, lod: true,
      commentRefresh: true, commentRestart: true, commentImport: true, importIdempotent: true };
    await fs.writeFile(path.join(output, 'browser-check.json'), JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result));
  } finally {
    await browser?.close();
    await server?.stop();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
