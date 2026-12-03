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
  const v = T.view(sample({measuredTs:now-20000}),now);
  assert.equal(v.online,false); assert.equal(v.ssr,null); assert.equal(v.avg,null);
});
test('retained data expires without another Firebase event', () => {
  const raw = sample();
  assert.equal(T.view(raw,now).online,true);
  const v = T.view(raw,now+15000);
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
  assert.equal(T.view(raw, now - 2900 + 15000).validCount, 0);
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
  for(const extra of [{validMask:0},{humidityValidMask:0},{ts:now-16000,measuredTs:now-16000}]) {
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
    cyclePhase:'spraying',cycleRemainSec:120,cycleSource:'manual',sprayStartedTs:now-60000}),now+20000);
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
test('online packet stays valid across 2s upload cadence without flickering null before 15s snapshot timeout', () => {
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
  for (const dt of [500, 2011, 3500, 12010, 14999]) {
    const v = T.view(pkt, now + dt);
    assert.equal(v.online, true, `expected online at +${dt}ms`);
    assert.equal(v.validCount, 2, `expected validCount=2 at +${dt}ms`);
    assert.equal(v.avg, 25.46875, `expected avg preserved at +${dt}ms`);
    assert.equal(v.humidityAvg, 100, `expected humidityAvg preserved at +${dt}ms`);
  }
  const expired = T.view(pkt, now + 15000);
  assert.equal(expired.online, false);
  assert.equal(expired.validCount, 0);
  assert.equal(expired.avg, null);
});
