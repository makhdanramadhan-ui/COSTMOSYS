const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const assets = new Set(['index.html', 'css/style.css', 'assets/farm-scene.svg', 'js/core.js', 'js/control.js', 'js/telemetry.js', 'js/weather.js', 'js/herd.js', 'js/config.js',
  'js/live-camera.js', 'js/firebase-public.js', 'js/app.js', 'js/access.js', 'js/admin.js', 'js/esp-wifi.js', 'js/ota.js', 'js/i18n.js']);
const bridge = path.join(__dirname, 'synthetic', 'firebase-bridge.js');
const liveFrames = [1, 2].map(n => fs.readFileSync(path.join(__dirname, 'synthetic', `live-frame-${n}.jpg`)));
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml' };
const csp = "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
const marker = `
<style>
.synthetic-chip{display:inline-block;padding:4px 9px;border:1.5px solid #6f4a05;border-radius:6px;background:#f3e2b4;color:#6f4a05;font:700 11.5px/1.4 system-ui,sans-serif;letter-spacing:.06em}
.auth-form-wrap > .synthetic-chip{margin-bottom:16px}
@media (max-width:600px){.statusbar .synthetic-chip{order:2}}
.synthetic-hint{margin-top:14px;padding:10px 12px;border:1px dashed #6f4a05;border-radius:8px;background:#f3e2b4;color:#6f4a05;font-size:13px;line-height:1.6}
</style>
<script>
document.querySelector('#localPreviewNotice span').innerHTML='<b>Pratinjau sintetis.</b> Data contoh buatan, bukan pembacaan kandang. Tidak terhubung ke Firebase atau perangkat.';
document.getElementById('localPreviewNotice').hidden=false;
function chip(){var c=document.createElement('span');c.className='synthetic-chip';c.setAttribute('role','note');c.textContent='DATA SINTETIS · tanpa perangkat asli';return c;}
var bar=document.querySelector('.statusbar');if(bar)bar.children[0].after(chip());
var wrap=document.querySelector('.auth-form-wrap');if(wrap)wrap.prepend(chip());
(function(){var form=document.getElementById('loginForm');if(!form)return;var hint=document.createElement('p');hint.className='synthetic-hint';
hint.innerHTML='<b>Akun contoh sintetis</b> (password bebas): admin@contoh.test, operator@contoh.test, viewer@contoh.test, nopermission@contoh.test, disabled@contoh.test.';
form.parentNode.insertBefore(hint,form.nextSibling);})();
</script>
`;
const server = http.createServer((req, res) => {
  if (!['GET', 'HEAD', 'POST', 'OPTIONS'].includes(req.method)) { res.writeHead(405); res.end(); return; }
  let reqUrl, asset;
  try { reqUrl = new URL(req.url, 'http://localhost'); asset = reqUrl.pathname.slice(1) || 'index.html'; }
  catch { res.writeHead(400); res.end(); return; }
  const refererParams = (() => { try { return new URL(req.headers.referer || 'http://localhost/').searchParams; } catch { return new URLSearchParams(); } })();
  if (asset === 'live/ota/status' || asset === 'live/ota/right' || asset === 'live/ota/left') {
    const jsonHeaders = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
    if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
    const auth = String(req.headers.authorization || '');
    if (!auth.toLowerCase().startsWith('bearer ')) {
      res.writeHead(401, jsonHeaders);
      res.end(JSON.stringify({ error: 'unauthorized', message: 'Sesi login tidak valid.' }));
      return;
    }
    if (asset === 'live/ota/status') {
      res.writeHead(200, jsonHeaders);
      res.end(JSON.stringify({
        configured: true,
        espRightIp: '192.168.8.40',
        espRightMac: '68:09:47:4C:EA:24',
        lanHostIp: '192.168.8.10',
        busy: false,
        activeTarget: null,
        lastResult: null
      }));
      return;
    }
    if (req.method !== 'POST') { res.writeHead(405, jsonHeaders); res.end(); return; }
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      const buf = Buffer.concat(chunks);
      if (buf.length < 65536 || buf[0] !== 0xE9) {
        res.writeHead(400, jsonHeaders);
        res.end(JSON.stringify({ error: 'invalid_firmware', message: 'File .bin ESP32 tidak valid.' }));
        return;
      }
      const isRight = asset === 'live/ota/right';
      res.writeHead(200, jsonHeaders);
      res.end(JSON.stringify({
        ok: true,
        target: isRight ? 'right' : 'left',
        restarting: isRight,
        queued: !isRight,
        size: buf.length,
        espIp: '192.168.8.40',
        message: isRight
          ? 'Simulasi: Firmware ESP Kanan diterima. Perangkat sedang restart.'
          : 'Simulasi: Perintah OTA ESP Kiri diterima ESP Kanan. ESP Kiri akan mengunduh via LAN.'
      }));
    });
    return;
  }
  if (!['GET', 'HEAD'].includes(req.method)) { res.writeHead(405); res.end(); return; }
  if (asset === 'live/status.json' || asset === 'live/stream.mjpg') {
    const token = reqUrl.searchParams.get('token');
    const liveMode = refererParams.get('live') || 'ok';
    const jsonHeaders = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
    if (liveMode === 'offline') { req.socket.destroy(); return; }
    if (!token || liveMode === '401') { res.writeHead(401, jsonHeaders); res.end(req.method === 'HEAD' ? undefined : JSON.stringify({ error: 'unauthorized' })); return; }
    if (liveMode === '503') { res.writeHead(503, jsonHeaders); res.end(req.method === 'HEAD' ? undefined : JSON.stringify({ error: 'busy', reason: 'viewer_limit_reached', viewers: 1, maxViewers: 1 })); return; }
    if (asset === 'live/status.json') {
      const connected = liveMode !== 'disconnected' && liveMode !== 'starting';
      const now = Date.now();
      const payload = {
        ok: connected,
        fps: connected ? 4.5 : 0,
        analysedFps: connected ? 1.0 : 0,
        counts: connected ? { cow_standing: 5, cow_lying: 4, person: 0 } : { cow_standing: 0, cow_lying: 0, person: 0 },
        stalls: connected ? { S01: 'standing', S02: 'lying', S03: 'standing', S05: 'standing', S06: 'lying', S07: 'standing', S08: 'lying', S09: 'standing', S10: 'lying' } : {},
        cameraConnected: connected,
        lastFrameTs: liveMode === 'starting' ? 0 : (connected ? now : now - 30000),
        viewers: 0,
        maxViewers: 1,
        lastFirebaseWrite: { status: 200, ts: now - 15000 }
      };
      res.writeHead(200, jsonHeaders);
      res.end(req.method === 'HEAD' ? undefined : JSON.stringify(payload));
      return;
    }
    if (liveMode === 'disconnected') {
      res.writeHead(503, jsonHeaders);
      res.end(req.method === 'HEAD' ? undefined : JSON.stringify({ error: 'camera_disconnected' }));
      return;
    }
    res.writeHead(200, {
      'Content-Type': 'multipart/x-mixed-replace; boundary=frame',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    });
    if (req.method === 'HEAD') { res.end(); return; }
    let frameIndex = 0;
    const sendFrame = () => {
      if (res.destroyed || res.writableEnded) return;
      const buf = liveFrames[frameIndex % liveFrames.length];
      frameIndex++;
      res.write(`--frame\r\nContent-Type: image/jpeg\r\nContent-Length: ${buf.length}\r\n\r\n`);
      res.write(buf);
      res.write('\r\n');
    };
    sendFrame();
    const timer = setInterval(sendFrame, 250);
    const stop = () => clearInterval(timer);
    req.on('close', stop);
    res.on('close', stop);
    return;
  }
  const delay = asset === 'js/firebase.js' ? Math.max(0, Math.min(20000, Number(refererParams.get('sdkDelay')) || 0)) : 0;
  const headers = type => ({ 'Content-Type': `${type}; charset=utf-8`, 'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': csp });
  let file;
  if (asset === 'js/firebase.js') file = bridge;
  else if (assets.has(asset)) file = path.join(root, asset);
  else { res.writeHead(404); res.end('Not found'); return; }
  setTimeout(() => fs.readFile(file, 'utf8', (error, data) => {
    if (error) { res.writeHead(500); res.end('Asset unavailable'); return; }
    if (asset === 'index.html') data = data.replace('</body>', marker + '</body>');
    res.writeHead(200, headers(types[path.extname(asset)]));
    res.end(req.method === 'HEAD' ? undefined : data);
  }), delay);
});
server.on('error', error => { console.error(`Preview sintetis gagal: ${error.message}`); process.exitCode = 1; });
server.listen(Number(process.env.PORT || 8766), '127.0.0.1', () => {
  console.log(`COSTMOSYS SYNTHETIC preview: http://127.0.0.1:${server.address().port}`);
  console.log('Data buatan. Tidak ada koneksi ke Firebase atau perangkat; CSP memblokir request keluar.');
});
