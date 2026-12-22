const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../js/telemetry.js');
const W = require('../js/weather.js');

const NOW = Date.UTC(2026, 11, 15, 8, 0, 0);
const weather = W.parse({ dt: NOW / 1000 - 300, main: { temp: 27.4, humidity: 82 } }, NOW - 60000);
const reading = (dsMask, rhMask) => T.view({ ts: NOW, validMask: dsMask, validCount: dsMask ? 6 : 0, avg: dsMask ? 30 : null,
  t1: 30, t2: 30, t3: 30, t4: 30, t5: 30, t6: 30, h1: 60, h2: 60, h3: 60, h4: 60, humidityValidMask: rhMask }, NOW);

test('all DS sensors down shows OpenWeather temperature with live DHT humidity', () => {
  const view = reading(0, 15);
  const shown = W.climate(view, weather, NOW);
  assert.equal(W.needed(view), true);
  assert.equal(shown.tempFallback, true);
  assert.equal(shown.rhFallback, false);
  assert.equal(shown.avg, 27.4);
  assert.equal(shown.humidityAvg, 60);
  assert.ok(Number.isFinite(shown.thi));
});

test('all DHT sensors down shows OpenWeather humidity with live DS temperature', () => {
  const shown = W.climate(reading(63, 0), weather, NOW);
  assert.equal(shown.tempFallback, false);
  assert.equal(shown.rhFallback, true);
  assert.equal(shown.avg, 30);
  assert.equal(shown.humidityAvg, 82);
});

test('healthy sensors, offline device, or stale weather never show OpenWeather values', () => {
  const healthy = reading(63, 15);
  assert.equal(W.needed(healthy), false);
  assert.deepEqual([W.climate(healthy, weather, NOW).avg, W.climate(healthy, weather, NOW).humidityAvg], [30, 60]);
  const offline = T.view({ ts: NOW - 60000, validMask: 0, humidityValidMask: 0 }, NOW);
  assert.equal(W.needed(offline), false);
  assert.equal(W.climate(offline, weather, NOW).avg, null);
  const stale = W.climate(reading(0, 0), weather, NOW + W.MAX_AGE_MS + 1);
  assert.equal(stale.tempFallback, true);
  assert.equal(stale.avg, null);
  assert.equal(stale.thi, null);
});

test('humidity reported by the device fills readings and history without counting as DHT', () => {
  const raw = { ts: NOW, validMask: 63, validCount: 6, avg: 30, t1: 30, t2: 30, t3: 30, t4: 30, t5: 30, t6: 30,
    humidityValidMask: 0, humidityAvg: 82, humiditySource: 'openweather' };
  const view = T.view(raw, NOW);
  assert.equal(view.humidityAvg, 82);
  assert.equal(view.humidityValidCount, 0);
  assert.equal(W.needed(view), false);
  assert.equal(W.climate(view, null, NOW).humidityAvg, 82);
  const row = T.logRow(raw);
  assert.equal(row.humidityAvg, 82);
  assert.ok(Number.isFinite(row.thi));
  assert.equal(T.view({ ...raw, humiditySource: null }, NOW).humidityAvg, null);
  assert.equal(T.view({ ...raw, humidityValidMask: 1, h1: 60 }, NOW).humidityAvg, 60);
});

test('invalid OpenWeather payloads are rejected', () => {
  assert.equal(W.parse({ main: { temp: 'x', humidity: 50 } }, NOW), null);
  assert.equal(W.parse({ main: { temp: 25, humidity: 140 } }, NOW), null);
  assert.equal(W.parse(null, NOW), null);
});
