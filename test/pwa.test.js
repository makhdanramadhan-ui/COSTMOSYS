const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const PWA = require('../js/pwa.js');

const root = path.resolve(__dirname, '..');

test('detectPlatform recognizes Android, iOS, iPadOS, Windows, macOS, and Linux', () => {
  assert.deepEqual(
    PWA.detectPlatform('Mozilla/5.0 (Linux; Android 15; Xiaomi 12T) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36'),
    { os: 'android', browser: 'chrome' }
  );
  assert.deepEqual(
    PWA.detectPlatform('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Version/18.1 Mobile/15E148 Safari/604.1'),
    { os: 'ios', browser: 'safari' }
  );
  assert.deepEqual(
    PWA.detectPlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.1 Safari/605.1.15', 5),
    { os: 'ios', browser: 'safari' }
  );
  assert.deepEqual(
    PWA.detectPlatform('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0'),
    { os: 'windows', browser: 'edge' }
  );
  assert.deepEqual(
    PWA.detectPlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15', 0),
    { os: 'macos', browser: 'safari' }
  );
  assert.deepEqual(
    PWA.detectPlatform('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36'),
    { os: 'linux', browser: 'chrome' }
  );
});

test('instructionsFor returns non-empty guidance for all major platforms', () => {
  for (const p of [
    { os: 'android', browser: 'chrome' },
    { os: 'ios', browser: 'safari' },
    { os: 'ios', browser: 'chrome' },
    { os: 'windows', browser: 'edge' },
    { os: 'windows', browser: 'firefox' },
    { os: 'macos', browser: 'safari' },
    { os: 'macos', browser: 'chrome' },
    { os: 'linux', browser: 'chrome' }
  ]) {
    const g = PWA.instructionsFor(p);
    assert.ok(g.label.length > 0);
    assert.ok(Array.isArray(g.steps) && g.steps.length >= 2);
  }
});

test('PWA manifest, service worker, icons, and sidebar install button are wired cleanly', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.webmanifest'), 'utf8'));
  assert.equal(manifest.short_name, 'COSTMOSYS');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, '/');
  assert.ok(manifest.icons.some((i) => i.sizes === '192x192' && i.src === '/assets/icon-192.png'));
  assert.ok(manifest.icons.some((i) => i.sizes === '512x512' && i.src === '/assets/icon-512.png'));
  for (const icon of ['assets/icon-192.png', 'assets/icon-512.png', 'assets/apple-touch-icon.png']) {
    const buf = fs.readFileSync(path.join(root, icon));
    assert.deepEqual([...buf.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], `invalid PNG header: ${icon}`);
  }
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(html, /<link rel="manifest" href="manifest\.webmanifest"/);
  assert.match(html, /<link rel="apple-touch-icon"[^>]*href="assets\/apple-touch-icon\.png"/);
  assert.match(html, /id="pwaInstallBtn"[^>]*>[\s\S]*?Unduh Aplikasi COSTMOSYS/);
  assert.match(html, /id="pwaInstallDialog"/);
  assert.ok(fs.existsSync(path.join(root, 'sw.js')));
  const fb = fs.readFileSync(path.join(root, 'firebase.json'), 'utf8');
  assert.match(fb, /manifest-src 'self'; worker-src 'self'/);
});
