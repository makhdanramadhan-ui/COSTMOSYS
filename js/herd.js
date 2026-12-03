(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SCSHerd = api;
})(typeof self !== 'undefined' ? self : globalThis, () => {
  const SCHEMA_VERSION = 1;
  const STALE_AFTER_MS = 24 * 60 * 60 * 1000;
  const PERSON_STALE_AFTER_MS = 3 * 60 * 1000;
  const FUTURE_GRACE_MS = 10 * 60 * 1000;
  const WINDOW_TOL_S = 0.6;
  const MAX_EXPORT_DAYS = 31;
  const BLOCK_S = 6 * 3600;
  const BLOCK_MS = BLOCK_S * 1000;
  const BLOCK_LABELS = ['00:00-06:00', '06:00-12:00', '12:00-18:00', '18:00-24:00'];
  const CSV_HEADERS = [
    'Tanggal',
    'Blok',
    'Waktu diproses',
    'Cakupan blok (%)',
    'Rata-rata sapi berdiri (ekor)',
    'Rata-rata sapi berbaring (ekor)',
    'Total waktu sapi berdiri (semua sapi)',
    'Total waktu sapi berbaring (semua sapi)',
    'Rata-rata waktu berdiri per sapi',
    'Rata-rata waktu berbaring per sapi',
    'Durasi zona berdiri',
    'Durasi zona berbaring',
    'Durasi campuran',
    'Orang maks bersamaan',
    'Lama ada orang',
    'Rata-rata orang'
  ];
  const DURATION_KEYS = ['standing', 'lying', 'mixed', 'partial', 'unobserved', 'gap'];
  const REQUIRED_KEYS = ['standing', 'lying', 'mixed'];
  const finite = (v) => typeof v === 'number' && Number.isFinite(v);
  const nonNeg = (v) => finite(v) && v >= 0;
  const seconds = (v) => finite(v) && v >= 0 && v <= 172800;
  const r1 = (v) => Math.round(v * 10) / 10;
  const dayOf = (ts, offsetH) => new Date(ts + offsetH * 3600e3).toISOString().slice(0, 10);
  const isDay = (v) => typeof v === 'string' && /^20[0-9]{2}-[0-9]{2}-[0-9]{2}$/.test(v);
  const isIso = (v) => typeof v === 'string' && /^20[0-9]{2}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]+)?(?:Z|[+-][0-9]{2}:[0-9]{2})$/.test(v);

  function parseCountData(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const c = raw.counts;
    if (!c || typeof c !== 'object' || Array.isArray(c)) return null;
    const validPair = (obj) => obj && typeof obj === 'object' && !Array.isArray(obj) && nonNeg(obj.mean) && nonNeg(obj.max);
    if (!validPair(c.cow_standing) || !validPair(c.cow_lying) || !validPair(c.person)) return null;
    const cs = raw.cowSeconds;
    if (!cs || typeof cs !== 'object' || Array.isArray(cs) || !nonNeg(cs.standing) || !nonNeg(cs.lying)) return null;
    if (!nonNeg(raw.personSeconds)) return null;
    return {
      cowStandingMean: c.cow_standing.mean,
      cowStandingMax: c.cow_standing.max,
      cowLyingMean: c.cow_lying.mean,
      cowLyingMax: c.cow_lying.max,
      personMean: c.person.mean,
      personMax: c.person.max,
      cowSecondsStanding: cs.standing,
      cowSecondsLying: cs.lying,
      personSeconds: raw.personSeconds
    };
  }

  function zoneOf(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const durations = raw.durationsS;
    if (!durations || typeof durations !== 'object' || Array.isArray(durations)) return null;
    const values = {};
    for (const key of Object.keys(durations)) {
      if (!DURATION_KEYS.includes(key) || !seconds(durations[key])) return null;
      values[key] = durations[key];
    }
    for (const key of REQUIRED_KEYS) if (!(key in values)) return null;
    for (const key of DURATION_KEYS) if (!(key in values)) values[key] = 0;
    const reasons = raw.unobservedReasons;
    const reasonsS = {};
    if (reasons !== undefined && reasons !== null) {
      if (typeof reasons !== 'object' || Array.isArray(reasons)) return null;
      for (const [reason, value] of Object.entries(reasons)) {
        if (!reason || !seconds(value)) return null;
        reasonsS[reason] = value;
      }
    }
    const sum = DURATION_KEYS.reduce((total, key) => total + values[key], 0);
    return { durations: values, sum, reasonsS };
  }

  function segmentOf(dayKey, runId, raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    if (raw.schemaVersion !== SCHEMA_VERSION) return null;
    const start = raw.windowStartTs, end = raw.windowEndTs, offsetH = raw.tzOffsetH;
    if (!finite(start) || !finite(end) || end <= start) return null;
    if (start < 1600000000000 || end > 2200000000000) return null;
    if (!Number.isInteger(offsetH) || offsetH < -12 || offsetH > 14) return null;
    const windowS = (end - start) / 1000;
    if (!seconds(raw.windowS) || raw.windowS <= 0 || Math.abs(raw.windowS - windowS) > 1) return null;
    if (!isIso(raw.startLocal) || Math.abs(Date.parse(raw.startLocal) - start) > 1500) return null;
    if (dayOf(start, offsetH) !== dayKey) return null;
    if (!raw.zones || typeof raw.zones !== 'object' || Array.isArray(raw.zones)) return null;
    const names = Object.keys(raw.zones);
    if (!names.length) return null;
    const zones = {};
    for (const name of names) {
      if (!/^[A-Za-z0-9_]{1,32}$/.test(name)) return null;
      const zone = zoneOf(raw.zones[name]);
      if (!zone || Math.abs(zone.sum - windowS) > WINDOW_TOL_S) return null;
      zones[name] = zone;
    }
    const ts = raw.ts === undefined || raw.ts === null ? 0 : raw.ts;
    if (!finite(ts) || ts < 0) return null;
    const boundary = raw.boundary === undefined || raw.boundary === null ? 'exact' : raw.boundary;
    if (boundary !== 'exact' && boundary !== 'unknown') return null;
    const samples = Number.isInteger(raw.samples) && raw.samples >= 0 ? raw.samples : null;
    const personFrames = raw.person && Number.isInteger(raw.person.framesWithPerson) && raw.person.framesWithPerson >= 0
      ? raw.person.framesWithPerson : null;
    return { runId, day: dayKey, startTs: start, endTs: end, windowS, ts, boundary, samples, personFrames,
      video: typeof raw.video === 'string' ? raw.video : '', zones, countData: parseCountData(raw) };
  }

  function supersedes(candidate, current) {
    if (candidate.ts !== current.ts) return candidate.ts > current.ts;
    return candidate.runId > current.runId;
  }

  function view(days, now = Date.now()) {
    const result = { present: false, days: [], latest: null, latestWindow: null, stale: null, staleAfterMs: STALE_AFTER_MS,
      personStaleAfterMs: PERSON_STALE_AFTER_MS,
      unknownBoundary: 0, invalidDays: 0, invalidSegments: 0, overlapDropped: 0 };
    if (!days || typeof days !== 'object' || Array.isArray(days) || !finite(now)) return result;
    const keys = Object.keys(days);
    const dayKeys = keys.filter(isDay).sort();
    result.invalidDays = keys.length - dayKeys.length;
    let latest = null;
    let latestWindow = null;
    const out = [];
    for (const dayKey of dayKeys) {
      const node = days[dayKey];
      const day = { day: dayKey, segments: 0, windowS: 0, invalid: 0, unknownBoundary: 0,
        superseded: 0, overlapDropped: 0, personFrames: 0, samples: 0,
        firstStartTs: null, lastEndTs: null, zones: {} };
      if (!node || typeof node !== 'object' || Array.isArray(node)) {
        day.invalid = 1;
        result.invalidSegments++;
        out.push(day);
        continue;
      }
      const seen = new Map();
      let exact = 0;
      for (const runId of Object.keys(node).sort()) {
        const segment = segmentOf(dayKey, runId, node[runId]);
        if (!segment) {
          day.invalid++;
          result.invalidSegments++;
          continue;
        }
        if (!latest || segment.endTs > latest.windowEndTs) latest = { day: dayKey, windowEndTs: segment.endTs };
        if (segment.boundary !== 'exact') {
          day.unknownBoundary++;
          result.unknownBoundary++;
          continue;
        }
        exact++;
        const key = `${segment.startTs}:${segment.endTs}:${segment.video}`;
        const current = seen.get(key);
        if (!current || supersedes(segment, current)) seen.set(key, segment);
      }
      day.superseded = exact - seen.size;
      const kept = [];
      const candidates = [...seen.values()].sort((a, b) => b.windowS - a.windowS || a.startTs - b.startTs
        || b.ts - a.ts || (a.runId < b.runId ? 1 : -1));
      for (const segment of candidates) {
        if (kept.some((other) => segment.startTs < other.endTs && segment.endTs > other.startTs)) {
          day.overlapDropped++;
          result.overlapDropped++;
          continue;
        }
        kept.push(segment);
      }
      for (const segment of kept.sort((a, b) => a.startTs - b.startTs || (a.runId < b.runId ? -1 : 1))) {
        if (!latestWindow || segment.endTs > latestWindow.endTs || (segment.endTs === latestWindow.endTs && supersedes(segment, latestWindow))) {
          latestWindow = { day: dayKey, startTs: segment.startTs, endTs: segment.endTs, windowS: segment.windowS,
            ts: segment.ts, runId: segment.runId, countData: segment.countData };
        }
        day.segments++;
        day.windowS += segment.windowS;
        day.personFrames = day.personFrames === null || segment.personFrames === null ? null : day.personFrames + segment.personFrames;
        day.samples = day.samples === null || segment.samples === null ? null : day.samples + segment.samples;
        if (day.firstStartTs === null || segment.startTs < day.firstStartTs) day.firstStartTs = segment.startTs;
        if (day.lastEndTs === null || segment.endTs > day.lastEndTs) day.lastEndTs = segment.endTs;
        for (const [name, zone] of Object.entries(segment.zones)) {
          const target = day.zones[name] || (day.zones[name] = {
            windows: 0, windowS: 0, standingS: 0, lyingS: 0, mixedS: 0, observedS: 0,
            partialS: 0, unobservedS: 0, gapS: 0, coveragePct: 0, partialPct: 0,
            reasonsS: {}, firstStartTs: segment.startTs, lastEndTs: segment.endTs });
          target.windows++;
          target.windowS += zone.sum;
          target.standingS += zone.durations.standing;
          target.lyingS += zone.durations.lying;
          target.mixedS += zone.durations.mixed;
          target.partialS += zone.durations.partial;
          target.unobservedS += zone.durations.unobserved;
          target.gapS += zone.durations.gap;
          target.observedS += zone.durations.standing + zone.durations.lying + zone.durations.mixed;
          if (segment.startTs < target.firstStartTs) target.firstStartTs = segment.startTs;
          if (segment.endTs > target.lastEndTs) target.lastEndTs = segment.endTs;
          for (const [reason, value] of Object.entries(zone.reasonsS)) target.reasonsS[reason] = (target.reasonsS[reason] || 0) + value;
        }
      }
      for (const target of Object.values(day.zones)) {
        for (const key of ['windowS', 'standingS', 'lyingS', 'mixedS', 'observedS', 'partialS', 'unobservedS', 'gapS']) target[key] = r1(target[key]);
        for (const [reason, value] of Object.entries(target.reasonsS)) target.reasonsS[reason] = r1(value);
        target.coveragePct = target.windowS > 0 ? r1(100 * target.observedS / target.windowS) : 0;
        target.partialPct = target.windowS > 0 ? r1(100 * target.partialS / target.windowS) : 0;
      }
      day.windowS = r1(day.windowS);
      if (!day.segments) {
        day.personFrames = null;
        day.samples = null;
      }
      out.push(day);
    }
    result.days = out;
    result.present = latest !== null;
    if (latestWindow) {
      result.latestWindow = {
        day: latestWindow.day,
        startTs: latestWindow.startTs,
        endTs: latestWindow.endTs,
        windowS: latestWindow.windowS,
        ageMs: now - latestWindow.endTs,
        countData: latestWindow.countData
      };
    }
    if (latest) {
      const ageMs = now - latest.windowEndTs;
      result.latest = { day: latest.day, windowEndTs: latest.windowEndTs, ageMs };
      result.stale = ageMs > STALE_AFTER_MS || ageMs < -FUTURE_GRACE_MS;
    }
    return result;
  }

  function dayStartWibMs(dayKey) {
    if (!isDay(dayKey)) return NaN;
    const [y, m, d] = dayKey.split('-').map(Number);
    const utcCheck = new Date(Date.UTC(y, m - 1, d));
    if (utcCheck.getUTCFullYear() !== y || utcCheck.getUTCMonth() + 1 !== m || utcCheck.getUTCDate() !== d) return NaN;
    return Date.UTC(y, m - 1, d) - 7 * 3600e3;
  }

  function listDays(fromDay, toDay) {
    const startMs = dayStartWibMs(fromDay);
    const endMs = dayStartWibMs(toDay);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || startMs > endMs) return null;
    const days = [];
    for (let cursor = startMs; cursor <= endMs; cursor += 86400e3) {
      days.push(dayOf(cursor, 7));
      if (days.length > MAX_EXPORT_DAYS) return null;
    }
    return days;
  }

  function primaryZoneOf(zones) {
    if (zones.Kamera_Kandang) return zones.Kamera_Kandang;
    let best = null;
    let bestObserved = -1;
    for (const name of Object.keys(zones).sort()) {
      const z = zones[name];
      const obs = z.durations.standing + z.durations.lying + z.durations.mixed;
      if (obs > bestObserved) {
        bestObserved = obs;
        best = z;
      }
    }
    return best;
  }

  function collectKeptSegments(daysByDate) {
    if (!daysByDate || typeof daysByDate !== 'object' || Array.isArray(daysByDate)) return [];
    const seen = new Map();
    for (const dayKey of Object.keys(daysByDate).filter(isDay).sort()) {
      const node = daysByDate[dayKey];
      if (!node || typeof node !== 'object' || Array.isArray(node)) continue;
      for (const runId of Object.keys(node).sort()) {
        const segment = segmentOf(dayKey, runId, node[runId]);
        if (!segment || segment.boundary !== 'exact') continue;
        const key = `${segment.startTs}:${segment.endTs}:${segment.video}`;
        const current = seen.get(key);
        if (!current || supersedes(segment, current)) seen.set(key, segment);
      }
    }
    const kept = [];
    const candidates = [...seen.values()].sort((a, b) => b.windowS - a.windowS || a.startTs - b.startTs
      || b.ts - a.ts || (a.runId < b.runId ? 1 : -1));
    for (const segment of candidates) {
      if (kept.some((other) => segment.startTs < other.endTs && segment.endTs > other.startTs)) continue;
      kept.push(segment);
    }
    return kept.sort((a, b) => a.startTs - b.startTs || (a.runId < b.runId ? -1 : 1));
  }

  function summarizeBlocks(daysByDate, fromDay, toDay) {
    const days = listDays(fromDay, toDay);
    if (!days) return null;
    const segments = collectKeptSegments(daysByDate);
    const rows = [];
    for (const day of days) {
      const dayStart = dayStartWibMs(day);
      for (let b = 0; b < 4; b++) {
        const bStart = dayStart + b * BLOCK_MS;
        const bEnd = bStart + BLOCK_MS;
        let windowCount = 0;
        let observedS = 0;
        let standingS = 0;
        let lyingS = 0;
        let mixedS = 0;
        let hasCounts = false;
        let countObservedS = 0;
        let cowSecondsStanding = 0;
        let cowSecondsLying = 0;
        let personSeconds = 0;
        let personWeightedSum = 0;
        let personMax = 0;

        for (const seg of segments) {
          const overlapMs = Math.min(seg.endTs, bEnd) - Math.max(seg.startTs, bStart);
          if (overlapMs <= 0) continue;
          const totalMs = seg.endTs - seg.startTs;
          const frac = totalMs > 0 ? overlapMs / totalMs : 0;
          if (frac <= 0) continue;
          const zone = primaryZoneOf(seg.zones);
          if (!zone) continue;
          const segObserved = zone.durations.standing + zone.durations.lying + zone.durations.mixed;
          windowCount++;
          observedS += segObserved * frac;
          standingS += zone.durations.standing * frac;
          lyingS += zone.durations.lying * frac;
          mixedS += zone.durations.mixed * frac;
          if (seg.countData) {
            hasCounts = true;
            const cObs = segObserved * frac;
            countObservedS += cObs;
            cowSecondsStanding += seg.countData.cowSecondsStanding * frac;
            cowSecondsLying += seg.countData.cowSecondsLying * frac;
            personSeconds += seg.countData.personSeconds * frac;
            personWeightedSum += seg.countData.personMean * cObs;
            if (seg.countData.personMax > personMax) personMax = seg.countData.personMax;
          }
        }

        if (!windowCount) {
          rows.push({
            day,
            block: BLOCK_LABELS[b],
            hasData: false,
            hasCounts: false,
            processedMinutes: 0,
            coveragePct: null,
            avgCowStanding: null,
            avgCowLying: null,
            cowHoursStanding: null,
            cowHoursLying: null,
            avgMinPerCowStanding: null,
            avgMinPerCowLying: null,
            zoneStandingMin: null,
            zoneLyingMin: null,
            zoneMixedMin: null,
            personMax: null,
            personMinutes: null,
            avgPerson: null
          });
          continue;
        }

        const countsReady = hasCounts && countObservedS > 0;
        const avgCowStanding = countsReady ? cowSecondsStanding / countObservedS : null;
        const avgCowLying = countsReady ? cowSecondsLying / countObservedS : null;
        const meanTotalCows = countsReady ? avgCowStanding + avgCowLying : null;
        rows.push({
          day,
          block: BLOCK_LABELS[b],
          hasData: true,
          hasCounts: countsReady,
          processedMinutes: observedS / 60,
          coveragePct: (observedS / BLOCK_S) * 100,
          avgCowStanding,
          avgCowLying,
          cowHoursStanding: countsReady ? cowSecondsStanding / 3600 : null,
          cowHoursLying: countsReady ? cowSecondsLying / 3600 : null,
          avgMinPerCowStanding: countsReady && meanTotalCows > 0 ? (cowSecondsStanding / meanTotalCows) / 60 : null,
          avgMinPerCowLying: countsReady && meanTotalCows > 0 ? (cowSecondsLying / meanTotalCows) / 60 : null,
          zoneStandingMin: standingS / 60,
          zoneLyingMin: lyingS / 60,
          zoneMixedMin: mixedS / 60,
          personMax: countsReady ? personMax : null,
          personMinutes: countsReady ? personSeconds / 60 : null,
          avgPerson: countsReady ? personWeightedSum / countObservedS : null
        });
      }
    }
    return rows;
  }

  function formatCsvNum(value, decimals = 1) {
    if (!finite(value)) return '';
    return value.toFixed(decimals).replace('.', ',');
  }

  function formatCsvDurationMin(minutes) {
    if (!finite(minutes)) return '';
    const totalMin = Math.max(0, Math.round(minutes));
    if (totalMin >= 60) {
      return `${Math.floor(totalMin / 60)} jam ${totalMin % 60} menit`;
    }
    return `${totalMin} menit`;
  }

  function csvCell(raw) {
    const text = raw === null || raw === undefined ? '' : String(raw);
    if (/[;"\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
    return text;
  }

  function toCsv(rows) {
    const lines = [CSV_HEADERS.map(csvCell).join(';')];
    for (const row of rows || []) {
      const cells = [
        row.day,
        row.block,
        formatCsvDurationMin(row.hasData ? row.processedMinutes : 0),
        formatCsvNum(row.coveragePct, 1),
        formatCsvNum(row.avgCowStanding, 2),
        formatCsvNum(row.avgCowLying, 2),
        finite(row.cowHoursStanding) ? formatCsvDurationMin(row.cowHoursStanding * 60) : '',
        finite(row.cowHoursLying) ? formatCsvDurationMin(row.cowHoursLying * 60) : '',
        formatCsvDurationMin(row.avgMinPerCowStanding),
        formatCsvDurationMin(row.avgMinPerCowLying),
        formatCsvDurationMin(row.zoneStandingMin),
        formatCsvDurationMin(row.zoneLyingMin),
        formatCsvDurationMin(row.zoneMixedMin),
        finite(row.personMax) ? String(Math.round(row.personMax)) : '',
        formatCsvDurationMin(row.personMinutes),
        formatCsvNum(row.avgPerson, 2)
      ];
      lines.push(cells.map(csvCell).join(';'));
    }
    return '\uFEFF' + lines.join('\r\n') + '\r\n';
  }

  return {
    view,
    listDays,
    summarizeBlocks,
    toCsv,
    csvCell,
    formatCsvDurationMin,
    parseCountData,
    SCHEMA_VERSION,
    STALE_AFTER_MS,
    PERSON_STALE_AFTER_MS,
    MAX_EXPORT_DAYS,
    BLOCK_LABELS,
    CSV_HEADERS
  };
});
