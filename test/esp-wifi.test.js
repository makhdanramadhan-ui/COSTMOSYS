const test = require('node:test');
const assert = require('node:assert/strict');
const W = require('../js/esp-wifi.js');

const NOW = 1_800_000_000_000;

test('deviceView treats a status older than the online window as offline and hides its SSID', () => {
  const status = { ssid: 'Suratman-EXT', wifiSaved: ['Suratman-EXT', 'Hotspot'], lastSeen: NOW - W.ONLINE_WINDOW_MS - 1 };
  assert.deepEqual(W.deviceView(status, NOW), { online: false, ssid: '', saved: ['Suratman-EXT', 'Hotspot'], lastSeen: status.lastSeen });
  assert.equal(W.deviceView({ ...status, lastSeen: NOW - 1000 }, NOW).ssid, 'Suratman-EXT');
  assert.equal(W.deviceView(null, NOW).online, false);
});

test('requestView waits for the matching acknowledgement and ignores acks from older requests', () => {
  const request = { id: 'new-request', sentAt: NOW - 5000 };
  const stale = { wifiResetAck: { id: 'old-request', result: 'accepted', ssid: 'Suratman-EXT' } };
  assert.equal(W.requestView(request, stale, NOW).state, 'waiting');
  assert.equal(W.requestView(request, stale, NOW).busy, true);
  const ack = { wifiResetAck: { id: 'new-request', result: 'accepted', ssid: 'Suratman-EXT', ts: NOW - 3000 } };
  const accepted = W.requestView(request, ack, NOW, NOW - 4000);
  assert.equal(accepted.state, 'accepted');
  assert.equal(accepted.busy, true);
  assert.match(accepted.text, /Suratman-EXT.*COSTMOSYS-ESP-Kanan.*192\.168\.4\.1/);
  assert.equal(W.requestView(request, ack, NOW, NOW - 1000).busy, false);
});

test('requestView reports expired commands and unanswered requests after the ack timeout', () => {
  const request = { id: 'r1', sentAt: NOW - W.ACK_TIMEOUT_MS - 1 };
  assert.equal(W.requestView(request, { wifiResetAck: { id: 'r1', result: 'expired' } }, NOW).state, 'expired');
  const timeout = W.requestView(request, {}, NOW);
  assert.equal(timeout.state, 'timeout');
  assert.equal(timeout.busy, false);
  assert.equal(W.requestView(null, {}, NOW).state, 'idle');
});
