const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const Live = require('../js/live-camera.js');

const root = path.resolve(__dirname, '..');

function makeJwt(payload) {
  const encode = obj => Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
  return `${encode({ alg: 'RS256', typ: 'JWT' })}.${encode(payload)}.sig`;
}

function fakeTimers() {
  let nextId = 1;
  const tasks = new Map();
  return {
    setTimer(fn, ms) {
      const id = nextId++;
      tasks.set(id, { fn, ms });
      return id;
    },
    clearTimer(id) {
      tasks.delete(id);
    },
    pending() {
      return [...tasks.entries()].map(([id, task]) => ({ id, ms: task.ms }));
    },
    async runNext() {
      const entries = [...tasks.entries()].sort((a, b) => a[1].ms - b[1].ms);
      if (!entries.length) return false;
      const [id, task] = entries[0];
      tasks.delete(id);
      await task.fn();
      return true;
    }
  };
}

test('config module defines contract base URL constant and builds stream/status URLs', () => {
  const cfgSource = fs.readFileSync(path.join(root, 'js/config.js'), 'utf8');
  const match = cfgSource.match(/const\s+LIVE_CAMERA_BASE_URL\s*=\s*'([^']+)'/);
  assert.ok(match);
  assert.equal(match[1], 'https://desktop-stbes5q.tail0c62af.ts.net');
  assert.equal(
    Live.buildStreamUrl(match[1], 'abc+1/2='),
    'https://desktop-stbes5q.tail0c62af.ts.net/live/stream.mjpg?token=abc%2B1%2F2%3D'
  );
  assert.equal(
    Live.buildStatusUrl('https://desktop-stbes5q.tail0c62af.ts.net/', 'tok'),
    'https://desktop-stbes5q.tail0c62af.ts.net/live/status.json?token=tok'
  );
  assert.equal(Live.buildStreamUrl('', 'tok'), '/live/stream.mjpg?token=tok');
  assert.equal(Live.buildStreamUrl(match[1], ''), null);
  assert.equal(Live.buildStatusUrl(match[1], null), null);
});

test('JWT expiry decoding and refresh delay schedule before expiry', () => {
  const now = 1_700_000_000_000;
  const token60m = makeJwt({ exp: Math.floor(now / 1000) + 3600 });
  assert.equal(Live.decodeJwtExpMs(token60m), now + 3600 * 1000);
  assert.equal(Live.refreshDelayMs(token60m, now), 55 * 60 * 1000);

  const token2m = makeJwt({ exp: Math.floor(now / 1000) + 120 });
  assert.equal(Live.refreshDelayMs(token2m, now), 60 * 1000);

  const expired = makeJwt({ exp: Math.floor(now / 1000) - 10 });
  assert.equal(Live.refreshDelayMs(expired, now), 0);
  assert.equal(Live.refreshDelayMs('not-a-jwt', now), Live.FALLBACK_REFRESH_MS);

  assert.equal(Live.backoffDelayMs(0), 2000);
  assert.equal(Live.backoffDelayMs(1), 4000);
  assert.equal(Live.backoffDelayMs(2), 8000);
  assert.equal(Live.backoffDelayMs(10), 30000);
});

test('status parser and formatter use project labels and handle malformed data', () => {
  const parsed = Live.parseStatus({
    ok: true,
    fps: 4.6,
    analysedFps: 1.0,
    counts: { cow_standing: 3, cow_lying: 2, person: 1 },
    cameraConnected: true,
    lastFrameTs: 1_700_000_005_000,
    lastFirebaseWrite: { status: 200, ts: 1_700_000_000_000 }
  });
  assert.equal(parsed.ok, true);
  assert.equal(parsed.cameraConnected, true);
  assert.equal(parsed.fps, 4.6);
  const parts = Live.formatStatusParts(parsed, () => '17:20:05 WIB');
  assert.equal(parts.connText, 'Kamera terhubung');
  assert.equal(parts.countsText, 'Sapi berdiri: 3 · Sapi berbaring: 2 · Orang: 1');
  assert.equal(parts.fpsText, '4,6 FPS · Analisis 1,0 FPS');
  assert.equal(parts.updatedText, 'Pembaruan 17:20:05 WIB');

  assert.equal(Live.parseStatus(null), null);
  const busyErr = Live.resolveErrorState(503, { error: 'busy', maxViewers: 1 });
  assert.equal(busyErr.code, 'busy');
  assert.equal(busyErr.pillText, 'PENONTON PENUH');
  assert.equal(busyErr.message, 'Kamera sedang ditonton pengguna lain');
  assert.match(busyErr.detail, /1 orang sekaligus/);

  const authErr = Live.resolveErrorState(401, {});
  assert.equal(authErr.code, 'unauthorized');
  assert.equal(authErr.pillText, 'SESI KEDALUWARSA');
  assert.equal(authErr.message, 'Sesi login tidak valid');
  assert.equal(authErr.needsTokenRefresh, true);

  const netErr = Live.resolveErrorState(0, null);
  assert.equal(netErr.code, 'unreachable');
  assert.equal(netErr.pillText, 'TIDAK TERJANGKAU');
  assert.equal(netErr.message, 'PC kandang tidak terjangkau');
});

