const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('../js/herd.js');
const fs = require('node:fs');
const vm = require('node:vm');

const dashboardRoster = vm.runInNewContext(
  `${fs.readFileSync(require.resolve('../js/config.js'), 'utf8')}\nCOW_ROSTER`,
  { SCSControl: require('../js/control.js') }
);

const T0 = Date.parse('2026-09-26T16:29:11+07:00');
const DAY = 86400000;
const zone = (over = {}) => ({
  durationsS: { standing: 30, lying: 0, mixed: 0, partial: 0, unobserved: 90, gap: 0 },
  windowS: 120, observedPct: 25, unobservedReasons: { crowd: 10 }, ...over });
const seg = (over = {}) => ({
  schemaVersion: 1, video: 'clip.mp4', windowStartTs: T0, windowEndTs: T0 + 120000,
  startLocal: '2026-09-26T16:29:11.000+07:00', tzOffsetH: 7, windowS: 120,
  samples: 61, everyS: 2, maxGapS: 6, weightsName: 'w.pt',
  weightsSha256: '0'.repeat(64), ts: T0 + 200000, boundary: 'exact',
  zones: { R1_near: zone() }, ...over });
const day = (runId, value) => ({ [runId]: value });

test('no feed is a neutral empty state, not zero coverage', () => {
  for (const raw of [null, undefined, {}, []]) {
    const v = H.view(raw, T0);
    assert.equal(v.present, false);
    assert.deepEqual(v.days, []);
    assert.equal(v.latest, null);
    assert.equal(v.stale, null);
  }
});

test('one window produces zone durations and coverage', () => {
  const v = H.view({ '2026-09-26': day('clip__00000000', seg()) }, T0 + 130000);
  assert.equal(v.present, true);
  assert.equal(v.days.length, 1);
  const d = v.days[0], z = d.zones.R1_near;
  assert.equal(d.day, '2026-09-26');
  assert.equal(d.segments, 1);
  assert.equal(d.windowS, 120);
  assert.equal(z.observedS, 30);
  assert.equal(z.windowS, 120);
  assert.equal(z.coveragePct, 25);
  assert.equal(z.unobservedS, 90);
  assert.equal(z.reasonsS.crowd, 10);
  assert.equal(d.observedS, undefined, 'day totals must not be summed across overlapping zones');
});

test('stored observedPct is ignored in favour of the durations', () => {
  const raw = seg({ zones: { R1_near: zone({ observedPct: 99 }) } });
  const z = H.view({ '2026-09-26': day('r', raw) }, T0).days[0].zones.R1_near;
  assert.equal(z.coveragePct, 25);
});

test('window gaps stay gaps and are never bridged', () => {
  const raw = seg({ zones: { R1_near: zone({ durationsS: { standing: 20, lying: 0, mixed: 0, partial: 0, unobserved: 60, gap: 40 }, observedPct: 16.7 }) } });
  const z = H.view({ '2026-09-26': day('r', raw) }, T0).days[0].zones.R1_near;
  assert.equal(z.gapS, 40);
  assert.equal(z.observedS, 20);
  assert.equal(z.coveragePct, 16.7);
});

test('partial posture is reported separately from observed posture', () => {
  const raw = seg({ zones: { R1_near: zone({ durationsS: { standing: 10, lying: 0, mixed: 0, partial: 50, unobserved: 60, gap: 0 } }) } });
  const z = H.view({ '2026-09-26': day('r', raw) }, T0).days[0].zones.R1_near;
  assert.equal(z.observedS, 10);
  assert.equal(z.partialS, 50);
  assert.equal(z.partialPct, 41.7);
  assert.equal(z.coveragePct, 8.3);
});

test('stale feed is flagged from window end, never from the day key', () => {
  const raw = seg();
  assert.equal(H.view({ '2026-09-26': day('r', raw) }, T0 + 130000).stale, false);
  assert.equal(H.view({ '2026-09-26': day('r', raw) }, T0 + 120000 + DAY + 1).stale, true);
  assert.equal(H.view({ '2026-09-26': day('r', raw) }, T0 + 120000 - 11 * 60000).stale, true);
  assert.equal(H.view({ '2026-09-26': day('r', raw) }, T0 + 120000 - 5 * 60000).stale, false);
});

test('midnight split parts stay in their own day, no cross-day sum', () => {
  const midnight = Date.parse('2026-09-27T00:00:00+07:00');
  const pre = seg({ windowStartTs: midnight - 60000, windowEndTs: midnight,
    startLocal: '2026-09-26T23:59:00.000+07:00', windowS: 60,
    zones: { R1_near: zone({ durationsS: { standing: 20, lying: 0, mixed: 0, partial: 0, unobserved: 40, gap: 0 }, windowS: 60 }) },
    boundary: 'exact', split: { part: 1, of: 2 } });
  const post = seg({ windowStartTs: midnight, windowEndTs: midnight + 60000,
    startLocal: '2026-09-27T00:00:00.000+07:00', windowS: 60,
    zones: { R1_near: zone({ durationsS: { standing: 5, lying: 0, mixed: 0, partial: 0, unobserved: 55, gap: 0 }, windowS: 60 }) },
    boundary: 'exact', split: { part: 2, of: 2 } });
  const v = H.view({ '2026-09-26': day('clip__00000000', pre), '2026-09-27': day('clip__00000000', post) }, midnight + 3600000);
  assert.equal(v.days.length, 2);
  assert.equal(v.days[0].zones.R1_near.windowS, 60);
  assert.equal(v.days[0].zones.R1_near.observedS, 20);
  assert.equal(v.days[1].zones.R1_near.observedS, 5);
  assert.equal(v.days[0].zones.R1_near.observedS + v.days[1].zones.R1_near.observedS, 25);
});

test('crossing window without timing detail is unknown, not assigned to either day', () => {
  const midnight = Date.parse('2026-09-27T00:00:00+07:00');
  const raw = seg({ windowStartTs: midnight - 30000, windowEndTs: midnight + 30000,
    startLocal: '2026-09-26T23:59:30.000+07:00', windowS: 60,
    zones: { R1_near: zone({ durationsS: { standing: 10, lying: 0, mixed: 0, partial: 0, unobserved: 50, gap: 0 }, windowS: 60 }) },
    boundary: 'unknown' });
  const v = H.view({ '2026-09-26': day('clip__00000000', raw) }, midnight + 3600000);
  assert.equal(v.present, true);
  assert.equal(v.unknownBoundary, 1);
  assert.equal(v.days[0].zones.R1_near, undefined);
  assert.equal(v.days[0].unknownBoundary, 1);
  assert.equal(v.days[0].windowS, 0);
});

