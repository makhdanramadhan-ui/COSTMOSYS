const test = require('node:test');
const assert = require('node:assert/strict');
const W = require('../js/esp-wifi.js');

const NOW = 1_800_000_000_000;
const status = { ssid: 'Suratman-EXT', wifiSaved: ['Suratman-EXT', 'tselhome-9139'], lastSeen: NOW - 10_000 };

test('a stale status is offline and blocks every Wi-Fi action', () => {
  const view = W.wifiView({ ...status, lastSeen: NOW - W.ONLINE_WINDOW_MS - 1 }, {}, NOW);
  assert.equal(view.online, false);
  assert.equal(view.canAct, false);
  assert.equal(view.network, 'Tidak terhubung');
  assert.equal(W.wifiView(status, {}, NOW).canAct, true);
});

test('an accepted reset newer than the last status reports switching, even after a page reload', () => {
  const commands = { wifiResetAck: { id: 'a', result: 'accepted', ssid: 'Suratman-EXT', ts: NOW - 5_000 } };
  const view = W.wifiView(status, commands, NOW);
  assert.equal(view.state, 'switching');
  assert.equal(view.canAct, false);
  assert.match(view.text, /Suratman-EXT.*COSTMOSYS-ESP-Kanan.*192\.168\.4\.1/);
  assert.equal(W.wifiView({ ...status, lastSeen: NOW - 1_000 }, commands, NOW).canAct, true);
});

test('pending reset and Wi-Fi commands block new actions until the ack timeout', () => {
  assert.equal(W.wifiView(status, { wifiReset: { id: 'p', at: NOW - 5_000 } }, NOW).canAct, false);
  assert.equal(W.wifiView(status, { wifiReset: { id: 'p', at: NOW - W.ACK_TIMEOUT_MS - 1 } }, NOW).state, 'unanswered');
  const scan = W.wifiView(status, { wifi: { id: 'w', action: 'scan', at: NOW - 3_000 } }, NOW);
  assert.equal(scan.canAct, false);
  assert.match(scan.text, /memindai/);
});

test('a connect in progress is reported as switching until the result or timeout, and a failure names the fallback', () => {
  const connecting = { wifiResult: { id: 'c', action: 'connect', result: 'connecting', ssid: 'ciwak', ts: NOW - 5_000 } };
  const view = W.wifiView(status, connecting, NOW);
  assert.equal(view.switching, true);
  assert.equal(view.canAct, false);
  assert.match(view.text, /ciwak/);
  const timedOut = { wifiResult: { ...connecting.wifiResult, ts: NOW - W.CONNECT_TIMEOUT_MS - 1 } };
  assert.equal(W.wifiView(status, timedOut, NOW).canAct, true);
  const failed = { wifiResult: { id: 'c', action: 'connect', result: 'fail', ssid: 'ciwak', reason: 'SSID tidak ditemukan', fallback: 'Suratman-EXT', ts: NOW - 5_000 } };
  assert.equal(W.wifiView(status, failed, NOW).text, 'Gagal tersambung ke ciwak: SSID tidak ditemukan. ESP kembali ke Suratman-EXT.');
});

test('scan results mark saved and current networks and drop entries without an SSID', () => {
  const result = { wifiResult: { id: 's', action: 'scan', result: 'ok', ts: NOW - 1_000, networks: [
    { ssid: 'Suratman-EXT', rssi: -50, secured: true }, { ssid: 'tselhome-9139', rssi: -80, secured: true },
    { ssid: 'Kafe', rssi: -70, secured: false }, { ssid: '', rssi: -40 }] } };
  const { scan } = W.wifiView(status, result, NOW);
  assert.deepEqual(scan.networks.map(n => [n.ssid, n.saved, n.current, n.secured]),
    [['Suratman-EXT', true, true, true], ['tselhome-9139', true, false, true], ['Kafe', false, false, false]]);
  assert.equal(W.signalLabel(-80), 'Lemah');
});

test('joining a new network with five saved warns which saved network is replaced', () => {
  const saved = ['a', 'b', 'c', 'd', 'e'];
  assert.equal(W.evictionNote(saved, 'f'), 'Wi-Fi tersimpan sudah 5. Bila berhasil, f menggantikan e.');
  assert.equal(W.evictionNote(saved, 'c'), '');
  assert.equal(W.evictionNote(['a'], 'f'), '');
});
