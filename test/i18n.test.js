const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const I18n = require('../js/i18n.js');

const root = path.resolve(__dirname, '..');

test('normalizeLang defaults to id and accepts en case-insensitively', () => {
  assert.equal(I18n.normalizeLang(''), 'id');
  assert.equal(I18n.normalizeLang('id'), 'id');
  assert.equal(I18n.normalizeLang('en'), 'en');
  assert.equal(I18n.normalizeLang('EN'), 'en');
  assert.equal(I18n.normalizeLang('fr'), 'id');
});

test('translateText maps exact labels and dynamic patterns to English while preserving whitespace', () => {
  assert.equal(I18n.translateText('Aktivitas Sapi', 'en'), 'Cow Activity');
  assert.equal(I18n.translateText('  Riwayat sensor ', 'en'), '  Sensor history ');
  assert.equal(I18n.translateText('Upload Firmware OTA', 'en'), 'OTA Firmware Upload');
  assert.equal(I18n.translateText('OFFLINE / DATA LAMA', 'en'), 'OFFLINE / STALE DATA');
  assert.equal(I18n.translateText('Sapi 5', 'en'), 'Cow 5');
  assert.equal(I18n.translateText('12 akun', 'en'), '12 accounts');
  assert.equal(I18n.translateText('Aktivitas Sapi — COSTMOSYS', 'en'), 'Cow Activity — COSTMOSYS');
  assert.equal(I18n.translateText('Aktivitas Sapi', 'id'), 'Aktivitas Sapi');
});

test('index.html exposes ID/EN language switch in topbar and loads js/i18n.js', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(html, /id="langSwitch"/);
  assert.match(html, /id="langId"[^>]*data-lang="id"/);
  assert.match(html, /id="langEn"[^>]*data-lang="en"/);
  assert.match(html, /js\/i18n\.js\?v=\d+/);
});
