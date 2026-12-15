const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const C = require('../js/control.js');
const T = require('../js/telemetry.js');
const W = require('../js/weather.js');
const app = fs.readFileSync(path.join(__dirname, '../js/app.js'), 'utf8');
const source = app.slice(app.indexOf('const profileOf ='), app.indexOf('function markSettingsDirty'))
  + app.slice(app.indexOf('function zoneOf('), app.indexOf('function refreshTelemetry('))
  + app.slice(app.indexOf('function drawChart('), app.indexOf("window.addEventListener('resize', drawChart)"));

function setup(basis = 'temperature') {
  const elements = new Map();
  function element() {
    const children = new Map();
    return { textContent: '', className: '', hidden: false, style: {}, dataset: {},
      classList: { toggle() {} },
      querySelector(selector) { if (!children.has(selector)) children.set(selector, element()); return children.get(selector); } };
  }
  const $ = id => { if (!elements.has(id)) elements.set(id, element()); return elements.get(id); };
  const wrappers = ['temperature', 'thi'].map(b => Object.assign(element(), { dataset: { thresholdBasis: b }, hidden: true }));
  const raw = { ts: Date.now(), validMask: 63, validCount: 6, avg: 30,
    t1: 28, t2: 29, t3: 30, t4: 30, t5: 31, t6: 32,
    h1: 60, h2: 65, h3: 75, h4: 80, humidityValidMask: 15 };
  const view = T.view(raw, raw.ts);
  const labels = [], dashes = [], seriesMoves = [];
  const canvas = $('chart');
  canvas.clientWidth = 600;
  canvas.getContext = () => ({ setTransform() {}, clearRect() {}, beginPath() {}, save() {}, restore() {},
    moveTo(x, y) { if (this.lineWidth === 2.5) seriesMoves.push({ x, y }); },
    lineTo(x, y) { if (this.lineWidth === 2.5) seriesMoves.push({ x, y }); },
    stroke() {},
    fillText(text) { labels.push(text); }, setLineDash(value) { dashes.push(value); } });
  $('chartMetric').value = 'temperature';
  const saved = C.normalize({ controlBasis: basis, profiles: {
    temperature: { threshold: 31.5 }, thi: { threshold: 79.5 } } });
  const context = vm.createContext({ $, window: { devicePixelRatio: 1 }, appliedCfg: saved, controlLoaded: true, SCSTelemetry: T, SCSWeather: W, weather: null,
    sensorView: view, temps: view.s, humidities: view.h, telemetry: raw,
    document: { documentElement: {}, querySelectorAll: () => wrappers },
    getComputedStyle: () => ({ getPropertyValue: value => value }),
    chartTheme: () => ({ grid: 'grid', txt: 'txt', empty: 'empty', threshold: 'threshold', thi: 'thi', avg: 'avg' }),
    fmtValue: value => T.finite(value) ? value.toFixed(1) : '—',
    chartLogs: [], chartHours: 1, chartFloor: 0, chartPlot: null, chartPointerX: null,
    history: [0, 1].map(i => ({ t: Date.now() - 1000 + i * 500, s: view.s, h: view.h, thi: view.thi, avg: view.avg, humidityAvg: view.humidityAvg })) });
  vm.runInContext(source, context);
  return { $, wrappers, context, labels, dashes, seriesMoves,
    render: () => context.renderSensors(), draw: () => { labels.length = 0; dashes.length = 0; seriesMoves.length = 0; context.drawChart(); } };
}

test('saved Suhu shows only the user temperature threshold and neutral THI monitoring', () => {
  const ui = setup(); ui.render();
  assert.deepEqual(ui.wrappers.map(el => el.hidden), [false, true]);
  assert.equal(ui.$('thresholdLabel').textContent, '31.5°C');
  assert.equal(ui.$('thiValue').textContent, '81.4');
  assert.equal(ui.$('thiStatus').textContent, 'TERPANTAU');
  assert.equal(ui.$('thiStatus').className, 'status-pill normal');
});

test('saved THI shows only the user THI threshold and neutral temperature details/colors', () => {
  const ui = setup('thi'); ui.render();
  assert.deepEqual(ui.wrappers.map(el => el.hidden), [true, false]);
  assert.equal(ui.$('thiThresholdLabel').textContent, '79.5');
  assert.equal(ui.$('thiStatus').textContent, 'THRESHOLD THI TERCAPAI');
  assert.equal(ui.$('avgStatus').textContent, 'TERPANTAU');
  assert.equal(ui.$('avgStatus').className, 'status-pill normal');
  assert.equal(ui.$('zoneTemp').dataset.state, 'off');
  assert.equal(ui.$('zoneTemp').dataset.zone, '');
});