test('duplicate windows from two runs count once and the newest write wins', () => {
  const older = seg({ ts: 1000, zones: { R1_near: zone({ durationsS: { standing: 30, lying: 0, mixed: 0, partial: 0, unobserved: 90, gap: 0 } }) } });
  const newer = seg({ ts: 2000, zones: { R1_near: zone({ durationsS: { standing: 60, lying: 0, mixed: 0, partial: 0, unobserved: 60, gap: 0 } }) } });
  const d = H.view({ '2026-09-26': { a: older, b: newer } }, T0).days[0];
  assert.equal(d.segments, 1);
  assert.equal(d.superseded, 1);
  assert.equal(d.zones.R1_near.observedS, 60);
  assert.equal(d.windowS, 120);
});

test('equal write time resolves deterministically by runId', () => {
  const a = seg({ ts: 1000, zones: { R1_near: zone({ durationsS: { standing: 10, lying: 0, mixed: 0, partial: 0, unobserved: 110, gap: 0 } }) } });
  const b = seg({ ts: 1000, zones: { R1_near: zone({ durationsS: { standing: 20, lying: 0, mixed: 0, partial: 0, unobserved: 100, gap: 0 } }) } });
  const first = H.view({ '2026-09-26': { a, b } }, T0).days[0].zones.R1_near.observedS;
  const second = H.view({ '2026-09-26': { b, a } }, T0).days[0].zones.R1_near.observedS;
  assert.equal(first, 20);
  assert.equal(second, 20);
});

test('overlapping windows keep the longest and never add the same time twice', () => {
  const long = seg({ video: 'same.mp4', windowEndTs: T0 + 60000, windowS: 60,
    zones: { R1_near: zone({ durationsS: { standing: 20, lying: 0, mixed: 0, partial: 0, unobserved: 40, gap: 0 }, windowS: 60 }) } });
  const short = seg({ video: 'same.mp4', windowEndTs: T0 + 6000, windowS: 6,
    zones: { R1_near: zone({ durationsS: { standing: 3, lying: 0, mixed: 0, partial: 0, unobserved: 3, gap: 0 }, windowS: 6 }) } });
  const d = H.view({ '2026-09-26': { long, short } }, T0).days[0];
  assert.equal(d.segments, 1);
  assert.equal(d.overlapDropped, 1);
  assert.equal(d.windowS, 60);
  assert.equal(d.zones.R1_near.windowS, 60);
  assert.equal(d.zones.R1_near.observedS, 20);
});

test('adjacent windows are not overlaps', () => {
  const first = seg({ windowEndTs: T0 + 60000, windowS: 60,
    zones: { R1_near: zone({ durationsS: { standing: 20, lying: 0, mixed: 0, partial: 0, unobserved: 40, gap: 0 }, windowS: 60 }) } });
  const second = seg({ windowStartTs: T0 + 60000, windowEndTs: T0 + 120000, windowS: 60, startLocal: '2026-09-26T16:30:11.000+07:00',
    zones: { R1_near: zone({ durationsS: { standing: 10, lying: 0, mixed: 0, partial: 0, unobserved: 50, gap: 0 }, windowS: 60 }) } });
  const d = H.view({ '2026-09-26': { a: first, b: second } }, T0).days[0];
  assert.equal(d.segments, 2);
  assert.equal(d.overlapDropped, 0);
  assert.equal(d.windowS, 120);
  assert.equal(d.zones.R1_near.observedS, 30);
});

test('day personFrames and samples sum only kept exact segments', () => {
  const first = seg({ samples: 61, person: { framesWithPerson: 46 } });
  const second = seg({ windowStartTs: T0 + 120000, windowEndTs: T0 + 240000, windowS: 120,
    startLocal: '2026-09-26T16:31:11.000+07:00', samples: 60, person: { framesWithPerson: 3 } });
  const unknown = seg({ ts: 9999, boundary: 'unknown', samples: 1, person: { framesWithPerson: 999 } });
  const d = H.view({ '2026-09-26': { a: first, b: second, u: unknown } }, T0).days[0];
  assert.equal(d.segments, 2);
  assert.equal(d.samples, 121);
  assert.equal(d.personFrames, 49);
});

test('unknown frame or sample counts make the day sum null, never zero', () => {
  const missingFrames = seg({ samples: 61, person: { framesWithPerson: null } });
  const negative = seg({ windowStartTs: T0 + 120000, windowEndTs: T0 + 240000, windowS: 120,
    startLocal: '2026-09-26T16:31:11.000+07:00', samples: 60, person: { framesWithPerson: -1 } });
  const d = H.view({ '2026-09-26': { a: missingFrames, b: negative } }, T0).days[0];
  assert.equal(d.personFrames, null);
  assert.equal(d.samples, 121);
  const unknownOnly = H.view({ '2026-09-26': { u: seg({ boundary: 'unknown' }) } }, T0).days[0];
  assert.equal(unknownOnly.personFrames, null);
  assert.equal(unknownOnly.samples, null);
});

test('zones are separate views and never added together', () => {
  const raw = seg({ zones: {
    R1_near: zone({ durationsS: { standing: 10, lying: 0, mixed: 0, partial: 0, unobserved: 110, gap: 0 } }),
    R2_mid: zone({ durationsS: { standing: 20, lying: 0, mixed: 0, partial: 0, unobserved: 100, gap: 0 } }) } });
  const d = H.view({ '2026-09-26': day('r', raw) }, T0).days[0];
  assert.equal(d.zones.R1_near.observedS, 10);
  assert.equal(d.zones.R2_mid.observedS, 20);
  assert.equal(d.observedS, undefined);
  assert.equal(d.coveragePct, undefined);
});

test('malformed seasons are counted as invalid, never zeroed', () => {
  const badSum = seg({ zones: { R1_near: zone({ durationsS: { standing: 30, lying: 0, mixed: 0, partial: 0, unobserved: 60, gap: 0 } }) } });
  const wrongDay = seg({ startLocal: '2026-09-27T16:29:11.000+07:00', windowStartTs: T0 + DAY });
  const badSchema = seg({ schemaVersion: 2 });
  const v = H.view({ '2026-09-26': { a: badSum, b: wrongDay, c: badSchema } }, T0);
  assert.equal(v.present, false);
  assert.equal(v.invalidSegments, 3);
  assert.equal(v.days[0].invalid, 3);
  assert.equal(v.days[0].zones.R1_near, undefined);
});