test('controller makes zero requests when signed out and connects when signed in and visible', async () => {
  const timers = fakeTimers();
  const requests = [];
  const states = [];
  let signedIn = false;
  let panelVisible = true;
  let docVisible = true;
  const now = 1_700_000_000_000;
  const token1 = makeJwt({ exp: Math.floor(now / 1000) + 3600 });
  const token2 = makeJwt({ exp: Math.floor(now / 1000) + 7200 });
  let tokenCount = 0;

  const ctrl = Live.createController({
    baseUrl: 'https://desktop-stbes5q.tail0c62af.ts.net',
    getToken: async force => {
      tokenCount++;
      return force ? token2 : token1;
    },
    isSignedIn: () => signedIn,
    isPanelVisible: () => panelVisible,
    isDocumentVisible: () => docVisible,
    fetchImpl: async url => {
      requests.push(url);
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            ok: true,
            fps: 4.5,
            analysedFps: 1.0,
            counts: { cow_standing: 2, cow_lying: 1, person: 0 },
            cameraConnected: true,
            lastFrameTs: now
          };
        }
      };
    },
    onState: s => states.push(s),
    now: () => now,
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer
  });

  ctrl.sync();
  assert.equal(requests.length, 0);
  assert.equal(tokenCount, 0);
  assert.equal(states.at(-1).streamUrl, null);

  signedIn = true;
  ctrl.sync();
  await new Promise(r => setImmediate(r));
  assert.equal(requests.length, 1);
  assert.match(requests[0], /\/live\/status\.json\?token=/);
  assert.equal(states.at(-1).streamUrl, `https://desktop-stbes5q.tail0c62af.ts.net/live/stream.mjpg?token=${encodeURIComponent(token1)}`);
  ctrl.onStreamLoad();
  assert.equal(states.at(-1).mode, 'live');
  assert.equal(states.at(-1).streamLoaded, true);

  // Trigger proactive token refresh timer before expiry and verify streamUrl updates to token2
  const refreshTask = timers.pending().find(t => t.ms === 55 * 60 * 1000);
  assert.ok(refreshTask);
  for (const t of timers.pending()) {
    if (t.id !== refreshTask.id) timers.clearTimer(t.id);
  }
  await timers.runNext();
  assert.equal(states.at(-1).streamUrl, `https://desktop-stbes5q.tail0c62af.ts.net/live/stream.mjpg?token=${encodeURIComponent(token2)}`);

  // Visibility hidden stops stream immediately
  docVisible = false;
  ctrl.sync();
  assert.equal(states.at(-1).streamUrl, null);
  assert.equal(states.at(-1).mode, 'hidden');
  assert.equal(timers.pending().length, 0);

  // Panel hidden also keeps stream stopped
  docVisible = true;
  panelVisible = false;
  ctrl.sync();
  assert.equal(states.at(-1).streamUrl, null);

  ctrl.destroy();
});

