import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const [port, work] = process.argv.slice(2);
const origin = 'https://siberian-kino.example';
const deadline = AbortSignal.timeout(90_000);
let socket;
let trace = [];
let lastObservation;

async function waitFor(label, condition) {
  while (!deadline.aborted) {
    const result = await condition();
    if (result) return result;
    await delay(250);
  }
  throw new Error(`Timed out waiting for ${label}`);
}

try {
  const target = await waitFor('the packaged WebView2 game', async () => {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(1500) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const pages = await response.json();
      lastObservation = pages.map(({ type, url }) => ({ type, url }));
      return pages.find((page) => page.url === `${origin}/index.html` && page.webSocketDebuggerUrl);
    } catch (error) {
      lastObservation = { endpoint: port, error: String(error), cause: String(error.cause) };
    }
  });
  const debuggerUrl = new URL(target.webSocketDebuggerUrl);
  assert.equal(debuggerUrl.protocol, 'ws:');
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(debuggerUrl.hostname));
  assert.equal(debuggerUrl.port, port);
  socket = new WebSocket(debuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
    deadline.addEventListener('abort', reject, { once: true });
  });
  let nextId = 0;
  const pending = new Map();
  socket.addEventListener('message', ({ data }) => {
    const { id, result, error, method, params } = JSON.parse(data);
    if (id && pending.has(id)) {
      const request = pending.get(id);
      pending.delete(id);
      clearTimeout(request.timer);
      if (error) request.reject(new Error(error.message));
      else request.resolve(result);
    }
    if (method === 'Runtime.exceptionThrown' || method === 'Log.entryAdded') {
      trace = [...trace.slice(-19), params];
    }
  });
  function call(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++nextId;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`CDP ${method} did not respond within 6 seconds`));
      }, 6000);
      pending.set(id, { resolve, reject, timer });
      socket.send(JSON.stringify({ id, method, params }));
    });
  }
  async function evaluate(expression) {
    const response = await call('Runtime.evaluate', { expression, returnByValue: true, userGesture: true });
    if (response.exceptionDetails) throw new Error(response.exceptionDetails.exception?.description ?? response.exceptionDetails.text);
    return response.result.value;
  }
  await call('Runtime.enable');
  await call('Log.enable');
  await call('Page.navigate', { url: `${origin}/index.html?lab=1` });
  const spawn = await waitFor('the secure game page and a WebGL frame', async () => {
    const state = await evaluate(`({origin:location.origin, secure:isSecureContext, url:location.href,
      status:document.querySelector('#status')?.textContent, start:document.querySelector('#start')?.textContent,
      ready:document.querySelector('#start')?.disabled === false, probe:window.nskProbe?.()})`);
    lastObservation = state;
    return state.origin === origin && state.secure && state.url.endsWith('?lab=1') && state.ready && state.start &&
      state.probe?.phase === 'title' && state.probe.calls > 0 && state.probe.triangles > 0 && state.probe;
  });
  assert.ok(await evaluate(`document.querySelector('#world').getContext('webgl2') instanceof WebGL2RenderingContext`),
    'The packaged canvas did not obtain WebGL 2');
  await evaluate(`document.querySelector('#start').click()`);
  await waitFor('walking mode', async () => (await evaluate('window.nskProbe().phase')) === 'walk');
  await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await waitFor('pause with a visible save button', () => evaluate(`window.nskProbe().phase === 'pause' && !document.querySelector('#save').hidden`));

  const worldSource = await readFile(join(process.cwd(), 'packages/world/area.ts'), 'utf8');
  const worldRelease = worldSource.match(/export const WORLD_RELEASE = '([^']+)'/)?.[1];
  assert.ok(worldRelease, 'Could not find the checked-out world release');
  const fixture = join(work, 'desktop-check.nsk-save.json');
  const expected = {
    format: 'novosibirsk-world.save', schemaVersion: 1, rulesVersion: 1, worldRelease,
    savedAt: new Date().toISOString(), tick: 240, x: spawn.x, z: spawn.z, yaw: spawn.yaw,
    cameraYaw: spawn.cameraYaw, cameraPitch: spawn.cameraPitch, locale: 'en',
  };
  await writeFile(fixture, JSON.stringify(expected), 'utf8');
  const { root } = await call('DOM.getDocument');
  const { nodeId } = await call('DOM.querySelector', { nodeId: root.nodeId, selector: 'input#file[type=file]' });
  assert.ok(nodeId, 'Packaged game did not expose the standard file input');
  await call('DOM.setFileInputFiles', { nodeId, files: [fixture] });
  await waitFor('save import preview', () => evaluate(`!document.querySelector('#import-card').hidden`));
  await evaluate(`document.querySelector('#apply').click()`);
  const state = await waitFor('English walking state restored from file', async () => {
    const observed = await evaluate('window.nskProbe()');
    lastObservation = observed;
    return observed.phase === 'walk' && observed.locale === expected.locale && observed.tick >= expected.tick && observed;
  });
  assert.ok(Math.hypot(state.x - expected.x, state.z - expected.z) < 0.1, 'Restored position differs');
  console.log(`PASS portable EXE: local HTTPS, ${spawn.calls} WebGL calls, ${spawn.triangles} triangles, start, Escape, and save import.`);
} catch (error) {
  console.error(error, '\nLast observation:', JSON.stringify(lastObservation), '\nWebView2 diagnostics:', JSON.stringify(trace));
  process.exitCode = 1;
} finally {
  socket?.close();
}