test('non-date day keys are rejected and reported', () => {
  const v = H.view({ 'not-a-day': { r: seg() }, '2026-09-26': day('r', seg()) }, T0);
  assert.equal(v.invalidDays, 1);
  assert.equal(v.days.length, 1);
  assert.equal(v.present, true);
});

test('latestWindow tracks newest window countData and 3-minute person staleness', () => {
  const withCounts = seg({
    counts: { cow_standing: { mean: 7.4, max: 9 }, cow_lying: { mean: 0.6, max: 1 }, person: { mean: 0.3, max: 2 } },
    cowSeconds: { standing: 222, lying: 18 },
    personSeconds: 9,
    countsVersion: 1
  });
  const fresh = H.view({ '2026-09-26': day('r1', withCounts) }, withCounts.windowEndTs + H.PERSON_STALE_AFTER_MS);
  assert.equal(fresh.latestWindow.countData.personMax, 2);
  assert.equal(fresh.latestWindow.countData.personMean, 0.3);
  assert.equal(fresh.latestWindow.ageMs <= H.PERSON_STALE_AFTER_MS, true);

  const stale = H.view({ '2026-09-26': day('r1', withCounts) }, withCounts.windowEndTs + H.PERSON_STALE_AFTER_MS + 1);
  assert.equal(stale.latestWindow.ageMs > H.PERSON_STALE_AFTER_MS, true);

  const legacy = H.view({ '2026-09-26': day('r0', seg()) }, T0 + 130000);
  assert.equal(legacy.latestWindow.countData, null);
});

test('listDays validates WIB range and enforces 31-day cap', () => {
  assert.deepEqual(H.listDays('2026-12-03', '2026-12-03'), ['2026-12-03']);
  assert.deepEqual(H.listDays('2026-11-30', '2026-12-02'), ['2026-11-30', '2026-12-01', '2026-12-02']);
  assert.equal(H.listDays('2026-12-01', '2026-12-31').length, 31);
  assert.equal(H.listDays('2026-12-01', '2027-01-01'), null);
  assert.equal(H.listDays('2026-12-04', '2026-12-03'), null);
  assert.equal(H.listDays('2026-02-30', '2026-02-30'), null);
});

test('6-hour block splitting handles 06/12/18/24 boundaries, midnight split, averages, and empty blocks', () => {
  const cross06 = Date.parse('2026-12-03T05:59:30+07:00');
  const cross12 = Date.parse('2026-12-03T11:59:45+07:00');
  const cross18 = Date.parse('2026-12-03T17:59:20+07:00');
  const cross24 = Date.parse('2026-12-03T23:59:30+07:00');
  const makeWin = (start, durS, obs, counts) => ({
    schemaVersion: 1,
    video: `v_${start}.mp4`,
    windowStartTs: start,
    windowEndTs: start + durS * 1000,
    startLocal: new Date(start + 7 * 3600e3).toISOString().slice(0, 23) + '+07:00',
    tzOffsetH: 7,
    windowS: durS,
    ts: start + durS * 1000,
    boundary: 'exact',
    zones: {
      Kamera_Kandang: {
        durationsS: { standing: obs.s, lying: obs.l, mixed: obs.m, partial: 0, unobserved: durS - (obs.s + obs.l + obs.m), gap: 0 }
      }
    },
    ...(counts || {})
  });

  const daysByDate = {
    '2026-12-03': {
      w06: makeWin(cross06, 60, { s: 40, l: 20, m: 0 }, {
        counts: { cow_standing: { mean: 6, max: 8 }, cow_lying: { mean: 2, max: 3 }, person: { mean: 0.5, max: 2 } },
        cowSeconds: { standing: 360, lying: 120 },
        personSeconds: 30
      }),
      w12: makeWin(cross12, 60, { s: 0, l: 0, m: 60 }, null), // old record without counts
      w18: makeWin(cross18, 60, { s: 30, l: 30, m: 0 }, {
        counts: { cow_standing: { mean: 0, max: 0 }, cow_lying: { mean: 0, max: 0 }, person: { mean: 0, max: 0 } },
        cowSeconds: { standing: 0, lying: 0 },
        personSeconds: 0
      }),
      w24a: makeWin(cross24, 30, { s: 30, l: 0, m: 0 }, {
        counts: { cow_standing: { mean: 4, max: 4 }, cow_lying: { mean: 1, max: 1 }, person: { mean: 1, max: 1 } },
        cowSeconds: { standing: 120, lying: 30 },
        personSeconds: 15
      })
    },
    '2026-12-04': {
      w24b: makeWin(cross24 + 30000, 30, { s: 0, l: 30, m: 0 }, {
        counts: { cow_standing: { mean: 2, max: 2 }, cow_lying: { mean: 2, max: 2 }, person: { mean: 0, max: 0 } },
        cowSeconds: { standing: 60, lying: 60 },
        personSeconds: 0
      })
    }
  };

  const rows = H.summarizeBlocks(daysByDate, '2026-12-03', '2026-12-04');
  assert.equal(rows.length, 48);

  const b5 = rows[5];
  assert.equal(b5.block, '05:00-06:00');
  assert.equal(b5.processedMinutes, 0.5);
  assert.ok(Math.abs(b5.coveragePct - (30 / 3600) * 100) < 1e-9);
  assert.equal(b5.avgCowStanding, 6);
  assert.equal(b5.avgCowLying, 2);
  assert.equal(b5.cowHoursStanding, 180 / 3600);
  assert.equal(b5.cowHoursLying, 60 / 3600);
  assert.equal(b5.avgMinPerCowStanding, (180 / 8) / 60);
  assert.equal(b5.avgMinPerCowLying, (60 / 8) / 60);
  assert.equal(b5.personMax, 2);
  assert.equal(b5.personMinutes, 0.25);
  assert.equal(b5.avgPerson, 0.5);

  const b6 = rows[6];
  assert.equal(b6.block, '06:00-07:00');
  assert.equal(b6.processedMinutes, 0.5);
  assert.equal(b6.avgCowStanding, 6);

  const b11 = rows[11];
  assert.equal(b11.block, '11:00-12:00');
  assert.equal(b11.processedMinutes, 0.25);
  assert.equal(b11.zoneMixedMin, 0.25);
  assert.equal(b11.avgCowStanding, null);

  const b17 = rows[17];
  assert.equal(b17.block, '17:00-18:00');
  assert.equal(b17.processedMinutes, 40 / 60);
  assert.equal(b17.avgCowStanding, 0);
  assert.equal(b17.avgMinPerCowStanding, null);

  const b23 = rows[23];
  assert.equal(b23.block, '23:00-24:00');
  assert.equal(b23.processedMinutes, 0.5);
  assert.equal(b23.personMax, 1);

  const b24 = rows[24];
  assert.equal(b24.block, '00:00-01:00');
  assert.equal(b24.processedMinutes, 0.5);
  assert.equal(b24.avgCowStanding, 2);

  const b25 = rows[25];
  assert.equal(b25.hasData, false);
  assert.equal(b25.processedMinutes, 0);
  assert.equal(b25.coveragePct, null);
  assert.equal(b25.avgCowStanding, null);
  assert.equal(b25.personMax, null);
});

