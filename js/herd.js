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
  const DAY_MS = 86400 * 1000;
  const STRESS_CONFIG = Object.freeze({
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

  function parseStalls(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || raw.stallVersion !== 1) return null;
    const src = raw.stalls;
    if (!src || typeof src !== 'object' || Array.isArray(src)) return null;
    const out = {};
    for (const id of Object.keys(src).sort()) {
      if (!/^S\d{2,3}$/.test(id)) continue;
      const item = src[id];
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      if (!seconds(item.observedS) || !seconds(item.standingS) || !seconds(item.lyingS) || !seconds(item.unobservedS)) continue;
      const posture = item.latestPosture === 'standing' || item.latestPosture === 'lying' ? item.latestPosture : 'unobserved';
      const lastSeenTs = finite(item.lastSeenTs) && item.lastSeenTs >= 0 ? item.lastSeenTs : 0;
      out[id] = {
        id,
        label: typeof item.label === 'string' && item.label.trim() ? item.label.trim() : id,
        name: typeof item.name === 'string' ? item.name.trim() : '',
        observedS: item.observedS,
        standingS: item.standingS,
        lyingS: item.lyingS,
        unobservedS: item.unobservedS,
        latestPosture: posture,
        lastSeenTs
      };
    }
    return Object.keys(out).length ? out : null;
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
      video: typeof raw.video === 'string' ? raw.video : '', zones,
      countsVersion: Number.isInteger(raw.countsVersion) ? raw.countsVersion : null,
      countData: parseCountData(raw),
      stalls: parseStalls(raw) };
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
        firstStartTs: null, lastEndTs: null, zones: {}, stalls: {}, countData: null };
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
      let dayCountObsS = 0, dayStandCowS = 0, dayLieCowS = 0, dayPersonWeighted = 0, dayPersonMax = 0, dayHasCounts = false;
      for (const segment of kept.sort((a, b) => a.startTs - b.startTs || (a.runId < b.runId ? -1 : 1))) {
        if (!latestWindow || segment.endTs > latestWindow.endTs || (segment.endTs === latestWindow.endTs && supersedes(segment, latestWindow))) {
          latestWindow = { day: dayKey, startTs: segment.startTs, endTs: segment.endTs, windowS: segment.windowS,
            ts: segment.ts, runId: segment.runId, samples: segment.samples, personFrames: segment.personFrames, countsVersion: segment.countsVersion, countData: segment.countData,
            stalls: segment.stalls };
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
        if (segment.countData) {
          const pz = primaryZoneOf(segment.zones);
          const obsS = pz ? pz.durations.standing + pz.durations.lying + pz.durations.mixed : segment.windowS;
          if (obsS > 0) {
            dayHasCounts = true;
            dayCountObsS += obsS;
            dayStandCowS += segment.countData.cowSecondsStanding;
            dayLieCowS += segment.countData.cowSecondsLying;
            dayPersonWeighted += segment.countData.personMean * obsS;
            if (segment.countData.personMax > dayPersonMax) dayPersonMax = segment.countData.personMax;
          }
        }
        if (segment.stalls) {
          for (const [id, st] of Object.entries(segment.stalls)) {
            const target = day.stalls[id] || (day.stalls[id] = {
              id, label: st.label, name: st.name, observedS: 0, standingS: 0, lyingS: 0,
              unobservedS: 0, windowS: 0, latestPosture: 'unobserved', lastSeenTs: 0, lastEndTs: 0
            });
            target.observedS += st.observedS;
            target.standingS += st.standingS;
            target.lyingS += st.lyingS;
            target.unobservedS += st.unobservedS;
            target.windowS += segment.windowS;
            if (st.lastSeenTs > target.lastSeenTs) target.lastSeenTs = st.lastSeenTs;
            if (segment.endTs >= target.lastEndTs) {
              target.lastEndTs = segment.endTs;
              target.label = st.label;
              target.name = st.name;
              target.latestPosture = st.latestPosture;
            }
          }
        }
      }
      for (const target of Object.values(day.zones)) {
        for (const key of ['windowS', 'standingS', 'lyingS', 'mixedS', 'observedS', 'partialS', 'unobservedS', 'gapS']) target[key] = r1(target[key]);
        for (const [reason, value] of Object.entries(target.reasonsS)) target.reasonsS[reason] = r1(value);
        target.coveragePct = target.windowS > 0 ? r1(100 * target.observedS / target.windowS) : 0;
        target.partialPct = target.windowS > 0 ? r1(100 * target.partialS / target.windowS) : 0;
      }
      if (dayHasCounts && dayCountObsS > 0) {
        day.countData = {
          cowStandingMean: Math.round((dayStandCowS / dayCountObsS) * 100) / 100,
          cowLyingMean: Math.round((dayLieCowS / dayCountObsS) * 100) / 100,
          personMean: Math.round((dayPersonWeighted / dayCountObsS) * 100) / 100,
          personMax: dayPersonMax
        };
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
        samples: latestWindow.samples,
        personFrames: latestWindow.personFrames,
        countsVersion: latestWindow.countsVersion,
        countData: latestWindow.countData,
        stalls: latestWindow.stalls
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

  function aggregateBehavioralRange(segments, rangeStart, rangeEnd, maxEndTs) {
    let observedS = 0;
    let standingCowS = 0;
    let lyingCowS = 0;
    for (const seg of segments) {
      if (seg.countsVersion !== 1 || !seg.countData) continue;
      if (finite(maxEndTs) && seg.endTs > maxEndTs) continue;
      const overlapMs = Math.min(seg.endTs, rangeEnd) - Math.max(seg.startTs, rangeStart);
      if (overlapMs <= 0) continue;
      const totalMs = seg.endTs - seg.startTs;
      const frac = totalMs > 0 ? overlapMs / totalMs : 0;
      if (frac <= 0) continue;
      const zone = primaryZoneOf(seg.zones);
      if (!zone) continue;
      const segObservedS = zone.durations.standing + zone.durations.lying + zone.durations.mixed;
      observedS += segObservedS * frac;
      standingCowS += seg.countData.cowSecondsStanding * frac;
      lyingCowS += seg.countData.cowSecondsLying * frac;
    }
    return { observedS, standingCowS, lyingCowS, totalCowS: standingCowS + lyingCowS };
  }

  function evaluateBehavioralConfirmation(daysByDate, nowMs, config = STRESS_CONFIG) {
    const base = {
      available: false,
      confirmed: false,
      currentShare: null,
      baselineShare: null,
      currentObservedMin: 0,
      baselineDays: 0
    };
    if (!finite(nowMs)) return base;
    const segments = collectKeptSegments(daysByDate);
    const windowMs = config.windowMinutes * 60000;
    const curEnd = nowMs;
    const curStart = curEnd - windowMs;
    const maxEndTs = nowMs + FUTURE_GRACE_MS;
    const current = aggregateBehavioralRange(segments, curStart, curEnd, maxEndTs);
    const currentObservedMin = current.observedS / 60;
    const currentShare = current.totalCowS > 0 ? current.standingCowS / current.totalCowS : null;
    let baselineDays = 0;
    let baseStandingCowS = 0;
    let baseLyingCowS = 0;
    for (let d = 1; d <= config.baselineLookbackDays; d++) {
      const bStart = curStart - d * DAY_MS;
      const bEnd = curEnd - d * DAY_MS;
      const dayStats = aggregateBehavioralRange(segments, bStart, bEnd, maxEndTs);
      if (dayStats.observedS > 0 && dayStats.totalCowS > 0) {
        baselineDays++;
        baseStandingCowS += dayStats.standingCowS;
        baseLyingCowS += dayStats.lyingCowS;
      }
    }
    const baseTotalCowS = baseStandingCowS + baseLyingCowS;
    const baselineShare = baselineDays >= config.minBaselineDays && baseTotalCowS > 0
      ? baseStandingCowS / baseTotalCowS
      : null;
    const hasCurrent = currentObservedMin >= config.minCurrentObservedMinutes && currentShare !== null;
    const hasBaseline = baselineShare !== null;
    const available = hasCurrent && hasBaseline;
    const confirmed = available && (currentShare - baselineShare) >= config.standingShareDelta - 1e-12;
    return {
      available,
      confirmed,
      currentShare,
      baselineShare,
      currentObservedMin,
      baselineDays
    };
  }

  function evaluateCowStress({
    thi = null,
    thiValid = true,
    online = true,
    thiThreshold = null,
    herdDays = null,
    now = Date.now(),
    config = STRESS_CONFIG
  } = {}) {
    const confirmation = evaluateBehavioralConfirmation(herdDays, now, config);
    const thresholdValid = finite(thiThreshold);
    const approachBound = thresholdValid ? thiThreshold - config.thiApproachOffset : null;
    const thiOk = online === true && thiValid === true && finite(thi) && thresholdValid;
    if (!thiOk) {
      return {
        level: null,
        label: '—',
        pill: !thresholdValid ? 'MENUNGGU DATA' : online !== true ? 'DATA TIDAK TERKINI' : 'DATA BELUM TERSEDIA',
        tone: 'neutral',
        thi: null,
        thiThreshold: thresholdValid ? thiThreshold : null,
        approachBound,
        confirmation
      };
    }
    if (thi < approachBound) {
      return {
        level: 'normal',
        label: 'Normal',
        pill: 'NORMAL',
        tone: 'normal',
        thi,
        thiThreshold,
        approachBound,
        confirmation
      };
    }
    if (thi < thiThreshold) {
      return {
        level: 'mild',
        label: 'Stress Ringan',
        pill: 'STRESS RINGAN',
        tone: 'waspada',
        thi,
        thiThreshold,
        approachBound,
        confirmation
      };
    }
    if (confirmation.confirmed) {
      return {
        level: 'severe',
        label: 'Stress Berat',
        pill: 'STRESS BERAT',
        tone: 'bahaya',
        thi,
        thiThreshold,
        approachBound,
        confirmation
      };
    }
    return {
      level: 'stress',
      label: 'Stress',
      pill: 'STRESS',
      tone: 'bahaya',
      thi,
      thiThreshold,
      approachBound,
      confirmation
    };
  }

  function postureSummary(herdView, { state = null } = {}) {
    const empty = (status, pill, lw = null) => ({
      available: false,
      state: status,
      pill,
      standing: null,
      lying: null,
      standingMean: null,
      lyingMean: null,
      startTs: lw ? lw.startTs : null,
      endTs: lw ? lw.endTs : null,
      ageMs: lw ? lw.ageMs : null,
      windowS: lw ? lw.windowS : null
    });
    if (state === 'checking') return empty('checking', 'MEMERIKSA UMPAN');
    if (state === 'error') return empty('error', 'UMPAN TIDAK TERBACA');
    const lw = herdView?.latestWindow || null;
    if (state === 'empty' || !lw) return empty('empty', 'BELUM ADA UMPAN');
    if (lw.samples === 0 || !lw.countData || lw.countsVersion !== 1) return empty('no_counts', 'BELUM ADA DATA HITUNGAN', lw);
    if (lw.ageMs > PERSON_STALE_AFTER_MS || lw.ageMs < -600000) return empty('stale', 'TIDAK TERBARU', lw);
    return {
      available: true,
      state: 'fresh',
      pill: 'TERKINI',
      standing: Math.round(lw.countData.cowStandingMean),
      lying: Math.round(lw.countData.cowLyingMean),
      standingMean: lw.countData.cowStandingMean,
      lyingMean: lw.countData.cowLyingMean,
      startTs: lw.startTs,
      endTs: lw.endTs,
      ageMs: lw.ageMs,
      windowS: lw.windowS
    };
  }

  function stallSummary(herdView, { dayKey = null, nowMs = Date.now() } = {}) {
    const day = dayKey && herdView?.days
      ? herdView.days.find(d => d.day === dayKey)
      : (herdView?.days?.length ? herdView.days[herdView.days.length - 1] : null);
    if (!day || !day.stalls || !Object.keys(day.stalls).length) {
      return { available: false, day: day?.day || null, cows: [], medianLyingShare: null, flaggedCount: 0 };
    }
    const lw = herdView?.latestWindow || null;
    const isStale = Boolean(!lw || lw.ageMs > PERSON_STALE_AFTER_MS || lw.ageMs < -600000);
    const cows = Object.keys(day.stalls).sort().map(id => {
      const st = day.stalls[id];
      const liveStall = !isStale && lw?.stalls ? lw.stalls[id] : null;
      const currentPosture = isStale ? 'stale' : (liveStall ? liveStall.latestPosture : 'unobserved');
      const lyingShare = st.observedS > 0 ? st.lyingS / st.observedS : null;
      return {
        id,
        label: st.label,
        name: st.name,
        displayName: st.name || st.label,
        currentPosture,
        standingS: r1(st.standingS),
        lyingS: r1(st.lyingS),
        observedS: r1(st.observedS),
        standingHours: Math.round((st.standingS / 3600) * 100) / 100,
        lyingHours: Math.round((st.lyingS / 3600) * 100) / 100,
        observedPct: st.windowS > 0 ? Math.min(100, Math.round((1000 * st.observedS) / st.windowS) / 10) : 0,
        lyingShare,
        lastSeenTs: st.lastSeenTs,
        ageMs: st.lastSeenTs > 0 ? nowMs - st.lastSeenTs : null,
        flagged: false
      };
    });
    const eligible = cows
      .filter(c => c.observedS >= STRESS_CONFIG.stallMinObservedS && c.lyingShare !== null)
      .map(c => c.lyingShare)
      .sort((a, b) => a - b);
    let medianLyingShare = null;
    if (eligible.length >= STRESS_CONFIG.stallMinHerdPeers) {
      const mid = Math.floor(eligible.length / 2);
      medianLyingShare = eligible.length % 2 ? eligible[mid] : (eligible[mid - 1] + eligible[mid]) / 2;
      for (const c of cows) {
        if (c.observedS >= STRESS_CONFIG.stallMinObservedS && c.lyingShare !== null) {
          c.flagged = c.lyingShare <= medianLyingShare - STRESS_CONFIG.stallLyingBelowMedianShare;
        }
      }
    }
    return {
      available: true,
      day: day.day,
      isStale,
      ageMs: lw ? lw.ageMs : null,
      cows,
      medianLyingShare,
      flaggedCount: cows.filter(c => c.flagged).length
    };
  }

  const DEFAULT_ROSTER = [
    { id: 'S01', label: 'Sapi 1', centroidX: 585, spatialOrder: 5 },
    { id: 'S02', label: 'Sapi 2', centroidX: 385, spatialOrder: 7 },
    { id: 'S03', label: 'Sapi 3', centroidX: 257.5, spatialOrder: 8 },
    { id: 'S04', label: 'Sapi 4', centroidX: 220, spatialOrder: 9 },
    { id: 'S05', label: 'Sapi 5', centroidX: 562.5, spatialOrder: 6 },
    { id: 'S06', label: 'Sapi 6', centroidX: 765, spatialOrder: 4 },
    { id: 'S07', label: 'Sapi 7', centroidX: 957.5, spatialOrder: 3 },
    { id: 'S08', label: 'Sapi 8', centroidX: 1332.5, spatialOrder: 2 },
    { id: 'S09', label: 'Sapi 9', centroidX: 1670, spatialOrder: 1 },
    { id: 'S10', label: 'Sapi 10', centroidX: 1860, spatialOrder: 0 }
  ].map((item, _idx, arr) => {
    const pos = arr.length > 1 ? item.spatialOrder / (arr.length - 1) : 0;
    return {
      id: item.id,
      label: item.label,
      dsIdeal: pos * 5,
      dhtIdeal: pos * 3
    };
  });

  function defaultThi(tempC, rhPct) {
    return (1.8 * tempC + 32) - (0.55 - 0.0055 * rhPct) * (1.8 * tempC - 26);
  }

  function nearestSensor(values, idealIndex, prefix) {
    if (!Array.isArray(values)) return { value: null, index: null, label: null, exact: false };
    let bestIdx = null;
    let bestDist = Infinity;
    for (let k = 0; k < values.length; k++) {
      if (!finite(values[k])) continue;
      const dist = Math.abs(k - idealIndex);
      if (dist < bestDist - 1e-9) {
        bestDist = dist;
        bestIdx = k;
      }
    }
    if (bestIdx === null) return { value: null, index: null, label: null, exact: false };
    return {
      value: Math.round(values[bestIdx] * 10) / 10,
      index: bestIdx,
      label: `${prefix}${bestIdx + 1}`,
      exact: Math.round(idealIndex) === bestIdx
    };
  }

  function climatePointsFromThi(thi) {
    if (thi <= 68) return 0;
    if (thi < 72) return ((thi - 68) / 4) * 17.5;
    if (thi < 79) return 17.5 + ((thi - 72) / 7) * 21;
    if (thi < 89) return 38.5 + ((thi - 79) / 10) * 21;
    return Math.min(70, 59.5 + ((thi - 89) / 7) * 10.5);
  }

  function climatePointsFromTemp(tempC) {
    return Math.max(0, Math.min(70, ((tempC - 24) / 12) * 70));
  }

  function stressCategory(score) {
    if (score <= 29) return { category: 'Normal', tone: 'normal' };
    if (score <= 54) return { category: 'Indikasi Ringan', tone: 'ringan' };
    if (score <= 79) return { category: 'Indikasi Sedang', tone: 'waspada' };
    return { category: 'Indikasi Berat', tone: 'bahaya' };
  }

  function resolveDaySensorChannels(sensorLogs, targetDay) {
    if (!Array.isArray(sensorLogs) || !targetDay) return null;
    const sSum = [0, 0, 0, 0, 0, 0];
    const sCnt = [0, 0, 0, 0, 0, 0];
    const hSum = [0, 0, 0, 0];
    const hCnt = [0, 0, 0, 0];
    let matched = 0;
    for (const row of sensorLogs) {
      if (!row || !finite(row.t) || dayOf(row.t, 7) !== targetDay) continue;
      matched++;
      if (Array.isArray(row.s)) {
        for (let i = 0; i < 6; i++) {
          if (finite(row.s[i])) { sSum[i] += row.s[i]; sCnt[i]++; }
        }
      }
      if (Array.isArray(row.h)) {
        for (let i = 0; i < 4; i++) {
          if (finite(row.h[i])) { hSum[i] += row.h[i]; hCnt[i]++; }
        }
      }
    }
    if (!matched) return null;
    const s = sSum.map((sum, i) => sCnt[i] > 0 ? Math.round((sum / sCnt[i]) * 10) / 10 : null);
    const h = hSum.map((sum, i) => hCnt[i] > 0 ? Math.round((sum / hCnt[i]) * 10) / 10 : null);
    if (!s.some(finite)) return null;
    return { s, h, sampleCount: matched };
  }

  function computeCowStalls({
    roster = DEFAULT_ROSTER,
    herdView = null,
    dayKey = null,
    liveStatus = null,
    telemetry = null,
    sensorLogs = null,
    nowMs = Date.now(),
    thiFn = defaultThi
  } = {}) {
    const todayWib = dayOf(nowMs, 7);
    const targetDay = dayKey || herdView?.latest?.day || todayWib;
    const isStaleLatest = Boolean(herdView?.stale === true && herdView?.latest?.day === targetDay);
    const isHistoryDay = targetDay !== todayWib && !isStaleLatest;
    const list = Array.isArray(roster) && roster.length ? roster : DEFAULT_ROSTER;
    const m = list.length;

    let s = [];
    let h = [];
    let sensorStatus = 'waiting';
    if (!isHistoryDay) {
      if (telemetry && telemetry.online) {
        s = Array.isArray(telemetry.s) ? telemetry.s : [];
        h = Array.isArray(telemetry.h) ? telemetry.h : [];
        sensorStatus = s.some(finite) ? 'ok' : 'waiting';
      } else {
        sensorStatus = 'waiting';
      }
    } else {
      const hist = resolveDaySensorChannels(sensorLogs, targetDay);
      if (hist) {
        s = hist.s;
        h = hist.h;
        sensorStatus = 'ok';
      } else {
        sensorStatus = 'no_sensor_data';
      }
    }

    const day = herdView?.days?.find(d => d.day === targetDay) || null;
    const lw = herdView?.latestWindow || null;
    const liveStalls = liveStatus && liveStatus.stalls && typeof liveStatus.stalls === 'object' ? liveStatus.stalls : null;
    const liveActive = !isHistoryDay && Boolean(liveStatus && liveStatus.cameraConnected && liveStalls && Object.keys(liveStalls).length > 0);
    const hasFeed = liveActive || Boolean(herdView && herdView.present && day);
    const hasDayStalls = Boolean(day && day.stalls && Object.keys(day.stalls).length > 0);
    const hasWindowStalls = Boolean(lw && lw.stalls && Object.keys(lw.stalls).length > 0);
    const hasStallData = liveActive || (isHistoryDay ? hasDayStalls : (hasDayStalls || hasWindowStalls));
    const isStale = !liveActive && !isHistoryDay && hasStallData && Boolean(hasFeed && (!lw || lw.ageMs > PERSON_STALE_AFTER_MS || lw.ageMs < -600000));
    const postureSource = liveActive ? 'live' : (!hasFeed ? 'no_feed' : (!hasStallData ? 'no_stall_data' : (isStale ? 'stale' : (isHistoryDay ? 'history' : 'herd'))));
    const personPresent = liveActive
      ? ((liveStatus.counts?.person || 0) > 0)
      : (isHistoryDay
        ? ((day?.personFrames || 0) > 0)
        : (!isStale && Boolean((lw?.countData?.personMax || 0) > 0 || (lw?.countData?.personMean || 0) > 0 || (lw?.personFrames || 0) > 0)));

    const dayStalls = day?.stalls || {};
    const eligibleShares = [];
    for (const entry of list) {
      const st = dayStalls[entry.id];
      if (st && st.observedS >= STRESS_CONFIG.stallMinObservedS) {
        eligibleShares.push(st.lyingS / st.observedS);
      }
    }
    eligibleShares.sort((a, b) => a - b);
    let medianLyingShare = null;
    if (eligibleShares.length >= STRESS_CONFIG.stallMinHerdPeers) {
      const mid = Math.floor(eligibleShares.length / 2);
      medianLyingShare = eligibleShares.length % 2 ? eligibleShares[mid] : (eligibleShares[mid - 1] + eligibleShares[mid]) / 2;
    }

    const cows = list.map((entry, idx) => {
      const id = entry.id;
      const stallLabel = entry.label || `Sapi ${Number(id.slice(1))}`;
      const displayName = (typeof entry.name === 'string' && entry.name.trim()) ? entry.name.trim() : stallLabel;
      const dsIdeal = finite(entry.dsIdeal) ? entry.dsIdeal : (idx / Math.max(1, m - 1)) * 5;
      const dhtIdeal = finite(entry.dhtIdeal) ? entry.dhtIdeal : (idx / Math.max(1, m - 1)) * 3;
      const useSensors = sensorStatus === 'ok' && entry.sensorMapped !== false;
      const ds = useSensors ? nearestSensor(s, dsIdeal, 'DS') : { value: null, index: null, label: null, exact: false };
      const dht = useSensors ? nearestSensor(h, dhtIdeal, 'DHT') : { value: null, index: null, label: null, exact: false };
      const thi = ds.value !== null && dht.value !== null ? r1(thiFn(ds.value, dht.value)) : null;
      const climateMode = ds.value !== null && dht.value !== null ? 'thi' : (ds.value !== null ? 'temp_only' : 'none');

      let posture = 'unobserved';
      if (!hasFeed) posture = 'no_feed';
      else if (!hasStallData) posture = 'no_stall_data';
      else if (isStale) posture = 'stale';
      else if (liveActive) {
        const rawP = liveStalls[id];
        posture = rawP === 'standing' || rawP === 'cow_standing' ? 'standing' : (rawP === 'lying' || rawP === 'cow_lying' ? 'lying' : 'unobserved');
      } else if (isHistoryDay) {
        const st = dayStalls[id];
        posture = st && (st.latestPosture === 'standing' || st.latestPosture === 'lying') ? st.latestPosture : 'unobserved';
      } else {
        const lwSt = lw?.stalls?.[id];
        const rawP = lwSt && (lwSt.latestPosture === 'standing' || lwSt.latestPosture === 'lying') ? lwSt.latestPosture : 'unobserved';
        const stallLastSeen = lwSt && finite(lwSt.lastSeenTs) && lwSt.lastSeenTs > 0 ? lwSt.lastSeenTs : 0;
        const stallAgeMs = stallLastSeen > 0 ? nowMs - stallLastSeen : null;
        const stallStale = rawP !== 'unobserved' && stallAgeMs !== null && (stallAgeMs > PERSON_STALE_AFTER_MS || stallAgeMs < -600000);
        posture = stallStale ? 'stale' : rawP;
      }

      const st = dayStalls[id] || null;
      const observedS = st ? r1(st.observedS) : 0;
      const standingS = st ? r1(st.standingS) : 0;
      const lyingS = st ? r1(st.lyingS) : 0;
      const lyingShare = st && st.observedS > 0 ? st.lyingS / st.observedS : null;
      const flagged = Boolean(
        medianLyingShare !== null &&
        st &&
        st.observedS >= STRESS_CONFIG.stallMinObservedS &&
        lyingShare !== null &&
        lyingShare <= medianLyingShare - STRESS_CONFIG.stallLyingBelowMedianShare
      );

      let climatePts = null;
      let posturePts = null;
      let score = null;
      let category = 'Belum Ada Umpan';
      let tone = 'neutral';
      if (posture === 'no_feed') {
        category = 'Belum Ada Umpan';
      } else if (posture === 'no_stall_data') {
        category = 'Menunggu data petak';
      } else if (posture === 'stale') {
        category = 'Data Lama';
      } else if (posture === 'unobserved') {
        category = 'Kurang Terlihat';
      } else if (entry.sensorMapped === false) {
        category = 'Sensor lokal belum ditautkan';
      } else if (sensorStatus === 'waiting') {
        category = 'Menunggu sensor';
      } else if (sensorStatus === 'no_sensor_data') {
        category = 'Tanpa data sensor';
      } else if (climateMode === 'none') {
        category = isHistoryDay ? 'Tanpa data sensor' : 'Menunggu sensor';
      } else {
        climatePts = Math.round((climateMode === 'thi' ? climatePointsFromThi(thi) : climatePointsFromTemp(ds.value)) * 10) / 10;
        posturePts = posture === 'standing' ? 30 : 6;
        score = Math.max(0, Math.min(100, Math.round(climatePts + posturePts)));
        const cat = stressCategory(score);
        category = cat.category;
        tone = cat.tone;
      }

      return {
        id,
        stallLabel,
        displayName,
        posture,
        sensorMapped: entry.sensorMapped !== false,
        score,
        category,
        tone,
        climatePts,
        posturePts,
        tempC: ds.value,
        dsLabel: ds.label,
        dsExact: ds.exact,
        rhPct: dht.value,
        dhtLabel: dht.label,
        dhtExact: dht.exact,
        thi,
        climateMode,
        observedS,
        standingS,
        lyingS,
        standingHours: Math.round((standingS / 3600) * 100) / 100,
        lyingHours: Math.round((lyingS / 3600) * 100) / 100,
        observedPct: st && st.windowS > 0 ? Math.min(100, Math.round((1000 * st.observedS) / st.windowS) / 10) : 0,
        lastSeenTs: st ? st.lastSeenTs : 0,
        flagged
      };
    });

    return {
      day: targetDay,
      isHistoryDay,
      hasStallData,
      postureSource,
      sensorStatus,
      isStale,
      personPresent,
      medianLyingShare,
      flaggedCount: cows.filter(c => c.flagged).length,
      cows
    };
  }

  return {
    view,
    postureSummary,
    stallSummary,
    computeCowStalls,
    listDays,
    summarizeBlocks,
    toCsv,
    csvCell,
    formatCsvDurationMin,
    parseCountData,
    evaluateBehavioralConfirmation,
    evaluateCowStress,
    STRESS_CONFIG,
    SCHEMA_VERSION,
    STALE_AFTER_MS,
    PERSON_STALE_AFTER_MS,
    MAX_EXPORT_DAYS,
    BLOCK_LABELS,
    CSV_HEADERS
  };
});
