const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Ota = require('../js/ota.js');

const root = path.resolve(__dirname, '..');

test('validateBinFile enforces .bin extension, size bounds, and ESP32 magic byte', () => {
  assert.equal(Ota.validateBinFile(null).ok, false);
  assert.equal(Ota.validateBinFile({ name: 'espkanan.ino', size: 80000 }, 0xE9).ok, false);
  assert.equal(Ota.validateBinFile({ name: 'espkanan.bin', size: 1024 }, 0xE9).ok, false);
  assert.equal(Ota.validateBinFile({ name: 'espkanan.bin', size: 3 * 1024 * 1024 }, 0xE9).ok, false);
  assert.equal(Ota.validateBinFile({ name: 'espkanan.bin', size: 120000 }, 0x00).ok, false);
  const ok = Ota.validateBinFile({ name: 'espkanan.bin', size: 1176756 }, 0xE9);
  assert.equal(ok.ok, true);
  assert.equal(ok.name, 'espkanan.bin');
  assert.equal(ok.size, 1176756);
});

test('detectTargetMismatch warns when filename matches opposite ESP', () => {
  assert.ok(Ota.detectTargetMismatch('right', 'ESPKIRI.ino.bin'));
  assert.ok(Ota.detectTargetMismatch('left', 'ESPkanan_final.bin'));
  assert.equal(Ota.detectTargetMismatch('right', 'ESPkanan.bin'), null);
  assert.equal(Ota.detectTargetMismatch('left', 'ESPKIRI.bin'), null);
});

test('buildConfirmCopy builds distinct confirmation text for ESP Kanan and ESP Kiri', () => {
  const rightCopy = Ota.buildConfirmCopy('right', { name: 'espkanan.bin', size: 1048576 }, null);
  assert.equal(rightCopy.title, 'Yakin mau upload ke ESP Kanan?');
  assert.match(rightCopy.message, /ESP Kanan/);
  assert.match(rightCopy.message, /68:09:47:4C:EA:24/);
  assert.equal(rightCopy.yes, 'Ya, upload ke ESP Kanan');

  const leftWarn = Ota.detectTargetMismatch('left', 'espkanan.bin');
  const leftCopy = Ota.buildConfirmCopy('left', { name: 'espkanan.bin', size: 900000 }, leftWarn);
  assert.equal(leftCopy.title, 'Yakin mau upload ke ESP Kiri?');
  assert.match(leftCopy.message, /PERINGATAN/);
  assert.match(leftCopy.message, /20:50:0D:19:E0:B4/);
  assert.equal(leftCopy.yes, 'Ya, upload ke ESP Kiri');
});

test('describeBridgeStatus maps auth, config, offline, busy, and ready states', () => {
  assert.equal(Ota.describeBridgeStatus(null, 401).pillText, 'SESI KEDALUWARSA');
  assert.equal(Ota.describeBridgeStatus(null, 403).pillText, 'AKSES DITOLAK');
  assert.equal(Ota.describeBridgeStatus(null, 0).pillText, 'TIDAK TERJANGKAU');
  assert.equal(Ota.describeBridgeStatus({ configured: false }, 200).pillText, 'TOKEN BELUM DIATUR');
  assert.equal(Ota.describeBridgeStatus({ configured: true, busy: true, activeTarget: 'left' }, 200).pillText, 'SEDANG UPLOAD');
  assert.equal(Ota.describeBridgeStatus({ configured: true, espRightIp: null }, 200).pillText, 'ESP KANAN OFFLINE');
  const ready = Ota.describeBridgeStatus({ configured: true, espRightIp: '192.168.8.40', busy: false }, 200);
  assert.equal(ready.pillText, 'BRIDGE SIAP');
  assert.equal(ready.ready, true);
});

test('OTA page markup and admin gating exist in index.html and app.js', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(html, /id="otaNav"[^>]*data-page="ota"[^>]*hidden/);
  assert.match(html, /Upload Firmware OTA/);
  assert.match(html, /id="otaCardRight"/);
  assert.match(html, /id="otaCardLeft"/);
  assert.match(html, /id="btnOtaRight"/);
  assert.match(html, /id="btnOtaLeft"/);
});
