(function (root, factory) {
  const api = factory(typeof module !== 'undefined' && module.exports ? require('./core.js') : root.SCS);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SCSTelemetry = api;
})(typeof self !== 'undefined' ? self : globalThis, (SCS) => {
  const finite = (v) => typeof v === 'number' && Number.isFinite(v);
  const temperature = (v) => finite(v) && v >= -55 && v <= 125;
  const humidity = (v) => finite(v) && v >= 0 && v <= 100;
  const average = (values) => {
    const good = values.filter(finite);
    return good.length ? good.reduce((a, b) => a + b, 0) / good.length : null;
  };
  const ageAt = (ages, index) => finite(ages?.[index]) && ages[index] >= 0 ? ages[index] : null;
  const ONLINE_WINDOW_MS = 45000;
  const PHASES = ['idle', 'spraying', 'cooldown'];
  const SOURCES = ['threshold', 'schedule', 'manual'];
  function cycleOf(raw, online, policyVersion) {
    const phase = online && PHASES.includes(raw.cyclePhase) ? raw.cyclePhase : null;
    return { capable: online && (policyVersion === 3 || policyVersion === 4), ntpValid: raw.ntpValid === true,
      day: typeof raw.cycleDay === 'string' && /^20[0-9]{2}-[0-9]{2}-[0-9]{2}$/.test(raw.cycleDay) ? raw.cycleDay : null,
      today: Number.isInteger(raw.cyclesToday) && raw.cyclesToday >= 0 && raw.cyclesToday <= 100 ? raw.cyclesToday : null,
      phase,
      remainSec: phase && Number.isInteger(raw.cycleRemainSec) && raw.cycleRemainSec >= 0 ? raw.cycleRemainSec : null,
      source: phase && SOURCES.includes(raw.cycleSource) ? raw.cycleSource : null,
      sprayStartedTs: phase && finite(raw.sprayStartedTs) && raw.sprayStartedTs > 0 ? raw.sprayStartedTs : null,
      cooldownUntilTs: phase === 'cooldown' && finite(raw.cooldownUntilTs) && raw.cooldownUntilTs > 0 ? raw.cooldownUntilTs : null };
  }
  function view(raw, now = Date.now()) {
    raw = raw || {};
    const age = finite(raw.ts) ? now - raw.ts : Infinity;
    const measured = finite(raw.measuredTs) && raw.measuredTs > 1700000000000 ? raw.measuredTs : raw.ts;
    const elapsed = finite(measured) ? Math.max(0, now - measured) : Infinity;
    const online = age >= -10000 && age < ONLINE_WINDOW_MS && elapsed < ONLINE_WINDOW_MS && measured <= now + 10000;
    const dsMask = Number.isInteger(raw.validMask) ? raw.validMask : null;
    const rhMask = Number.isInteger(raw.humidityValidMask) ? raw.humidityValidMask : 0;
    const legacyCount = Number.isInteger(raw.n) ? Math.max(0, Math.min(6, raw.n)) : 6;
    const s = [], h = [], d = [], dsStates = [], rhStates = [];
    for (let i = 0; i < 6; i++) {
      const value = raw['t' + (i + 1)];
      const eligible = temperature(value) && (dsMask === null ? i < legacyCount : !!(dsMask & (1 << i)));
      const sampleAge = ageAt(raw.temperatureAgeMs, i);
      const fresh = online && eligible && (sampleAge === null || sampleAge < (i < 3 ? 3000 : 10000));
      s.push(fresh ? value : null);
      dsStates.push(fresh ? 'online' : ((!online && finite(raw.ts)) || eligible ? 'stale' : 'missing'));
    }
    for (let i = 0; i < 4; i++) {
      const value = raw['h' + (i + 1)];
      const eligible = humidity(value) && !!(rhMask & (1 << i));
      const sampleAge = ageAt(raw.humidityAgeMs, i);
      const fresh = online && eligible && (sampleAge === null || sampleAge < (i < 2 ? 7000 : 10000));
      h.push(fresh ? value : null);
      const companion = raw['d' + (i + 1)];
      d.push(fresh && finite(companion) && companion >= -40 && companion <= 80 ? companion : null);
      rhStates.push(fresh ? 'online' : ((!online && finite(raw.ts)) || eligible ? 'stale' : 'missing'));
    }
    const validCount = s.filter(finite).length;
    const humidityValidCount = h.filter(finite).length;
    const backendCount = Number.isInteger(raw.validCount) ? raw.validCount : validCount;
    const avg = validCount && backendCount === validCount && temperature(raw.avg) ? raw.avg : average(s);
    const leftAge = finite(raw.leftAgeMs) ? raw.leftAgeMs : null;
    const deviceHumidity = online && raw.humiditySource === 'openweather' && humidity(raw.humidityAvg) ? raw.humidityAvg : null;
    const humidityAvg=average(h) ?? deviceHumidity, thiComplete=validCount===6 && humidityValidCount===4, thi=SCS.thiOf(avg,humidityAvg);
    const policyVersion=raw.controlPolicyVersion || 0;
    return { s, h, d, avg, humidityAvg, thi, thiValid: finite(thi), thiComplete, validCount, humidityValidCount,
      controlPolicyVersion:policyVersion, controlBasis:raw.controlBasis === 'thi' ? 'thi' : 'temperature',
      cycle: cycleOf(raw, online, policyVersion),
      complete: validCount === 6, humidityComplete: humidityValidCount === 4,
      dsStates, rhStates, online, age, ts: raw.ts || null,
      leftOnline: online && raw.leftOnline === true && (leftAge === null || leftAge < 10000),
      legacy: dsMask === null, ssr: online && (raw.ssr === 0 || raw.ssr === 1) ? raw.ssr : null };
  }
  function logRow(raw) {
    const v = view(raw, raw.ts);
    return { t: raw.ts, s: v.s, h: v.h, d: v.d, avg: v.avg, humidityAvg: v.humidityAvg,thi:v.thi,
      controlBasis:v.controlBasis,
      spray: raw.ssr === 1 ? 1 : 0, validMask: raw.validMask, humidityValidMask: raw.humidityValidMask };
  }
  const MAX_EXPORT_DAYS = 31;
  const WIB_OFFSET_MS = 7 * 3600 * 1000;
  const DAY_MS = 86400 * 1000;
  const HOUR_LABELS = Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, '0')}:00-${String(h + 1).padStart(2, '0')}:00`);
  const HOURLY_CSV_HEADERS = [
    'Tanggal',
    'Jam (WIB)',
    'Jumlah sampel',
    'Suhu rata-rata (°C)',
    'Kelembapan rata-rata (%RH)',
    'THI rata-rata',
    'Sprinkler ON (%)'
  ];
  const isDay = (v) => typeof v === 'string' && /^20[0-9]{2}-[0-9]{2}-[0-9]{2}$/.test(v);
  function dayRangeBoundsWib(fromDay, toDay) {
    if (!isDay(fromDay) || !isDay(toDay) || fromDay > toDay) return null;
    const startMs = Date.parse(`${fromDay}T00:00:00+07:00`);
    const toStartMs = Date.parse(`${toDay}T00:00:00+07:00`);
    if (!Number.isFinite(startMs) || !Number.isFinite(toStartMs) || toStartMs < startMs) return null;
    const days = [];
    for (let t = startMs; t <= toStartMs; t += DAY_MS) {
      days.push(new Date(t + WIB_OFFSET_MS).toISOString().slice(0, 10));
      if (days.length > MAX_EXPORT_DAYS) return null;
    }
    return { days, startMs, endMs: toStartMs + DAY_MS - 1 };
  }
  function summarizeHourly(logRows, fromDay, toDay) {
    const bounds = dayRangeBoundsWib(fromDay, toDay);
    if (!bounds) return null;
    const { days, startMs, endMs } = bounds;
    const buckets = new Map();
    for (const day of days) {
      for (let h = 0; h < 24; h++) {
        buckets.set(`${day}:${h}`, {
          day,
          hour: HOUR_LABELS[h],
          sampleCount: 0,
          tempSum: 0,
          tempCount: 0,
          rhSum: 0,
          rhCount: 0,
          thiSum: 0,
          thiCount: 0,
          sprayOnCount: 0
        });
      }
    }
    for (const row of Array.isArray(logRows) ? logRows : []) {
      if (!row || !finite(row.t) || row.t < startMs || row.t > endMs) continue;
      const wib = new Date(row.t + WIB_OFFSET_MS);
      const key = `${wib.toISOString().slice(0, 10)}:${wib.getUTCHours()}`;
      const b = buckets.get(key);
      if (!b) continue;
      b.sampleCount++;
      const temp = finite(row.avg) ? row.avg : average(Array.isArray(row.s) ? row.s : []);
      const rh = finite(row.humidityAvg) ? row.humidityAvg : average(Array.isArray(row.h) ? row.h : []);
      const thi = finite(row.thi) ? row.thi : SCS.thiOf(temp, rh);
      if (finite(temp)) { b.tempSum += temp; b.tempCount++; }
      if (finite(rh)) { b.rhSum += rh; b.rhCount++; }
      if (finite(thi)) { b.thiSum += thi; b.thiCount++; }
      if (row.spray === 1) b.sprayOnCount++;
    }
    return [...buckets.values()].map((b) => ({
      day: b.day,
      hour: b.hour,
      hasData: b.sampleCount > 0,
      sampleCount: b.sampleCount,
      avgTemp: b.tempCount ? b.tempSum / b.tempCount : null,
      avgHumidity: b.rhCount ? b.rhSum / b.rhCount : null,
      avgThi: b.thiCount ? b.thiSum / b.thiCount : null,
      sprayOnPct: b.sampleCount ? (b.sprayOnCount / b.sampleCount) * 100 : null
    }));
  }
  function csvCell(value) {
    const s = value === null || value === undefined ? '' : String(value);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }
  function toHourlyCsv(rows) {
    const fmt = (v, d) => (finite(v) ? v.toFixed(d) : '');
    const lines = [HOURLY_CSV_HEADERS.map(csvCell).join(',')];
    for (const r of Array.isArray(rows) ? rows : []) {
      lines.push([
        r.day,
        r.hour,
        r.sampleCount,
        fmt(r.avgTemp, 2),
        fmt(r.avgHumidity, 2),
        fmt(r.avgThi, 2),
        fmt(r.sprayOnPct, 1)
      ].map(csvCell).join(','));
    }
    return '\uFEFF' + lines.join('\r\n') + '\r\n';
  }
  return {
    view,
    logRow,
    ONLINE_WINDOW_MS,
    finite,
    average,
    MAX_EXPORT_DAYS,
    HOUR_LABELS,
    HOURLY_CSV_HEADERS,
    dayRangeBoundsWib,
    summarizeHourly,
    toHourlyCsv
  };
});
