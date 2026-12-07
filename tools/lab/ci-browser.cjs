const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { browserAudio, installAudioProbe } = require('./browser-audio.cjs');

const basename = '/novosibirsk-world/play/';
const root = path.resolve(process.argv[2]);
const requestedScenario = process.argv[3] ?? 'walking';
const scenario = requestedScenario === 'aerial-surfaces' ? 'surfaces' : requestedScenario;
const aerialSurface = requestedScenario === 'aerial-surfaces' || scenario === 'surfaces' && process.env.NSK_SURFACE_057 === '1';
if (scenario === 'profile') require('./local-admission.cjs')('browser-smoke');
const profileHardware = scenario === 'profile' && process.env.NSK_PROFILE_GL === 'hardware';
assert.ok(['aircraft', 'vehicle-motion', 'surfaces', 'walking', 'motion', 'diagnostics', 'settings-058', 'night-driving', 'seating', 'people-bus', 'people-metro', 'people-spawn', 'p2', 'p3', 'metro', 'metro-extension', 'tram-13', 'tram-13-views', 'tram-network', 'rail-passenger-city', 'rail-passenger-south', 'rail-passenger-south-stops', 'survey', 'streaming-survey', 'architecture-survey', 'facade-walk', 'loading', 'region', 'oblast', 'rigid', 'city-physics', 'character-recovery', 'car-takeover', 'car-takeover-natural', 'parked-vehicles', 'debug-turbo', 'south-atlas', 'gosbank-buses', 'city-hall-traffic', 'vaz-righting', 'profile', 'station-corridor', 'north-corridor', 'ob-bridges', 'waterfront'].includes(scenario), `Unknown scenario ${scenario}`);
const mime = {
  '.bin': 'application/octet-stream',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.glb': 'model/gltf-binary',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

async function waitFor(label, predicate, timeout = 15000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const value = await predicate();
    if (value) return value;
    await delay(75);
  }
  throw new Error(`Timed out waiting for ${label}`);
}

function serve(port, loading, transient) {
  return http.createServer(async (request, response) => {
    const name = new URL(request.url, 'http://127.0.0.1').pathname;
    const relative = name.slice(basename.length) || 'index.html';
    const filename = path.resolve(root, relative);
    if (!name.startsWith(basename) || !filename.startsWith(root + path.sep)) {
      response.writeHead(404).end();
      return;
    }
    if (transient?.path === relative && transient.remaining > 0) {
      transient.remaining--;
      response.writeHead(503, { 'Cache-Control': 'no-store' }).end();
      return;
    }
    if (loading) {
      if (relative.endsWith('.js')) await loading.module.promise;
      if (relative === 'world/p2/manifest.json') {
        await loading.district.promise;
        if (loading.fail) {
          response.writeHead(404, { 'Cache-Control': 'no-store' }).end();
          return;
        }
      }
    }
    try {
      const contents = await fs.readFile(filename);
      const headers = { 'Content-Type': mime[path.extname(filename)] ?? 'text/plain' };
      if (loading && relative.endsWith('.glb')) headers['Cache-Control'] = 'public, max-age=300';
      if (request.headers.range && path.extname(filename) === '.bin') {
        const match = /^bytes=(\d+)-(\d+)$/.exec(request.headers.range);
        assert.ok(match);
        const start=Number(match[1]), end=Number(match[2]);
        assert.ok(start<=end && end<contents.length);
        response.writeHead(206, {...headers,'Content-Range':'bytes '+start+'-'+end+'/'+contents.length});
        response.end(contents.subarray(start,end+1));
        return;
      }
      response.writeHead(200, headers);
      response.end(contents);
    } catch {
      response.writeHead(404).end();
    }
  }).listen(port, '127.0.0.1');
}

function connect(socket, events) {
  let id = 0;
  const pending = new Map();
  socket.addEventListener('message', ({ data }) => {
    const message = JSON.parse(data);
    const callback = pending.get(message.id);
    if (!callback) {
      if (message.method) events(message.method, message.params);
      return;
    }
    pending.delete(message.id);
    callback(message);
  });
  return (method, params = {}, sessionId, timeout = 20000) => new Promise((resolve, reject) => {
    const key = ++id;
    const timer = setTimeout(() => {
      pending.delete(key);
      const target = method === 'Runtime.evaluate' ? ` (${params.expression.trim().slice(0, 90)})` : '';
      reject(new Error(`Chromium did not answer ${method}${target}`));
    }, timeout);
    pending.set(key, ({ result, error }) => {
      clearTimeout(timer);
      if (error) reject(new Error(`${method}: ${error.message}`));
      else resolve(result);
    });
    socket.send(JSON.stringify({ id: key, method, params, sessionId }));
  });
}