test('formatCsvDurationMin formats rounded minutes as hours and minutes or empty', () => {
  assert.equal(H.formatCsvDurationMin(155), '2 jam 35 menit');
  assert.equal(H.formatCsvDurationMin(120), '2 jam 0 menit');
  assert.equal(H.formatCsvDurationMin(59.5), '1 jam 0 menit');
  assert.equal(H.formatCsvDurationMin(45), '45 menit');
  assert.equal(H.formatCsvDurationMin(0.4), '0 menit');
  assert.equal(H.formatCsvDurationMin(0), '0 menit');
  assert.equal(H.formatCsvDurationMin(null), '');
  assert.equal(H.formatCsvDurationMin(undefined), '');
});

test('toCsv writes UTF-8 BOM, comma delimiter, duration text, decimal dots for counts/pct, and empty legacy/empty blocks', () => {
  const rows = H.summarizeBlocks({
    '2026-12-03': {
      oldWin: seg({ windowStartTs: Date.parse('2026-12-03T07:00:00+07:00'), windowEndTs: Date.parse('2026-12-03T07:02:00+07:00'), startLocal: '2026-12-03T07:00:00.000+07:00', ts: 1000 }),
      fullWin: seg({
        windowStartTs: Date.parse('2026-12-03T13:00:00+07:00'),
        windowEndTs: Date.parse('2026-12-03T13:45:00+07:00'),
        startLocal: '2026-12-03T13:00:00.000+07:00',
        windowS: 2700,
        ts: 2000,
        zones: { Kamera_Kandang: zone({ durationsS: { standing: 2700, lying: 0, mixed: 0, partial: 0, unobserved: 0, gap: 0 }, windowS: 2700 }) },
        counts: { cow_standing: { mean: 3.44, max: 5 }, cow_lying: { mean: 2.67, max: 4 }, person: { mean: 0.25, max: 2 } },
        cowSeconds: { standing: 9300, lying: 7200 },
        personSeconds: 30,
        countsVersion: 1
      })
    }
  }, '2026-12-03', '2026-12-03');
  const csv = H.toCsv(rows);
  assert.equal(csv.startsWith('\uFEFF'), true);
  const lines = csv.slice(1).trimEnd().split('\r\n');
  assert.equal(lines.length, 25);
  assert.equal(lines[0], H.CSV_HEADERS.join(','));
  assert.equal(lines[1], '2026-12-03,00:00-01:00,0 menit,,,,,,,,,,,,,');
  const b1 = lines[8].split(',');
  assert.equal(b1.length, 16);
  assert.equal(b1[1], '07:00-08:00');
  assert.equal(b1[2], '1 menit');
  assert.equal(b1[3], '0.8');
  assert.equal(b1[4], '');
  assert.equal(b1[10], '1 menit');
  assert.equal(b1[13], '');
  assert.equal(b1[14], '');
  const b2 = lines[14].split(',');
  assert.equal(b2[1], '13:00-14:00');
  assert.equal(b2[2], '45 menit');
  assert.equal(b2[3], '75.0');
  assert.equal(b2[4], '3.44');
  assert.equal(b2[5], '2.67');
  assert.equal(b2[6], '2 jam 35 menit');
  assert.equal(b2[7], '2 jam 0 menit');
  assert.equal(b2[10], '45 menit');
  assert.equal(b2[11], '0 menit');
  assert.equal(b2[13], '2');
  assert.equal(b2[14], '1 menit');
  assert.equal(b2[15], '0.25');
  assert.equal(H.csvCell('a,b"c\nd'), '"a,b""c\nd"');
});

test('STRESS_CONFIG exposes provisional constants aligned to 6-day Firebase window', () => {
  assert.deepEqual(H.STRESS_CONFIG, {
    thiApproachOffset: 4,
    windowMinutes: 90,
    baselineLookbackDays: 6,
    minBaselineDays: 5,
    minCurrentObservedMinutes: 30,
    standingShareDelta: 0.20,
    stallMinObservedS: 1800,
    stallMinHerdPeers: 3,
    stallLyingBelowMedianShare: 0.25,
    provisional: true
  });
});

test('evaluateCowStress level boundaries, stale THI, thiValid false, and missing threshold', () => {
  const now = Date.parse('2026-12-03T14:00:00+07:00');
  assert.equal(H.evaluateCowStress({ thi: 67.99, thiThreshold: 72, now }).level, 'normal');
  assert.equal(H.evaluateCowStress({ thi: 67.99, thiThreshold: 72, now }).label, 'Normal');
  assert.equal(H.evaluateCowStress({ thi: 68, thiThreshold: 72, now }).level, 'mild');
  assert.equal(H.evaluateCowStress({ thi: 68, thiThreshold: 72, now }).label, 'Stress Ringan');
  assert.equal(H.evaluateCowStress({ thi: 71.99, thiThreshold: 72, now }).level, 'mild');
  assert.equal(H.evaluateCowStress({ thi: 72, thiThreshold: 72, now }).level, 'stress');
  assert.equal(H.evaluateCowStress({ thi: 72, thiThreshold: 72, now }).label, 'Stress');

  const stale = H.evaluateCowStress({ thi: 80, online: false, thiThreshold: 72, now });
  assert.equal(stale.level, null);
  assert.equal(stale.label, '—');
  assert.equal(stale.tone, 'neutral');

  const invalidThi = H.evaluateCowStress({ thi: 80, thiValid: false, online: true, thiThreshold: 72, now });
  assert.equal(invalidThi.level, null);
  assert.equal(invalidThi.label, '—');
  assert.equal(invalidThi.tone, 'neutral');

  const noThreshold = H.evaluateCowStress({ thi: 80, thiValid: true, online: true, thiThreshold: null, now });
  assert.equal(noThreshold.level, null);
  assert.equal(noThreshold.label, '—');
  assert.equal(noThreshold.tone, 'neutral');
});

