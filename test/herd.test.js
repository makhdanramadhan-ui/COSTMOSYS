const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('../js/herd.js');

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
  assert.equal(rows.length, 8);

  // 2026-12-03 00:00-06:00: first half of w06 (30s)
  const b0 = rows[0];
  assert.equal(b0.block, '00:00-06:00');
  assert.equal(b0.processedMinutes, 0.5);
  assert.ok(Math.abs(b0.coveragePct - (30 / 21600) * 100) < 1e-9);
  assert.equal(b0.avgCowStanding, 6);
  assert.equal(b0.avgCowLying, 2);
  assert.equal(b0.cowHoursStanding, 180 / 3600);
  assert.equal(b0.cowHoursLying, 60 / 3600);
  assert.equal(b0.avgMinPerCowStanding, (180 / 8) / 60);
  assert.equal(b0.avgMinPerCowLying, (60 / 8) / 60);
  assert.equal(b0.personMax, 2);
  assert.equal(b0.personMinutes, 0.25);
  assert.equal(b0.avgPerson, 0.5);

  // 2026-12-03 06:00-12:00: second half of w06 (30s with counts) + first quarter of w12 (15s legacy without counts)
  const b1 = rows[1];
  assert.equal(b1.processedMinutes, 0.75);
  assert.equal(b1.zoneMixedMin, 0.25);
  assert.equal(b1.avgCowStanding, 6); // divided only by countObservedS (30s), not 45s

  // 2026-12-03 12:00-18:00: 45s legacy w12 (no counts) + 40s w18 (zero cows)
  const b2 = rows[2];
  assert.equal(b2.processedMinutes, 85 / 60);
  assert.equal(b2.avgCowStanding, 0);
  assert.equal(b2.avgMinPerCowStanding, null); // blank when mean total cows = 0

  // 2026-12-03 18:00-24:00: 20s w18 + 30s w24a
  const b3 = rows[3];
  assert.equal(b3.processedMinutes, 50 / 60);
  assert.equal(b3.personMax, 1);

  // 2026-12-04 00:00-06:00: 30s w24b (midnight part 2)
  const b4 = rows[4];
  assert.equal(b4.processedMinutes, 0.5);
  assert.equal(b4.avgCowStanding, 2);

  // 2026-12-04 06:00-12:00: empty block -> processed=0, all metrics null
  const b5 = rows[5];
  assert.equal(b5.hasData, false);
  assert.equal(b5.processedMinutes, 0);
  assert.equal(b5.coveragePct, null);
  assert.equal(b5.avgCowStanding, null);
  assert.equal(b5.personMax, null);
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

test('toCsv writes UTF-8 BOM, semicolon delimiter, duration text, decimal commas for counts/pct, and empty legacy/empty blocks', () => {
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
  assert.equal(lines.length, 5);
  assert.equal(lines[0], H.CSV_HEADERS.join(';'));
  assert.equal(lines[1], '2026-12-03;00:00-06:00;0 menit;;;;;;;;;;;;;');
  const b1 = lines[2].split(';');
  assert.equal(b1.length, 16);
  assert.equal(b1[2], '1 menit'); // 30s -> 0.5 -> 1 menit
  assert.equal(b1[3], '0,1'); // 30 / 21600 * 100 = 0.138 -> 0,1
  assert.equal(b1[4], ''); // old record without counts -> empty
  assert.equal(b1[10], '1 menit'); // zoneStandingMin 0.5 -> 1 menit
  assert.equal(b1[13], ''); // personMax empty
  assert.equal(b1[14], ''); // personMinutes empty
  const b2 = lines[3].split(';');
  assert.equal(b2[2], '45 menit');
  assert.equal(b2[3], '12,5'); // 2700 / 21600 * 100
  assert.equal(b2[4], '3,44');
  assert.equal(b2[5], '2,67');
  assert.equal(b2[6], '2 jam 35 menit'); // 9300s = 155m
  assert.equal(b2[7], '2 jam 0 menit'); // 7200s = 120m
  assert.equal(b2[10], '45 menit');
  assert.equal(b2[11], '0 menit');
  assert.equal(b2[13], '2');
  assert.equal(b2[14], '1 menit'); // 30s = 0.5m -> 1 menit
  assert.equal(b2[15], '0,25');
  assert.equal(H.csvCell('a;b"c\nd'), '"a;b""c\nd"');
});