test('controller refreshes token proactively before expiry and handles 401/503/offline backoff', async () => {
  const timers = fakeTimers();
  const states = [];
  const now = 1_700_000_000_000;
  const token1 = makeJwt({ exp: Math.floor(now / 1000) + 3600 });
  const token2 = makeJwt({ exp: Math.floor(now / 1000) + 7200 });
  let currentToken = token1;
  let httpMode = '200';

  const ctrl = Live.createController({
    baseUrl: 'https://desktop-stbes5q.tail0c62af.ts.net',
    getToken: async force => {
      if (force) currentToken = token2;
      return currentToken;
    },
    isSignedIn: () => true,
    isPanelVisible: () => true,
    isDocumentVisible: () => true,
    fetchImpl: async url => {
      if (httpMode === 'network_error') throw new Error('ECONNREFUSED');
      if (httpMode === '503') return { ok: false, status: 503, async json() { return { error: 'busy' }; } };
      if (httpMode === '401_once' && url.includes(token1)) return { ok: false, status: 401, async json() { return { error: 'unauthorized' }; } };
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            ok: true,
            fps: 4.2,
            analysedFps: 1.0,
            counts: { cow_standing: 1, cow_lying: 0, person: 0 },
            cameraConnected: true,
            lastFrameTs: now
          };
        }
      };
    },
    onState: s => states.push(s),
    now: () => now,
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer
  });

  // 401 on token1 triggers immediate force-refresh to token2 and succeeds
  httpMode = '401_once';
  ctrl.sync();
  await new Promise(r => setImmediate(r));
  assert.equal(states.at(-1).streamUrl, `https://desktop-stbes5q.tail0c62af.ts.net/live/stream.mjpg?token=${encodeURIComponent(token2)}`);
  ctrl.onStreamLoad();

  // Stream error followed by 503 probe shows Kamera sedang ditonton pengguna lain and clears streamUrl
  httpMode = '503';
  await ctrl.onStreamError();
  assert.equal(states.at(-1).streamUrl, null);
  assert.equal(states.at(-1).mode, 'busy');
  assert.equal(states.at(-1).message, 'Kamera sedang ditonton pengguna lain');

  // Network error shows PC kandang tidak terjangkau with exponential backoff timers
  httpMode = 'network_error';
  await timers.runNext();
  await new Promise(r => setImmediate(r));
  assert.equal(states.at(-1).streamUrl, null);
  assert.equal(states.at(-1).mode, 'unreachable');
  assert.equal(states.at(-1).message, 'PC kandang tidak terjangkau');
  const retryDelays = timers.pending().map(t => t.ms);
  assert.ok(retryDelays.includes(4000));

  ctrl.destroy();
});

test('controller distinguishes starting, disconnected, and 200 status viewers >= maxViewers', async () => {
  const timers = fakeTimers();
  const states = [];
  const now = 1_700_000_000_000;
  const token = makeJwt({ exp: Math.floor(now / 1000) + 3600 });
  let statusPayload = { ok: false, cameraConnected: false, lastFrameTs: 0, viewers: 0, maxViewers: 1 };

  const ctrl = Live.createController({
    baseUrl: 'https://desktop-stbes5q.tail0c62af.ts.net',
    getToken: async () => token,
    isSignedIn: () => true,
    isPanelVisible: () => true,
    isDocumentVisible: () => true,
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      async json() { return statusPayload; }
    }),
    onState: s => states.push(s),
    now: () => now,
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer
  });

  ctrl.sync();
  await new Promise(r => setImmediate(r));
  assert.equal(states.at(-1).mode, 'starting');
  assert.equal(states.at(-1).pillText, 'MEMULAI…');
  assert.equal(states.at(-1).message, 'Layanan kamera sedang dimulai');

  statusPayload = { ok: false, cameraConnected: false, lastFrameTs: now - 30000, viewers: 0, maxViewers: 1 };
  await timers.runNext();
  await new Promise(r => setImmediate(r));
  assert.equal(states.at(-1).mode, 'disconnected');
  assert.equal(states.at(-1).pillText, 'KAMERA TERPUTUS');
  assert.equal(states.at(-1).message, 'CCTV belum terhubung ke PC kandang');

  statusPayload = { ok: true, cameraConnected: true, lastFrameTs: now, viewers: 1, maxViewers: 1 };
  await timers.runNext();
  await new Promise(r => setImmediate(r));
  assert.equal(states.at(-1).mode, 'busy');
  assert.equal(states.at(-1).pillText, 'PENONTON PENUH');
  assert.equal(states.at(-1).message, 'Kamera sedang ditonton pengguna lain');
  assert.match(states.at(-1).detail, /1 orang sekaligus/);
  assert.equal(states.at(-1).streamUrl, null);

  ctrl.destroy();
});