test('evaluateCowStress behavioral confirmation: baseline < 5 days, true, false, current < 30 min, and person present', () => {
  const now = Date.parse('2026-12-03T14:00:00+07:00');
  const makeWin = (startTs, durS, standingCowS, lyingCowS, personMax = 0, countsVersion = 1) => {
    const dayKey = new Date(startTs + 7 * 3600e3).toISOString().slice(0, 10);
    const segObj = {
      schemaVersion: 1,
      video: `v_${startTs}.mp4`,
      windowStartTs: startTs,
      windowEndTs: startTs + durS * 1000,
      startLocal: new Date(startTs + 7 * 3600e3).toISOString().slice(0, 23) + '+07:00',
      tzOffsetH: 7,
      windowS: durS,
      ts: startTs + durS * 1000,
      boundary: 'exact',
      zones: {
        Kamera_Kandang: {
          durationsS: { standing: durS, lying: 0, mixed: 0, partial: 0, unobserved: 0, gap: 0 }
        }
      },
      counts: {
        cow_standing: { mean: 5, max: 6 },
        cow_lying: { mean: 5, max: 6 },
        person: { mean: personMax > 0 ? 1 : 0, max: personMax }
      },
      cowSeconds: { standing: standingCowS, lying: lyingCowS },
      personSeconds: personMax > 0 ? 120 : 0
    };
    if (countsVersion !== null) segObj.countsVersion = countsVersion;
    return { dayKey, runId: `r_${startTs}`, segObj };
  };
  const buildDays = ({ baselineDayOffsets, curDurS = 1800, curStanding = 300, curLying = 700, personMax = 0, curCountsVersion = 1 }) => {
    const days = {};
    const add = (item) => { (days[item.dayKey] || (days[item.dayKey] = {}))[item.runId] = item.segObj; };
    add(makeWin(now - curDurS * 1000, curDurS, curStanding, curLying, personMax, curCountsVersion));
    for (const d of baselineDayOffsets) {
      add(makeWin(now - d * DAY - 2700 * 1000, 2700, 100, 900, 0, 1));
    }
    return days;
  };

  const underMinDays = buildDays({ baselineDayOffsets: [1, 2, 3, 4], curStanding: 800, curLying: 200 });
  const resShort = H.evaluateCowStress({ thi: 75, thiThreshold: 72, herdDays: underMinDays, now });
  assert.equal(resShort.confirmation.baselineDays, 4);
  assert.equal(resShort.confirmation.available, false);
  assert.equal(resShort.confirmation.confirmed, false);
  assert.equal(resShort.level, 'stress');

  const outsideLookback = buildDays({ baselineDayOffsets: [1, 2, 3, 4, 7], curStanding: 800, curLying: 200 });
  const resOldIgnored = H.evaluateCowStress({ thi: 75, thiThreshold: 72, herdDays: outsideLookback, now });
  assert.equal(resOldIgnored.confirmation.baselineDays, 4);
  assert.equal(resOldIgnored.confirmation.available, false);
  assert.equal(resOldIgnored.level, 'stress');

  const shortCurrent = buildDays({ baselineDayOffsets: [1, 2, 3, 4, 5], curDurS: 1740, curStanding: 800, curLying: 200 });
  const resShortCur = H.evaluateCowStress({ thi: 75, thiThreshold: 72, herdDays: shortCurrent, now });
  assert.equal(resShortCur.confirmation.available, false);
  assert.equal(resShortCur.level, 'stress');

  const exactConfirmed = buildDays({ baselineDayOffsets: [1, 2, 3, 4, 5], curStanding: 300, curLying: 700 });
  const resConfirmed = H.evaluateCowStress({ thi: 72, thiThreshold: 72, herdDays: exactConfirmed, now });
  assert.equal(resConfirmed.confirmation.baselineDays, 5);
  assert.equal(resConfirmed.confirmation.available, true);
  assert.equal(resConfirmed.confirmation.confirmed, true);
  assert.equal(resConfirmed.level, 'severe');
  assert.equal(resConfirmed.label, 'Stress Berat');

  const notConfirmed = buildDays({ baselineDayOffsets: [1, 2, 3, 4, 5], curStanding: 290, curLying: 710 });
  const resUnconfirmed = H.evaluateCowStress({ thi: 75, thiThreshold: 72, herdDays: notConfirmed, now });
  assert.equal(resUnconfirmed.confirmation.available, true);
  assert.equal(resUnconfirmed.confirmation.confirmed, false);
  assert.equal(resUnconfirmed.level, 'stress');
  assert.equal(resUnconfirmed.label, 'Stress');

  const withPersonNormal = buildDays({ baselineDayOffsets: [1, 2, 3, 4, 5], curStanding: 900, curLying: 100, personMax: 3 });
  assert.equal(H.evaluateCowStress({ thi: 67, thiThreshold: 72, herdDays: withPersonNormal, now }).level, 'normal');
  assert.equal(H.evaluateCowStress({ thi: 70, thiThreshold: 72, herdDays: withPersonNormal, now }).level, 'mild');
  assert.equal(H.evaluateCowStress({ thi: 75, thiThreshold: 72, herdDays: withPersonNormal, now }).level, 'severe');

  const withPersonUnconfirmed = buildDays({ baselineDayOffsets: [1, 2, 3, 4, 5], curStanding: 200, curLying: 800, personMax: 3 });
  assert.equal(H.evaluateCowStress({ thi: 75, thiThreshold: 72, herdDays: withPersonUnconfirmed, now }).level, 'stress');

  const nonV1 = buildDays({ baselineDayOffsets: [1, 2, 3, 4, 5], curStanding: 900, curLying: 100, curCountsVersion: null });
  assert.equal(H.evaluateCowStress({ thi: 75, thiThreshold: 72, herdDays: nonV1, now }).confirmation.available, false);
  assert.equal(H.evaluateCowStress({ thi: 75, thiThreshold: 72, herdDays: nonV1, now }).level, 'stress');
});

