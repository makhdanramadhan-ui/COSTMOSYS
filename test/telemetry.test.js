const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../js/telemetry.js');
const SCS = require('../js/core.js');
const now = 1791800000000;
const sample = (extra = {}) => ({
  ts: now, measuredTs: now, schemaVersion: 3, n: 6,
  t1: 30, t2: 31, t3: 32, t4: 33, t5: 34, t6: 35,
  validMask: 63, validCount: 6, avg: 32.5, ssr: 1,
  temperatureAgeMs: [100,100,100,500,500,500],
  h1: 70, h2: 80, h3: 60, h4: 90, d1: 31, d2: 32, d3: 33, d4: 34,
  humidityValidMask: 15, humidityAgeMs: [100,200,300,400],
  leftOnline: true, leftAgeMs: 500, ...extra
});
test('empty telemetry has ten missing channels and unknown relay', () => {
  const v = T.view(null, now);
  assert.equal(v.online,false); assert.equal(v.avg,null); assert.equal(v.ssr,null);
  assert.deepEqual(v.s,Array(6).fill(null)); assert.deepEqual(v.h,Array(4).fill(null));
});
test('six DS and four DHT are mapped independently', () => {
  const v = T.view(sample(),now);
  assert.equal(v.complete,true); assert.equal(v.humidityComplete,true);
  assert.equal(v.thiValid,true);
  assert.equal(v.avg,32.5); assert.equal(v.humidityAvg,75); assert.equal(v.leftOnline,true);
  assert.deepEqual(v.d,[31,32,33,34]);
});
test('invalid retained temperature excluded from average', () => {
  const v = T.view(sample({validMask:31, validCount:5, t6:99, avg:32}),now);
  assert.equal(v.s[5],null); assert.equal(v.avg,32); assert.equal(v.complete,false);
});
test('zero DS valid still permits DHT monitoring and relay status', () => {
  const v = T.view(sample({validMask:0, validCount:0, avg:null}),now);
  assert.equal(v.avg,null); assert.equal(v.validCount,0); assert.equal(v.humidityAvg,75); assert.equal(v.ssr,1);
});
test('missing RH is not zero and valid zero percent is preserved', () => {
  const v = T.view(sample({h1:0,h2:null,h3:undefined,humidityValidMask:3}),now);
  assert.deepEqual(v.h,[0,null,null,null]); assert.equal(v.humidityAvg,0);
});
test('stale snapshot cannot become live due to fresh Firebase server timestamp', () => {
  const v = T.view(sample({measuredTs:now-T.ONLINE_WINDOW_MS-5000}),now);
  assert.equal(v.online,false); assert.equal(v.ssr,null); assert.equal(v.avg,null);
});
test('retained data expires without another Firebase event', () => {
  const raw = sample();
  assert.equal(T.view(raw,now).online,true);
  const v = T.view(raw,now+T.ONLINE_WINDOW_MS);
  assert.equal(v.online,false); assert.equal(v.validCount,0); assert.equal(v.humidityValidCount,0);
});
test('DS and DHT channel ages expire on their own schedules', () => {
  const v = T.view(sample({temperatureAgeMs:[3000,100,100,10000,500,500],humidityAgeMs:[7000,200,10000,400]}),now);
  assert.equal(v.s[0],null); assert.equal(v.s[3],null);
  assert.equal(v.h[0],null); assert.equal(v.h[2],null); assert.equal(v.validCount,4);
  assert.equal(v.avg,(31+32+34+35)/4);
});
test('channels fresh at send time stay visible until the snapshot itself expires', () => {
  const raw = sample({measuredTs: now - 2900, temperatureAgeMs: [996,996,996,500,500,500], humidityAgeMs: [6000,200,300,400], leftAgeMs: 9000});
  const v = T.view(raw, now);
  assert.equal(v.validCount, 6); assert.equal(v.humidityValidCount, 4); assert.equal(v.leftOnline, true);
  assert.equal(T.view(raw, now - 2900 + T.ONLINE_WINDOW_MS).validCount, 0);
});
test('partial legacy telemetry is accepted without inventing humidity', () => {
  const v = T.view({ts:now,n:3,t1:25,t2:26,t3:27,t4:-127,avg:26,ssr:0},now);
  assert.equal(v.legacy,true); assert.equal(v.validCount,3); assert.equal(v.avg,26);
  assert.equal(v.humidityAvg,null);
});
test('malformed and out-of-range values never become valid', () => {
  const v = T.view(sample({t1:'30',t2:-127,h1:101,h2:'80',d3:90}),now);
  assert.equal(v.s[0],null); assert.equal(v.s[1],null); assert.equal(v.h[0],null);
  assert.equal(v.h[1],null); assert.equal(v.d[2],null);
});
test('log rows normalize at measurement time instead of becoming stale today', () => {
  const row = T.logRow(sample({ts:now-60000,measuredTs:now-60000}));
  assert.equal(row.avg,32.5); assert.equal(row.humidityAvg,75); assert.equal(row.spray,1);
});
test('unreasonable future timestamp is not live', () => {
  assert.equal(T.view(sample({ts:now+60000,measuredTs:now+60000}),now).online,false);
});
test('aggregate THI uses six DS average and all four RH, ignoring companion DHT temperatures', () => {
  const v=T.view(sample({d1:0,d2:10,d3:20,d4:40,thi:999}),now);
  assert.equal(v.thiComplete,true); assert.equal(v.thi,SCS.thiOf(32.5,75));
});
test('THI uses partial fresh averages, needs at least one DS and one RH, and drops stale snapshots', () => {
  for(const extra of [{validMask:31},{humidityValidMask:7},
    {humidityAgeMs:[7000,100,100,100]},{temperatureAgeMs:[3000,100,100,100,100,100]}]) {
    const v=T.view(sample(extra),now);
    assert.equal(v.thiComplete,false); assert.equal(v.thi,SCS.thiOf(v.avg,v.humidityAvg));
  }
  for(const extra of [{validMask:0},{humidityValidMask:0},{ts:now-T.ONLINE_WINDOW_MS-1000,measuredTs:now-T.ONLINE_WINDOW_MS-1000}]) {
    const v = T.view(sample(extra),now);
    assert.equal(v.thi,null);
    assert.equal(v.thiValid,false);
  }
});
test('missing RH does not block temperature completeness', () => {
  const v=T.view(sample({humidityValidMask:0}),now);
  assert.equal(v.complete,true); assert.equal(v.avg,32.5); assert.equal(v.thi,null);
});
test('log THI is recalculated from valid measurement-time channels and preserves basis', () => {
  const r=T.logRow(sample({ts:now-60000,measuredTs:now-60000,controlBasis:'thi',controlPolicyVersion:2}));
  assert.equal(r.thi,SCS.thiOf(32.5,75)); assert.equal(r.controlBasis,'thi');
});
test('cycle runtime fields map only from a fresh v3 snapshot', () => {
  const v=T.view(sample({controlPolicyVersion:3,ntpValid:true,cycleDay:'2026-11-14',cyclesToday:2,
    cyclePhase:'cooldown',cycleRemainSec:3600,cycleSource:'threshold',sprayStartedTs:now-2400000,cooldownUntilTs:now+3600000}),now);
  assert.deepEqual(v.cycle,{capable:true,ntpValid:true,day:'2026-11-14',today:2,phase:'cooldown',remainSec:3600,
    source:'threshold',sprayStartedTs:now-2400000,cooldownUntilTs:now+3600000});
});
test('cycle state is unknown instead of zero and hidden while offline', () => {
  const missing=T.view(sample({controlPolicyVersion:3}),now);
  assert.equal(missing.cycle.today,null); assert.equal(missing.cycle.phase,null);
  assert.equal(missing.cycle.remainSec,null); assert.equal(missing.cycle.cooldownUntilTs,null);
  const offline=T.view(sample({controlPolicyVersion:3,ntpValid:true,cycleDay:'2026-11-14',cyclesToday:3,
    cyclePhase:'spraying',cycleRemainSec:120,cycleSource:'manual',sprayStartedTs:now-60000}),now+T.ONLINE_WINDOW_MS+5000);
  assert.equal(offline.online,false); assert.equal(offline.cycle.phase,null); assert.equal(offline.cycle.remainSec,null);
  assert.equal(offline.cycle.today,3); assert.equal(offline.cycle.day,'2026-11-14');
});
test('cycle view rejects invalid phase, source, day and noninteger counts', () => {
  const v=T.view(sample({controlPolicyVersion:2,cycleDay:'14-11-2026',cyclesToday:2.5,
    cyclePhase:'running',cycleSource:'auto'}),now);
  assert.equal(v.cycle.capable,false); assert.equal(v.cycle.day,null); assert.equal(v.cycle.today,null);
  assert.equal(v.cycle.phase,null); assert.equal(v.cycle.source,null);
});
test('post-reboot cooldown keeps persisted day/quota and a new WIB day surfaces a reset count', () => {
  const reboot=T.view(sample({controlPolicyVersion:3,ntpValid:true,cycleDay:'2026-11-14',cyclesToday:2,
    cyclePhase:'cooldown',cycleRemainSec:7000,cycleSource:null,sprayStartedTs:0,cooldownUntilTs:now+7000000}),now);
  assert.deepEqual(reboot.cycle,{capable:true,ntpValid:true,day:'2026-11-14',today:2,phase:'cooldown',remainSec:7000,
    source:null,sprayStartedTs:null,cooldownUntilTs:now+7000000});
  const nextDay=T.view(sample({controlPolicyVersion:3,ntpValid:true,cycleDay:'2026-11-15',cyclesToday:0,
    cyclePhase:'idle',cycleRemainSec:0,cycleSource:null,sprayStartedTs:0,cooldownUntilTs:0}),now);
  assert.equal(nextDay.cycle.day,'2026-11-15'); assert.equal(nextDay.cycle.today,0);
  assert.equal(nextDay.cycle.phase,'idle'); assert.equal(nextDay.cycle.cooldownUntilTs,null);
});
test('online packet survives slow ESP uploads without flickering offline before the snapshot window ends', () => {
  const pkt = sample({
    ts: now + 426,
    measuredTs: now,
    validMask: 6, validCount: 2,
    t1: -127, t2: 25.25, t3: 25.6875, t4: -127, t5: -127, t6: -127, avg: 25.46875,
    temperatureAgeMs: [1000, 1000, 1000],
    humidityValidMask: 3, h1: 100, h2: 100, h3: null, h4: null,
    d1: 25.6, d2: 25.9, d3: null, d4: null,
    humidityAgeMs: [1480, 1475],
    leftOnline: false, leftAgeMs: null
  });
  for (const dt of [500, 2011, 3500, 13500, 25000, T.ONLINE_WINDOW_MS - 1]) {
    const v = T.view(pkt, now + dt);
    assert.equal(v.online, true, `expected online at +${dt}ms`);
    assert.equal(v.validCount, 2, `expected validCount=2 at +${dt}ms`);
    assert.equal(v.avg, 25.46875, `expected avg preserved at +${dt}ms`);
    assert.equal(v.humidityAvg, 100, `expected humidityAvg preserved at +${dt}ms`);
  }
  const expired = T.view(pkt, now + T.ONLINE_WINDOW_MS);
  assert.equal(expired.online, false);
  assert.equal(expired.validCount, 0);
  assert.equal(expired.avg, null);
});
test('dayRangeBoundsWib validates format, order, 31-day cap, and WIB day edges', () => {
  const one = T.dayRangeBoundsWib('2026-12-10', '2026-12-10');
  assert.deepEqual(one.days, ['2026-12-10']);
  assert.equal(one.startMs, Date.parse('2026-12-10T00:00:00+07:00'));
  assert.equal(one.endMs, Date.parse('2026-12-10T23:59:59.999+07:00'));
  assert.equal(T.dayRangeBoundsWib('2026-12-11', '2026-12-10'), null);
  assert.equal(T.dayRangeBoundsWib('2026-12-01', '2027-01-05'), null);
  assert.equal(T.dayRangeBoundsWib('bad', '2026-12-10'), null);
});
test('summarizeHourly aggregates WIB hours across days and leaves missing metrics null', () => {
  const t1 = Date.parse('2026-12-10T07:10:00+07:00');
  const t2 = Date.parse('2026-12-10T07:45:00+07:00');
  const t3 = Date.parse('2026-12-10T23:59:30+07:00');
  const t4 = Date.parse('2026-12-11T00:00:30+07:00');
  const logRows = [
    T.logRow(sample({ ts: t1, measuredTs: t1, avg: 30, t1: 30, t2: 30, t3: 30, t4: 30, t5: 30, t6: 30, h1: 70, h2: 70, h3: 70, h4: 70, ssr: 1 })),
    T.logRow(sample({ ts: t2, measuredTs: t2, avg: 32, t1: 32, t2: 32, t3: 32, t4: 32, t5: 32, t6: 32, humidityValidMask: 0, ssr: 0 })),
    T.logRow(sample({ ts: t3, measuredTs: t3, avg: 28, t1: 28, t2: 28, t3: 28, t4: 28, t5: 28, t6: 28, h1: 80, h2: 80, h3: 80, h4: 80, ssr: 0 })),
    T.logRow(sample({ ts: t4, measuredTs: t4, avg: 26, t1: 26, t2: 26, t3: 26, t4: 26, t5: 26, t6: 26, h1: 85, h2: 85, h3: 85, h4: 85, ssr: 1 }))
  ];
  const rows = T.summarizeHourly(logRows, '2026-12-10', '2026-12-11');
  assert.equal(rows.length, 48);
  const h07 = rows[7];
  assert.equal(h07.day, '2026-12-10');
  assert.equal(h07.hour, '07:00-08:00');
  assert.equal(h07.sampleCount, 2);
  assert.equal(h07.avgTemp, 31);
  assert.equal(h07.avgHumidity, 70);
  assert.equal(h07.avgThi, SCS.thiOf(30, 70));
  assert.equal(h07.sprayOnPct, 50);
  const h23 = rows[23];
  assert.equal(h23.hour, '23:00-24:00');
  assert.equal(h23.sampleCount, 1);
  assert.equal(h23.avgTemp, 28);
  const next00 = rows[24];
  assert.equal(next00.day, '2026-12-11');
  assert.equal(next00.hour, '00:00-01:00');
  assert.equal(next00.sampleCount, 1);
  assert.equal(next00.avgTemp, 26);
  assert.equal(next00.sprayOnPct, 100);
  const empty = rows[0];
  assert.equal(empty.hasData, false);
  assert.equal(empty.sampleCount, 0);
  assert.equal(empty.avgTemp, null);
  assert.equal(empty.avgHumidity, null);
  assert.equal(empty.avgThi, null);
  assert.equal(empty.sprayOnPct, null);
});
test('toHourlyCsv writes UTF-8 BOM, RFC 4180 comma delimiter, decimal dots, and no per-sensor IDs', () => {
  const t1 = Date.parse('2026-12-10T10:15:00+07:00');
  const rows = T.summarizeHourly([
    T.logRow(sample({ ts: t1, measuredTs: t1, avg: 31.5, t1: 31.5, t2: 31.5, t3: 31.5, t4: 31.5, t5: 31.5, t6: 31.5, h1: 65, h2: 65, h3: 65, h4: 65, ssr: 1 }))
  ], '2026-12-10', '2026-12-10');
  const csv = T.toHourlyCsv(rows);
  assert.equal(csv.startsWith('\uFEFF'), true);
  assert.doesNotMatch(csv, /DS[1-6]|DHT[1-4]|validCount/i);
  const lines = csv.slice(1).trimEnd().split('\r\n');
  assert.equal(lines.length, 25);
  assert.equal(lines[0], T.HOURLY_CSV_HEADERS.join(','));
  assert.equal(lines[1], '2026-12-10,00:00-01:00,0,,,,');
  const h10 = lines[11].split(',');
  assert.equal(h10.length, 7);
  assert.equal(h10[0], '2026-12-10');
  assert.equal(h10[1], '10:00-11:00');
  assert.equal(h10[2], '1');
  assert.equal(h10[3], '31.50');
  assert.equal(h10[4], '65.00');
  assert.equal(h10[5], SCS.thiOf(31.5, 65).toFixed(2));
  assert.equal(h10[6], '100.0');
});