test('firebase.json CSP allows exact tailnet origin in img-src and connect-src and nothing broader', () => {
  const fb = JSON.parse(fs.readFileSync(path.join(root, 'firebase.json'), 'utf8'));
  const hosting = Array.isArray(fb.hosting) ? fb.hosting.find(h => h.target === 'dashboard' || h.public === 'public') : fb.hosting;
  const htmlHeaders = hosting.headers.filter(h => h.source === '/' || h.source === '**/*.html');
  assert.equal(htmlHeaders.length, 2);
  for (const entry of htmlHeaders) {
    const csp = entry.headers.find(h => h.key === 'Content-Security-Policy')?.value;
    assert.ok(csp);
    const imgSrc = csp.match(/img-src\s+([^;]+)/)?.[1] || '';
    const connectSrc = csp.match(/connect-src\s+([^;]+)/)?.[1] || '';
    assert.ok(imgSrc.includes('https://desktop-stbes5q.tail0c62af.ts.net'));
    assert.ok(connectSrc.includes('https://desktop-stbes5q.tail0c62af.ts.net'));
    assert.doesNotMatch(csp, /\*\.ts\.net|\*\.tail0c62af\.ts\.net|(?:^|\s)https:\/\/\*(?:\s|;|$)/);
  }
});

test('synthetic preview serves local mock status.json and multipart stream.mjpg with auth/503 checks', async t => {
  const child = spawn(process.execPath, ['scripts/preview-synthetic.cjs'], {
    cwd: root, env: { ...process.env, PORT: '0' }, stdio: ['ignore', 'pipe', 'pipe']
  });
  t.after(() => child.kill());
  const origin = await new Promise((resolve, reject) => {
    let out = '';
    const timer = setTimeout(() => reject(new Error('Synthetic preview startup timed out')), 5000);
    child.once('exit', code => { clearTimeout(timer); reject(new Error(`Synthetic preview exited: ${code}`)); });
    child.stdout.on('data', data => {
      out += data;
      const match = out.match(/http:\/\/127\.0\.0\.1:(\d+)/);
      if (match) { clearTimeout(timer); resolve(match[0]); }
    });
  });

  const unauth = await fetch(origin + '/live/status.json');
  assert.equal(unauth.status, 401);

  const okStatus = await fetch(origin + '/live/status.json?token=syn-tok');
  assert.equal(okStatus.status, 200);
  const body = await okStatus.json();
  assert.equal(body.ok, true);
  assert.equal(body.cameraConnected, true);
  assert.equal(typeof body.counts.cow_standing, 'number');

  const busy = await fetch(origin + '/live/status.json?token=syn-tok', {
    headers: { Referer: `${origin}/?scenario=live&live=503` }
  });
  assert.equal(busy.status, 503);

  const ac = new AbortController();
  const stream = await fetch(origin + '/live/stream.mjpg?token=syn-tok', { signal: ac.signal });
  assert.equal(stream.status, 200);
  assert.match(stream.headers.get('content-type'), /multipart\/x-mixed-replace;\s*boundary=frame/);
  const reader = stream.body.getReader();
  const chunk = await reader.read();
  ac.abort();
  assert.equal(chunk.done, false);
  const headText = Buffer.from(chunk.value.slice(0, 80)).toString('latin1');
  assert.match(headText, /--frame\r\nContent-Type: image\/jpeg/);
});

test('Kamera live panel lives on Aktivitas Sapi (herd) page above herdStatus and uses uncropped 16:9 layout', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'css/style.css'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');

  const dashSectionEnd = html.indexOf('<section class="page-heading" data-page="herd"');
  const camPos = html.indexOf('id="liveCamSection"');
  const herdStatusPos = html.indexOf('id="herdStatusTitle"');
  assert.ok(dashSectionEnd > 0 && camPos > dashSectionEnd && camPos < herdStatusPos);
  assert.match(html, /<section id="liveCamSection" class="live-cam-section" data-page="herd"[^>]*hidden/);
  assert.equal((app.match(/isPanelVisible:/g) || []).length, 1);
  assert.match(app, /isPanelVisible:\s*\(\)\s*=>\s*selectedPage\s*===\s*'herd'/);

  const stageRule = css.match(/\.live-cam-stage\s*\{([^}]+)\}/)?.[1] || '';
  const imgRule = css.match(/\.live-cam-img\s*\{([^}]+)\}/)?.[1] || '';
  assert.match(stageRule, /aspect-ratio:\s*16\s*\/\s*9/);
  assert.doesNotMatch(stageRule, /max-height:/);
  assert.match(imgRule, /width:\s*100%/);
  assert.match(imgRule, /height:\s*auto/);
  assert.match(imgRule, /object-fit:\s*contain/);
});