test('postureSummary handles fresh, rounding (2.5 -> 3), zero cows, stale >3 min, legacy without counts, and samples == 0', () => {
  const now = Date.parse('2026-12-03T14:00:00+07:00');
  const winEnd = now - 60 * 1000;
  const winStart = winEnd - 60 * 1000;
  const makeDay = (extra = {}) => ({
    '2026-12-03': {
      w1: {
        schemaVersion: 1,
        video: 'cam.mp4',
        windowStartTs: winStart,
        windowEndTs: winEnd,
        startLocal: new Date(winStart + 7 * 3600e3).toISOString().slice(0, 23) + '+07:00',
        tzOffsetH: 7,
        windowS: 60,
        samples: 30,
        ts: winEnd + 500,
        boundary: 'exact',
        zones: {
          Kamera_Kandang: {
            durationsS: { standing: 40, lying: 20, mixed: 0, partial: 0, unobserved: 0, gap: 0 }
          }
        },
        countsVersion: 1,
        counts: {
          cow_standing: { mean: 2.5, max: 7 },
          cow_lying: { mean: 1.4, max: 6 },
          person: { mean: 0, max: 0 }
        },
        cowSeconds: { standing: 150, lying: 84 },
        personSeconds: 0,
        ...extra
      }
    }
  });

  const fresh = H.postureSummary(H.view(makeDay(), now), { state: 'fresh' });
  assert.equal(fresh.available, true);
  assert.equal(fresh.state, 'fresh');
  assert.equal(fresh.pill, 'TERKINI');
  assert.equal(fresh.standing, 3);
  assert.equal(fresh.lying, 1);
  assert.equal(fresh.endTs, winEnd);
  assert.equal(fresh.windowS, 60);

  const zeros = H.postureSummary(H.view(makeDay({
    counts: { cow_standing: { mean: 0, max: 0 }, cow_lying: { mean: 0, max: 0 }, person: { mean: 0, max: 0 } },
    cowSeconds: { standing: 0, lying: 0 }
  }), now), { state: 'fresh' });
  assert.equal(zeros.available, true);
  assert.equal(zeros.pill, 'TERKINI');
  assert.equal(zeros.standing, 0);
  assert.equal(zeros.lying, 0);

  const stale = H.postureSummary(H.view(makeDay(), winEnd + H.PERSON_STALE_AFTER_MS + 1), { state: 'fresh' });
  assert.equal(stale.available, false);
  assert.equal(stale.state, 'stale');
  assert.equal(stale.pill, 'TIDAK TERBARU');
  assert.equal(stale.standing, null);
  assert.equal(stale.lying, null);

  const legacyObj = makeDay();
  delete legacyObj['2026-12-03'].w1.counts;
  delete legacyObj['2026-12-03'].w1.cowSeconds;
  delete legacyObj['2026-12-03'].w1.personSeconds;
  delete legacyObj['2026-12-03'].w1.countsVersion;
  const legacy = H.postureSummary(H.view(legacyObj, now), { state: 'fresh' });
  assert.equal(legacy.available, false);
  assert.equal(legacy.state, 'no_counts');
  assert.equal(legacy.pill, 'BELUM ADA DATA HITUNGAN');
  assert.equal(legacy.standing, null);
  assert.equal(legacy.lying, null);

  const zeroSamples = H.postureSummary(H.view(makeDay({ samples: 0 }), now), { state: 'fresh' });
  assert.equal(zeroSamples.available, false);
  assert.equal(zeroSamples.state, 'no_counts');
  assert.equal(zeroSamples.pill, 'BELUM ADA DATA HITUNGAN');
  assert.equal(zeroSamples.standing, null);
  assert.equal(zeroSamples.lying, null);
});

test('stallSummary aggregates per-cow hours and flags lying clearly below herd median only when observed enough', () => {
  const now = Date.UTC(2026, 11, 4, 10, 0, 0);
  const seg = (startOffsetS, windowS, stalls) => ({
    schemaVersion: 1,
    video: 'live_rtsp_stream1',
    windowStartTs: now - startOffsetS * 1000,
    windowEndTs: now - (startOffsetS - windowS) * 1000,
    startLocal: new Date(now - startOffsetS * 1000 + 7 * 3600e3).toISOString().slice(0, 19) + '.000+07:00',
    tzOffsetH: 7,
    windowS,
    samples: 100,
    ts: now,
    boundary: 'exact',
    zones: { Kamera_Kandang: { durationsS: { standing: windowS, lying: 0, mixed: 0, partial: 0, unobserved: 0, gap: 0 } } },
    stallVersion: 1,
    stalls
  });
  const dayKey = new Date(now - 3600e3 + 7 * 3600e3).toISOString().slice(0, 10);
  const mkStall = (label, obs, stand, lie, posture) => ({
    label, name: '', observedS: obs, standingS: stand, lyingS: lie,
    unobservedS: Math.max(0, 3600 - obs), latestPosture: posture, lastSeenTs: now - 5000
  });
  const days = {
    [dayKey]: {
      r1: seg(3600, 3600, {
        S01: mkStall('Sapi 1', 3600, 1440, 2160, 'lying'),
        S02: mkStall('Sapi 2', 3600, 1440, 2160, 'standing'),
        S03: mkStall('Sapi 3', 3600, 1440, 2160, 'lying'),
        S04: mkStall('Sapi 4', 300, 290, 10, 'standing'),
        S08: mkStall('Sapi 8', 3600, 3420, 180, 'standing')
      })
    }
  };
  const v = H.view(days, now);
  const s = H.stallSummary(v, { dayKey, nowMs: now });
  assert.equal(s.available, true);
  assert.equal(s.isStale, false);
  assert.equal(s.cows.length, 5);
  assert.equal(s.flaggedCount, 1);
  const s08 = s.cows.find(c => c.id === 'S08');
  const s04 = s.cows.find(c => c.id === 'S04');
  const s01 = s.cows.find(c => c.id === 'S01');
  assert.equal(s01.currentPosture, 'lying');
  assert.equal(s08.currentPosture, 'standing');
  assert.equal(s08.flagged, true);
  assert.equal(s04.flagged, false);
  assert.equal(s08.standingHours, 0.95);
  assert.equal(s08.lyingHours, 0.05);

  const staleView = H.view(days, now + 3600e3);
  const staleSum = H.stallSummary(staleView, { dayKey, nowMs: now + 3600e3 });
  assert.equal(staleSum.isStale, true);
  assert.equal(staleSum.cows[0].currentPosture, 'stale');
});

