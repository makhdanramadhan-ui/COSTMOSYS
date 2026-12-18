const test = require('node:test');
const assert = require('node:assert/strict');
const W = require('../js/esp-wifi.js');

const NOW = 1_800_000_000_000;
const status = { ssid: 'Suratman-EXT', wifiSaved: ['Suratman-EXT', 'tselhome-9139'], lastSeen: NOW - 10_000 };

test('a stale status is offline and cannot be reset', () => {
  const view = W.wifiView({ ...status, lastSeen: NOW - W.ONLINE_WINDOW_MS - 1 }, {}, NOW);
  assert.equal(view.online, false);
  assert.equal(view.canReset, false);
  assert.equal(view.network, 'Tidak terhubung');
  assert.equal(W.wifiView(status, {}, NOW).canReset, true);
});

test('an accepted reset newer than the last status reports switching, even after a page reload', () => {
  const commands = { wifiResetAck: { id: 'a', result: 'accepted', ssid: 'Suratman-EXT', ts: NOW - 5_000 } };
  const view = W.wifiView(status, commands, NOW);
  assert.equal(view.state, 'switching');
  assert.equal(view.online, false);
  assert.equal(view.canReset, false);
  assert.match(view.text, /Suratman-EXT.*COSTMOSYS-ESP-Kanan.*192\.168\.4\.1/);
  const back = W.wifiView({ ...status, lastSeen: NOW - 1_000 }, commands, NOW);
  assert.equal(back.state, 'idle');
  assert.equal(back.canReset, true);
});

test('a pending command blocks a second reset until the ack timeout, then explains it is unanswered', () => {
  const pending = { wifiReset: { id: 'p', at: NOW - 5_000, by: 'admin' } };
  assert.equal(W.wifiView(status, pending, NOW).state, 'waiting');
  assert.equal(W.wifiView(status, pending, NOW).canReset, false);
  const old = { wifiReset: { id: 'p', at: NOW - W.ACK_TIMEOUT_MS - 1, by: 'admin' } };
  assert.equal(W.wifiView(status, old, NOW).state, 'unanswered');
});