test('draft basis/threshold edits cannot change saved summary visibility or comparisons', () => {
  const ui = setup();
  ui.context.CFG = C.normalize({ controlBasis: 'thi', threshold: 88 });
  ui.render();
  assert.deepEqual(ui.wrappers.map(el => el.hidden), [false, true]);
  assert.equal(ui.$('thresholdLabel').textContent, '31.5°C');
  assert.equal(ui.$('thiStatus').textContent, 'TERPANTAU');
  ui.context.appliedCfg = C.normalize({ controlBasis: 'thi', threshold: 88 });
  ui.render();
  assert.deepEqual(ui.wrappers.map(el => el.hidden), [true, false]);
  assert.equal(ui.$('thiThresholdLabel').textContent, '88.0');
  assert.equal(ui.$('thiStatus').textContent, 'DI BAWAH THRESHOLD THI');
});

test('unloaded configuration hides both thresholds rather than displaying cached defaults', () => {
  const ui = setup(); ui.context.controlLoaded = false; ui.render();
  assert.deepEqual(ui.wrappers.map(el => el.hidden), [true, true]);
  assert.equal(ui.$('thresholdLabel').textContent, '—');
  assert.equal(ui.$('thiThresholdLabel').textContent, '—');
  assert.equal(ui.$('avgStatus').textContent, 'TERPANTAU');
  assert.equal(ui.$('thiStatus').textContent, 'TERPANTAU');
});

test('manual mode drops every threshold indicator even when the reading is above it', () => {
  for (const basis of ['temperature', 'thi']) {
    const ui = setup(basis);
    ui.context.appliedCfg = C.normalize({ mode: 'manual', controlBasis: basis, profiles: { temperature: { threshold: 20 }, thi: { threshold: 60 } } });
    ui.render();
    assert.deepEqual(ui.wrappers.map(el => el.hidden), [true, true]);
    assert.equal(ui.$('avgStatus').textContent, 'TERPANTAU');
    assert.equal(ui.$('avgStatus').className, 'status-pill normal');
    assert.equal(ui.$('thiStatus').textContent, 'TERPANTAU');
    assert.equal(ui.$('thiStatus').className, 'status-pill normal');
    assert.equal(ui.$('zoneTemp').dataset.zone, '');
    assert.equal(ui.$('zoneTemp').dataset.state, 'off');
    assert.equal(ui.$('zoneTemp').querySelector('.ruler-mark').hidden, false);
    ui.$('chartMetric').value = basis; ui.draw();
    assert.equal(ui.dashes.some(dash => dash.length > 0), false);
  }
});

test('inactive partial temperature stays monitoring; stale data is never shown as current', () => {
  const ui = setup('thi');
  const partial = T.view({ ...ui.context.telemetry, validMask: 31, validCount: 5 });
  Object.assign(ui.context, { sensorView: partial, temps: partial.s, humidities: partial.h });
  ui.render();
  assert.equal(ui.$('avgStatus').textContent, 'TERPANTAU');
  assert.equal(ui.$('avgStatus').className, 'status-pill normal');
  assert.equal(ui.$('humidityStatus').textContent, 'TERPANTAU');
  assert.equal(ui.$('humidityStatus').className, 'status-pill normal');
  assert.notEqual(ui.$('thiValue').textContent, '—');
  const stale = T.view(ui.context.telemetry, ui.context.telemetry.ts + T.ONLINE_WINDOW_MS + 5000);
  Object.assign(ui.context, { sensorView: stale, temps: stale.s, humidities: stale.h });
  ui.render();
  assert.equal(ui.$('avgStatus').textContent, 'DATA BELUM TERSEDIA');
  assert.equal(ui.$('avgTemp').textContent, '—');
  assert.equal(ui.$('thiValue').textContent, '—');
});

test('chart draws a user threshold only for the saved basis, never RH or inactive metrics', () => {
  for (const basis of ['temperature', 'thi']) {
    const ui = setup(basis);
    for (const metric of ['temperature', 'humidity', 'thi']) {
      ui.$('chartMetric').value = metric; ui.draw();
      assert.equal(ui.labels.filter(label => /\d (THI)$|\d°C$/.test(label)).length, metric === basis ? 1 : 0);
      assert.equal(ui.dashes.some(dash => dash.length > 0), metric === basis);
    }
    ui.context.controlLoaded = false; ui.$('chartMetric').value = basis; ui.draw();
    assert.equal(ui.labels.some(label => /\d (THI)$|\d°C$/.test(label)), false);
  }
});