test('computeCowStalls computes scores, handles dead channels, offline sensor, history days, unobserved, person, and stale data', () => {
  const now = Date.UTC(2026, 11, 5, 5, 0, 0);
  const todayWib = new Date(now + 7 * 3600e3).toISOString().slice(0, 10);
  const prevDay = new Date(now - 86400e3 + 7 * 3600e3).toISOString().slice(0, 10);
  const olderDay = new Date(now - 2 * 86400e3 + 7 * 3600e3).toISOString().slice(0, 10);
  const mkSeg = (endTs, windowS, stalls, personFrames = 0) => ({
    schemaVersion: 1,
    video: 'live_rtsp_stream1',
    windowStartTs: endTs - windowS * 1000,
    windowEndTs: endTs,
    startLocal: new Date(endTs - windowS * 1000 + 7 * 3600e3).toISOString().slice(0, 19) + '.000+07:00',
    tzOffsetH: 7,
    windowS,
    samples: 100,
    person: { framesWithPerson: personFrames, samplesTotal: 100 },
    ts: endTs,
    boundary: 'exact',
    zones: { Kamera_Kandang: { durationsS: { standing: windowS, lying: 0, mixed: 0, partial: 0, unobserved: 0, gap: 0 } } },
    stallVersion: 1,
    stalls
  });
  const mkStall = (id, obs, stand, lie, posture, lastSeenTs) => ({
    label: `Sapi ${Number(id.slice(1))}`,
    observedS: obs,
    standingS: stand,
    lyingS: lie,
    unobservedS: Math.max(0, 1800 - obs),
    latestPosture: posture,
    lastSeenTs
  });
  const roster = [
    { id: 'S01', label: 'Sapi 1', climateGroup: 0 },
    { id: 'S02', label: 'Sapi 2', climateGroup: 0 },
    { id: 'S03', label: 'Sapi 3', climateGroup: 0 },
    { id: 'S04', label: 'Sapi 4', climateGroup: 0 },
    { id: 'S09', label: 'Sapi 9', climateGroup: 1 }
  ];
  const herdDays = {
    [todayWib]: {
      r1: mkSeg(now - 30e3, 1800, {
        S01: mkStall('S01', 1800, 900, 900, 'standing', now - 30e3),
        S02: mkStall('S02', 1800, 200, 1600, 'lying', now - 30e3),
        S03: mkStall('S03', 1800, 1000, 800, 'standing', now - 30e3),
        S04: mkStall('S04', 200, 100, 100, 'unobserved', now - 120e3),
        S09: mkStall('S09', 1800, 1750, 50, 'standing', now - 30e3)
      }, 4)
    },
    [prevDay]: {
      rPrev: mkSeg(now - 86400e3, 1800, {
        S01: mkStall('S01', 1800, 900, 900, 'lying', now - 86400e3),
        S09: mkStall('S09', 1800, 900, 900, 'lying', now - 86400e3)
      }, 0)
    },
    [olderDay]: {
      rOld: mkSeg(now - 2 * 86400e3, 1800, {
        S01: mkStall('S01', 1800, 900, 900, 'standing', now - 2 * 86400e3)
      }, 0)
    }
  };
  const hv = H.view(herdDays, now);
  const full = H.computeCowStalls({
    roster,
    herdView: hv,
    dayKey: todayWib,
    telemetry: { online: true, s: [21.5, 25.0, 28.0, 30.5, 34.0, 37.0], h: [55, 62, 72, 82] },
    nowMs: now
  });
  assert.equal(full.personPresent, true);
  assert.equal(full.sensorStatus, 'ok');
  const byId = Object.fromEntries(full.cows.map(c => [c.id, c]));
  assert.equal(byId.S02.category, 'Normal');
  assert.equal(byId.S03.category, 'Indikasi Ringan');
  assert.equal(byId.S01.category, 'Indikasi Ringan');
  assert.equal(byId.S09.category, 'Indikasi Berat');
  assert.equal(byId.S04.posture, 'unobserved');
  assert.equal(byId.S04.category, 'Tidak terdeteksi');
  assert.equal(byId.S04.score, null);
  assert.equal(byId.S02.postureInferred, false);
  assert.equal(byId.S09.flagged, true);

  const liveOverride = H.computeCowStalls({
    roster,
    herdView: hv,
    dayKey: todayWib,
    liveStatus: { cameraConnected: true, stalls: { S04: 'standing' }, counts: { person: 0 } },
    telemetry: { online: true, s: [21.5, 25.0, 28.0, 30.5, 34.0, 37.0], h: [55, 62, 72, 82] },
    nowMs: now
  });
  assert.equal(liveOverride.postureSource, 'live');
  assert.equal(liveOverride.personPresent, false);
  assert.equal(liveOverride.cows.find(c => c.id === 'S04').posture, 'standing');

  const tempOnly = H.computeCowStalls({
    roster,
    herdView: hv,
    dayKey: todayWib,
    telemetry: { online: true, s: [null, null, 30.0, null, null, null], h: [null, null, null, null] },
    nowMs: now
  });
  const tS01 = tempOnly.cows.find(c => c.id === 'S01');
  assert.equal(tS01.tempC, 30);
  assert.equal(tS01.climateMode, 'temp_only');
  assert.equal(tS01.score, 65);

  const offline = H.computeCowStalls({
    roster,
    herdView: hv,
    dayKey: todayWib,
    telemetry: { online: false, s: [30, 30, 30, 30, 30, 30], h: [70, 70, 70, 70] },
    nowMs: now
  });
  assert.equal(offline.sensorStatus, 'waiting');
  assert.equal(offline.cows.find(c => c.id === 'S01').category, 'Menunggu sensor');
  assert.equal(offline.cows.find(c => c.id === 'S01').score, null);

  const logs = [{ t: now - 86400e3, s: [23, null, 25, null, null, null], h: [55, null, null, null] }];
  const histWithLogs = H.computeCowStalls({ roster, herdView: hv, dayKey: prevDay, sensorLogs: logs, nowMs: now });
  assert.equal(histWithLogs.sensorStatus, 'ok');
  assert.equal(histWithLogs.cows.find(c => c.id === 'S01').category, 'Normal');
  assert.equal(histWithLogs.cows.find(c => c.id === 'S01').tempC, 24);
  assert.equal(histWithLogs.cows.find(c => c.id === 'S09').category, 'Tanpa data sensor');
  assert.equal(histWithLogs.cows.find(c => c.id === 'S09').score, null);

  const histNoLogs = H.computeCowStalls({ roster, herdView: hv, dayKey: olderDay, sensorLogs: logs, nowMs: now });
  assert.equal(histNoLogs.sensorStatus, 'no_sensor_data');
  assert.equal(histNoLogs.cows.find(c => c.id === 'S01').category, 'Tanpa data sensor');

  const stale = H.computeCowStalls({
    roster,
    herdView: H.view(herdDays, now + 3600e3),
    dayKey: todayWib,
    telemetry: { online: true, s: [30, 30, 30, 30, 30, 30], h: [70, 70, 70, 70] },
    nowMs: now + 3600e3
  });
  assert.equal(stale.isStale, true);
  assert.equal(stale.cows[0].posture, 'stale');
  assert.equal(stale.cows[0].score, null);

  const noFeed = H.computeCowStalls({ roster, herdView: null, dayKey: todayWib, nowMs: now });
  assert.equal(noFeed.postureSource, 'no_feed');
  assert.equal(noFeed.cows[0].category, 'Belum Ada Umpan');

  const mixedStaleDays = {
    [todayWib]: {
      rMix: mkSeg(now - 30e3, 1800, {
        S01: mkStall('S01', 1800, 900, 900, 'standing', now - 30e3),
        S02: mkStall('S02', 1800, 200, 1600, 'lying', now - H.PERSON_STALE_AFTER_MS - 60e3)
      }, 0)
    }
  };
  const mixedStale = H.computeCowStalls({
    roster: roster.slice(0, 2),
    herdView: H.view(mixedStaleDays, now),
    dayKey: todayWib,
    telemetry: { online: true, s: [28, 28, 28, 28, 28, 28], h: [65, 65, 65, 65] },
    nowMs: now
  });
  assert.equal(mixedStale.cows[0].posture, 'standing');
  assert.ok(mixedStale.cows[0].score !== null);
  assert.equal(mixedStale.cows[1].posture, 'stale');
  assert.equal(mixedStale.cows[1].category, 'Data Lama');
  assert.equal(mixedStale.cows[1].score, null);
});