async function main() {
  const temporaryRoot = process.platform === 'win32' ? path.resolve('local/qa') : os.tmpdir();
  await fs.mkdir(temporaryRoot, { recursive: true });
  const temporary = await fs.mkdtemp(path.join(temporaryRoot, 'siberian-kino-ci-'));
  const downloads = path.join(temporary, 'downloads');
  await fs.mkdir(downloads);
  const profile = path.join(temporary, 'profile');
  const loading = scenario === 'loading' ? {
    module: Promise.withResolvers(), district: Promise.withResolvers(), fail: false,
  } : null;
  const transient = { path: '', remaining: 0 };
  const server = serve(0, loading, transient);
  await new Promise((resolve, reject) => server.once('listening', resolve).once('error', reject));
  const url = `http://127.0.0.1:${server.address().port}${basename}`;
  const browser = spawn(process.env.CHROME_BIN || 'google-chrome', [
    '--headless', '--no-first-run', '--disable-dev-shm-usage', '--no-default-browser-check',
    '--disable-background-networking', '--no-proxy-server',
    '--remote-debugging-port=0', `--user-data-dir=${profile}`,
    scenario.startsWith('people-') ? '--window-size=860,580' : '--window-size=1024,700',
    '--enable-gpu',
    ...(profileHardware
      ? process.platform === 'win32' ? ['--use-angle=d3d11'] : []
      : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']),
    'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  const memory=['oblast', 'city-physics', 'city-hall-traffic'].includes(scenario) || aerialSurface
    ? require('./browser-process-memory.cjs').trackProcessTree(browser.pid) : null;
  let browserError;
  let diagnostics = '';
  browser.once('error', (error) => { browserError = error; });
  browser.stderr.on('data', (data) => { diagnostics = (diagnostics + data).slice(-6000); });
  let socket;
  const issues = [];

  try {
    const address = await waitFor('Chromium debugging port', async () => {
      if (browserError) throw browserError;
      if (browser.exitCode !== null) throw new Error(`Chromium exited (${browser.exitCode})`);
      return fs.readFile(path.join(profile, 'DevToolsActivePort'), 'utf8').catch(() => '');
    }, 60000);
    const [port, endpoint] = address.trim().split('\n');
    socket = new WebSocket(`ws://127.0.0.1:${port}${endpoint}`);
    await new Promise((resolve, reject) => {
      socket.addEventListener('open', resolve, { once: true });
      socket.addEventListener('error', reject, { once: true });
    });
    const loaded = new Set();
    const requestUrls = new Map();
    const receive = (method, data) => {
      if (method === 'Runtime.exceptionThrown') issues.push(data.exceptionDetails.description ?? data.exceptionDetails.exception?.description ?? data.exceptionDetails.text);
      if (method === 'Runtime.consoleAPICalled' && data.type === 'error') {
        issues.push(data.args.map((argument) => argument.description ?? argument.value).join(' '));
      }
      if (method === 'Network.requestWillBeSent') requestUrls.set(data.requestId, data.request.url);
      if (method === 'Network.responseReceived') {
        const { url: resource, status } = data.response;
        if (status >= 400) issues.push(`HTTP ${status} ${resource}`);
        else if (resource.startsWith(url)) loaded.add(new URL(resource).pathname.slice(basename.length));
      }
      if (method === 'Network.loadingFailed' && !data.canceled) {
        issues.push(`${data.errorText} ${requestUrls.get(data.requestId) ?? ''}`);
      }
    };
    const call = connect(socket, receive);
    const { targetInfos } = await call('Target.getTargets');
    const { targetId } = targetInfos.find((target) => target.type === 'page');
    const { sessionId } = await call('Target.attachToTarget', { targetId, flatten: true });
    const send = (method, params, timeout) => call(method, params, sessionId, timeout);
    await call('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
    for (const domain of ['Page', 'Runtime', 'Network', 'DOM']) await send(domain + '.enable');
    await send('Page.bringToFront');

    async function evaluate(expression, timeout) {
      const { result, exceptionDetails } = await send('Runtime.evaluate', {
        expression, returnByValue: true, awaitPromise: true,
      }, timeout);
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
      return result.value;
    }

    const simulatedTime = (milliseconds) => evaluate(`new Promise((resolve) => {
      let previous, elapsed = 0;
      function frame(time) {
        if (previous !== undefined) elapsed += Math.min(200, time - previous);
        previous = time;
        if (elapsed >= ${milliseconds}) resolve(true);
        else requestAnimationFrame(frame);
      }
      requestAnimationFrame(frame);
    })`, 65000);

    const visible = (id) => evaluate(`Boolean(document.getElementById(${JSON.stringify(id)})?.checkVisibility())`);
    async function mouse(target, options = {}) {
      const { x, y } = await evaluate(`(() => {
        const area = document.getElementById(${JSON.stringify(target)}).getBoundingClientRect();
        return { x: area.x + area.width / 2, y: area.y + area.height / 2 };
      })()`);
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
      if (options.wheel) {
        await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY: options.wheel });
      } else {
        await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
        await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
      }
    }

    async function key(code, key, windowsVirtualKeyCode, hold = 0) {
      const event = { code, key, windowsVirtualKeyCode };
      await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...event });
      if (hold) await delay(hold);
      await send('Input.dispatchKeyEvent', { type: 'keyUp', ...event });
    }
    async function holdKey(code, key, windowsVirtualKeyCode, action) {
      const event = { code, key, windowsVirtualKeyCode };
      await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...event });
      try {
        return await action();
      } finally {
        await send('Input.dispatchKeyEvent', { type: 'keyUp', ...event });
      }
    }

    async function ready() {
      const timeout = Number(process.env.NSK_TITLE_TIMEOUT_MS) || (process.env.NSK_CHARACTER_ONLY === '1' ? 150000 : 60000);
      await waitFor('game title', () => evaluate(`document.querySelector('#start')?.disabled === false &&
        document.querySelector('#load')?.checkVisibility() && !document.body.classList.contains('paused') &&
        !document.querySelector('#status')?.textContent`, timeout), timeout).catch(async error => {
        const title = await evaluate(`({
          status: document.querySelector('#status')?.textContent,
          loading: document.querySelector('#loading-screen')?.innerText,
          startDisabled: document.querySelector('#start')?.disabled,
        })`, 10000).catch(() => null);
        throw new Error(`${error.message}: ${JSON.stringify(title)}`, { cause: error });
      });
    }
    async function begin() {
      await mouse('start');
      await waitFor('walking HUD', () => visible('hud'));
    }
    async function menu() {
      // Opening the map releases pointer lock before Esc is handled by Chromium.
      await key('KeyM', 'm', 77);
      await waitFor('map', () => visible('atlas'));
      await waitFor('pointer unlock', () => evaluate('!document.pointerLockElement'));
      await key('KeyM', 'm', 77);
      await waitFor('walking HUD', () => visible('hud'));
      await key('Escape', 'Escape', 27);
      await waitFor('pause menu', () => visible('save'));
    }
    const downloaded = new Set();
    async function save(button = 'save', suffix = '.nsk-save.json') {
      await mouse(button);
      const name = await waitFor('save file downloaded', async () => (await fs.readdir(downloads))
        .find((name) => name.endsWith(suffix) && !downloaded.has(name)));
      downloaded.add(name);
      const filename = path.join(downloads, name);
      return { filename, snapshot: JSON.parse(await fs.readFile(filename, 'utf8')) };
    }
    async function selectFile(filename) {
      // Match the load button's reset so taking the same file again fires change.
      await evaluate("document.querySelector('#file').value = ''");
      const { root } = await send('DOM.getDocument');
      const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: '#file' });
      await send('DOM.setFileInputFiles', { nodeId, files: [filename] });
    }
    async function importFile(filename) {
      await selectFile(filename);
      try {
        await waitFor('save import confirmation', () => visible('apply'));
      } catch (error) {
        const status = await evaluate("document.querySelector('#status')?.textContent");
        const detail = await evaluate('window.nskProbe?.()?.saveImportError || window.nskProbe?.()?.regional?.lastFailure');
        throw new Error(`${path.basename(filename)}: ${status || error.message}${detail ? ' — ' + detail : ''}`, { cause: error });
      }
      await mouse('apply');
      await waitFor('imported game', () => evaluate(`window.nskProbe?.().phase === 'walk'`));
    }
    async function writeSave(name, snapshot) {
      const filename = path.join(temporary, name + '.nsk-save.json');
      await fs.writeFile(filename, JSON.stringify(snapshot));
      return filename;
    }
    async function pause() {
      // Releasing the browser's pointer capture also invokes the game's pause handler.
      if (await evaluate('Boolean(document.pointerLockElement)')) {
        await evaluate('document.exitPointerLock()');
        await waitFor('pointer unlock', () => evaluate('!document.pointerLockElement'));
      }
      if (!await visible('save')) await key('Escape', 'Escape', 27);
      await waitFor('pause menu', () => visible('save'));
    }
    async function cleanStart(target) {
      // Discard the former page and its pagehide autosave before resetting storage.
      await send('Page.navigate', { url: 'about:blank' });
      await waitFor('old game unloaded', () => evaluate(`location.href === 'about:blank'`));
      await send('Storage.clearDataForOrigin', { origin: new URL(url).origin, storageTypes: 'indexeddb,local_storage' });
      await send('Page.navigate', { url: target });
      await ready();
    }
    const assertStationaryCheckpoint = (actual, expected) => {
      assert.ok(separation(actual, expected) < 0.02, 'stationary checkpoint moved more than 2 cm: ' + JSON.stringify({ actual, expected }));
      assert.equal(actual.yaw, expected.yaw);
      assert.equal(actual.locale, expected.locale);
    };

    if (loading) {
      const baseline = process.env.NSK_LOADING_BASELINE === '1';
      await send('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
        const frames = [], tasks = [];
        let activeStage = '', lastFrame = 0;
        const observer = new PerformanceObserver(list => {
          for (const e of list.getEntries()) tasks.push([e.startTime, e.duration]);
        });
        observer.observe({ type: 'longtask', buffered: true });
        function frame(time) {
          const stage = document.querySelector('#loading-stage')?.textContent;
          const screen = document.querySelector('#loading-screen');
          const counts = document.querySelector('#loading-counts')?.textContent;
          if (lastFrame) frames.push({ from: lastFrame, to: time, stage: activeStage, counts });
          if (screen?.hidden) {
            lastFrame = time;
            return;
          }
          lastFrame = time;
          activeStage = stage;
          requestAnimationFrame(frame);
        }
        requestAnimationFrame(frame);
        window.nskLoadingProfile = () => {
          const start = frames.find(f => /кварталы/.test(f.stage))?.from ?? 0;
          const rounded = n => Math.round(n * 10) / 10;
          for (const e of observer.takeRecords()) tasks.push([e.startTime, e.duration]);
          observer.disconnect();
          return {
            totalMs: rounded(lastFrame - start),
            longTasks: tasks.filter(([t]) => t >= start).map(([t, ms]) => {
              const frame = frames.find(f => f.from <= t && t <= f.to);
              return { stage: frame?.stage, ms: rounded(ms) };
            }),
            largestFrameGaps: frames.filter(f => f.from >= start)
              .map(f => ({ stage: f.stage, ms: rounded(f.to - f.from) })).sort((a, b) => b.ms - a.ms).slice(0, 5),
            assemblyFrameGapsMs: frames.filter(f => /городскую сцену/.test(f.stage))
              .map(f => rounded(f.to - f.from)).sort((a, b) => b - a).slice(0, 8),
            visibleAssemblyCounts: [...new Set(frames.map(f => f.counts).filter(s => /Этапы сборки/.test(s)))],
            measuresMs: Object.fromEntries(performance.getEntriesByType('measure')
              .filter(e => e.name.startsWith('nsk:')).map(e => [e.name, rounded(e.duration)])),
          };
        };
      })();` });
      const captureLoading = async (name) => {
        const { data } = await send('Page.captureScreenshot', { format: 'png' });
        assert.ok(data.length > 5000);
        const directory = process.env.NSK_BROWSER_CAPTURES;
        if (directory) {
          await fs.mkdir(directory, { recursive: true });
          await fs.writeFile(path.join(directory, `loading-${name}.png`), data, 'base64');
        }
      };
      await send('Page.navigate', { url });
      await waitFor('loading screen before the game module', () => evaluate(
        "document.querySelector('#loading-screen')?.checkVisibility() && !document.documentElement.dataset.bootStarted"));
      assert.ok(!await visible('start'));
      if (!baseline) {
        await captureLoading('bridge-desktop');
        const selectCard = async (card, year) => {
          assert.ok(await evaluate(`(() => {
            document.querySelector('label[for="fact-${card}"]').click();
            const panels = [...document.querySelectorAll('.loading-fact')].filter(el => el.checkVisibility());
            return panels.length === 1 && panels[0].querySelector('cite').textContent === '${year}';
          })()`));
        };
        await selectCard('opera', '1945');
        await captureLoading('opera-desktop');
        await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 700, deviceScaleFactor: 1, mobile: false });
        await selectCard('metro', '1986');
        assert.ok(await evaluate(`(() => {
          const card = document.querySelector('.fact-metro').getBoundingClientRect();
          return card.left >= 0 && card.right <= innerWidth;
        })()`));
        await captureLoading('metro-mobile');
        await send('Emulation.clearDeviceMetricsOverride');
      }
      loading.module.resolve();
      await waitFor('live district stage while its manifest is delayed', () => evaluate(
        "document.querySelector('#loading-stage')?.textContent.includes('кварталы')"));
      loading.district.resolve();
      await ready();
      assert.ok(!await visible('loading-screen'));
      assert.ok(await evaluate("document.querySelector('#world').width > 400"));
      assert.deepEqual(issues, []);
      const bootProfile = await evaluate('window.nskLoadingProfile()');
      console.log('Loading profile ' + JSON.stringify(bootProfile));
      if (baseline) return;
      assert.ok(bootProfile.visibleAssemblyCounts.length >= 2, 'Assembly progress missed a browser frame');
      assert.equal(Object.keys(bootProfile.measuresMs).filter(name => name.startsWith('nsk:assembly:')).length, 13);

      await send('Page.navigate', { url: 'about:blank' });
      await waitFor('unloaded prior document', () => evaluate("location.href === 'about:blank'"));
      await send('Page.navigate', { url });
      await ready();
      assert.ok(await evaluate(`performance.getEntriesByType('resource').some(
        e => e.name.endsWith('.glb') && e.transferSize === 0 && e.decodedBodySize > 0)`),
      'Warm navigation did not read a model from browser cache');
      assert.deepEqual(issues, []);

      loading.fail = true;
      await send('Page.reload', { ignoreCache: true });
      await waitFor('visible retry after required file fails', () => visible('loading-retry'));
      assert.ok(await visible('loading-error'));
      assert.ok(!await visible('start'));
      assert.ok(issues.some(issue => String(issue).includes('HTTP 404')));
      issues.length = 0;
      loading.fail = false;
      await mouse('loading-retry');
      await ready();
      assert.ok(!await visible('loading-screen'));
      assert.deepEqual(issues, []);
      console.log('Passed cold load, warm asset cache, failed manifest, and retry.');
      return;
    }
    if (scenario === 'rigid') {
      await send('Page.navigate', { url: new URL('rigid.html', url).href });
      await checkRigid({ send, evaluate, holdKey, key });
      assert.deepEqual(issues, []);
      return;
    }
    if (scenario === 'survey') {
      await checkSurvey(send, evaluate, url);
      assert.deepEqual(issues, []);
      return;
    }
    if (scenario === 'architecture-survey') {
      const filenames = process.argv[4] ? [process.argv[4]] : ['centre-facades-055-poses.json', 'northern-historic-survey-poses.json'];
      const plans = await Promise.all(filenames.map(async file =>
        JSON.parse(await fs.readFile(path.join('tools/lab', file), 'utf8'))));
      const poses = plans.flatMap(plan => plan.poses).map(({ id, grounded, environment, ...pose }) =>
        ({ id, pose: { ...pose, grounded: grounded ? '1' : '0' }, environment }));
      await send('Page.navigate', { url: url + '?' + new URLSearchParams({ survey: 1, ...poses[0].pose }) });
      await waitFor('integrated facade survey', () => evaluate("document.documentElement?.dataset.survey === 'ready'", 120000), 120000);
      const output = process.env.NSK_BROWSER_CAPTURES, frames = new Set(), captures=[];
      if (output) await fs.mkdir(output, { recursive: true });
      for (const { id, pose, environment } of poses) {
        const render = await evaluate('window.nskSetSurveyPose(' + JSON.stringify(pose) + ')', 120000);
        const weather = environment && (await evaluate('window.nskSetSurveyEnvironment(' + JSON.stringify(environment) + ')',120000)).environment;
        if (weather) {
          assert.equal(weather.minuteOfDay, environment.minuteOfDay);
          assert.equal(weather.mode, environment.mode);
          assert.equal(weather.quality, environment.quality);
          if (environment.mode === 'rain') assert.ok(weather.rainStrokes > 0, `${id} did not draw rain`);
          if (weather.solarAltitude < -10) assert.ok(weather.nightLighting > .5, `${id} did not use night lighting`);
        }
        const frame = await send('Page.captureScreenshot', { format: 'png' }, 60000);
        assert.ok(frame.data.length > 5000, `Empty view of ${id}`);
        frames.add(require('node:crypto').createHash('sha256').update(frame.data, 'base64').digest('hex'));
        captures.push({ id, pose, render, weather });
        if (output) await fs.writeFile(path.join(output, id + '.png'), frame.data, 'base64');
      }
      assert.equal(frames.size, poses.length);
      if (output) await fs.writeFile(path.join(output, 'poses.json'), JSON.stringify(captures, null, 2));
      assert.deepEqual(issues, []);
      return;
    }
    if (scenario === 'streaming-survey') {
      const poses=[
        ['district-street-transition', { x:448.9, z:-4093.5, height:2.6, heading:54.4, pitch:-9, hfov:95, grounded:'1' }],
        ['north-neighbourhood', { x:3074.3, z:-4548.8, height:7.5, heading:50, pitch:-5, hfov:86, grounded:'1' }],
      ];
      await send('Page.navigate',{url:url+'?'+new URLSearchParams({survey:1,...poses[0][1]})});
      await waitFor('streaming survey',()=>evaluate("document.documentElement?.dataset.survey === 'ready'",120000),120000);
      const output=process.env.NSK_BROWSER_CAPTURES;
      if (output) await fs.mkdir(output,{recursive:true});
      for (const [name,pose] of poses) {
        const result=await evaluate('window.nskSetSurveyPose('+JSON.stringify(pose)+')',120000);
        assert.ok(result.stats.drawnRegionalTiles.length>0, `${name} had no regional geometry`);
        const frame=await send('Page.captureScreenshot',{format:'png'},60000);
        assert.ok(frame.data.length>5000, `${name} was blank`);
        if (output) await fs.writeFile(path.join(output,name+'.png'),frame.data,'base64');
        console.log(name,JSON.stringify(result));
      }
      assert.deepEqual(issues,[]);
      return;
    }
    const labMode = scenario === 'car-takeover' ? 'takeover' : scenario === 'car-takeover-natural' ? 'takeover-natural' : scenario === 'profile' ? 'profile' : scenario === 'parked-vehicles' ? 'parking' : '1';
    const target = scenario === 'walking' ? url : url + '?lab=' + labMode;
    if (scenario === 'profile' && process.env.NSK_PROFILE_DEBUG === '1')
      await send('Page.addScriptToEvaluateOnNewDocument', { source: "try { localStorage.setItem('nsk.diagnostics','on'); } catch {}" });
    if (scenario === 'p2' || scenario === 'city-physics' || scenario === 'metro') await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `(${installAudioProbe.toString()})();`,
    });
    await send('Page.navigate', { url: target });
    await ready();
    assert.equal(await evaluate('document.documentElement.lang'), 'ru');
    const renderer = await evaluate(`(() => {
      const gl = document.querySelector('#world').getContext('webgl2');
      const debug = gl?.getExtension('WEBGL_debug_renderer_info');
      return debug && gl.getParameter(debug.UNMASKED_RENDERER_WEBGL);
    })()`, 60000);
    if (profileHardware) {
      assert.ok(renderer, 'Hardware profile could not identify its WebGL adapter');
      assert.doesNotMatch(renderer, /SwiftShader|llvmpipe|software|WARP/i);
    } else assert.match(renderer ?? '', /SwiftShader/i);
    console.log(`WebGL2 renderer ${renderer}`);
    if (scenario !== 'walking') {
      const probe = () => evaluate('window.nskProbe()');
      const session = {
        probe, begin, key, holdKey, pause, save, writeSave, importFile, selectFile, evaluate, mouse, issues, simulatedTime,
        failAssetOnce(path) {
          Object.assign(transient, { path, remaining: 1 });
          return 'HTTP 503 ' + new URL(path, url).href;
        },
        resize: (width, height) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }),
        async capture(name, selector, includeImage = false) {
          const clip = selector && await evaluate(`(() => {
            const { x, y, width, height } = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
            return { x, y, width, height, scale: 2 };
          })()`);
          const frame = await send('Page.captureScreenshot', { format: 'png', ...(clip && { clip }) }, 60000);
          assert.ok(frame.data.length > 5000, `Empty frame ${name}`);
          const bytes = Buffer.from(frame.data, 'base64');
          if (process.env.NSK_BROWSER_CAPTURES) {
            const directory = path.resolve(process.env.NSK_BROWSER_CAPTURES);
            await fs.mkdir(directory, { recursive: true });
            await fs.writeFile(path.join(directory, `${name}.png`), bytes);
          }
          return { bytes: bytes.length, width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20),
            sha256: require('node:crypto').createHash('sha256').update(bytes).digest('hex'),
            ...(includeImage ? { image: frame.data } : {}) };
        },
        reset: () => cleanStart(target),
      };
      if (scenario === 'aircraft') {
        await require('./aircraft-browser.cjs')({ ...session, waitFor });
        assert.deepEqual(issues, []);
        return;
      }
      if (scenario === 'vehicle-motion') {
        await require('./vehicle-motion-browser.cjs')({ ...session, waitFor });
        assert.deepEqual(issues, []);
        return;
      }
      if (scenario === 'surfaces') {
        const cpu=async()=>Object.fromEntries((await send('Performance.getMetrics')).metrics.map(({name,value})=>[name,value]));
        if (aerialSurface) await send('Performance.enable');
        const start=aerialSurface ? await cpu() : null;
        await require('./surface-browser.cjs')({ ...session, waitFor, aerialSurface });
        if(start) {
          const end=await cpu();
          console.log('AERIAL_057_BUDGET '+JSON.stringify({memory:await memory.report(),
            taskSeconds:end.TaskDuration-start.TaskDuration,scriptSeconds:end.ScriptDuration-start.ScriptDuration}));
        }
        assert.deepEqual(issues, []);
        return;
      }
      if (scenario === 'motion') {
        await require('./motion-browser.cjs')({ ...session, waitFor });
        for (const required of ['street-lod0.glb', 'locomotion.json']) {
          assert.ok(loaded.has('people/mature/' + required), `Browser did not load the player ${required}`);
        }
        assert.deepEqual(issues, []);
        return;
      }
      if (scenario === 'gosbank-buses' || scenario === 'city-hall-traffic') {
        await require('./gosbank-buses-browser.cjs')({ ...session, waitFor }, scenario === 'city-hall-traffic');
        if (memory) console.log('CENTRAL_TRAFFIC_BROWSER_MEMORY ' + JSON.stringify(await memory.report()));
        assert.deepEqual(issues, []);
        return;
      }
      if (scenario === 'vaz-righting') {
        await require('./vaz-righting-browser.cjs')({ ...session, waitFor });
        assert.deepEqual(issues, []);
        return;
      }
      if (scenario === 'north-corridor') {
        await require('./north-corridor-browser.cjs')({ ...session, waitFor });
        return;
      }
      if (scenario === 'station-corridor') {
        await require('./station-corridor-browser.cjs')({ ...session, waitFor });
        assert.ok(loaded.has('scenery/station-court-stone.webp'), 'The normal city renderer did not load the court texture');
        assert.deepEqual(issues, []);
        return;
      }
      if (scenario === 'ob-bridges') {
        await require('./ob-bridge-browser.cjs')({ ...session, waitFor });
        assert.deepEqual(issues, []);
        return;
      }
      if (scenario === 'waterfront') {
        await require('./waterfront-browser.cjs')({ ...session, waitFor });
        assert.deepEqual(issues, []);
        return;
      }
      if (scenario === 'profile') {
        await checkFrameProfile(session, renderer);
        assert.deepEqual(issues, []);
        return;
      }
      if (scenario === 'facade-walk') {
        await require('./facade-walk.cjs')(session);
        assert.deepEqual(issues, []);
        return;
      }
      if (scenario === 'diagnostics') await checkDiagnostics(session);
      else if (scenario === 'night-driving') await require('./night-driving-browser.cjs')({...session,waitFor});
      else if (scenario === 'settings-058') await require('./settings-058-browser.cjs')({...session,waitFor});
      else if (scenario === 'p2') await checkDriving(session);
      else if (scenario === 'city-physics') await checkCityPhysics(session, memory);
      else if (scenario === 'car-takeover') await checkCarTakeover(session);
      else if (scenario === 'car-takeover-natural') await checkNaturalTakeover(session);
      else if (scenario === 'south-atlas') await require('./south-atlas-browser.cjs')({...session,waitFor});
      else if (scenario === 'debug-turbo') await require('./debug-turbo-browser.cjs')({...session,waitFor});
      else if (scenario === 'character-recovery') await require('./character-recovery-browser.cjs')({...session,waitFor});
      else if (scenario === 'parked-vehicles') await require('./parked-vehicles-browser.cjs')({...session,waitFor});
      else if (scenario === 'p3') await checkPassenger(session);
      else if (scenario === 'seating') await checkSeating(session);
      else if (scenario === 'people-spawn') await checkPeopleSpawn(session);
      else if (scenario.startsWith('people-')) await checkPeople(session,scenario.slice(7));
      else if (scenario === 'region') await checkRegion(session);
      else if (scenario === 'oblast') await checkOblast(session,memory);
      else if (scenario === 'metro-extension') await require('./metro-extension-browser.cjs')({...session,waitFor});
      else if (scenario === 'tram-13') await require('./tram-13-browser.cjs')({...session,waitFor});
      else if (scenario === 'tram-network') await require('./tram-network-browser.cjs')({...session,waitFor});
      else if (scenario === 'rail-passenger-south-stops') await require('./rail-south-milestones-browser.cjs')({...session,waitFor});
      else if (scenario === 'rail-passenger-city' || scenario === 'rail-passenger-south')
        await require('./rail-passenger-browser.cjs')({...session,waitFor},scenario === 'rail-passenger-city' ? 'city' : 'south');
      else if (scenario === 'tram-13-views') await require('./tram-views-browser.cjs')({...session,waitFor});
      else await checkMetro(session);
      for (const required of scenario === 'p2'
        ? ['world/p2/manifest.json', 'world/p2/driving-surface.json', 'world/p2/cells/c0_-1.json',
          'world/p2/cells/c0_-2.json', 'world/p2/cells/c-1_-3.json']
        : ['world/p3/manifest.json', 'world/p3/transit.json', 'world/p2/cells/c-1_-5.json']) {
        assert.ok(loaded.has(required), `Browser did not load ${required}`);
      }
      assert.ok(!loaded.has('world/p2/driving.json'), 'Game boot fetched the diagnostic road graph');
      assert.deepEqual(issues, []);
      return;
    }
    assert.equal(await evaluate('typeof window.nskProbe'), 'undefined');
    assert.equal(await evaluate('typeof window.nskFrameProfile'), 'undefined');
    await mouse('credits-button');
    await waitFor('credits request', () => loaded.has('licenses/credits.html'));
    await mouse('credits-close');
    await begin();
    await menu();
    const initial = (await save()).snapshot;
    await begin();
    await holdKey('KeyW', 'w', 87, () => simulatedTime(900));
    await simulatedTime(500);
    await menu();
    await mouse('settings');
    await mouse('lang');
    await mouse('settings');
    const { filename, snapshot: moved } = await save();
    assert.ok(Math.hypot(moved.x - initial.x, moved.z - initial.z) > 0.3, 'W must move the player');
    assert.deepEqual([moved.velocityX, moved.velocityZ], [0, 0], 'the walker must stop after W is released');
    assert.equal(moved.locale, 'en');
    await send('Page.reload');
    await ready();
    await begin();
    await menu();
    assertStationaryCheckpoint((await save()).snapshot, moved);

    // A choice made at the title must survive resuming an older local slot.
    await send('Page.reload');
    await ready();
    assert.equal(await evaluate('document.documentElement.lang'), 'en');
    await mouse('lang');
    await begin();
    assert.equal(await evaluate('document.documentElement.lang'), 'ru');
    await menu();
    await mouse('settings');
    await mouse('lang');
    await mouse('settings');

    const broken = path.join(temporary, 'broken.json');
    await fs.writeFile(broken, '{');
    await selectFile(broken);
    await waitFor('invalid save feedback', () => evaluate(`/damaged/i.test(document.querySelector('#status').textContent)`));
    assertStationaryCheckpoint((await save()).snapshot, moved);

    await cleanStart(url);
    assert.equal(await evaluate('document.documentElement.lang'), 'ru');
    await selectFile(filename);
    await waitFor('save import confirmation', () => visible('apply'));
    await mouse('apply');
    await waitFor('imported game HUD', () => visible('hud'));
    await menu();
    assertStationaryCheckpoint((await save()).snapshot, moved);

    await send('Page.navigate', { url: url + '?lab=1' });
    await ready();
    await begin();
    await checkControls({ evaluate, key, holdKey, mouse, menu, send, initial });
    await send('Page.reload');
    await ready();
    await begin();
    await menu();
    const restarted = (await save()).snapshot;
    assertStationaryCheckpoint(restarted, { ...initial, locale: 'en' });
    assert.deepEqual(restarted.driving, initial.driving);
    assert.equal(restarted.passenger.zone, 'street');
    assert.equal(restarted.passenger.mode, null);
    assert.equal(restarted.locale, 'en');
    assert.equal(await evaluate('window.nskProbe().mapTransparency'), 60);
    for (const required of [
      'world/p2/manifest.json', 'people/civilian.glb', 'people/mature/street-lod0.glb',
      'people/mature/street-atlas.jpg', 'people/mature/locomotion.json', 'scenery/asphalt.jpg',
      'scenery/grass.jpg', 'scenery/nsk-brick.webp', 'scenery/sky.jpg',
      'scenery/square-stone.jpg', 'scenery/tree-1.png', 'scenery/tree-2.png',
      'scenery/trade-house-facade.webp', 'scenery/trade-house-metro.webp',
      'scenery/square-facades.webp', 'scenery/plaza-slabs.webp', 'scenery/plaza-bond.webp', 'scenery/paving.jpg',
      'scenery/park-branches.webp', 'scenery/opera-sheet-roofs.webp',
      'scenery/centre/hall-front.jpg', 'scenery/centre/hall-side.jpg',
      'scenery/cars/vaz-2101.glb', 'scenery/cars/vaz-2114.glb', 'scenery/cars/vaz-21099.glb',
    ]) {
      assert.ok(loaded.has(required), `Browser did not load ${required}`);
    }
    assert.deepEqual(issues, []);
    console.log('Passed normal launch, walking, map, pause, file export, autosave, rejected input, and clean import');
  } catch (error) {
    if (issues.length) console.error('Game errors:', issues);
    if (diagnostics) console.error(diagnostics);
    throw error;
  } finally {
    loading?.module.resolve();
    loading?.district.resolve();
    memory?.stop();
    socket?.close();
    browser.kill();
    server.close();
  }
}

async function checkCarTakeover({ probe, begin, pause, save, writeSave, importFile, key, holdKey, capture, evaluate }) {
  await begin();
  await pause();
  const template = (await save()).snapshot;
  const first = (await probe()).takeover.fixture;
  const { rigidWalker, ...outside } = template;
  const near = await writeSave('approach-stopped-right-hand-drive', { ...outside, x: first.x, z: first.z, yaw: first.yaw,
    cameraYaw: first.yaw, velocityX: 0, velocityZ: 0 });
  await importFile(near);
  try {
    await waitFor('driver-side takeover prompt', () => evaluate(
      "document.querySelector('#interact-hint').textContent.includes('Забрать машину')"), 15_000);
  } catch (error) {
    const state = await probe();
    console.log('Stopped car fixture unavailable', { x: state.x, z: state.z, takeover: state.takeover,
      nearby: state.cityPhysics?.vehicles.filter(car => Math.hypot(state.x - car.position.x, state.z - car.position.z) < 8),
    });
    await capture('car-takeover-approach');
    throw error;
  }
  await key('KeyE', 'e', 69);
  const exit = await waitFor('driver steps onto the street', async () => {
    const state = await probe();
    return state.takeover.driver && !state.driving.occupied && state;
  });
  await waitFor('visible pull-out gesture', async () => {
    const { takeover } = await probe();
    const driver = takeover.driver;
    return driver && driver.reach > 0.85 && driver.yank > 0.28 &&
      Math.hypot(driver.x - exit.takeover.driver.x, driver.z - exit.takeover.driver.z) > 0.24;
  });
  await capture('car-takeover-driver-exit');
  const occupied = await waitFor('control reaches same ambient body', async () => {
    const state = await probe();
    return state.driving.occupied && state.driving.vehicleId.startsWith('ambient:') && state;
  });
  const index = Number(occupied.driving.vehicleId.split(':')[1]);
  assert.equal(index, first.index);
  assert.equal(occupied.physicalDrive?.id, `ambient/${index}`);
  assert.equal(occupied.takeover.starter.vehicleId, template.driving.vehicleId);
  assert.ok(Math.hypot(exit.x - occupied.x, exit.z - occupied.z) < 3);
  await holdKey('KeyW', 'w', 87, () => waitFor('same car responds to normal throttle', async () => {
    const state = await probe();
    return state.driving.vehicleId === occupied.driving.vehicleId &&
      Math.hypot(state.x - occupied.x, state.z - occupied.z) > 0.6 && state.driving.speed > 0.5;
  }));
  await capture('car-takeover-driving');
  await pause();
  const exported = await save();
  assert.equal(exported.snapshot.driving.vehicleId, occupied.driving.vehicleId);
  assert.equal(exported.snapshot.parkedCars[0].vehicleId, template.driving.vehicleId);
  await importFile(exported.filename);
  await waitFor('the acquired vehicle restores as active', async () => {
    const state = await probe();
    return state.driving.vehicleId === occupied.driving.vehicleId && state.driving.occupied &&
      state.physicalDrive?.id === `ambient/${index}`;
  });
  assert.equal(occupied.driving.steeringSide, 'right');
  console.log(`Right-hand-drive stopped traffic fixture passed, ${occupied.driving.vehicleId}`);
}

async function checkNaturalTakeover({ probe, begin, pause, save, writeSave, importFile, key, holdKey, capture, evaluate }) {
  await begin();
  await pause();
  const { rigidWalker, ...outside } = (await save()).snapshot;
  // Start alongside the regular Krasny Prospekt approach, where both directions use the normal signal cycle.
  await importFile(await writeSave('near-central-traffic', {
    ...outside, x: 44.7, z: -217.35, yaw: 0, cameraYaw: 0, velocityX: 0, velocityZ: 0,
  }));
  const seen = new Map();
  const prompt = () => evaluate("document.querySelector('#interact-hint').textContent.includes('Забрать машину')");
  let candidate;
  try {
    // A complete light cycle takes minutes of runner time with software rendering.
    await waitFor('approach to a normal traffic queue at the signal', async () => {
      if (await prompt()) return true;
      const state = await probe();
      for (const car of state.naturalTraffic)
        if (!seen.has(car.index) || Math.abs(car.speed) < Math.abs(seen.get(car.index).speed)) seen.set(car.index, car);
      const target = state.naturalTraffic.filter(car => car.eligible && Math.hypot(car.x - state.x, car.z - state.z) < 7)
        .sort((a, b) => Math.hypot(a.x - state.x, a.z - state.z) - Math.hypot(b.x - state.x, b.z - state.z))[0];
      if (!target) return;
      if (candidate?.index !== target.index) console.log('Natural car available at a traffic stop', target);
      candidate = target;
      const dx = target.x - state.x, dz = target.z - state.z;
      if (Math.max(Math.abs(dx), Math.abs(dz)) < 0.2) return;
      const horizontal = Math.abs(dx) > Math.abs(dz);
      const press = horizontal ? (dx > 0 ? ['KeyA', 'a', 65] : ['KeyD', 'd', 68]) : (dz > 0 ? ['KeyW', 'w', 87] : ['KeyS', 's', 83]);
      const duration = Math.min(720, Math.max(165, Math.abs(horizontal ? dx : dz) * 560));
      await key(...press, duration);
    }, 240_000);
    await waitFor('ordinary driver-side takeover prompt', prompt, 12_000);
  } catch (error) {
    const state = await probe();
    console.log('Natural traffic approach evidence', { phase: state.phase, tick: state.tick, x: state.x, z: state.z, offered: [...seen.values()], last: state.naturalTraffic });
    await capture('car-takeover-natural-approach');
    throw error;
  }
  await capture('car-takeover-natural-driver-and-plates');
  await key('KeyE', 'e', 69);
  await waitFor('reach and pull from the ambient traffic seat', async () => {
    const state = await probe();
    return state.naturalDriver?.reach > 0.8 && state.naturalDriver?.yank > 0.3;
  });
  await capture('car-takeover-natural-pull');
  const occupied = await waitFor('same ambient car in player control', async () => {
    const state = await probe();
    return state.driving.occupied && state.driving.vehicleId.startsWith('ambient:') && state;
  });
  assert.equal(occupied.physicalDrive?.id, occupied.driving.vehicleId.replace(':', '/'));
  await holdKey('KeyW', 'w', 87, () => waitFor('normal throttle after natural takeover', async () => {
    const state = await probe();
    return state.driving.vehicleId === occupied.driving.vehicleId && Math.abs(state.driving.speed) > 1;
  }));
  await capture('car-takeover-natural-driving');
}

async function checkCityPhysics({ probe, begin, pause, save, writeSave, importFile, key, holdKey, capture, evaluate, mouse }, memory) {
  const audio = browserAudio(evaluate, waitFor);
  await begin();
  await pause();
  const opening = (await save()).snapshot;
  const car = opening.driving;
  const near = { x: car.x + Math.cos(car.yaw) * 1.68, z: car.z - Math.sin(car.yaw) * 1.68 };
  const { rigidWalker: _initialWalker, flightBase: _base, jumpOrigin: _jump, dropping: _drop, ...withoutWalker } = opening;
  const street = { ...withoutWalker, velocityX: 0, velocityZ: 0, jumpElapsed: 0 };
  await importFile(await writeSave('city-native-pedestrian-impact', {
    ...street, x: 29, z: -48, yaw: Math.PI, cameraYaw: Math.PI / 2, cameraPitch: .29,
    driving: { ...car, x: 29, z: -53.2, yaw: 0, speed: 0, occupied: false, rigid: {
      y: .54, steering: 0, orientation: { x: 0, y: 0, z: 0, w: 1 },
      velocity: { x: 0, y: 0, z: 11 }, angularVelocity: { x: 0, y: 0, z: 0 },
    } },
  }));
  const collision = await waitFor('a street impact creates independently moving body segments', async () => {
    const state = await probe();
    const body = state.pedestrianPhysics;
    return body && body.directions && body.mode !== 'standing' && state;
  }, 45000);
  assert.ok(Object.keys(collision.pedestrianPhysics.directions).length >= 10);
  await capture('city-rigid-articulated-pedestrian');
  try {
    const recovering = await waitFor('the body settles or starts getting up after the impact', async () => {
      const state = await probe();
      return (state.pedestrianPhysics?.mode !== 'falling' || state.tick - collision.tick >= 420) && state;
    },90000);
    if (recovering.pedestrianPhysics?.mode === 'falling') {
      const { position } = recovering.pedestrianPhysics;
      const shell = recovering.cityPhysics.vehicles.find(body =>
        body.id === `owned/${opening.driving.vehicleId}` &&
        Math.hypot(body.position.x - position.x, body.position.z - position.z) < 3);
      if (shell) {
        const dx = position.x - shell.position.x, dz = position.z - shell.position.z;
        const sin = Math.sin(recovering.cameraYaw), cos = Math.cos(recovering.cameraYaw);
        const forward = sin * dx + cos * dz, left = cos * dx - sin * dz;
        const direction = Math.abs(forward) >= Math.abs(left) ?
          (forward > 0 ? ['KeyW','w',87] : ['KeyS','s',83]) : (left > 0 ? ['KeyA','a',65] : ['KeyD','d',68]);
        await holdKey(...direction, () => waitFor('normal movement crawls free of the car', async () => {
          const pose = (await probe()).pedestrianPhysics;
          return pose && (pose.mode === 'rising' || pose.mode === 'standing' ||
            Math.hypot(pose.position.x - position.x,pose.position.z - position.z) > 1.5);
        },90000));
      }
    }
    await waitFor('the impacted player stands again', async () => (await probe()).pedestrianPhysics?.mode === 'standing', 90000);
  } catch (error) {
    const { tick, pedestrianPhysics, driving, cityPhysics } = await probe();
    const nearby = pedestrianPhysics ? (cityPhysics?.vehicles ?? []).filter(({ position }) =>
      Math.hypot(position.x - pedestrianPhysics.position.x, position.z - pedestrianPhysics.position.z) < 4) : [];
    console.log('CITY_RECOVERY_STALL ' + JSON.stringify({ tick, pedestrianPhysics, driving,
      impactTick: collision.tick, nearby }));
    await capture('city-rigid-pedestrian-recovery-timeout');
    throw error;
  }
  await pause();
  const memorial = { x: 78.2491, z: -115.3351, yaw: .176 };
  // The mapped south plinth starts 1.2 m along the side from the middle figure.
  const sideX = .43 - 5.62 / 2 - .65, sideZ = -13.2 - 1.2;
  const mantleStart = {
    x: memorial.x + sideX * Math.cos(memorial.yaw) + sideZ * Math.sin(memorial.yaw),
    z: memorial.z - sideX * Math.sin(memorial.yaw) + sideZ * Math.cos(memorial.yaw),
    yaw: memorial.yaw + Math.PI / 2,
  };
  await importFile(await writeSave('city-memorial-side-plinth', {
    ...street, ...mantleStart, cameraYaw: mantleStart.yaw, cameraPitch: .23,
  }));
  const base = await waitFor('standing on the memorial approach', async () => {
    const frame = (await probe()).pedestrianPhysics;
    return frame?.grounded && frame;
  }, 25000);
  await holdKey('ShiftLeft', 'Shift', 16, () => holdKey('KeyW', 'w', 87, async () => {
    await waitFor('approach the reachable memorial edge by walking', async () => {
      const state = await probe();
      return separation(state, mantleStart) >= .26;
    }, 35000);
    await key('Space', ' ', 32);
    const grasp = await waitFor('jump grabs the stone edge', async () => (await probe()).pedestrianPhysics?.mantle, 35000);
    assert.ok(grasp.edge.y > base.foot.y + 1);
  }));
  await capture('city-rigid-memorial-mantle');
  const top = await waitFor('mantle puts both feet on the measured upper plinth', async () => {
    const body = (await probe()).pedestrianPhysics;
    return body && !body.mantle && body.grounded && Math.abs(body.foot.y - 1.83) < .08 && body;
  }, 50000);
  console.log('CITY_MEMORIAL_MANTLE ' + JSON.stringify({ start: base.foot, landed: top.foot }));
  await capture('city-rigid-memorial-mantle-landed');
  await key('KeyC','c',67);
  const crouched = await waitFor('C crouches while the outside camera still frames the player on the upper plinth',async()=>{
    const state=await probe(), foot=state.pedestrianPhysics?.foot, eye=state.cameraPosition;
    return state.squatting && foot && eye && Math.abs(foot.y-1.83)<.08 &&
      Math.hypot(eye[0]-foot.x,eye[2]-foot.z)>1.13 && state;
  },35000);
  console.log('CITY_MEMORIAL_SQUAT '+JSON.stringify({foot:crouched.pedestrianPhysics.foot,eye:crouched.cameraPosition}));
  await capture('city-rigid-memorial-squat');
  await pause();
  await mouse('settings');
  const debugWasOn=await evaluate("document.querySelector('#diagnostics-setting').checked");
  if (!debugWasOn) await mouse('diagnostics-setting');
  await mouse('settings');
  const flipped={y:1.1,steering:0,orientation:{x:Math.sin(car.yaw/2),y:0,z:Math.cos(car.yaw/2),w:0},
    velocity:{x:0,y:0,z:0},angularVelocity:{x:0,y:0,z:0}};
  await importFile(await writeSave('city-inverted-occupied',{...street,x:car.x,z:car.z,yaw:car.yaw,
    driving:{...car,occupied:true,speed:0,rigid:flipped}}));
  const overturned=() => probe().then(s=>s.cityPhysics?.vehicles.find(v=>v.id==='owned/'+car.vehicleId));
  await waitFor('the occupied overturned sedan is stationary on its roof',async()=>{
    const v=await overturned();return v && v.upright<-.8 && Math.hypot(v.velocity.x,v.velocity.y,v.velocity.z)<.3;
  },35000);
  await key('KeyE','e',69);
  await waitFor('E leaves the player standing on the street beside the overturned sedan',async()=>{
    const state=await probe();return !state.driving.occupied && state.pedestrianPhysics?.grounded;
  },35000);
  await capture('city-rigid-overturned-egress');
  await key('KeyP','p',80);
  await waitFor('P pushes the sedan onto its tyres',async()=>{
    const v=await overturned();return v && v.upright>.87 && v.wheels.filter(w=>w.planted).length>=3;
  },45000);
  await capture('city-rigid-debug-righted');
  if (!debugWasOn) {
    await pause();await mouse('settings');await mouse('diagnostics-setting');await mouse('settings');await mouse('start');
  }

  await pause();
  // The stock urban service vehicle uses its actual timetable and full city collision geometry.
  const stop={x:52.36,z:103.57,yaw:.17302037731072448};
  const ux=Math.cos(stop.yaw),uz=-Math.sin(stop.yaw), approachYaw=stop.yaw+Math.PI/2;
  const crash={x:stop.x-7*ux+.55*Math.sin(stop.yaw),z:stop.z-7*uz+.55*Math.cos(stop.yaw),yaw:approachYaw};
  const incoming=110/3.6;
  await importFile(await writeSave('city-side-impact-route-8',{...street,...crash,cameraYaw:approachYaw,
    driving:{...car,...crash,speed:incoming,occupied:true,rigid:{y:.59,steering:0,
      orientation:{x:0,y:Math.sin(approachYaw/2),z:0,w:Math.cos(approachYaw/2)},
      velocity:{x:incoming*ux,y:0,z:incoming*uz},angularVelocity:{x:0,y:0,z:0}}}}));
  const busHit=await waitFor('the live route 8 bus takes the side strike and shifts across the road',async()=>{
    const state=await probe(),bus=state.cityPhysics?.vehicles.find(v=>v.id==='service/bus-8-tsvetnoy');
    if (!bus || bus.impulse<10000) return false;
    const slide=(bus.position.x-stop.x)*ux+(bus.position.z-stop.z)*uz;
    return slide>.4 && {slide,impulse:bus.impulse,position:bus.position};
  },45000);
  console.log('CITY_ROUTE8_HIGH_SPEED_IMPACT '+JSON.stringify(busHit));
  await capture('city-rigid-service-bus-impact');
  await pause();
  // Look back at the actual service stop and approach the front of the coach.
  // Record signed velocities at animation frames so the first recoil is retained.
  const heading=stop.yaw+Math.PI;
  const frontYaw=Math.atan2(Math.sin(heading),Math.cos(heading)), fx=Math.sin(frontYaw), fz=Math.cos(frontYaw);
  const startGap=23;
  const front={x:stop.x-startGap*fx+.25*Math.cos(stop.yaw),z:stop.z-startGap*fz-.25*Math.sin(stop.yaw),yaw:frontYaw};
  await evaluate(`(() => {
    const measure=window.nskFrontImpact={approach:0,recoil:0,busSpeed:0,impulse:0,seen:false};
    const end=performance.now()+90000;
    function sample(){
      const state=window.nskProbe?.(),fleet=state?.cityPhysics?.vehicles;
      if (state?.phase==='walk' && fleet && state.driving?.occupied) {
        const sedan=fleet.find(v=>v.id===${JSON.stringify('owned/'+car.vehicleId)});
        const bus=fleet.find(v=>v.id==='service/bus-8-tsvetnoy');
        if(sedan && bus && Math.hypot(sedan.position.x-${stop.x},sedan.position.z-${stop.z})<30){
          const directionSpeed=sedan.velocity.x*${fx}+sedan.velocity.z*${fz};
          if(directionSpeed>20) measure.seen=true;
          if(measure.seen){
            measure.approach=Math.max(measure.approach,directionSpeed);
            measure.impulse=Math.max(measure.impulse,bus.impulse);
            if(bus.impulse>10000){
              measure.recoil=Math.max(measure.recoil,-directionSpeed);
              measure.busSpeed=Math.max(measure.busSpeed,bus.velocity.x*${fx}+bus.velocity.z*${fz});
            }
          }
        }
      }
      if(performance.now()<end && (measure.recoil<.65||measure.busSpeed<2)) requestAnimationFrame(sample);
    }
    requestAnimationFrame(sample);
  })()`);
  await importFile(await writeSave('city-front-impact-route-8',{...street,...front,cameraYaw:frontYaw,
    driving:{...car,...front,speed:incoming,occupied:true,rigid:{y:.59,steering:0,
      orientation:{x:0,y:Math.sin(frontYaw/2),z:0,w:Math.cos(frontYaw/2)},
      velocity:{x:incoming*fx,y:0,z:incoming*fz},angularVelocity:{x:0,y:0,z:0}}}}));
  const frontHit=await holdKey('KeyW','w',87,()=>waitFor('W drives into the front of route 8 and the sedan recoils',
    async()=>{const m=await evaluate('window.nskFrontImpact');return m.approach>25&&m.recoil>.65&&m.busSpeed>2&&m;},45000));
  console.log('CITY_ROUTE8_FRONTAL_RECOIL '+JSON.stringify(frontHit??await evaluate('window.nskFrontImpact')));
  await capture('city-rigid-service-bus-frontal-recoil');
  await pause();
  const low = { y: -0.23, steering: 0,
    orientation: { x: 0, y: Math.sin(car.yaw / 2), z: 0, w: Math.cos(car.yaw / 2) },
    velocity: { x: 0, y: 0, z: 0 }, angularVelocity: { x: 0, y: 0, z: 0 } };
  await importFile(await writeSave('city-native-low-parked-car', { ...street, ...near, cameraYaw: car.yaw - Math.PI / 2,
    driving: { ...car, speed: 0, occupied: false, rigid: low } }));
  const parked = await waitFor('the low imported car recovers four finite wheels before entering', async () => {
    const { cityPhysics } = await probe();
    const body = cityPhysics.vehicles.find(vehicle => vehicle.id === `owned/${car.vehicleId}`);
    return body?.wheels.length === 4 && body.wheels.every(wheel => wheel.planted && wheel.y > -0.55 && wheel.y < -0.08 &&
      [wheel.x, wheel.y, wheel.z, wheel.roll, wheel.steering].every(Number.isFinite)) && body;
  }, 30000);
  await capture('city-rigid-wheels');
  await key('KeyE', 'e', 69);
  await waitFor('seat in the city starter sedan', async () => (await probe()).driving.occupied, 30000);
  const moved = await holdKey('KeyW', 'w', 87, () => waitFor('normal city W moves a native chassis', async () => {
    const state = await probe(), body = state.physicalDrive;
    return body && body.speed > 4 && Math.hypot(body.position.x - car.x, body.position.z - car.z) > 3 && state;
  }, 45000)).catch(async error => {
    const state = await probe();
    throw new Error(`${error.message}: ${JSON.stringify({ drive: state.driving, body: state.physicalDrive,
      terrain: state.cityPhysics?.terrain, engine: state.vehicleTelemetry })}`, { cause: error });
  });
  assert.ok(moved.cityPhysics.ticks > 0);
  assert.ok(moved.cityPhysics.terrain.triangles > 1000);
  assert.ok(moved.cityPhysics.vehicles.some(body => body.id.startsWith('ambient/')));
  const engineAudio = await audio.signal('native city engine');
  await capture('city-rigid-driving');
  await holdKey('Space', ' ', 32, () => waitFor('the native sedan brakes through its supports', async () =>
    Math.abs((await probe()).driving.speed) < 0.25, 35000));
  await pause();
  const checkpoint = await save();
  assert.ok(checkpoint.snapshot.driving.rigid.orientation);
  await importFile(checkpoint.filename);
  const restored = await probe();
  assert.deepEqual(restored.restoredDriving.rigid, checkpoint.snapshot.driving.rigid);
  await pause();
  const operaYaw = 0.154, localX = -82.7, localZ = 1.1, wallYaw = Math.PI / 2 + operaYaw;
  const wallStart = { x: 288.6633 + localX * Math.cos(operaYaw) + localZ * Math.sin(operaYaw),
    z: -155.0322 - localX * Math.sin(operaYaw) + localZ * Math.cos(operaYaw), yaw: wallYaw, cameraYaw: wallYaw };
  await importFile(await writeSave('city-native-wall-jump', { ...street, ...wallStart }));
  await waitFor('capsule stands on the Opera entrance landing', async () => (await probe()).pedestrianPhysics?.grounded, 25000);
  await key('KeyR', 'r', 82);
  const wallJump = await holdKey('KeyW', 'w', 87, async () => {
    await key('Space', ' ', 32);
    const jump = await waitFor('normal Space starts a sprint jump', async () => {
      const state = await probe();
      return state.pedestrianPhysics?.airborne && state.walkingFeet > 1.12 && state;
    }, 25000);
    const grounded = await waitFor('contact with the entrance wall ends in an upright grounded player', async () => {
      const state = await probe(), body = state.pedestrianPhysics;
      return body?.grounded && body.mode === 'standing' && state.tick > jump.tick + 18 &&
        separation(state, wallStart) > 2 && state;
    }, 35000);
    for (const state of [jump, grounded]) {
      const { angularVelocity, rotation } = state.pedestrianPhysics;
      assert.ok(Math.hypot(angularVelocity.x, angularVelocity.y, angularVelocity.z) < 0.01);
      assert.ok(Math.hypot(rotation.x, rotation.z) < 0.001);
    }
    return grounded;
  });
  await capture('city-rigid-wall-jump');
  await pause();
  const { bus } = await readAsset('world/p3/transit.json');
  const [[x,z],[nextX,nextZ]] = bus.path;
  const yaw = Math.atan2(nextX - x, nextZ - z), [exitX, exitZ] = bus.stops[0].boarding;
  const rear = { x: x - 11.4 * Math.sin(yaw), z: z - 11.4 * Math.cos(yaw), yaw };
  const { rigid: _initialRigid, ...legacyCar } = car;
  const hitSave = { ...street, ...rear, cameraYaw: yaw,
    driving: { ...legacyCar, ...rear, occupied: true, speed: 13.8 },
    passenger: { ...opening.passenger, bus: { x, z, yaw, speed: 0, steer: 0, remainder: 0, occupied: false, handover: 1,
      signal: 0, driverExit: { x: exitX, z: exitZ, yaw } } } };
  const beforeImpact = (await audio.read()).impact;
  await importFile(await writeSave('city-native-bus-contact', hitSave));
  const struck = await holdKey('KeyW', 'w', 87, () => waitFor('a dynamic city bus receives a collision impulse', async () => {
    const state = await probe();
    const body = state.cityPhysics.vehicles.find(vehicle => vehicle.id === `service/${bus.id}`);
    return body?.mass === 11200 && body.impulse > 200 && Math.hypot(body.position.x - x, body.position.z - z) > 0.045 && body;
  }, 45000));
  const impactAudio = await audio.event('impact', beforeImpact);
  await capture('city-rigid-bus-contact');
  await pause();
  const settled = checkpoint.snapshot.driving;
  const lift = { ...settled.rigid, y: settled.rigid.y + 3.2,
    velocity: { x: 0, y: 0.8, z: 0 }, angularVelocity: { x: 0.1, y: 0.2, z: 6.2 } };
  await importFile(await writeSave('city-native-airborne', { ...checkpoint.snapshot, driving: { ...settled, rigid: lift } }));
  const airborne = await waitFor('ordinary city continues a saved roll in free flight', async () => {
    const state = await probe(), frame = state.physicalDrive;
    return frame && frame.upright < 0.25 && frame.position.y > settled.rigid.y + 0.8 && !frame.wheels.some(wheel => wheel.planted) && frame;
  }, 35000);
  await capture('city-rigid-airborne');
  await pause();
  const region = await readAsset('world/region/manifest.json');
  const bridge = region.anchors.find(anchor => anchor.id === 'bypass-ob');
  const [bridgeX, bridgeZ] = bridge.position, bridgeYaw = 1.4064;
  const crossing = { x: bridgeX, z: bridgeZ, yaw: bridgeYaw };
  const bridgeCheckpoint = { y: -34.6152 + 0.54, steering: 0,
    orientation: { x: 0, y: Math.sin(bridgeYaw / 2), z: 0, w: Math.cos(bridgeYaw / 2) },
    velocity: { x: 0, y: 0, z: 0 }, angularVelocity: { x: 0, y: 0, z: 0 } };
  await importFile(await writeSave('city-native-bridge', { ...checkpoint.snapshot, ...crossing, cameraYaw: bridgeYaw,
    driving: { ...settled, ...crossing, speed: 0, rigid: bridgeCheckpoint } }));
  const bridgeDrive = await holdKey('KeyW', 'w', 87, () => waitFor('native sedan drives on the visible Ob bridge deck', async () => {
    const state = await probe(), frame = state.physicalDrive;
    if (!frame || !state.drawnRegionalTiles.includes(bridge.tileId) || frame.wheels.some(wheel => !wheel.planted)) return;
    const height = frame.position.y - state.walkingGround;
    return height > 0.35 && height < 0.80 && frame.speed > 3 &&
      Math.hypot(frame.position.x - bridgeX, frame.position.z - bridgeZ) > 3 && state;
  }, 60000));
  await capture('city-rigid-bypass-ob');
  console.log('CITY_RIGID_RUNTIME ' + JSON.stringify({ ticks: moved.cityPhysics.ticks, vehicles: moved.cityPhysics.actors,
    parkedWheels: parked.wheels, wallJump: { foot: wallJump.walkingFeet, mode: wallJump.pedestrianPhysics.mode },
    peakVehicles: moved.cityPhysics.peakVehicles, terrain: moved.cityPhysics.terrain, speed: moved.physicalDrive.speed,
    suspension: moved.physicalDrive.wheels, bus: { mass: struck.mass, impulse: struck.impulse,
      displaced: Math.hypot(struck.position.x - x, struck.position.z - z), rotation: struck.rotation },
    airborne: { position: airborne.position, rotation: airborne.rotation, spin: airborne.spin },
    bridge: { tile: bridge.tileId, position: bridgeDrive.physicalDrive.position, ground: bridgeDrive.walkingGround,
      speed: bridgeDrive.physicalDrive.speed },
    engineRms: engineAudio.rms, impactRms: impactAudio.rms,
    jsHeapBytes: await evaluate('performance.memory?.usedJSHeapSize ?? null'), browserMemory: await memory?.report() }));
}

async function checkRigid({ send, evaluate, holdKey, key }) {
  const probe = () => evaluate('window.nskRigidProbe?.()');
  const vehicle = async id => (await probe()).vehicles.find(item => item.id === id);
  const select = (id, value) => evaluate(`(() => {
    const element = document.getElementById(${JSON.stringify(id)});
    element.value = ${JSON.stringify(value)};
    element.dispatchEvent(new Event('change'));
  })()`);
  await waitFor('rigid yard draws', () => evaluate("document.body?.classList.contains('rigid-ready')"), 60000);
  if (process.env.NSK_RIGID_CHARACTER === '1') {
    const capture = async phase => {
      const frame = await send('Page.captureScreenshot',{format:'png'},60000);
      assert.ok(frame.data.length>6000);
      if (process.env.NSK_BROWSER_CAPTURES) {
        await fs.mkdir(process.env.NSK_BROWSER_CAPTURES,{recursive:true});
        await fs.writeFile(path.join(process.env.NSK_BROWSER_CAPTURES,phase+'.png'),frame.data,'base64');
      }
    };
    await select('layout','crossing');
    await select('target','pedestrian');
    await holdKey('KeyD','d',68,()=>waitFor('pedestrian crosses the sedan lane',async () =>
      (await probe()).pedestrian.position.z < 13.72,30000));
    await capture('01-on-foot');
    for (const [phase,mode] of [['02-falling','falling'],['03-rising','rising'],['04-standing','standing']]) {
      await waitFor('physical character '+mode,async () => (await probe()).pedestrian.mode === mode,90000);
      await capture(phase);
    }
    return;
  }
  await waitFor('four grounded sedan wheels', async () => (await vehicle('sedan')).wheels.every(wheel => wheel.planted), 30000);
  const initial = await vehicle('sedan');
  await holdKey('KeyW', 'w', 87, () => waitFor('rigid sedan responds to W', async () => {
    const state = await vehicle('sedan');
    return state.position.z - initial.position.z > 6 && state.velocity.z > 5;
  }, 30000));
  await holdKey('Space', ' ', 32, () => waitFor('rigid sedan brakes', async () => Math.abs((await probe()).speed) < 0.24, 30000));
  const parked = await vehicle('sedan');
  await select('target', 'bus');
  const bus = await vehicle('bus');
  assert.ok(bus.mass > parked.mass * 7);
  await holdKey('KeyW', 'w', 87, () => waitFor('rigid bus responds to W', async () =>
    bus.position.z - (await vehicle('bus')).position.z > 2.0, 30000));
  assert.ok(Math.abs((await vehicle('sedan')).position.z - parked.position.z) < 1, 'switching owner did not reset the parked body');
  await select('target', 'pedestrian');
  const ped = (await probe()).pedestrian.position;
  await holdKey('KeyW', 'w', 87, () => waitFor('the dynamic pedestrian responds to W', async () => {
    const state = (await probe()).pedestrian;
    return state.mode === 'standing' && Math.hypot(state.position.x - ped.x, state.position.z - ped.z) > 1.2;
  }, 30000));
  await key('Escape', 'Escape', 27);
  const paused = await probe();
  await delay(100);
  assert.ok(paused.paused && (await probe()).ticks === paused.ticks);
  await key('Escape', 'Escape', 27);
  await select('target', 'sedan');
  await select('layout', 'ramp');
  await holdKey('KeyW', 'w', 87, () => waitFor('W sends the sedan off the physical ramp', async () => {
    const state = await vehicle('sedan');
    return state.position.y > 1.1 && state.wheels.every(wheel => !wheel.planted);
  }, 35000));
  const air = await vehicle('sedan');
  const frame = await send('Page.captureScreenshot', { format: 'png' }, 60000);
  assert.ok(frame.data.length > 6000, 'rendered yard screenshot is empty');
  if (process.env.NSK_BROWSER_CAPTURES) {
    await fs.mkdir(process.env.NSK_BROWSER_CAPTURES, { recursive: true });
    await fs.writeFile(path.join(process.env.NSK_BROWSER_CAPTURES, 'rigid-airborne.png'), frame.data, 'base64');
  }
  console.log('RIGID_BROWSER ' + JSON.stringify({ startedWithGroundedWheels: 4, sedanKg: parked.mass, busKg: bus.mass,
    airborne: { position: air.position, rotation: air.rotation, velocity: air.velocity, wheels: air.wheels } }));
}

async function checkSurvey(send, evaluate, url) {
  await send('Page.navigate', { url: url + '?survey=1&x=112&z=-192.33&height=220&heading=358&pitch=-90&hfov=60&span=158.7' });
  await waitFor('survey surface', () => evaluate("document.documentElement?.dataset.survey === 'ready'", 60000), 60000);
  const surveyFrames = new Set();
  const profileVisual = process.env.NSK_PROFILE_VISUAL_OUTPUT;
  if (profileVisual) await fs.mkdir(profileVisual, { recursive: true });
  for (const pose of [
    { x:112, z:-192.33, height:220, heading:358, pitch:-90, hfov:60, span:158.7 },
    { x:292.2, z:-153.6, height:195, heading:357, pitch:-90, hfov:58, span:201 },
    { x:202.2, z:-140.78, height:1.75, heading:270, pitch:0, hfov:94 },
  ]) {
    await evaluate('window.nskSetSurveyPose(' + JSON.stringify(pose) + ')', 60000);
    const frame = await send('Page.captureScreenshot', { format: 'png' }, 60000);
    assert.ok(frame.data.length > 5000, 'Empty survey frame');
    surveyFrames.add(require('node:crypto').createHash('sha256').update(frame.data, 'base64').digest('hex'));
    if (profileVisual) await fs.writeFile(path.join(profileVisual, `view-${surveyFrames.size}.png`), Buffer.from(frame.data, 'base64'));
  }
  assert.equal(surveyFrames.size, 3, 'Moving the survey camera must change the rendered frame');
  if (profileVisual) return;
  if (process.env.NSK_BROWSER_CAPTURES) {
    await fs.mkdir(process.env.NSK_BROWSER_CAPTURES, { recursive: true });
    for (const [name, pose] of [
      ['square-arcade-player-height', { x: -95.6, z: -216.6, height: 1.7, heading: 20, pitch: 1, hfov: 94 }],
      ['square-bulgarian-frontage', { x: -98, z: -190, height: 1.7, heading: 334, pitch: 14, hfov: 96 }],
    ]) {
      await evaluate('window.nskSetSurveyPose(' + JSON.stringify(pose) + ')', 60000);
      const frame = await send('Page.captureScreenshot', { format: 'png' }, 60000);
      assert.ok(frame.data.length > 5000, 'Empty square frame ' + name);
      await fs.writeFile(path.join(process.env.NSK_BROWSER_CAPTURES, name + '.png'), Buffer.from(frame.data, 'base64'));
    }
  }
  await require('./ci-generic-facades.cjs')(send, evaluate);
  await require('./ci-metro-survey.cjs')(send, evaluate);
  console.log('Rendered three distinct survey views in one WebGL scene');
}

async function checkControls({ evaluate, key, holdKey, mouse, menu, send, initial: spawn }) {
  const probe = () => evaluate('window.nskProbe()');
  await waitFor('rendered game frame', async () => {
    const { calls, triangles } = await probe();
    return calls > 0 && triangles > 0;
  });
  const atlas = async (show) => {
    await key('KeyM', 'm', 77);
    await waitFor(show ? 'atlas opens' : 'atlas closes', async () => {
      const state = await probe();
      return show ? state.overlay === 'atlas' : state.overlay === null;
    });
  };
  await atlas(true);
  await waitFor('pointer unlock', () => evaluate('!document.pointerLockElement'));
  const initial = await probe();
  assert.ok(initial.atlasFollowPlayer && initial.atlasZoom > 1);
  assert.ok(Math.hypot(initial.atlasCenter[0] - initial.x, initial.atlasCenter[1] - initial.z) < 2,
    'the local atlas initially centres on the player');
  await holdKey('KeyW', 'w', 87, () => waitFor('W jogs with the atlas open', async () => {
    const state = await probe();
    return state.overlay === 'atlas' && state.tick > initial.tick && state.speed > 3 &&
      Math.hypot(state.x - initial.x, state.z - initial.z) > 0.2;
  }));
  await mouse('bigmap', { wheel: -280 });
  await waitFor('atlas wheel zoom', async () => (await probe()).atlasZoom > initial.atlasZoom);
  await mouse('bigmap');
  await key('ArrowRight', 'ArrowRight', 39);
  await waitFor('atlas keyboard pan', async () => {
    const state = await probe();
    return !state.atlasFollowPlayer && state.atlasCenter[0] > initial.atlasCenter[0];
  });
  await mouse('map-player');
  await waitFor('atlas finds player', async () => {
    const state = await probe();
    return Math.hypot(state.atlasCenter[0] - state.x, state.atlasCenter[1] - state.z) < 2;
  });
  const atlasPixels = () => evaluate(`(() => {
    const canvas = document.getElementById('bigmap');
    const bytes = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    let hash = 2166136261;
    for (let index = 0; index < bytes.length; index++) hash = Math.imul(hash ^ bytes[index], 16777619);
    return hash;
  })()`);
  const initialAtlas = await atlasPixels();
  await mouse('atlas-bus-routes');
  await waitFor('public bus route layer is visible', async () =>
    (await evaluate("document.querySelector('#atlas-bus-routes').getAttribute('aria-pressed')")) === 'true' &&
      (await atlasPixels()) !== initialAtlas);
  if (process.env.NSK_BROWSER_CAPTURES) {
    const screenshot = await send('Page.captureScreenshot', { format: 'png' }, 60000);
    await fs.mkdir(process.env.NSK_BROWSER_CAPTURES, { recursive: true });
    await fs.writeFile(path.join(process.env.NSK_BROWSER_CAPTURES, 'atlas-bus-routes.png'), Buffer.from(screenshot.data, 'base64'));
  }
  await mouse('atlas-bus-routes');
  assert.equal(await evaluate("document.querySelector('#atlas-bus-routes').getAttribute('aria-pressed')"), 'false');
  await mouse('map-overview');
  await waitFor('atlas overview shows the province', async () => {
    const state = await probe();
    return state.atlasZoom === 1 && !state.atlasFollowPlayer && state.atlasCenter[0] < -100_000;
  });
  await atlas(false);
  await atlas(true);
  await waitFor('reopened atlas returns to the player', async () => {
    const state = await probe();
    return state.atlasFollowPlayer && Math.hypot(state.atlasCenter[0] - state.x, state.atlasCenter[1] - state.z) < 2;
  });
  await atlas(false);
  assert.equal(await evaluate("document.querySelector('#current-location').checkVisibility()"), true);
  await waitFor('jogging stops', async () => (await probe()).speed === 0);
  await mouse('minimap', { wheel: -280 });
  await waitFor('minimap wheel zoom', async () => (await probe()).minimapZoom > initial.minimapZoom);
  await mouse('world', { wheel: 280 });
  await waitFor('camera wheel zoom', async () => (await probe()).cameraDistance < initial.cameraDistance);
  await holdKey('ShiftLeft', 'Shift', 16, () => holdKey('KeyW', 'w', 87, () =>
    waitFor('Shift slows W to a walk', async () => {
      const state = await probe();
      return state.speed > 1.4 && state.speed < 1.65;
    })));
  await waitFor('walking stops', async () => (await probe()).speed === 0);

  // Observe the canvas transform after orbiting the camera without walking.
  const beforeOrbit = await probe();
  await holdKey('ArrowRight', 'ArrowRight', 39, () => waitFor('camera orbits on ArrowRight', async () =>
    Math.abs((await probe()).cameraYaw - beforeOrbit.cameraYaw) > 0.1));
  const orbit = await probe();
  assert.equal(orbit.yaw, beforeOrbit.yaw);
  assert.ok(Math.abs(orbit.cameraYaw - beforeOrbit.cameraYaw) > 0.1, 'camera should orbit independently');
  await evaluate(`(() => {
    const context = document.querySelector('#bigmap').getContext('2d');
    const rotate = context.rotate.bind(context);
    context.rotate = (angle) => { window.ciAtlasRotation = angle; rotate(angle); };
  })()`);
  await atlas(true);
  assert.equal(await evaluate('window.ciAtlasRotation'), Math.PI - orbit.yaw);
  await atlas(false);

  await key('Space', ' ', 32);
  await waitFor('jump leaves ground', async () => (await probe()).jumpHeight > 0);
  await waitFor('jump lands', async () => (await probe()).jumpHeight === 0);
  // The unit tests cover the full sprint and recovery intervals.
  await key('KeyR', 'r', 82);
  const sprint = await waitFor('sprint starts', async () => {
    const current = await probe();
    return current.sprintRemaining > 0 && current;
  });
  assert.ok(sprint.sprintRemaining > 10 && sprint.sprintRemaining <= 15);
  await waitFor('sprint countdown', async () => (await probe()).sprintRemaining < sprint.sprintRemaining);
  await menu();
  await mouse('settings');
  await mouse('map-transparency');
  await key('End', 'End', 35);
  for (let i = 0; i < 4; i++) await key('ArrowLeft', 'ArrowLeft', 37);
  assert.equal(await evaluate("document.querySelector('#map-transparency-value').textContent"), '60%');
  assert.equal(await evaluate("document.querySelector('#atlas').style.getPropertyValue('--map-opacity')"), '0.4');
  await mouse('diagnostics-setting');
  assert.equal(await evaluate("localStorage.getItem('nsk.diagnostics')"), 'on');
  await mouse('settings');
  await mouse('start');
  await waitFor('diagnostic HUD enabled', () => evaluate(
    "document.querySelector('#diagnostics').checkVisibility() && /X .*Z .*Y /.test(document.querySelector('#diagnostics').textContent)"));
  await menu();
  await mouse('settings');
  assert.equal(await evaluate("document.querySelector('#diagnostics-setting').checked"), true);
  await mouse('diagnostics-setting');
  assert.equal(await evaluate("localStorage.getItem('nsk.diagnostics')"), 'off');
  await mouse('settings');
  await mouse('restart');
  await mouse('restart-cancel');
  assert.ok(Math.hypot((await probe()).x - spawn.x, (await probe()).z - spawn.z) > 0.2);
  await mouse('restart');
  await mouse('restart-confirm');
  await waitFor('restart returns to original spawn', async () => {
    const state = await probe();
    return state.phase === 'walk' && separation(state, spawn) < 0.02 && state.sprintRemaining === 0;
  });
  console.log('Passed live atlas movement, jog, walk, zoom, direction, jump, sprint, settings, and restart');
}

const readAsset = async (name) => JSON.parse(await fs.readFile(path.join(root, name), 'utf8'));
const separation = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

async function checkOblast({probe,begin,pause,save,writeSave,importFile,holdKey,capture},memory) {
  const controls=JSON.parse(await fs.readFile('tests/fixtures/oblast-routes.json','utf8'));
  const opening=await probe();
  assert.equal(opening.regional.oblast.indexesFetched,0,'fresh start fetched a province index');
  await begin();await pause();
  await memory.mark('startup');
  const { rigidWalker: _nativeWalker, ...template }=(await save()).snapshot;
  const frames=new Set();
  for (const [id,control] of Object.entries(controls)) {
      await memory.mark(id);
      const [x,z]=control.position, pose={...template,x,z,yaw:control.yaw,cameraYaw:control.yaw,velocityX:0,velocityZ:0};
      await importFile(await writeSave(id,pose));
      const state=await waitFor('rendered oblast '+id,async()=>{
        const current=await probe();
        return current.drawnRegionalTiles.includes(control.tileId) && separation(current,pose)<1 && current;
      },60000);
      const frame=await capture('oblast-'+id);
      frames.add(frame.sha256);
      assert.ok(state.regional.resident.length<=4 && state.regional.failures===0);
      assert.equal(state.centralDetail,false,'distant checkpoints must release the central scene');
      await holdKey('KeyW','w',87,()=>waitFor('walking in '+id,async()=>separation(await probe(),pose)>1,60000));
      await pause();
    }
    const state=await probe();
    assert.ok(state.regional.oblast.rangeResponses>0 && state.regional.oblast.peakIndexPages<=8);
    assert.equal(frames.size,Object.keys(controls).length);
    await memory.mark('return-to-city');
    await importFile(await writeSave('oblast-return-to-city',template));
    await waitFor('return to the native city detail',async()=>{
      const current=await probe();
      return current.centralDetail && separation(current,template)<.3 && current.pedestrianPhysics?.grounded;
    });
    await capture('oblast-return-to-city');
    const {peakKiB:peak,samples,peakStage,peakByRoleKiB,stages}=await memory.report();
    const peakByRoleMiB = Object.fromEntries(Object.entries(peakByRoleKiB ?? {}).map(([k,v]) => [k, +(v/1024).toFixed(1)]));
    const stagesMiB = Object.fromEntries(Object.entries(stages ?? {}).map(([k,v]) => [k, +(v/1024).toFixed(1)]));
    console.log(JSON.stringify({scenario:'oblast',chromeTreePeakSampledPssMiB:peak/1024,memorySamples:samples,peakStage,peakByRoleMiB,stagesMiB,regional:state.regional}));
    if(process.platform==='linux')assert.ok(peak>0 && peak<=2*1024*1024,'Chrome tree PSS KiB '+peak);
}

async function checkDiagnostics({ probe, begin, key, pause, save, writeSave, importFile, selectFile,
  evaluate, mouse, capture, failAssetOnce, resize, issues }) {
  await begin();
  assert.ok(!(await probe()).diagnosticsEnabled);
  await key('KeyR', 'r', 82);
  await waitFor('ordinary sprint is timed', async () => {
    const state = await probe();
    return state.sprintRemaining > 0 && state.sprintRemaining < 15;
  });
  await pause();
  await mouse('settings');
  await mouse('diagnostics-setting');
  assert.equal(await evaluate("localStorage.getItem('nsk.diagnostics')"), 'on');
  await mouse('settings');
  await begin();
  await key('KeyR', 'r', 82);
  const sprintStart = await probe();
  await waitFor('unlimited sprint survives the normal 15-second budget', async () => {
    const state = await probe();
    return state.tick >= sprintStart.tick + 16 * 60 && state.sprintRemaining === 15 && state.sprintRecovery === 0;
  }, 200000);
  await waitFor('numeric FPS on the debug HUD', () => evaluate(
    "/FPS [0-9]+\\.[0-9]/.test(document.querySelector('#diagnostics').textContent)"));
  await capture('debug-fps');
  await key('KeyP', 'p', 80);
  const centered = async () => {
    const state = await probe();
    return state.atlasFollowPlayer && Math.hypot(state.atlasCenter[0] - state.x, state.atlasCenter[1] - state.z) < 2;
  };
  await key('KeyM', 'm', 77);
  await waitFor('local atlas starts centred', centered);
  await resize(960, 690);
  await waitFor('local atlas stays centred after resizing', centered);
  await mouse('map-overview');
  await waitFor('explicit province overview', async () => (await probe()).atlasZoom === 1);
  await mouse('map-player');
  await waitFor('city atlas recentres explicitly', centered);
  await key('KeyM', 'm', 77);
  await pause();
  const opening = (await save()).snapshot;
  assert.equal(opening.sprintRemaining, 0, 'game saves never store an unlimited sprint');
  assert.equal(opening.sprintRecovery, 0);
  const initial = (await save('save-debug', '.nsk-debug.json')).snapshot;
  assert.ok(initial.events.entries.some(event => event.kind === 'startup' && event.data.action === 'ready'));
  assert.ok(initial.events.operations['save/export'] >= 1);
  await mouse('settings');
  await mouse('diagnostics-setting');
  await evaluate(`(() => {
    for (let i = 0; i < 600; i++)
      dispatchEvent(new ErrorEvent('error', { error: new TypeError('Failed to fetch Bearer diagnostic-test-private-value') }));
  })()`);
  await mouse('diagnostics-setting');
  await mouse('settings');

  const manifest = await readAsset('world/region/manifest.json');
  const routes = JSON.parse(await fs.readFile('tests/fixtures/regional-routes.json', 'utf8'));
  const anchor = manifest.anchors.find(anchor => anchor.id === 'tolmachevo');
  const tile = manifest.tiles.find(tile => tile.id === anchor.tileId);
  const [x, z] = routes.tolmachevo.points.at(-1);
  const { rigidWalker: _rigidWalker, ...standing } = opening;
  const regionalFile = await writeSave('debug-regional', { ...standing, x, z, velocityX: 0, velocityZ: 0 });
  const expectedFailure = failAssetOnce('world/region/' + tile.url);
  await selectFile(regionalFile);
  await waitFor('first regional load failure is handled by the file dialog', async () => {
    const state = await probe();
    return state.regional.failures >= 1 && state.saveImportError;
  }, 60000);
  await waitFor('injected fault appears in Chromium network evidence', () => issues.includes(expectedFailure));
  issues.splice(issues.indexOf(expectedFailure), 1);
  await importFile(regionalFile);
  await waitFor('successful retry visibly renders the regional tile', async () => {
    const state = await probe();
    return state.drawnRegionalTiles.includes(anchor.tileId) && state.regional.fetched > 0;
  }, 60000);
  await evaluate(`(() => {
    const privateText = 'diagnostic-test-private-value';
    dispatchEvent(new ErrorEvent('error', { error: new TypeError(privateText), message: privateText }));
    dispatchEvent(new PromiseRejectionEvent('unhandledrejection', {
      promise: Promise.resolve(), reason: new RangeError(privateText),
    }));
    const extension = document.querySelector('#world').getContext('webgl2').getExtension('WEBGL_lose_context');
    extension.loseContext();
  })()`);
  await waitFor('error screen can export the log', () => evaluate("document.querySelector('#save-debug-error').checkVisibility()"));
  const { snapshot: report } = await save('save-debug-error', '.nsk-debug.json');
  assert.equal(report.startedAt, initial.startedAt);
  assert.ok(report.durationMs > initial.durationMs);
  assert.ok(report.ticks.total >= 16 * 60 && report.ticks.restores > 0);
  assert.ok(report.timing.gameplayFrames.count > 0 && report.timing.phaseFrames > 0);
  for (const key of ['save/restore', 'stream/loaded', 'stream/failed', 'stream/retry', 'webgl/context-lost', 'debug-action/right-car'])
    assert.ok(report.events.operations[key] > 0, 'expected recorded operation: ' + key);
  assert.ok(report.events.counts.error > 0 && report.events.counts['unhandled-rejection'] > 0);
  assert.ok(report.events.retained > 512 && report.events.discarded === 0 && report.journal.failure === null);
  assert.ok(report.events.entries.some(event => event.kind === 'startup' && event.data.action === 'boot'));
  assert.ok(report.events.entries.some(event => event.data.message === 'Failed to fetch'));
  assert.ok(report.renderer.renderer && report.settings.debug);
  assert.ok(!JSON.stringify(report).includes('diagnostic-test-private-value'));
  assert.ok(report.states.kept > 1);
  if (process.env.NSK_BROWSER_CAPTURES) {
    await fs.mkdir(process.env.NSK_BROWSER_CAPTURES, { recursive: true });
    await fs.writeFile(path.join(process.env.NSK_BROWSER_CAPTURES, 'debug-session.nsk-debug.json'), JSON.stringify(report, null, 2) + '\n');
  }
  console.log('DEBUG_SESSION ' + JSON.stringify({ frames: report.timing.gameplayFrames.count, phaseFrames: report.timing.phaseFrames,
    states: report.states.kept, operations: report.events.operations, errors: report.events.counts }));
}

async function checkRegion({ probe, begin, holdKey, pause, save, writeSave, importFile, evaluate, capture }) {
  const manifest = await readAsset('world/region/manifest.json');
  const traces = JSON.parse(await fs.readFile('tests/fixtures/regional-routes.json', 'utf8'));
  const opening = await probe();
  assert.equal(opening.regional.fetchedBytes, 0, 'fresh title should only need the region index');
  await begin();
  await pause();
  const { rigidWalker: _nativeWalker, ...template } = (await save()).snapshot;
  const frames = new Set();
  for (const id of ['tolmachevo', 'akademgorodok', 'bypass-ob']) {
    const anchor = manifest.anchors.find(a => a.id === id);
    const trace = traces[id]?.points;
    const [x,z] = trace ? trace.at(-1) : anchor.position;
    const previous = trace?.at(-2);
    const yaw = previous ? Math.atan2(previous[0]-x, previous[1]-z) : 0;
    const pose = { ...template, x, z, yaw, cameraYaw: yaw, velocityX: 0, velocityZ: 0 };
    await importFile(await writeSave(id, pose));
    const state = await waitFor('visible regional terrain at ' + id, async () => {
      const p = await probe();
      return p.drawnRegionalTiles.includes(anchor.tileId) && separation(p, pose) < 1 && p;
    }, 60000);
    assert.ok(state.regional.resident.length <= 4 && state.regional.peakInFlight <= 2 && state.regional.failures === 0);
    assert.ok(Math.abs(state.walkingGround) > 1);
    const regionalHud = await evaluate("document.querySelector('#district').textContent + ' ' + document.querySelector('#location-name').textContent");
    assert.match(regionalHud, id === 'tolmachevo' ? /Толмачёво/ : id === 'akademgorodok' ? /Академгородок/ : /Северного объезда/);
    const image = await capture('region-' + id);
    frames.add(image.sha256);
    const rendering = await evaluate(`new Promise(resolve => {
      const intervals = [];
      let previous;
      function sample(time) {
        if (previous !== undefined) intervals.push(time - previous);
        previous = time;
        if (intervals.length < 12) { requestAnimationFrame(sample); return; }
        const sorted = intervals.slice().sort((a, b) => a - b);
        resolve({ frames: intervals.length, p50Ms: sorted[Math.floor((sorted.length - 1) * 0.5)],
          p95Ms: sorted[Math.ceil(sorted.length * 0.95) - 1], jsHeapBytes: performance.memory?.usedJSHeapSize ?? null });
      }
      requestAnimationFrame(sample);
    })`, 60000);
    const travelled = await holdKey('KeyW', 'w', 87, () => waitFor('walking outside the original city at ' + id,
      async () => { const metres = separation(await probe(), pose); return metres > 1.2 && metres; }, 60000));
    assert.ok(await evaluate("document.getElementById('minimap').getContext('2d').getImageData(0,0,128,128).data.some((v,i)=>i%4===0 && v>70)"));
    console.log('REGIONAL_RENDER ' + JSON.stringify({ id, x, z, groundM: state.walkingGround, travelled,
      drawn: state.drawnRegionalTiles, streaming: state.regional, rendering, image }));
    await pause();
  }
  assert.equal(frames.size, 3, 'the rendered locations must produce distinct images');
  for(const [id,x,z,yaw,tile] of [
    ['berdsk-underpass',9471.4,8216.9,.408,'r4_4'],
    ['25-let-oktyabrya',2450.02,-5279.21,-2.40,'r1_-3'],
    ['obedineniya',2233,-7271,.04,'r1_-4'],
    ['seam-warehouse',9464.49,6094.63,-.046,'r4_2']
  ]){
    const pose={...template,x,z,yaw,cameraYaw:yaw,velocityX:0,velocityZ:0};
    await importFile(await writeSave(id,pose));
    await waitFor(id,async()=>{const p=await probe();return p.drawnRegionalTiles.includes(tile) && (id!=='seam-warehouse' || p.drawnRegionalTiles.includes('r4_3')) && separation(p,pose)<2;},60000);
    await capture('region-'+id);
    await pause();
  }

  console.log('Verified normal regional save import, rendered terrain, walking and local map at three distant locations.');
}

async function checkFrameProfile({ probe, begin, key, holdKey, pause, save, writeSave, importFile, evaluate, mouse }, renderer) {
  const duration = Number(process.env.NSK_PROFILE_MS || 6000);
  assert.ok(Number.isInteger(duration) && duration >= 3000 && duration <= 125000);
  const results = {};
  const summarize = values => {
    const sorted = [...values].sort((a, b) => a - b);
    const quantile = q => sorted[Math.ceil(q * sorted.length) - 1];
    return { n: sorted.length, mean: values.reduce((a, b) => a + b, 0) / values.length,
      p50: quantile(.5), p95: quantile(.95), p99: quantile(.99), max: sorted.at(-1) };
  };
  const snapshot = async () => {
    const { x, z, speed, phase, overlay, cameraYaw, cameraPosition, cityPhysics, regional, buses, passenger, people, northFurniture } = await probe();
    return { x, z, speed, phase, overlay, cameraYaw, cameraPosition, cityPhysics, regional, people, northFurniture,
      activeBuses: buses.length, passenger: { mode: passenger.mode, zone: passenger.zone, clock: passenger.clock } };
  };
  const capture = async name => {
    const before = await snapshot();
    await evaluate('window.nskFrameProfile.start()');
    await delay(name === 'title' ? Math.max(3000, duration / 2) : duration);
    const frames = await evaluate('window.nskFrameProfile.finish()', 60000);
    assert.ok(frames.length >= 4, name + ' did not record animation frames');
    const rendered = frames.filter(frame => frame.render);
    if (name !== 'title') assert.ok(rendered.length > 0 && frames.some(frame => frame.ticks > 0), name);
    const names = new Set(frames.flatMap(frame => Object.keys(frame.phases)));
    const phases = Object.fromEntries([...names].map(phase => [phase, summarize(frames.map(frame => frame.phases[phase] ?? 0))]));
    const totals = Object.fromEntries(['calls', 'triangles', 'textures', 'geometries', 'tiles'].map(
      field => [field, rendered.length && summarize(rendered.map(frame => frame.render[field]))]));
    const gpu = rendered.flatMap(frame => frame.gpu === undefined ? [] : [frame.gpu]);
    const after = await snapshot();
    const gameTicks = frames.reduce((sum, frame) => sum + frame.ticks, 0);
    const observedNativeSteps = before.cityPhysics && after.cityPhysics
      ? after.cityPhysics.ticks - before.cityPhysics.ticks : null;
    const nativeSteps = observedNativeSteps === null ? null : gameTicks * 2;
    const tickTimings = ['simulation', 'roadTraffic', 'scheduledBuses', 'pedestrianSimulation',
      'passengerSimulation', 'rigidPrepare', 'rigidStep', 'rigidTrafficSync'];
    const msPerGameTick = gameTicks ? Object.fromEntries(tickTimings.filter(name => phases[name]).map(
      name => [name, phases[name].mean * frames.length / gameTicks])) : null;
    const summary = { before, after, frames: frames.length, rendered: rendered.length, gameTicks, nativeSteps, observedNativeSteps,
      msPerGameTick, msPerNativeStep: nativeSteps && phases.rigidStep ?
        phases.rigidStep.mean * frames.length / nativeSteps : null,
      interval: summarize(frames.slice(1).map(frame => frame.interval)),
      cpu: summarize(frames.map(frame => frame.cpu)), ticks: summarize(frames.map(frame => frame.ticks)),
      gpu: gpu.length ? summarize(gpu) : null, phases, totals };
    let geometry = null;
    if (rendered.length) {
      await evaluate('window.nskFrameProfile.requestCensus()');
      geometry = await waitFor('draw census', () => evaluate('window.nskFrameProfile.readCensus()'));
    }
    results[name] = { summary, frames, geometry };
    if (process.env.NSK_PROFILE_OUTPUT) await fs.writeFile(process.env.NSK_PROFILE_OUTPUT,
      JSON.stringify({ renderer, webgl, machine: { cpu: os.cpus()[0]?.model, platform: os.platform(), release: os.release() },
        duration, results }, null, 2));
    console.log('FRAME_PROFILE ' + JSON.stringify({ name, ...summary }));
  };
  const webgl = await evaluate(`(() => {
    const canvas = document.querySelector('#world');
    const gl = canvas.getContext('webgl2');
    return { browser: navigator.userAgent, width: canvas.width, height: canvas.height,
      gpuTimerSupported: !!gl.getExtension('EXT_disjoint_timer_query_webgl2'),
      threads: navigator.hardwareConcurrency, devicePixelRatio };
  })()`);
  await capture('title');
  await begin();
  await delay(1500);
  await capture('square');
  await key('KeyM', 'm', 77);
  await waitFor('atlas open', async () => (await probe()).overlay === 'atlas');
  await mouse('map-overview');
  await capture('atlas-region');
  await mouse('map-player');
  await capture('atlas-city');
  await key('KeyM', 'm', 77);
  await pause();
  const opening = (await save()).snapshot;
  const { rigidWalker: _body, ...standing } = opening;
  const street = { ...standing, velocityX: 0, velocityZ: 0 };
  const yaw = Math.PI / 2 + .176;
  const east = Math.cos(.176), north = Math.sin(.176);
  const memorial = { x: 78.2491 - 12.1 * east - 13 * north, z: -115.3351 + 12.1 * north - 13 * east,
    yaw, cameraYaw: yaw };
  await importFile(await writeSave('profile-memorial-approach', { ...street, ...memorial }));
  await holdKey('KeyW', 'w', 87, () => capture('memorial'));
  await pause();
  const car = street.driving;
  await importFile(await writeSave('profile-starter-door', { ...street,
    x: car.x + Math.cos(car.yaw) * 1.7, z: car.z - Math.sin(car.yaw) * 1.7 }));
  await key('KeyE', 'e', 69);
  await waitFor('drive from the starter door', async () => (await probe()).driving.occupied);
  await holdKey('KeyW', 'w', 87, () => capture('drive'));
  await pause();

  const { bus } = await readAsset('world/p3/transit.json');
  const curb = busCurbApproach(bus);
  await importFile(await writeSave('profile-bus-curb', { ...street, ...curb, cameraYaw: curb.yaw, cameraPitch: .13,
    passenger: { ...street.passenger, clock: 0 } }));
  await walkIntoServiceBus(bus, probe, holdKey);
  await capture('bus');
  await pause();

  const [x, z, heading, tile] = [9464.49, 6094.63, -.046, 'r4_2'];
  const loadStart = Date.now();
  await importFile(await writeSave('profile-region-seam', {
    ...street, x, z, yaw: heading, cameraYaw: heading, cameraPitch: .13,
  }));
  await waitFor('regional mesh from both sides of the seam', async () => {
    const state = await probe();
    return state.drawnRegionalTiles.includes(tile) && state.drawnRegionalTiles.includes('r4_3');
  }, 60000);
  console.log('PROFILE_REGION_READY ' + JSON.stringify({ importToRenderedMs: Date.now() - loadStart,
    regional: (await snapshot()).regional }));
  await holdKey('KeyW', 'w', 87, () => capture('region-seam'));
  if (process.env.NSK_PROFILE_NORTH === '1') {
    await pause();
    const { destinations } = await readAsset('world/p2/manifest.json');
    const [northX, northZ] = destinations.find(destination => destination.id === 'kalinina').position;
    // Face the raised central island from the atlas's eastern sidewalk marker.
    const northYaw = Math.atan2(-567.84 - northX, -3364.23 - northZ);
    const pose = { ...street, x: northX, z: northZ, yaw: northYaw, cameraYaw: northYaw, cameraPitch: .13 };
    await importFile(await writeSave('profile-kalinina-east-sidewalk', pose));
    assert.ok(separation(await probe(), pose) < 1, 'Profile did not reach Kalinina Square');
    await delay(1500);
    await capture('kalinina');
  }
  // The ordinary street and platform approaches were absent from the original
  // benchmark. Use the same fixture for candidate and paired baseline.
  for (const [label, stationX, stationZ, bearing] of [
    ['station-square', -1457, -717, 243.88],
    ['station-platform', -1633.18, -719.33, 68.75],
  ]) {
    await pause();
    const yaw = ((bearing + 180) % 360 - 180) * Math.PI / 180;
    const pose = { ...street, x: stationX, z: stationZ, yaw, cameraYaw: yaw, cameraPitch: .04 };
    await importFile(await writeSave('profile-' + label, pose));
    assert.ok(separation(await probe(), pose) < 2, 'Profile did not reach ' + label);
    await delay(1500);
    await capture(label);
  }
}

async function checkDriving({ probe, begin, key, holdKey, pause, save, writeSave, importFile, reset, evaluate, mouse, capture }) {
  const audio = browserAudio(evaluate, waitFor);
  const manifest = await readAsset('world/p2/manifest.json');
  const { starterCar, cellSize } = manifest;
  const spawn = await waitFor('GIS starter car', async () => (await probe()).driving);
  assert.equal(spawn.occupied, false);
  assert.ok(separation(spawn, { x: starterCar.position[0], z: starterCar.position[1] }) < 0.05);
  await begin();
  await holdKey('KeyW', 'w', 87, () => audio.event('step'));
  await pause();
  const opening = (await save()).snapshot;

  // Walk across the modeled theatre steps to the landing using the actual controls.
  const opera = { x: 288.6633, z: -155.0322, yaw: 0.154 };
  const operaApproach = (along) => ({
    x: opera.x + along * Math.cos(opera.yaw) + 1.1 * Math.sin(opera.yaw),
    z: opera.z - along * Math.sin(opera.yaw) + 1.1 * Math.cos(opera.yaw),
    yaw: Math.PI / 2 + opera.yaw,
    cameraYaw: Math.PI / 2 + opera.yaw,
  });
  const { rigidWalker: _nativeWalker, flightBase: _flightBase, jumpOrigin: _jumpOrigin, dropping: _dropping, ...oldStreetCheckpoint } = opening;
  const streetCheckpoint = { ...oldStreetCheckpoint, jumpElapsed: 0 };
  await importFile(await writeSave('opera-stair-approach', { ...streetCheckpoint, ...operaApproach(-90), velocityX: 0, velocityZ: 0 }));
  assert.ok((await probe()).walkingGround < 0.2);
  await holdKey('KeyW', 'w', 87, async () => {
    await waitFor('walker climbs the Opera House steps to the landing', async () => {
      const state = await probe();
      return Math.abs(state.walkingFeet - 0.98) < 0.025 && state.walkingGround === 0.98 && state.jumpElapsed === 0;
    }, 55000).catch(async error => {
      const state = await probe();
      throw new Error(`${error.message}: ${JSON.stringify({ x: state.x, z: state.z, feet: state.walkingFeet,
        mapY: state.walkingGround, body: state.pedestrianPhysics })}`, { cause: error });
    });
    await waitFor('Opera House entrance wall stops the walker', async () => {
      const state = await probe();
      const depth = (state.x - opera.x) * Math.cos(opera.yaw) - (state.z - opera.z) * Math.sin(opera.yaw);
      return depth > -79.95 && depth < -79.90;
    }, 55000);
  });
  await capture('opera-entrance-stairs');
  await pause();

  // Walk across the real memorial apron and jump onto its higher granite tier.
  const bearing = 0.176, east = Math.cos(bearing), north = Math.sin(bearing);
  // Use the terrace between the centre and south plinths. The separate
  // mantle case approaches the tall south plinth.
  const along = -12.1, sideways = -5.6;
  const memorial = { x: 78.2491 + along * east + sideways * north, z: -115.3351 - along * north + sideways * east,
    yaw: Math.PI / 2 + bearing, cameraYaw: Math.PI / 2 + bearing };
  const depthAt = ({ x, z }) => (x - 78.2491) * east - (z + 115.3351) * north;
  await importFile(await writeSave('memorial-walk', { ...streetCheckpoint, ...memorial, velocityX: 0, velocityZ: 0 }));
  assert.ok((await probe()).walkingGround < 0.28);
  await holdKey('KeyW', 'w', 87, async () => {
    await waitFor('walking on the memorial apron', async () => {
      const state = await probe();
      return state.walkingGround === 0.28 && Math.abs(state.walkingFeet - 0.28) < 0.025 && depthAt(state) >= -6.3;
    }, 30000).catch(async (error) => {
      const { walkingGround, walkingFeet, x, z, tick } = await probe();
      throw new Error(`${error.message}: ${JSON.stringify({ walkingGround, walkingFeet, x, z, tick })}`, { cause: error });
    });
    await key('Space', ' ', 32);
    await waitFor('jump takes off from granite', async () => {
      const state = await probe();
      return state.flightBase === 0.28 && state.walkingFeet > 0.56;
    });
    await waitFor('jump lands on the raised memorial terrace', async () => {
      const state = await probe();
      return state.jumpElapsed === 0 && state.walkingGround === 0.63 && Math.abs(state.walkingFeet - 0.63) < 0.025;
    }, 30000).catch(async error => {
      const state = await probe();
      throw new Error(`${error.message}: ${JSON.stringify({ depth: depthAt(state), ground: state.walkingGround,
        feet: state.walkingFeet, jump: state.jumpElapsed, body: state.pedestrianPhysics })}`, { cause: error });
    });
  });
  await pause();
  const terrace = await save();
  await importFile(terrace.filename).catch(async error => {
    const state = await probe();
    throw new Error(`${error.message}: ${JSON.stringify({ x: terrace.snapshot.x, z: terrace.snapshot.z,
      rigid: terrace.snapshot.rigidWalker, ground: state.walkingGround, feet: state.walkingFeet })}`, { cause: error });
  });
  await waitFor('portable save reopens at terrace height', async () => {
    const state = await probe();
    return state.phase === 'walk' && state.walkingGround === 0.63 && Math.abs(state.walkingFeet - 0.63) < 0.025;
  });
  await pause();

  // Exercise the published parked car with normal W and Space before anyone enters it.
  const parked = opening.driving;
  const cs = Math.sin(parked.yaw), cc = Math.cos(parked.yaw);
  const towardBonnet = Math.atan2(-cs, -cc);
  const front = { x: parked.x + cs * 3.17, z: parked.z + cc * 3.17, yaw: towardBonnet, cameraYaw: towardBonnet };
  const launch = await writeSave('starter-bonnet-approach', { ...streetCheckpoint, ...front, velocityX: -cs * 4.2, velocityZ: -cc * 4.2 });
  // File Apply focuses the canvas after restore and input reset, before its next tick.
  await evaluate(`(() => {
    const canvas = document.querySelector('#world');
    canvas.blur();
    canvas.addEventListener('focus', () => {
      const state = window.nskProbe();
      window.ciBonnetTakeoff = { x: state.x, z: state.z, tick: state.tick };
      window.ciBonnetTrace = [];
      for (const [code, key] of [['KeyW', 'w'], ['Space', ' ']])
        canvas.dispatchEvent(new KeyboardEvent('keydown', { code, key, bubbles: true, cancelable: true }));
      const deadline = performance.now() + 45000;
      function finishApproach() {
        const next = window.nskProbe(), trace = window.ciBonnetTrace;
        if (trace.at(-1)?.tick !== next.tick) trace.push({ tick: next.tick, x: next.x, z: next.z,
          feet: next.walkingFeet, ground: next.walkingGround, jump: next.jumpElapsed, vy: next.pedestrianPhysics?.velocity.y });
        if (next.vehicleRide?.deck === 'bonnet' || next.tick - state.tick > 90 || performance.now() >= deadline)
          canvas.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW', key: 'w', bubbles: true }));
        else requestAnimationFrame(finishApproach);
      }
      requestAnimationFrame(finishApproach);
    }, { once: true });
  })()`);
  try {
    await importFile(launch);
    const takeoff = await evaluate('window.ciBonnetTakeoff');
    assert.ok(takeoff && separation(takeoff, front) < 1e-6, 'key input entered at the restored bonnet approach');
    console.log('Parked bonnet takeoff', takeoff);
    await waitFor('bonnet jump leaves the ground', async () => {
      const state = await probe();
      return state.vehicleRide?.deck === 'bonnet' || evaluate('window.ciBonnetTrace.some(p => p.feet > p.ground + .35)');
    }, 50000).catch(async error => {
      throw new Error(`${error.message}: ${JSON.stringify(await evaluate('window.ciBonnetTrace.slice(0, 35)'))}`, { cause: error });
    });
    await waitFor('lands on the actual parked bonnet', async () => {
      const state = await probe();
      return state.vehicleRide?.deck === 'bonnet' && state.vehicleRide.vehicleId === starterCar.id && !state.driving.occupied;
    }, 45000).catch(async error => {
      throw new Error(`${error.message}: ${JSON.stringify(await evaluate('window.ciBonnetTrace.slice(0, 35)'))}`, { cause: error });
    });
  } finally {
    await evaluate("document.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW', key: 'w', bubbles: true }))");
  }
  const bonnet = await probe();
  assert.ok(bonnet.walkingFeet > bonnet.walkingGround + 0.8);
  await capture('starter-bonnet-contact');
  await pause();
  const standing = await save();
  assert.equal(standing.snapshot.vehicleDeck, 'bonnet');
  await importFile(standing.filename);
  assert.deepEqual((await probe()).restoredDriving.rigid, standing.snapshot.driving.rigid);
  await waitFor('reload preserves the parked bonnet height', async () => {
    const state = await probe();
    return state.vehicleRide?.vehicleId === starterCar.id && state.vehicleRide.deck === 'bonnet' &&
      Math.abs(state.walkingFeet - bonnet.walkingFeet) < 0.015;
  }).catch(async error => {
    const state = await probe();
    throw new Error(`${error.message}: ${JSON.stringify({ saved: bonnet.walkingFeet, restored: state.walkingFeet,
      deck: state.vehicleRide, expected: bonnet.vehicleRide })}`, { cause: error });
  });
  await pause();
  const rolling = { ...standing.snapshot, cameraYaw: standing.snapshot.driving.yaw + 0.86,
    driving: { ...standing.snapshot.driving, coasting: true, rigid: { ...standing.snapshot.driving.rigid,
      velocity: { x: 1.44 * cs, y: 0, z: 1.44 * cc } } } };
  await importFile(await writeSave('squat-on-rolling-bonnet', rolling));
  await key('KeyC', 'c', 67);
  const crouched = await waitFor('normal C squats on the native rolling bonnet', async () => {
    const state = await probe();
    return state.squatting && state.vehicleRide?.deck === 'bonnet' &&
      state.vehicleRide.vehicleId === starterCar.id && separation(state, rolling) > 0.72 && state;
  }, 45000);
  await capture('starter-bonnet-squat');
  await key('KeyC', 'c', 67);
  await waitFor('normal C stands up on the same rolling bonnet', async () => {
    const state = await probe();
    return !state.squatting && state.vehicleRide?.vehicleId === starterCar.id && separation(state, crouched) < 2;
  });
  console.log('Passed normal squat and stand on a bonnet in native motion');
  await pause();

  // A normal portable save places the walker next to the real GIS starter car.
  const door = { x: spawn.x + Math.cos(spawn.yaw) * 1.7, z: spawn.z - Math.sin(spawn.yaw) * 1.7 };
  await importFile(await writeSave('starter-car-door', { ...streetCheckpoint, ...door }));
  await key('KeyE', 'e', 69);
  await waitFor('starter car occupied after E', async () => (await probe()).driving.occupied);
  const idle = await audio.signal('idle');
  const moving = await holdKey('KeyW', 'w', 87, () => waitFor('starter car moves under W', async () => {
    const car = (await probe()).driving;
    return car.speed > 1.5 && separation(car, spawn) > 0.9 && car;
  }));
  await holdKey('KeyW', 'w', 87, () => audio.signal('acceleration', idle.rms * 1.15));
  const brakeBefore = (await audio.read()).brake;
  // The transient uses the speed after the brake tick, so leave room for
  // deceleration in a software-rendered frame before checking the cue.
  await holdKey('KeyW', 'w', 87, () => waitFor('speed for brake effect', async () => (await probe()).driving.speed > 6.2));
  await holdKey('Space', ' ', 32, () => audio.event('brake', brakeBefore));
  await holdKey('KeyS', 's', 83, () => waitFor('S brakes the forward car', async () =>
    Math.abs((await probe()).driving.speed) < moving.speed * 0.5));
  await holdKey('Space', ' ', 32, () => waitFor('Space stops the car', async () =>
    Math.abs((await probe()).driving.speed) < 0.1));
  await holdKey('ShiftLeft', 'Shift', 16, () => waitFor('Shift applies the rear handbrake', async () => {
    const { vehicleTelemetry } = await probe();
    return vehicleTelemetry.handbrake === 1 && vehicleTelemetry.brake === 0;
  }));
  await waitFor('releasing Shift releases the rear handbrake', async () => (await probe()).vehicleTelemetry.handbrake === 0);
  await pause();
  const occupied = await save();
  assert.equal(occupied.snapshot.driving.occupied, true);
  assert.equal(occupied.snapshot.driving.vehicleId, spawn.vehicleId);

  await mouse('settings');
  await mouse('sound');
  assert.equal(await evaluate("localStorage.getItem('nsk.sound')"), 'off');
  await mouse('settings');
  await begin();
  await audio.muted();
  await pause();
  await mouse('settings');
  await mouse('sound');
  assert.equal(await evaluate("localStorage.getItem('nsk.sound')"), 'on');
  await mouse('settings');
  await begin();
  await audio.signal('restored idle');
  await pause();

  const approach = { x: 72.12175280799886, z: -149.79931784515952, yaw: 0.176 };
  const impactBefore = (await audio.read()).impact;
  await importFile(await writeSave('memorial-impact', {
    ...occupied.snapshot, ...approach, cameraYaw: approach.yaw,
    driving: { ...approach, vehicleId: spawn.vehicleId, occupied: true, speed: 14 },
  }));
  await holdKey('KeyW', 'w', 87, () => audio.event('impact', impactBefore));
  await pause();

  // Import the actual exported car checkpoint into a profile with no local slot.
  await reset();
  await importFile(occupied.filename);
  const restored = await probe();
  assert.deepEqual(restored.restoredDriving, occupied.snapshot.driving);
  assert.equal(restored.driving.vehicleId, occupied.snapshot.driving.vehicleId);
  assert.equal(restored.driving.occupied, true);
  assert.ok(separation(restored.driving, occupied.snapshot.driving) < 0.05);
  await key('KeyE', 'e', 69);
  await waitFor('starter car vacated after E', async () => !(await probe()).driving.occupied);
  assert.ok(separation(await probe(), (await probe()).driving) > 1.0);
  await pause();

  const road = await readAsset('world/p2/driving.json');
  await evaluate(`(() => {
    const pen = document.querySelector('#minimap').getContext('2d');
    const fillText = pen.fillText.bind(pen);
    window.ciMinimapNames = [];
    pen.fillText = (value, ...args) => {
      if (value !== 'N ↑' && !window.ciMinimapNames.includes(value)) window.ciMinimapNames.push(value);
      fillText(value, ...args);
    };
  })()`);
  const avenue = { x: 21.77, z: -249, yaw: 0, cameraYaw: 0 };
  await importFile(await writeSave('krasny-minimap-labels', {
    ...streetCheckpoint, ...avenue, velocityX: 0, velocityZ: 0,
  }));
  await waitFor('road title painted in the minimap', () => evaluate("window.ciMinimapNames.some(name => /^Красный (проспект|пр-т)$/.test(name))"))
    .catch(async error => {
      const frame = await probe();
      throw new Error(`${error.message}: ${JSON.stringify({ x: frame.x, z: frame.z, scale: frame.minimapAutoScale,
        labels: await evaluate('window.ciMinimapNames') })}`, { cause: error });
    });
  await capture('krasny-minimap-road-labels', '#map-button');
  await pause();
  const [[ax, az], [bx, bz]] = road.edges.find(({ id }) => id === '173152688/1/1').rightLanePoints;
  const z = -249, x = ax + (bx - ax) * (z - az) / (bz - az);
  const yaw = Math.atan2(bx - ax, bz - az), speed = 100 / 3.6;
  const omega = speed / 0.325;
  const fastSnapshot = {
    ...streetCheckpoint, x, z, yaw, cameraYaw: yaw, velocityX: 0, velocityZ: 0,
    driving: { ...spawn, occupied: true, x, z, yaw, speed,
      dynamics: { ...spawn.dynamics, gear: 4, rpm: 3200,
        frontRightOmega: omega, frontLeftOmega: omega, rearRightOmega: omega, rearLeftOmega: omega } },
  };
  const fastFile = await writeSave('krasny-atlas-speed', fastSnapshot);
  await evaluate(`(() => {
    const pen = document.querySelector('#bigmap').getContext('2d');
    const stroke = pen.stroke.bind(pen), drawImage = pen.drawImage.bind(pen);
    window.ciAtlasWork = { strokes: 0, composites: 0 };
    pen.stroke = (...args) => { window.ciAtlasWork.strokes++; stroke(...args); };
    pen.drawImage = (...args) => { window.ciAtlasWork.composites++; drawImage(...args); };
  })()`);
  async function sampleFastDrive(atlas) {
    await importFile(fastFile);
    if (atlas) {
      await key('KeyM', 'm', 77);
      await mouse('map-overview');
      await waitFor('province atlas selected for the overview rendering budget', async () => (await probe()).atlasZoom === 1);
    }
    const sample = await evaluate(`new Promise((resolve) => {
      const start = window.nskProbe(), initial = { ...window.ciAtlasWork }, frames = [];
      let previous;
      function sampleFrame(time) {
        if (previous !== undefined) frames.push(time - previous);
        previous = time;
        if (frames.length < 5 || frames.reduce((sum, duration) => sum + duration, 0) < 500) {
          requestAnimationFrame(sampleFrame);
          return;
        }
        const end = window.nskProbe();
        const sorted = frames.slice().sort((a, b) => a - b);
        resolve({ p90: sorted[Math.floor((sorted.length - 1) * 0.9)], overlay: start.overlay, speed: start.driving.speed,
          travelled: Math.hypot(end.x - start.x, end.z - start.z), ticks: end.tick - start.tick,
          strokes: window.ciAtlasWork.strokes - initial.strokes, composites: window.ciAtlasWork.composites - initial.composites });
      }
      requestAnimationFrame(sampleFrame);
    })`);
    if (atlas) await key('KeyM', 'm', 77);
    await pause();
    return sample;
  }
  const minimapDrive = await sampleFastDrive(false);
  const atlasDrive = await sampleFastDrive(true);
  assert.equal(atlasDrive.overlay, 'atlas');
  assert.ok(atlasDrive.speed > 22 && atlasDrive.travelled > 3 && atlasDrive.ticks > 5, JSON.stringify(atlasDrive));
  assert.ok(atlasDrive.composites > 0 && atlasDrive.strokes <= atlasDrive.composites + 1, JSON.stringify(atlasDrive));
  console.log('100 km/h frame timing (p90 ms)', { minimap: minimapDrive.p90, atlas: atlasDrive.p90 });
  const cellAt = (car) => `c${Math.floor(car.x / cellSize)}_${Math.floor(car.z / cellSize)}`;
  const { rigid: _rigidAtOtherLocation, ...relocatedCar } = occupied.snapshot.driving;
  // Krasny Prospekt crosses a seam inside the old district and then its former north limit.
  for (const [seam, edgeId] of [[-cellSize, '173152688/1/1'], [-2 * cellSize, '378307480/2/1']]) {
    const [[ax, az], [bx, bz]] = road.edges.find(({ id }) => id === edgeId).rightLanePoints;
    const z = seam + 7;
    const x = ax + (bx - ax) * (z - az) / (bz - az);
    const yaw = Math.atan2(bx - ax, bz - az);
    const approach = { ...relocatedCar, x, z, yaw, speed: 0 };
    await importFile(await writeSave(`krasny-prospekt-seam-${Math.abs(seam)}`, {
      ...occupied.snapshot, x, z, yaw, cameraYaw: yaw, driving: approach,
    }));
    const firstCell = cellAt(approach);
    await waitFor('approach cell active', async () => (await probe()).grid.center === firstCell);
    const crossed = await holdKey('KeyW', 'w', 87, () => waitFor(`seam ${seam} crossed under W`, async () => {
      const { driving, grid } = await probe();
      return driving.occupied && driving.z < seam - 1 && grid.center === cellAt(driving) &&
        grid.center !== firstCell && grid;
    }, 45000));
    console.log(`Passed P2 driving seam ${firstCell} → ${crossed.center}`);
    await pause();
  }
}

async function checkPeopleSpawn({ probe, begin, pause, save, writeSave, importFile, capture, mouse }) {
  async function observe(label, expected) {
    let gap = Infinity;
    const state=await waitFor(label,async()=>{
      const p=await probe();
      if(p.phase!=='walk') return false;
      if(expected) assert.ok(separation(p,expected)<.09, label+' kept the player checkpoint');
      const street=p.peopleTrace.filter(person=>person.space==='street');
      for(const npc of street) gap=Math.min(gap,separation(npc,p));
      assert.ok(gap>=.62,label+' minimum street separation '+gap);
      const travellers=street.filter(person=>person.id.startsWith('commuter/metro/0/'));
      if(travellers.length===2) assert.ok(separation(...travellers)>=.54);
      return travellers.length===2 && p.people.visibleIds.some(id=>travellers.some(person=>person.id===id)) && p;
    },45000);
    console.log(label,JSON.stringify({x:state.x,z:state.z,minimumSeparation:gap,mesh:state.people.mesh}));
    assert.equal(state.people.mesh,'civilian.glb');
    return state;
  }
  await begin();
  const initial=await observe('first ordinary start');
  await capture('people-spawn-start');
  await pause();
  const {rigidWalker:_rigid,...snapshot}=(await save()).snapshot;
  const former=initial.peopleTrace.find(person=>person.id==='commuter/metro/0/0');
  const blocked={x:former.x,z:former.z};
  await importFile(await writeSave('return-to-npc-position',{...snapshot,...blocked,velocityX:0,velocityZ:0}));
  await observe('save returns to a previously occupied NPC coordinate',blocked);
  await capture('people-spawn-return');
  await pause();
  await mouse('restart');
  await mouse('restart-confirm');
  await observe('restart chooses clear places at the original start',initial);
  await capture('people-spawn-restart');
}

async function checkPeople({ probe, begin, pause, save, writeSave, importFile, capture, holdKey, key, resize }, mode) {
  if (mode === 'metro') await resize(820, 520);
  await begin();
  await pause();
  const opening = (await save()).snapshot;
  const { rigidWalker: _rigidWalker, ...standing } = opening;
  const observe = async (label, predicate, time=120000) => waitFor(label,async()=>{
    const state = await probe();
    assert.equal(state.people.mesh,'civilian.glb');
    assert.ok(state.people.people <= 24 && state.people.rigs <= state.people.budget);
    assert.ok(state.people.rigs + state.people.crossingAndAmbient <= 16);
    return predicate(state) ? state : false;
  },time).catch(async error => {
    const { people,peopleTrace,passenger,x,z,phase } = await probe();
    throw new Error(error.message+' '+JSON.stringify({people,peopleTrace,passenger,x,z,phase}),{cause:error});
  });
  if (mode === 'bus') {
    const initial = await probe();
    const shelter = initial.stopShelters.find(shelter=>shelter.id==='node/633566911');
    assert.ok(shelter,'Mapped Lenin Square shelter is in view');
    const view = {
      x:shelter.benchX+2.2*Math.sin(shelter.yaw)+.7*Math.cos(shelter.yaw),
      z:shelter.benchZ+2.2*Math.cos(shelter.yaw)-.7*Math.sin(shelter.yaw),
      yaw:Math.atan2(-Math.sin(shelter.yaw),-Math.cos(shelter.yaw)),
    };
    await importFile(await writeSave('observer-at-mapped-bus-stop',{
      ...standing,...view,cameraYaw:view.yaw,cameraPitch:.17,velocityX:0,velocityZ:0,
    }));
    const id = 'commuter/stop/'+shelter.id+'/0';
    const passenger = state=>state.peopleTrace.find(person=>person.id===id);
    await observe('NPC resting on the mapped stop bench',state=>state.people.drawn>0 && passenger(state)?.seat?.motion==='seatedIdle');
    await capture('people-stop-bench');
    await holdKey('KeyD','d',68,()=>observe('observer moves clear of the shelter roof',state=>
      (state.x-shelter.benchX)*Math.cos(shelter.yaw)-(state.z-shelter.benchZ)*Math.sin(shelter.yaw)>3.7,85000));
    await turnBusCamera(probe,key,()=>shelter.yaw-.42,'look from the side of the shelter toward its curb');
    const entering = await observe('same NPC walks through a live bus door',state=>{
      const p=passenger(state);
      return p?.space.startsWith('bus/') && p.action==='board' && p.x<-.38;
    },480000);
    const slot=Number(passenger(entering).space.slice(4));
    const carrier=entering.buses.find(bus=>bus.slot===slot);
    assert.ok(carrier?.open);
    console.log('NPC uses real bus doorway',JSON.stringify({slot,route:carrier.route,pose:carrier.pose}));
    await capture('people-bus-door');
    const board = await observe('same NPC occupies a seat aboard',state=>{
      const p=passenger(state);
      return p?.space.startsWith('bus/') && p.seat?.motion==='seatedIdle';
    },150000);
    await capture('people-bus-rider');
    await observe('occupied carrier moves with stable local pose',state=>{
      const now=state.buses.find(bus=>bus.slot===slot);
      return passenger(state)?.space==='bus/'+slot && now?.speed>1.2;
    },240000);
    await observe('same NPC alights at a different public stop',state=>{
      const p=passenger(state);
      return state.people.leftBus>0 && p?.space==='street' && Math.hypot(p.x-board.x,p.z-board.z)>40;
    },900000);
    console.log('Completed live bus commute '+id);
    return;
  }
  const lowerEnd={x:42.98,z:-207.8},corner={x:44.21,z:-201.95};
  const heading=Math.atan2(lowerEnd.x-corner.x,lowerEnd.z-corner.z);
  const stairs={
    x:lowerEnd.x-1.20*Math.sin(heading),
    z:lowerEnd.z-1.20*Math.cos(heading),
  };
  await importFile(await writeSave('observer-at-surveyed-metro-gate',{
    ...standing,...stairs,yaw:heading,cameraYaw:heading,cameraPitch:.02,velocityX:0,velocityZ:0,
  }));
  const commuter = state=>state.peopleTrace.find(person=>person.id==='commuter/metro/0/0');
  await observe('pedestrian approaches the public metro stairs',state=>{
    const p=commuter(state);
    return p?.space==='street' && p.speed>.7 && Math.hypot(p.x-stairs.x,p.z-stairs.z)<6 &&
      state.people.visibleIds.includes(p.id);
  },540000);
  await capture('people-metro-street');
  const walk=(code,keyCode,keyNum,label,ready)=>holdKey(code,keyCode,keyNum,()=>observe(label,ready,200000));
  await walk('KeyW','w',87,'observer walks through the same public gate',state=>state.passenger.zone!=='street');
  const gate=await probe();
  console.log('Observer through surveyed street gate',JSON.stringify({
    x:gate.passenger.x,z:gate.passenger.z,cameraYaw:gate.cameraYaw,
  }));
  if (Math.abs(gate.passenger.x)>.29) {
    const lateral=gate.passenger.x>0 ? ['KeyD','d',68] : ['KeyA','a',65];
    await walk(...lateral,'observer walks to the corridor centerline',state=>Math.abs(state.passenger.x)<.17);
  }
  await holdKey('ShiftLeft','Shift',16,()=>walk('KeyW','w',87,'observer reaches the platform',state=>state.passenger.zone==='platform'&&state.passenger.z>=25.67));
  if ((await probe()).passenger.z>26.04) {
    await holdKey('ShiftLeft','Shift',16,()=>walk('KeyS','s',83,'center the observer on the coach door',state=>state.passenger.z<=25.94));
  }
  await walk('KeyA','a',65,'observer approaches the metro train',state=>state.passenger.x>=3.4);
  const platform=await probe();
  console.log('Observer aligned with the real metro doorway',JSON.stringify({
    x:platform.passenger.x,z:platform.passenger.z,cameraYaw:platform.cameraYaw,
  }));
  await observe('the same pedestrian boards a metro coach',state=>commuter(state)?.space==='metro/0',450000);
  await capture('people-metro-platform');
  await observe('the same train admits the observer',state=>state.transitAction==='board',240000);
  await walk('KeyA','a',65,'observer walks through the same open coach doorway',state=>state.passenger.zone==='onboard');
  await observe('NPC remains seated in the moving coach',state=>
    commuter(state)?.seat?.motion==='seatedIdle' && state.passenger.elapsed>=.4 &&
    state.people.visibleIds.includes(commuter(state).id),300000);
  await capture('people-metro-seated');
  await observe('same pedestrian alights from the train',state=>commuter(state)?.space==='station/1',1000000);
  await capture('people-metro-exit');
  const arrived = await observe('metro commuter reaches destination street',state=>
    commuter(state)?.space==='street' && commuter(state).z<-1200,630000);
  console.log('Completed live metro commute, including both portal seams',JSON.stringify(arrived.people));
}

async function checkSeating({ probe, begin, key, holdKey, pause, save, writeSave, importFile, evaluate, capture }) {
  const { bus, metro } = await readAsset('world/p3/transit.json');
  await begin();
  await pause();
  const opening = (await save()).snapshot;
  const { rigidWalker: _rigidWalker, ...standing } = opening;
  const seatHint = () => evaluate("document.querySelector('#seat-hint')?.checkVisibility()");
  async function verify(kind, code, char, virtualKey, label = kind, approach) {
    assert.ok(!await seatHint(), 'Player begins beyond interaction range');
    const expectedSeat = approach ? await approach() : undefined;
    if (!approach) await holdKey('ShiftLeft', 'Shift', 16, () => holdKey(code, char, virtualKey, () =>
      waitFor(kind + ' hint after walking up', seatHint, 35000))).catch(async error => {
        const { x, z, yaw, cameraYaw, passenger, seating } = await probe();
        throw new Error(error.message + ' ' + JSON.stringify({ x, z, yaw, cameraYaw, passenger, seating }), { cause: error });
      });
    const diagnostics = async () => {
      const { phase, overlay, x, z, yaw, speed, passenger, seating, seatCandidate, seatEligible, seatQueued, pedestrianPhysics } = await probe();
      return { phase, overlay, x, z, yaw, speed, passenger, seating, seatCandidate, seatEligible, seatQueued, pedestrianPhysics };
    };
    const before = await diagnostics();
    await key('KeyF', 'f', 70);
    await waitFor(kind + ' settled seat', async () => (await probe()).seating?.motion === 'seatedIdle', 45000)
      .catch(async error => { throw new Error(error.message + ' ' + JSON.stringify({ before, after: await diagnostics() }), { cause: error }); });
    const at = await probe();
    assert.equal(at.seating.kind, kind);
    if (expectedSeat) assert.ok(separation(at.seating,expectedSeat)<.025, 'F takes exactly the adjacent free seat');
    if (kind === 'street' || kind === 'station') {
      await holdKey('ArrowRight', 'ArrowRight', 39, () => waitFor('camera shows seat in profile', async () => {
        const delta = (await probe()).cameraYaw - at.cameraYaw;
        return Math.abs(Math.atan2(Math.sin(delta), Math.cos(delta))) > .43;
      }));
    }
    if (kind === 'bus' || kind === 'metro') {
      await waitFor('passenger remains seated on a moving ' + kind, async () => {
        const current = await probe();
        assert.equal(current.seating?.motion, 'seatedIdle');
        if (current.passenger.elapsed <= Math.max(0, at.passenger.elapsed) + .9) return false;
        const motion = current.passenger.serviceBus?.rigid?.velocity;
        return kind === 'metro' || motion && Math.hypot(motion.x, motion.z) > .5;
      }, 100000);
    }
    if (kind === 'bus') {
      const seated = await probe();
      await key('KeyC', 'c', 67);
      await waitFor('C does not replace the occupied bus seat with a squat', async () => {
        const frame = await probe();
        if (frame.tick <= seated.tick) return false;
        assert.equal(frame.seating?.motion, 'seatedIdle');
        assert.ok(!frame.squatting && !frame.passenger.squatting);
        return true;
      });
    }
    await capture(label + '-seated');
    await key('KeyF', 'f', 70);
    await waitFor(kind + ' rising', async () => {
      const pose = (await probe()).seating;
      return pose?.motion === 'standUp' && pose.time >= .16 && pose.time < .94;
    });
    await capture(label + '-rising');
    await waitFor(kind + ' standing', async () => !(await probe()).seating);
    await capture(label + '-standing');
    console.log('Completed public seating controls ' + label + ' ' + JSON.stringify(at.seating));
    if (kind === 'metro') {
      await waitFor('coach seat can be reused', seatHint);
      await key('KeyF', 'f', 70);
      await waitFor('second coach seat', async () => (await probe()).seating?.motion === 'seatedIdle', 45000);
      await pause();
      const checkpoint = await save();
      assert.equal(checkpoint.snapshot.passenger.mode, 'metro');
      assert.equal(checkpoint.snapshot.passenger.zone, 'onboard');
      await importFile(checkpoint.filename);
      assert.equal((await probe()).seating, undefined);
      await waitFor('restored stand position remains in the aisle', seatHint);
      await key('KeyF', 'f', 70);
      await waitFor('coach seat after restore', async () => (await probe()).seating?.motion === 'seatedIdle', 45000);
      await holdKey('KeyW', 'w', 87, () =>
        waitFor('ordinary movement makes the coach passenger rise', async () => !(await probe()).seating, 45000));
      console.log('Metro seat resumed safely as a standing coach passenger and yielded to movement');
    }
    await pause();
  }
  const street = await probe();
  const shelter = street.stopShelters.find(shelter => shelter.id === 'node/633566911');
  assert.ok(shelter, 'The mapped Lenin Square stop has a streamed shelter');
  const shelterSeats = street.streetSeats.filter(seat => Math.hypot(seat.x - shelter.benchX, seat.z - shelter.benchZ) < .7);
  assert.equal(shelterSeats.length,2,'The mapped shelter has two distinct seat anchors');
  async function approachFreeShelterSeat() {
    const commuter = await waitFor('the resident actually occupies one shelter seat', async () =>
      (await probe()).peopleTrace.find(person => person.id===`commuter/stop/${shelter.id}/0` &&
        person.seat?.motion==='seatedIdle'),45000);
    const occupied = shelterSeats.find(site=>separation(site,commuter.seat)<.025);
    const free = shelterSeats.find(site=>site!==occupied);
    assert.ok(occupied && free, 'The resident occupies one of the two real seat anchors');
    const sin=Math.sin(shelter.yaw), cos=Math.cos(shelter.yaw);
    const across = (point,target) => (point.x-target.x)*cos-(point.z-target.z)*sin;
    const ahead = (point,target) => (point.x-target.x)*sin+(point.z-target.z)*cos;
    const walk = (event,label,condition) => holdKey('ShiftLeft','Shift',16,() =>
      holdKey(...event, () => waitFor(label,async()=>condition(await probe()),45000)));
    const lateral = displacement => displacement>0 ? ['KeyD','d',68] : ['KeyA','a',65];
    const align = across(occupied.approach,await probe());
    if (Math.abs(align)>.10) {
      await walk(lateral(align),'align with the occupied end of the bench',
        frame => Math.sign(align)*across(occupied.approach,frame)<.075);
    }
    await walk(['KeyW','w',87],'approach the occupied seat without touching the resident',
      frame => ahead(frame,occupied.approach)<=.68);
    const close = await probe();
    assert.ok(separation(close,occupied.approach)<.73 && separation(close,occupied)>.48,
      'Player is within interaction range and outside the seated resident');
    assert.ok(close.seatEligible);
    assert.ok(!await seatHint(), 'Occupied seat gives no F prompt');
    await key('KeyF','f',70);
    await waitFor('F is rejected at the occupied seat',async()=>{
      const frame=await probe();
      if(frame.tick<=close.tick+1) return false;
      assert.equal(frame.seating,undefined);
      return true;
    });
    await capture('shelter-occupied');
    await walk(lateral(across(free.approach,occupied.approach)), 'sidestep to the open shelter seat', frame =>
      frame.seatCandidate && separation(frame.seatCandidate,free)<.025);
    await waitFor('the open shelter seat displays F',seatHint);
    return free;
  }
  for (const [label, site] of [['street', street.streetSeats[0]], ['shelter', shelterSeats[0]]]) {
    assert.ok(site, 'Interactable seat for ' + label + ' is present');
    const sx = site.approach.x + 1.02 * Math.sin(site.yaw);
    const sz = site.approach.z + 1.02 * Math.cos(site.yaw);
    const faceBench = Math.atan2(-Math.sin(site.yaw), -Math.cos(site.yaw));
    await importFile(await writeSave('near-' + label + '-bench', {
      ...standing, x: sx, z: sz, yaw: faceBench, cameraYaw: faceBench, cameraPitch: .26, velocityX: 0, velocityZ: 0,
    }));
    await verify('street', 'KeyW', 'w', 87, label, label==='shelter' ? approachFreeShelterSeat : undefined);
  }
  const lowerEnd = { x: 42.98, z: -207.8 }, turn = { x: 44.21, z: -201.95 };
  const angle = Math.atan2(lowerEnd.x - turn.x, lowerEnd.z - turn.z);
  const metroAnchor = { x: lowerEnd.x - 1.2 * Math.sin(angle), z: lowerEnd.z - 1.2 * Math.cos(angle) };
  await importFile(await writeSave('near-platform-bench', {
    ...standing, ...metroAnchor, cameraYaw: -Math.PI / 2, cameraPitch: .21, velocityX: 0, velocityZ: 0,
    passenger: { ...opening.passenger, mode: 'metro', zone: 'platform', routeId: metro.id,
      station: 0, x: 2.12, z: 43.26, yaw: -Math.PI / 2, clock: 2 },
  }));
  await verify('station', 'KeyW', 'w', 87);
  await importFile(await writeSave('standing-in-moving-metro-coach', {
    ...standing, ...metroAnchor, cameraYaw: -Math.PI / 2, cameraPitch: .14, velocityX: 0, velocityZ: 0,
    passenger: { ...opening.passenger, mode: 'metro', zone: 'onboard', routeId: metro.id,
      station: 0, metroOrigin: 0, x: .87, z: -1.15, yaw: Math.PI / 2, clock: metro.dwell + 14, elapsed: 14 },
  }));
  await verify('metro', 'KeyW', 'w', 87);
  const curb = busCurbApproach(bus);
  await importFile(await writeSave('at-bus-curb', {
    ...standing, ...curb, cameraYaw: curb.yaw, cameraPitch: .13, velocityX: 0, velocityZ: 0,
    passenger: { ...opening.passenger, clock: 0 },
  }));
  await walkIntoServiceBus(bus, probe, holdKey);
  await turnBusCamera(probe, key, () => 0, 'face the bus aisle');
  await verify('bus', 'KeyW', 'w', 87);
}

function busCurbApproach(bus) {
  const [[busX, busZ], [nextX, nextZ]] = bus.path;
  const carrierYaw = Math.atan2(nextX - busX, nextZ - busZ);
  return {
    x: busX - 4.5 * Math.cos(carrierYaw) + .19 * Math.sin(carrierYaw),
    z: busZ + 4.5 * Math.sin(carrierYaw) + .19 * Math.cos(carrierYaw),
    yaw: Math.atan2(Math.cos(carrierYaw), -Math.sin(carrierYaw)),
  };
}

async function walkIntoServiceBus(bus, probe, holdKey) {
  await holdKey('ShiftLeft', 'Shift', 16, () => holdKey('KeyW', 'w', 87,
    () => waitFor('walking through the open bus from the pavement', async () => {
      const { passenger } = await probe();
      return passenger.zone === 'onboard' && passenger.mode === 'bus' &&
        passenger.routeId === bus.id && passenger.x > -.56;
    }, 90000)));
}

async function turnBusCamera(probe, key, heading, label, tolerance=.15) {
  await waitFor(label, async () => {
    const { cameraYaw, passenger } = await probe();
    const delta = cameraYaw - heading(passenger);
    const difference = Math.atan2(Math.sin(delta), Math.cos(delta));
    if (Math.abs(difference) < tolerance) return true;
    const turn = difference > 0 ? ['ArrowRight', 'ArrowRight', 39] : ['ArrowLeft', 'ArrowLeft', 37];
    await key(...turn, Math.min(480, (tolerance<.08 ? 32 : 90) + Math.abs(difference) * 220));
  }, 45000);
}

async function checkPassenger({ probe, begin, key, holdKey, pause, save, writeSave, importFile, reset, evaluate, capture }) {
  const { bus } = await readAsset('world/p3/transit.json');
  const [endX, endZ] = bus.stops[1].boarding;
  const curb = busCurbApproach(bus);
  await begin();
  const fleet = await waitFor('moving public lines around the square', async () => {
    const state = await probe();
    const buses = state.buses.filter(bus => bus.partial !== undefined && bus.speed > 1);
    return new Set(buses.map(bus => bus.route)).size >= 3 && buses;
  }, 60000);
  console.log('CITY_PUBLIC_FLEET ' + JSON.stringify(fleet));
  await pause();
  const opening = (await save()).snapshot;
  const { rigidWalker: _rigidWalker, ...standing } = opening;
  // Start close to the marked curb with the route clock at the beginning of its public dwell.
  await importFile(await writeSave('bus-8-curb', {
    ...standing, ...curb, cameraYaw: curb.yaw, velocityX: 0, velocityZ: 0,
    passenger: { ...opening.passenger, clock: 0 },
  }));
  await capture('passenger-bus-street-approach');
  await holdKey('ShiftLeft', 'Shift', 16, () => holdKey('KeyW', 'w', 87, () =>
    waitFor('standing near the bus passenger door', async () => {
      const frame = await probe();
      if (frame.passenger.zone !== 'street') throw new Error('Passed this approach before inspecting the prompt');
      return Math.hypot(frame.x - curb.x, frame.z - curb.z) > 1.65;
    })));
  await waitFor('street bus shows no legacy board button', () => evaluate(`(() => {
    const prompt = document.querySelector('#interact-hint');
    const action = document.querySelector('#interact');
    const board = /Войти в (салон|автобус)|Board/i;
    return ![prompt, action].some(element => element?.checkVisibility() && board.test(element.textContent));
  })()`));
  await walkIntoServiceBus(bus, probe, holdKey);
  const boarded = await probe();
  await waitFor('ride underway', async () => {
    const state = await probe();
    if (state.passenger.elapsed > 1.5) return true;
    if (state.passenger.clock - boarded.passenger.clock > 24) {
      const physical = state.cityPhysics?.vehicles.find(vehicle => vehicle.id === `service/${bus.id}`);
      throw new Error('Bus did not depart within 24 simulated seconds ' + JSON.stringify({ carrier: state.passenger, physical }));
    }
    return false;
  }, 240000);
  await key('KeyC', 'c', 67);
  const crouched = await waitFor('standing passenger crouches inside the moving bus', async () => {
    const frame = await probe();
    return frame.squatting && frame.passenger.squatting && frame;
  });
  await holdKey('KeyW', 'w', 87, () => waitFor('moving bus continues while crouched passenger stays planted', async () => {
    const frame = await probe();
    assert.deepEqual([frame.passenger.x, frame.passenger.z], [crouched.passenger.x, crouched.passenger.z]);
    return frame.passenger.elapsed > crouched.passenger.elapsed + .15;
  }));
  await capture('passenger-bus-crouch');
  await key('KeyC', 'c', 67);
  await waitFor('C stands inside the moving bus', async () => !(await probe()).passenger.squatting);
  const aisleStart = (await probe()).passenger;
  await turnBusCamera(probe, key, passenger => Math.atan2(-.42 - passenger.x, 2.22 - passenger.z),
    'face the aisle toward the bus cab');
  await holdKey('KeyW', 'w', 87, () => waitFor('walk down the aisle toward the driver', async () =>
    (await probe()).passenger.z > 2.08, 30000));
  await turnBusCamera(probe, key, passenger => Math.atan2(.58 - passenger.x, 3.82 - passenger.z),
    'face the civilian driver and wheel from the aisle');
  await capture('passenger-bus-driver');
  await turnBusCamera(probe, key, passenger => Math.atan2(aisleStart.x - passenger.x, aisleStart.z - passenger.z),
    'face the passenger doorway again');
  await holdKey('KeyW', 'w', 87, () => waitFor('walk back toward the middle doors', async () =>
    (await probe()).passenger.z < aisleStart.z + .16, 30000));
  await holdKey('ArrowRight','ArrowRight',39,()=>waitFor('passenger turns to bus window',async()=>Math.abs((await probe()).cameraYaw)>.95));
  await capture('passenger-bus-street-window');
  await waitFor('bus HUD shows next stop and arrival', () => evaluate(
    "/Кинотеатр Маяковского/.test(document.querySelector('#journey-stops').textContent) && /Двери закрыты.+До прибытия/.test(document.querySelector('#journey-status').textContent)"));
  await key('KeyE', 'e', 69);
  await waitFor('stop requested after E', async () => (await probe()).passenger.stopRequested);
  await pause();
  const riding = await save();
  assert.ok(riding.snapshot.passenger.elapsed > 0 && riding.snapshot.passenger.elapsed < bus.travelSeconds);
  assert.equal(riding.snapshot.passenger.routeId, bus.id);

  await reset();
  await importFile(riding.filename);
  const restored = await probe(), resumed = restored.passenger;
  if (restored.cityPhysics) {
    assert.ok(riding.snapshot.passenger.serviceBus?.rigid.orientation);
    assert.deepEqual(restored.restoredPassenger.serviceBus, riding.snapshot.passenger.serviceBus);
  }
  assert.equal(resumed.zone, 'onboard');
  assert.equal(resumed.mode, 'bus');
  assert.equal(resumed.routeId, bus.id);
  assert.equal(resumed.stopRequested, true);
  assert.ok(Math.abs(resumed.elapsed - riding.snapshot.passenger.elapsed) < 1);
  // SwiftShader renders the actual moving city outside the cabin. Measure the trip
  // with simulation clocks so a slow renderer can be distinguished from blocked traffic.
  const began = Date.now();
  let lastMove = resumed.elapsed, lastMoveClock = resumed.clock, lastLogged = began;
  while (true) {
    const frame = await probe(), trip = frame.passenger;
    if (trip.zone === 'arrived' && trip.station === 1) break;
    assert.equal(frame.phase, 'walk');
    assert.equal(trip.zone, 'onboard');
    assert.equal(trip.mode, 'bus');
    if (trip.elapsed > lastMove + 0.1) {lastMove = trip.elapsed; lastMoveClock = trip.clock;}
    const detail = {elapsed:trip.elapsed, clock:trip.clock, busClock:trip.busClock, tick:frame.tick,
      nominalSeconds:bus.travelSeconds, wallSeconds:Math.round((Date.now()-began)/1000)};
    if (Date.now()-lastLogged > 30000) {console.log('Bus trip progress', JSON.stringify(detail));lastLogged=Date.now();}
    assert.ok(trip.clock-lastMoveClock < 75, 'Stationary bus for 75 simulated seconds: '+JSON.stringify(detail));
    assert.ok(Date.now()-began < 600000, 'Full bus journey did not complete: '+JSON.stringify(detail));
    await delay(350);
  }
  await turnBusCamera(probe, key, passenger => Math.atan2(-1.65 - passenger.x, -passenger.z),
    'face the center of the open bus doorway');
  await holdKey('KeyW', 'w', 87, () => waitFor('walk through the open bus door at the next stop', async () => {
    const state = await probe();
    return state.passenger.zone === 'street' && separation(state, { x: endX, z: endZ }) < 3;
  }, 60000)).catch(async error => {
    const state = await probe();
    const carrier = state.cityPhysics?.vehicles.find(vehicle => vehicle.id === `service/${bus.id}`);
    throw new Error(`${error.message}: ${JSON.stringify({ x: state.x, z: state.z, passenger: state.passenger, carrier })}`, { cause: error });
  });
  await capture('passenger-bus-terminal-exit');
  console.log(`Passed P3 bus ${bus.route}, stop request, portable passenger resume and arrival exit`);
}

async function checkMetro({ probe, begin, key, holdKey, pause, save, writeSave, importFile, reset, evaluate, capture, issues }) {
  const { metro } = await readAsset('world/p3/transit.json');
  const [exitX, exitZ] = metro.stops[1].streetSpawn;
  // The lower landing of the published L-shaped stair 2. Start one normal
  // walking step ahead of its transition plane.
  const lowerEnd = { x: 42.98, z: -207.8 }, turn = { x: 44.21, z: -201.95 };
  const approach = Math.atan2(lowerEnd.x - turn.x, lowerEnd.z - turn.z);
  const x = lowerEnd.x - 1.20 * Math.sin(approach), z = lowerEnd.z - 1.20 * Math.cos(approach);
  assert.equal(metro.stops[1].exitNumber, '6');
  const ride = async () => (await probe()).passenger;
  const walk = async (code, character, virtualKey, label, condition, timeout=130000) => {
    const start = await probe();
    return holdKey(code, character, virtualKey, () => waitFor(label, condition, timeout)).catch(async error => {
      const frame = await probe();
      throw new Error(`${error.message}: ${JSON.stringify({ from: start.passenger, to: frame.passenger,
        cameraYaw: frame.cameraYaw, x: frame.x, z: frame.z, native: frame.pedestrianPhysics })}`, { cause: error });
    });
  };

  await begin();
  await pause();
  const opening = (await save()).snapshot;
  const { rigidWalker: _rigidWalker, ...standing } = opening;
  // Both ordinary platform views come from a standing save, before any ride.
  for(const [label,clock] of [['left-arrival',metro.headway/2-7],['right-departure',metro.dwell+2]]){
    await importFile(await writeSave('standing-platform-'+label,{
      ...standing,x,z,cameraYaw:Math.PI,yaw:Math.PI,velocityX:0,velocityZ:0,
      passenger:{...opening.passenger,mode:'metro',zone:'platform',routeId:metro.id,station:0,x:0,z:31,yaw:Math.PI,clock}
    }));
    await waitFor('ordinary platform observer '+label,async()=>(await ride()).zone==='platform');
    await capture('passenger-standing-'+label);
    await pause();
  }
  // This clock leaves time to walk from the entrance to the scheduled train's door.
  await importFile(await writeSave('lenin-square-metro-entrance', {
    ...standing, x, z, yaw: approach, cameraYaw: approach, velocityX: 0, velocityZ: 0,
    passenger: { ...opening.passenger, clock: metro.headway - 18 },
  }));
  await key('KeyM', 'm', 77);
  await waitFor('atlas lists mapped metro entrances', () => evaluate(
    "document.querySelector('#atlas').checkVisibility() && [1, 2, 3, 4, 6].every(n => document.querySelector('#stops').textContent.includes('Вход № ' + n))"));
  await key('KeyM', 'm', 77);
  await walk('KeyW', 'w', 87, 'walking through the lower entrance opening', async () => {
    const p = await ride();
    return p.zone === 'passage' && p.mode === 'metro' && p.station === 0;
  });
  await holdKey('ShiftLeft', 'Shift', 16, () => walk('KeyW', 'w', 87, 'metro platform by public movement', async () => {
    const p = await ride();
    return p.zone === 'platform' && p.z >= 25.6;
  }));
  const audio = browserAudio(evaluate, waitFor);
  await audio.signal('metro platform ventilation', 0.001);
  await capture('passenger-lenin-platform');
  await key('KeyC', 'c', 67);
  await waitFor('C crouches on the metro platform', async () => {
    const frame = await probe();
    return frame.squatting && frame.passenger.squatting;
  });
  await capture('passenger-lenin-platform-crouch');
  await key('KeyC', 'c', 67);
  await waitFor('C stands on the metro platform', async () => !(await probe()).passenger.squatting);
  // In the station, the door is on the positive-x side (A on the default camera).
  await walk('KeyA', 'a', 65, 'metro boarding door', async () => (await ride()).x >= 3.05);
  await waitFor('metro public boarding prompt', () => evaluate(`(() => {
    const hint = document.querySelector('#interact-hint');
    return hint?.checkVisibility() && hint.textContent.startsWith('E  ');
  })()`), 180000);
  await walk('KeyA', 'a', 65, 'walking through the open coach doorway', async () => {
    const p = await ride();
    return p.zone === 'onboard' && p.mode === 'metro' && p.routeId === metro.id;
  });
  await walk('KeyA', 'a', 65, 'running inside the coach drives the native animation speed', async () => {
    const frame = await probe();
    assert.equal(frame.passenger.zone, 'onboard');
    return frame.passenger.x <= 0.7 && frame.speed >= 3.8 && frame.speed <= 4.201;
  });
  const beforeDeparture = await ride();
  let lastPassenger = beforeDeparture, lastTick = beforeDeparture.clock, progressAt = Date.now();
  await waitFor('metro travelling between stations', async () => {
    lastPassenger = await ride();
    if(lastPassenger.clock>lastTick){
      lastTick=lastPassenger.clock;
      progressAt=Date.now();
    }
    assert.ok(Date.now()-progressAt<45000,'station simulation stopped advancing');
    assert.equal(lastPassenger.zone, 'onboard');
    assert.ok([lastPassenger.clock, lastPassenger.elapsed, lastPassenger.x, lastPassenger.z].every(Number.isFinite));
    return lastPassenger.elapsed > 3;
  }, 210000).catch(error => {
    throw new Error(`${error.message}: ${JSON.stringify({ before: beforeDeparture, after: lastPassenger, issues })}`,
      { cause: error });
  });
  await audio.event('door');
  await audio.signal('moving metro');
  await capture('passenger-metro-onboard');
  await waitFor('metro HUD shows next station, ETA and distance', () => evaluate(
    "/Следующая Красный проспект/.test(document.querySelector('#journey-stops').textContent) && /Двери закрыты.+До прибытия.+Осталось/.test(document.querySelector('#journey-status').textContent)"));
  await key('KeyC', 'c', 67);
  await waitFor('C crouches inside the moving metro coach', async () => {
    const frame = await probe();
    return frame.squatting && frame.passenger.squatting && frame.passenger.zone === 'onboard';
  });
  await capture('passenger-metro-coach-crouch');
  await key('KeyC', 'c', 67);
  await waitFor('C stands inside the moving metro coach', async () => !(await ride()).squatting);
  await pause();
  await audio.muted();
  const travelling = await save();
  assert.equal(travelling.snapshot.passenger.routeId, metro.id);
  assert.equal(travelling.snapshot.passenger.metroOrigin, 0);
  assert.equal(travelling.snapshot.passenger.zone, 'onboard');
  assert.ok(travelling.snapshot.passenger.elapsed > 0 &&
    travelling.snapshot.passenger.elapsed < metro.travelSeconds);

  const legacyPassenger = { ...travelling.snapshot.passenger };
  delete legacyPassenger.metroOrigin;
  await reset();
  await importFile(await writeSave('legacy-metro-rider', { ...travelling.snapshot, passenger: legacyPassenger }));
  await waitFor('legacy rider opens with a destination HUD', () => evaluate(
    "window.nskProbe().passenger.metroOrigin === 0 && /Следующая Красный проспект/.test(document.querySelector('#journey-stops').textContent)"));

  for (let coach = 0; coach < 4; coach++) for (const direction of [-1, 1]) {
    const center = -2.35 - coach * 19.21, boundary = center + direction * 8.55;
    const id = `metro-coach-${coach + 1}-${direction < 0 ? 'front' : 'rear'}`;
    await pause();
    await importFile(await writeSave(id, {
      ...travelling.snapshot, cameraYaw: Math.PI,
      passenger: { ...travelling.snapshot.passenger, x: 0, z: boundary - direction * 0.34, elapsed: 72 },
    }));
    let firstContact;
    await walk(direction < 0 ? 'KeyW' : 'KeyS', direction < 0 ? 'w' : 's', direction < 0 ? 87 : 83, id, async () => {
      const p = await ride();
      assert.ok([p.x, p.z, p.yaw].every(Number.isFinite), `${id} must stay finite while held against its end wall`);
      if (Math.abs(p.z - boundary) > 1e-5) return false;
      firstContact ??= p.elapsed;
      return p.elapsed - firstContact >= 0.25;
    });
    const frame = await capture('passenger-' + id, undefined, true);
    const pixels = await evaluate(`(async () => {
      const bytes = Uint8Array.from(atob('${frame.image}'), character => character.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const canvas = document.createElement('canvas');
      canvas.width = 64; canvas.height = 36;
      const context = canvas.getContext('2d');
      context.drawImage(bitmap, 0, 0, 64, 36);
      const sample = context.getImageData(21, 13, 28, 16).data;
      return new Set(Array.from({length: sample.length / 4}, (_, i) =>
        sample[i * 4] << 16 | sample[i * 4 + 1] << 8 | sample[i * 4 + 2])).size;
    })()`);
    assert.ok(pixels >= 12, `${id} should show the coach, not a blank scene behind the HUD (${pixels} colours)`);
  }

  await reset();
  await importFile(travelling.filename);
  const resumed = await ride();
  assert.equal(resumed.zone, 'onboard');
  assert.equal(resumed.routeId, metro.id);
  assert.equal(resumed.metroOrigin, 0);
  assert.ok(Math.abs(resumed.elapsed - travelling.snapshot.passenger.elapsed) < 1);
  let arrivalElapsed = resumed.elapsed, arrivalProgress = Date.now(), arrivalLog = arrivalProgress;
  await waitFor('metro arrives at Krasny Prospekt', async () => {
    const p = await ride();
    if (p.zone === 'arrived' && p.station === 1) return true;
    if (p.elapsed > arrivalElapsed) {
      arrivalElapsed = p.elapsed;
      arrivalProgress = Date.now();
    }
    if (Date.now() - arrivalLog > 30000) {
      console.log('Metro trip progress', { elapsed: p.elapsed, travelSeconds: metro.travelSeconds, clock: p.clock, zone: p.zone });
      arrivalLog = Date.now();
    }
    assert.ok(Date.now() - arrivalProgress < 45000, 'Metro motion stopped before arrival: ' + JSON.stringify(p));
    await delay(250);
  }, 650000);
  await waitFor('metro HUD shows arrival and open doors', () => evaluate(
    "/Сейчас Красный проспект/.test(document.querySelector('#journey-stops').textContent) && /Прибыли.+Двери открыты/.test(document.querySelector('#journey-status').textContent)"));
  await walk('KeyD', 'd', 68, 'walking onto the destination platform', async () => {
    const p = await ride();
    return p.zone === 'platform' && p.station === 1 && p.x < 0 && p.z > 90;
  });
  await walk('KeyW', 'w', 87, 'clear the column beside the arrival door', async () => (await ride()).z <= 101.05);
  await holdKey('ShiftLeft', 'Shift', 16, () =>
    walk('KeyD', 'd', 68, 'align with the aisle past the transfer stair', async () => (await ride()).x >= -2));
  const hallStart = await ride();
  await walk('KeyW', 'w', 87, 'walk past the transfer stair to the exit end', async () => {
    const p = await ride();
    assert.ok(p.clock - hallStart.clock < 30, 'Walking the hall exceeded 30 simulated seconds');
    return p.z <= 16;
  },240000);
  await walk('KeyD', 'd', 68, 'aligned with destination passage', async () => Math.abs((await ride()).x) < 0.45);
  await walk('KeyW', 'w', 87, 'reaching the physical exit 6 threshold', async () => (await ride()).zone === 'street');
  const [doorX,doorZ] = metro.stops[1].portals.find(portal => portal.id === 'krasny-6').position;
  async function streetCourse(x, z, label, done) {
    for (let i = 0; i < 40; i++) {
      const start = await probe();
      if (done(start)) return start;
      const sin = Math.sin(start.cameraYaw), cos = Math.cos(start.cameraYaw);
      const dx = x - start.x, dz = z - start.z;
      const forward = dx * sin + dz * cos, left = dx * cos - dz * sin;
      // Centre between short walking segments. Running continuously up the
      // physical treads can carry the native capsule sideways into the jamb.
      const strafe = Math.abs(left) > .32 || Math.abs(forward) < .23;
      const component = strafe ? left : forward, sign = Math.sign(component);
      const step = Math.min(.75, Math.max(.16, Math.abs(component) * .8));
      const input = strafe ? (sign > 0 ? ['KeyA','a',65] : ['KeyD','d',68]) :
        (sign > 0 ? ['KeyW','w',87] : ['KeyS','s',83]);
      await holdKey('ShiftLeft','Shift',16,() => walk(...input,label,async () => {
        const p = await probe();
        const dx = p.x - start.x, dz = p.z - start.z;
        return done(p) || (strafe ? dx * cos - dz * sin : dx * sin + dz * cos) * sign >= step;
      }));
    }
    const end = await probe();
    assert.fail(`${label} did not reach (${x}, ${z}): ${JSON.stringify({ x: end.x, z: end.z, feet: end.walkingFeet })}`);
  }
  const atDoor = p => separation(p,{ x: doorX, z: doorZ }) < .65;
  await streetCourse(doorX,doorZ,'climb the centerline of the exit 6 doorway',atDoor);
  const arrived = await streetCourse(exitX,exitZ,'climbing exit 6 to the pavement',p =>
    p.passenger.zone === 'street' && p.grid.center === 'c-1_-5' && separation(p, { x: exitX, z: exitZ }) < .95 &&
    p.pedestrianPhysics?.grounded && Math.abs(p.walkingFeet - p.walkingGround) < .25);
  await walk('KeyW', 'w', 87, 'walk on the exit 6 exterior sidewalk', async () =>
    separation(await probe(), arrived) > 1.1);
  await streetCourse(doorX,doorZ,'return to the center of the same doorway',atDoor);
  await streetCourse(-150.12,-1268.10,'descend and re-enter Krasny Prospekt entrance 6',({ passenger: p }) =>
    p.zone === 'passage' && p.mode === 'metro' && p.station === 1);
  console.log('Passed P3 metro walk to platform, ride, portable resume, exit 6 and street re-entry');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