test('temperature display bands use fixed approach width without changing policy and hide unknown markers', () => {
  const ui = setup();
  for (const [value, zone] of [[30.49, 'ok'], [30.5, 'warn'], [30.51, 'warn'], [31.49, 'warn'], [31.5, 'hot']]) {
    ui.context.placeZones(value, true);
    assert.equal(ui.$('zoneTemp').dataset.zone, zone);
    assert.equal(ui.$('zoneTemp').querySelector('.ruler-mark').hidden, false);
  }
  ui.context.placeZones(31, false);
  assert.equal(ui.$('zoneTemp').dataset.zone, '');
  assert.equal(ui.$('zoneTemp').querySelector('.ruler-mark').hidden, true);
  ui.context.controlLoaded = false;
  ui.context.placeZones(31, true);
  assert.equal(ui.$('zoneTemp').dataset.state, 'off');
  const partial = T.view({ ...ui.context.telemetry, validMask: 31, validCount: 5 });
  Object.assign(ui.context, { controlLoaded: true, sensorView: partial, temps: partial.s, humidities: partial.h });
  ui.render();
  const policy = JSON.stringify(ui.context.appliedCfg);
  ui.context.placeZones(31.5, true);
  assert.equal(ui.$('zoneTemp').dataset.zone, 'hot');
  assert.equal(JSON.stringify(ui.context.appliedCfg), policy);
});

test('chart draws a single average series per metric and falls back to valid sensor mean', () => {
  const ui = setup();
  const now = Date.now();
  ui.context.history = [
    { t: now - 2000, s: [28, 30, null, 32, null, null], h: [60, 70, null, null], avg: null, humidityAvg: null, thi: 79.0 },
    { t: now - 1000, s: [29, 31, null, 33, null, null], h: [64, 72, null, null], avg: 31, humidityAvg: 68, thi: 80.5 }
  ];
  for (const metric of ['temperature', 'humidity', 'thi']) {
    ui.$('chartMetric').value = metric;
    ui.draw();
    assert.equal(ui.seriesMoves.length, 2);
  }
});

test('chart window follows the chosen hours, merges device log rows and labels the time axis in WIB', () => {
  const ui = setup();
  const now = Date.now();
  const row = t => ({ t, s: ui.context.temps, h: ui.context.humidities, avg: 30, humidityAvg: 65, thi: 80 });
  ui.context.chartLogs = [row(now - 3 * 3600000), row(now - 3 * 3600000 + 30000), row(now - 1800000)];
  ui.draw();
  assert.equal(ui.seriesMoves.length, 3);
  ui.context.chartHours = 4;
  ui.draw();
  assert.equal(ui.seriesMoves.length, 5);
  assert.ok(ui.labels.includes('WIB'));
  const wib = new Date(now - 3600000 + 7 * 3600000);
  const hourLabel = `${String(wib.getUTCHours()).padStart(2, '0')}:00`;
  assert.ok(ui.labels.includes(hourLabel), `${hourLabel} in ${ui.labels.join(',')}`);
  ui.context.chartFloor = now - 60000;
  ui.draw();
  assert.equal(ui.seriesMoves.length, 2);
});

test('chart hover shows the nearest value with its WIB time and hides over gaps', () => {
  const ui = setup();
  const now = Date.now();
  const t = now - 1800000;
  ui.context.history = [];
  ui.context.chartLogs = [{ t, avg: 29.64, humidityAvg: 65, thi: 80 }, { t: t + 30000, avg: 29.9, humidityAvg: 66, thi: 81 }];
  ui.draw();
  ui.context.chartPointerX = ui.context.chartPlot.X(t) + 2;
  ui.context.showChartTip();
  const wib = new Date(t + 7 * 3600000);
  assert.equal(ui.$('chartTip').hidden, false);
  assert.equal(ui.$('chartTip').querySelector('b').textContent, '29.6 °C');
  assert.equal(ui.$('chartTip').querySelector('span').textContent,
    `${String(wib.getUTCHours()).padStart(2, '0')}:${String(wib.getUTCMinutes()).padStart(2, '0')} WIB`);
  ui.$('chartMetric').value = 'thi'; ui.draw();
  assert.equal(ui.$('chartTip').querySelector('b').textContent, 'THI 80.0');
  ui.context.chartPointerX = ui.context.chartPlot.X(now - 600000);
  ui.context.showChartTip();
  assert.equal(ui.$('chartTip').hidden, true);
});