test('dashboard ranks 1–7 and 8–15 use separate temperature and humidity averages', () => {
  const observed = Object.fromEntries(dashboardRoster.map(({ id }) => [id, 'standing']));
  const liveStatus = { cameraConnected: true, stalls: observed };
  const calc = (s, h) => H.computeCowStalls({
    roster: dashboardRoster, liveStatus, telemetry: { online: true, s, h }
  });
  const full = calc([22, 24, 26, 33, 35, 37], [50, 60, 70, 80]);
  assert.equal(full.cows.length, 15);
  for (const [i, cow] of full.cows.entries()) {
    assert.equal(cow.stallLabel, `Sapi ${i + 1}`);
    assert.equal(cow.tempC, i < 7 ? 24 : 35);
    assert.equal(cow.rhPct, i < 7 ? 55 : 75);
    assert.equal(cow.climateMode, 'thi');
    assert.ok(cow.score !== null);
  }
  assert.ok(full.cows[7].score > full.cows[6].score);

  const missingLeft = calc([null, null, null, 32, null, 34], [65, null, null, null]);
  assert.equal(missingLeft.cows[6].posture, 'standing');
  assert.equal(missingLeft.cows[6].score, null);
  assert.equal(missingLeft.cows[6].category, 'Menunggu sensor');
  assert.equal(missingLeft.cows[7].tempC, 33);
  assert.equal(missingLeft.cows[7].rhPct, null);
  assert.equal(missingLeft.cows[7].climateMode, 'temp_only');

  const missingRight = calc([24, null, 26, null, null, null], [null, 60, 90, null]);
  assert.equal(missingRight.cows[6].tempC, 25);
  assert.equal(missingRight.cows[6].rhPct, 60);
  assert.equal(missingRight.cows[7].score, null);
  assert.equal(missingRight.cows[7].category, 'Menunggu sensor');
});

test('computeCowStalls waits for petak data when the camera returns counts only', () => {
  const now = Date.UTC(2026, 11, 5, 5, 0, 0);
  const todayWib = new Date(now + 7 * 3600e3).toISOString().slice(0, 10);

  const withoutStalls = H.view({
    [todayWib]: {
      rOldRuntime: {
        schemaVersion: 1,
        video: 'live_rtsp_stream1',
        windowStartTs: now - 1830e3,
        windowEndTs: now - 30e3,
        startLocal: new Date(now - 1830e3 + 7 * 3600e3).toISOString().slice(0, 19) + '.000+07:00',
        tzOffsetH: 7,
        windowS: 1800,
        samples: 100,
        ts: now - 30e3,
        boundary: 'exact',
        zones: { Kamera_Kandang: { durationsS: { standing: 1800, lying: 0, mixed: 0, partial: 0, unobserved: 0, gap: 0 } } }
      }
    }
  }, now);
  const waiting = H.computeCowStalls({
    roster: dashboardRoster,
    herdView: withoutStalls,
    dayKey: todayWib,
    liveStatus: { cameraConnected: true, counts: { cow_standing: 5, cow_lying: 2, person: 0 }, stalls: null },
    telemetry: { online: true, s: [28, 28, 28, 28, 28, 28], h: [65, 65, 65, 65] },
    nowMs: now
  });
  assert.equal(waiting.hasStallData, false);
  assert.equal(waiting.postureSource, 'no_stall_data');
  assert.equal(waiting.cows[0].posture, 'no_stall_data');
  assert.equal(waiting.cows[0].category, 'Menunggu data petak');
  assert.equal(waiting.cows[0].score, null);

});

test('computeCowStalls infers lying only behind a standing cow in front', () => {
  const now = Date.UTC(2026, 11, 14, 17, 0, 0);
  const run = stalls => Object.fromEntries(H.computeCowStalls({
    roster: dashboardRoster,
    liveStatus: { cameraConnected: true, stalls, counts: { person: 0 } },
    telemetry: { online: true, s: [28, 28, 28, 28, 28, 28], h: [65, 65, 65, 65] },
    nowMs: now
  }).cows.map(c => [c.id, c]));

  const behindStanding = run({ S01: 'standing' });
  assert.equal(behindStanding.S11.posture, 'lying');
  assert.equal(behindStanding.S11.postureInferred, true);
  assert.notEqual(behindStanding.S11.score, null);
  assert.equal(behindStanding.S12.posture, 'unobserved');
  assert.equal(behindStanding.S07.posture, 'unobserved');
  assert.equal(behindStanding.S07.category, 'Tidak terdeteksi');

  const behindLying = run({ S01: 'lying' });
  assert.equal(behindLying.S11.posture, 'unobserved');
  assert.equal(behindLying.S11.score, null);
});
