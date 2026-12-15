const $ = (id) => document.getElementById(id);
const PAGE_TITLES = { dash:'Overview', log:'Riwayat sensor', event:'Aktivitas sprinkler', herd:'Aktivitas Sapi', admin:'Dashboard Admin', ota:'Upload Firmware OTA' };

let temps = Array(6).fill(null);
let humidities = Array(4).fill(null);
let telemetry = null, sensorView = SCSTelemetry.view(null), transportConnected = false;
let weather = null, weatherTriedAt = -Infinity;
const fmtValue = (value, digits = 1) => SCSTelemetry.finite(value) ? value.toFixed(digits) : '—';
let lastUpdate = null;
let sprinklerOn = false;
let herdDays = null, herdResolved = false, herdFailed = false, herdView = SCSHerd.view(null), selectedHerdDay = null, telemetryResolved = false, latestLiveCamStatus = null, selectedStallId = null;
let history = [];
let chartLogs = [], chartHours = 1, chartFloor = 0, chartPlot = null, chartPointerX = null;
let logs = [];
let events = [];
try { const saved = JSON.parse(localStorage.getItem('scs_events') || '[]'); if (Array.isArray(saved)) events = saved.slice(0,50); } catch {}
let fbConnected = false;
let controlLoaded = false;
let accessState=null;
let accessRevision=0;
window.smartcowAccess=null;
const hasAccess=permission=>SCSAccess.can(accessState,permission);
let appliedCfg = SCSControl.normalize(CFG), settingsDirty = false, savingSettings = false, autoSetupOpen = false, autoSetupReturnFocus = null;
const basisName = cfg => cfg.controlBasis === 'thi' ? 'THI' : 'Suhu';
const basisUnit = cfg => cfg.controlBasis === 'thi' ? ' THI' : ' °C';
const metricValue = (view,cfg) => cfg.controlBasis === 'thi' ? view.thi : view.avg;
const firmwareReady = () => sensorView.online && SCSControl.canApplyV3(telemetry, window.SCSFirebase?.now() || Date.now());
const scheduleReady = () => firmwareReady() && sensorView.controlPolicyVersion === SCSControl.SCHEDULE_CAPABILITY_VERSION;
const legacyScheduleFirmware = () => firmwareReady() && !scheduleReady();
const canResetSettings = () => hasAccess('settings') && fbConnected && controlLoaded && transportConnected && firmwareReady() && !savingSettings;
const settingsLocked = () => !hasAccess('settings') || (CFG.mode !== 'auto' && !autoSetupOpen) || !fbConnected || !controlLoaded || !transportConnected || !firmwareReady() || savingSettings;
const profileOf = basis => appliedCfg.profiles[basis];
const isManualMode = () => controlLoaded && appliedCfg.mode === 'manual';
const isAppliedBasis = basis => controlLoaded && appliedCfg.mode === 'auto' && appliedCfg.controlBasis === basis &&
  (appliedCfg.autoSrc === 'threshold' || !scheduleReady());
function markSettingsDirty(){ settingsDirty=true; saveCfg(); $('settingsStatus').textContent=autoSetupOpen ? 'Belum diterapkan. Pilih Terapkan dan aktifkan otomatis.' : 'Belum disimpan. Pilih Simpan pengaturan untuk menerapkan.'; }
const RESET = SCSControl.RESET_DEFAULTS;
const resetSummary = `Suhu ${RESET.temperature} °C, THI ${RESET.thi}, semprot ${RESET.maxDuration / 60} menit, cooldown ${RESET.cooldown / 60} menit, maksimal ${RESET.maxCyclesPerDay} kali per hari`;
function unusualLines(cfg){
  const minutes = seconds => +(seconds / 60).toFixed(1);
  const fields = {
    threshold: [`Threshold ${basisName(cfg)}`, value => +value.toFixed(1), basisUnit(cfg).trim()],
    maxDuration: ['Durasi semprot', minutes, 'menit'],
    cooldown: ['Cooldown', minutes, 'menit'],
    maxCyclesPerDay: ['Maksimal semprot per hari', value => value, 'kali']
  };
  return SCSControl.unusualSettings(cfg).map(({ key, value, range: [min, max] }) => {
    const [label, show, unit] = fields[key];
    return `• ${label} ${show(value)} ${unit} (wajar ${show(min)}–${show(max)} ${unit})`;
  });
}
function unusualMessage(lines, advice){
  return `${lines.join('\n')}\n\nDisarankan reset ke default: ${resetSummary}. ${advice}`;
}

let themeTarget = null;
function curTheme(){ return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'; }
function setTheme(theme){
  const root = document.documentElement, light = theme === 'light';
  root.dataset.theme = theme;
  try { localStorage.setItem('scs_theme', theme); } catch {}
  const b = $('themeBtn');
  if (b){ b.innerHTML = `<svg class="icon" aria-hidden="true"><use href="#i-${light ? 'moon' : 'sun'}"/></svg>`; b.title = light ? 'Gunakan tema gelap' : 'Gunakan tema terang'; b.setAttribute('aria-label', b.title); b.setAttribute('aria-pressed', String(!light)); }
  renderLegend();
  drawChart();
}
function applyTheme(t, origin){
  const theme = t === 'light' ? 'light' : 'dark', root = document.documentElement;
  themeTarget = theme;
  if (curTheme() === theme || !document.startViewTransition || reducedMotion()){ setTheme(theme); return; }
  const r = origin?.getBoundingClientRect();
  root.style.setProperty('--theme-x', r ? `${r.left + r.width / 2}px` : '50%');
  root.style.setProperty('--theme-y', r ? `${r.top + r.height / 2}px` : '0px');
  root.classList.add('theme-swap');
  document.startViewTransition(() => setTheme(themeTarget)).finished.finally(() => { if (themeTarget === theme) root.classList.remove('theme-swap'); });
}
function chartTheme(){
  return {
    grid: getComputedStyle($('chart').closest('.card')).borderColor,
    txt: getComputedStyle($('chartTitle').nextElementSibling).color,
    threshold: getComputedStyle(document.documentElement).getPropertyValue('--threshold-line').trim(),
    thi: getComputedStyle($('thiValue').parentElement).color,
    avg: getComputedStyle($('avgTemp').parentElement).color
  };
}

function tickClock(){
  const now = new Date();
  const fmt = new Intl.DateTimeFormat('id-ID',{timeZone:'Asia/Jakarta',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
  const fmtD = new Intl.DateTimeFormat('id-ID',{timeZone:'Asia/Jakarta',weekday:'long',day:'numeric',month:'long',year:'numeric'});
  $('clock').textContent = fmt.format(now).replace(/\./g,':');
  $('dateLine').textContent = fmtD.format(now);
}
setInterval(tickClock, 1000); tickClock();

function renderLegend(){
  const leg = $('legend');
  if (!leg) return;
  const metric = $('chartMetric').value;
  const T = chartTheme();
  const label = metric === 'humidity' ? 'Kelembapan rata-rata' : metric === 'thi' ? 'THI agregat' : 'Suhu rata-rata';
  const color = metric === 'thi' ? T.thi : T.avg;
  leg.innerHTML = `<span><i class="swatch" style="background:${color}"></i> ${label}</span>`;
}
function buildLogHead(){
  const tr = $('logHead'); if (!tr) return;
  tr.innerHTML = '<th>Waktu (WIB)</th><th>Suhu rata-rata °C</th><th>Kelembapan rata-rata %RH</th><th>THI</th><th>Status dasar terpilih</th><th>Sprinkler</th>';
}
function zoneOf(value, profile){
  if (!SCSTelemetry.finite(value)) return null;
  if (value >= profile.threshold) return 'hot';
  if (value >= profile.threshold - 1) return 'warn';
  return 'ok';
}
function placeZones(avg, complete){
  const box = $('zoneTemp'), profile = profileOf('temperature');
  const on = isAppliedBasis('temperature');
  const mark = box.querySelector('.ruler-mark');
  box.dataset.state = on ? 'on' : 'off';
  const zone = on && complete ? zoneOf(avg, profile) : null;
  box.dataset.zone = zone || '';
  const f = v => v.toFixed(1);
  const low = profile.threshold - 1;
  const lo = Math.floor(Math.min(24, low - 4)), hi = Math.ceil(Math.max(38, profile.threshold + 4));
  const at = v => Math.min(100, Math.max(0, (v - lo) / (hi - lo) * 100));
  const ok = box.querySelector('.zone-ok'), warn = box.querySelector('.zone-warn'), hot = box.querySelector('.zone-hot');
  if (on){
    ok.style.width = at(low) + '%';
    warn.style.left = at(low) + '%'; warn.style.width = (at(profile.threshold) - at(low)) + '%';
    hot.style.left = at(profile.threshold) + '%'; hot.style.width = (100 - at(profile.threshold)) + '%';
    for (const [id, text] of [['zoneOkText', `< ${f(low)} °C`], ['zoneWarnText', `${f(low)} ≤ T < ${f(profile.threshold)} °C`], ['zoneHotText', `≥ ${f(profile.threshold)} °C`]]) $(id).textContent = text;
  }
  $('zoneNote').textContent = on
    ? `Oranye menandai 1 °C sebelum threshold ${f(profile.threshold)} °C, hanya untuk tampilan. Warna bukan diagnosis sapi, batas mati, atau status sprinkler. Threshold hanya memulai siklus; durasi, cooldown, kuota, sensor, dan jadwal dijalankan perangkat.`
    : isManualMode()
      ? 'Mode manual: threshold tidak dipakai dan sprinkler hanya mengikuti tombol. Pembacaan sensor tetap tersedia.'
      : 'Indikator threshold suhu belum aktif. Pilih dasar Suhu lalu simpan untuk melihat indikator. Pembacaan sensor tetap tersedia.';
  for (const name of ['ok','warn','hot']) box.querySelector('.zone-legend .zone-' + name).classList.toggle('active', zone === name);
  mark.hidden = !(complete && SCSTelemetry.finite(avg));
  if (!mark.hidden) mark.style.left = at(avg) + '%';
  $('zoneLo').textContent = String(lo); $('zoneHi').textContent = String(hi);
}
function placeRuler(id, value, lo, hi, threshold, spanLow, spanHigh){
  const box = $(id), mark = box.querySelector('.ruler-mark'), thr = box.querySelector('.ruler-thr'), span = box.querySelector('.ruler-span');
  const at = v => Math.min(100, Math.max(0, (v - lo) / (hi - lo) * 100));
  mark.hidden = !SCSTelemetry.finite(value);
  if (!mark.hidden) mark.style.left = at(value) + '%';
  if (thr){ thr.hidden = !SCSTelemetry.finite(threshold); if (!thr.hidden) thr.style.left = at(threshold) + '%'; }
  if (span){
    span.hidden = !(SCSTelemetry.finite(spanLow) && SCSTelemetry.finite(spanHigh));
    if (!span.hidden){ span.style.left = at(spanLow) + '%'; span.style.width = Math.max(1.5, at(spanHigh) - at(spanLow)) + '%'; }
  }
}
function renderSensors(){
  const tempProfile=profileOf('temperature'), thiProfile=profileOf('thi');
  const temperatureActive=isAppliedBasis('temperature'), thiActive=isAppliedBasis('thi');
  document.querySelectorAll('[data-threshold-basis]').forEach(el=>{ el.hidden=!isAppliedBasis(el.dataset.thresholdBasis); });
  const shownClimate = SCSWeather.climate(sensorView, weather, Date.now());
  $('tempSource').textContent = shownClimate.tempFallback ? 'Fallback OpenWeather · semua DS mati' : 'DS18B20';
  $('rhSource').textContent = shownClimate.rhFallback ? 'Fallback OpenWeather · semua DHT mati' : 'DHT22';
  $('thiSource').textContent = shownClimate.tempFallback || shownClimate.rhFallback ? 'Memakai data fallback OpenWeather' : 'Agregat suhu & kelembapan';
  const shown = temps.filter(SCSTelemetry.finite);
  const avg = shownClimate.avg;
  $('avgTemp').textContent = fmtValue(avg);
  $('minTemp').textContent = shown.length ? Math.min(...shown).toFixed(1)+'°C' : '—';
  $('maxTemp').textContent = shown.length ? Math.max(...shown).toFixed(1)+'°C' : '—';
  $('thresholdLabel').textContent = controlLoaded ? tempProfile.threshold.toFixed(1)+'°C' : '—';
  const pill = $('avgStatus');
  if (!SCSTelemetry.finite(avg)){ pill.textContent='DATA BELUM TERSEDIA'; pill.className='status-pill neutral'; }
  else if (!temperatureActive){ pill.textContent='TERPANTAU'; pill.className='status-pill normal'; }
  else if (zoneOf(avg, tempProfile) === 'hot'){ pill.textContent='THRESHOLD SUHU TERCAPAI'; pill.className='status-pill bahaya'; }
  else if (zoneOf(avg, tempProfile) === 'warn'){ pill.textContent='MENDEKATI THRESHOLD'; pill.className='status-pill waspada'; }
  else { pill.textContent='DI BAWAH RENTANG PENDEKATAN'; pill.className='status-pill normal'; }
  const goodRH = humidities.filter(SCSTelemetry.finite);
  $('avgHumidity').textContent = fmtValue(shownClimate.humidityAvg);
  $('minHumidity').textContent = goodRH.length ? Math.min(...goodRH).toFixed(1)+'%' : '—';
  $('maxHumidity').textContent = goodRH.length ? Math.max(...goodRH).toFixed(1)+'%' : '—';
  const hs=$('humidityStatus');
  hs.hidden = false;
  hs.textContent = SCSTelemetry.finite(shownClimate.humidityAvg) ? 'TERPANTAU' : 'DATA BELUM TERSEDIA';
  hs.className = 'status-pill ' + (SCSTelemetry.finite(shownClimate.humidityAvg) ? 'normal' : 'neutral');
  $('thiValue').textContent=fmtValue(shownClimate.thi);
  $('thiInputTemp').textContent = SCSTelemetry.finite(avg) ? avg.toFixed(1)+'°C' : '—';
  $('thiInputRh').textContent = SCSTelemetry.finite(shownClimate.humidityAvg) ? shownClimate.humidityAvg.toFixed(1)+'%' : '—';
  for (const id of ['avgTemp','avgHumidity','thiValue']) $(id).parentElement?.classList.toggle('no-data', $(id).textContent==='—');
  $('thiThresholdLabel').textContent=controlLoaded ? thiProfile.threshold.toFixed(1) : '—';
  $('thiSummary').textContent='THI agregat, bukan per titik';
  const thiPill=$('thiStatus');
  if (!SCSTelemetry.finite(shownClimate.thi)){ thiPill.textContent='DATA BELUM TERSEDIA'; thiPill.className='status-pill neutral'; }
  else if (!thiActive){ thiPill.textContent='TERPANTAU'; thiPill.className='status-pill normal'; }
  else { thiPill.textContent=shownClimate.thi>=thiProfile.threshold ? 'THRESHOLD THI TERCAPAI' : 'DI BAWAH THRESHOLD THI'; thiPill.className='status-pill '+(shownClimate.thi>=thiProfile.threshold ? 'waspada' : 'normal'); }
  for (const [id, name, online] of [['rightNode','Perangkat utama',sensorView.online],['leftNode','Sensor tambahan',sensorView.leftOnline]]){
    $(id).textContent = `${name} · ${online ? 'online' : 'belum terhubung'}`; $(id).classList.toggle('online', online);
  }
  placeZones(avg, SCSTelemetry.finite(avg));
  placeRuler('rulerRh', shownClimate.humidityAvg, 20, 100, null, goodRH.length ? Math.min(...goodRH) : null, goodRH.length ? Math.max(...goodRH) : null);
  placeRuler('rulerThi', shownClimate.thi, 60, 95, thiActive ? thiProfile.threshold : null, null, null);
  return avg;
}
async function fetchWeather(){
  weatherTriedAt = Date.now();
  try {
    const res = await fetch(SCSWeather.url(WEATHER_FALLBACK));
    const parsed = res.ok ? SCSWeather.parse(await res.json(), Date.now()) : null;
    if (parsed){ weather = parsed; renderSensors(); }
  } catch {}
}

function refreshTelemetry(){
  sensorView = SCSTelemetry.view(telemetry, window.SCSFirebase?.now() || Date.now());
  sprinklerOn = sensorView.ssr === 1;
  temps = sensorView.s; humidities = sensorView.h;
  if (SCSWeather.needed(sensorView) && Date.now() - weatherTriedAt >= SCSWeather.REFRESH_MS) fetchWeather();
  renderSensors(); renderSprinkler();
  setConn(!authResolved ? 'sim' : !fbConnected ? 'login' : hasAccess('monitor') && !telemetryResolved ? 'sim' : !transportConnected ? 'err' : sensorView.online ? 'live' : 'offline');
  $('btnSprayOn').disabled = $('btnSprayOff').disabled = !hasAccess('operate') || CFG.mode !== 'manual' || !controlLoaded || !fbConnected || !sensorView.online || !transportConnected;
  $('btnManual').disabled = !hasAccess('operate') || !fbConnected || !controlLoaded || !transportConnected || !sensorView.online || savingSettings;
  $('btnAuto').disabled = $('btnManual').disabled || !firmwareReady();
  autoControl();
  const locked = settingsLocked(), scheduled = curAutoSrc() === 'schedule';
  $('btnSaveCfg').disabled = locked || scheduled && !scheduleReady();
  $('btnLogNow').disabled = !hasAccess('monitor') || !sensorView.online || !fbConnected;
  document.querySelectorAll('.control-card input, .control-card button:not(#btnSaveCfg, #btnResetCfg, #btnAutoSetupCancel)').forEach(el => {
    el.disabled = locked || (el.id === 'btnAddSched' && schedSlots().length >= 6) ||
      (scheduled && (el.id === 'inThreshold' || el.id === 'rangeThreshold'));
  });
  $('btnResetCfg').disabled = !canResetSettings();
  updateModeInfo();
  if (scheduled) updateSchedHint();
  renderConditions();
  if (selectedPage === 'herd') renderCowStalls(herdState(), selectedHerdDay);
}

const NUM_ID = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 });
const formatDuration = seconds => {
  const s = Math.round(seconds);
  if (s >= 3600) return `${Math.floor(s / 3600)} j ${Math.floor(s % 3600 / 60)} m`;
  if (s >= 60) return `${Math.floor(s / 60)} m ${s % 60} d`;
  return `${s} d`;
};
const formatAge = ms => ms < 0 ? 'waktu umpan lebih maju dari server' : ms < 90000 ? 'baru saja' : ms < 5400000 ? `${Math.round(ms / 60000)} menit lalu` : ms < 172800000 ? `${Math.round(ms / 3600000)} jam lalu` : `${Math.round(ms / 86400000)} hari lalu`;
const formatStamp = ts => new Date(ts).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).replace(/\./g, ':') + ' WIB';
const ZONE_LABELS = { standingS: 'Berdiri', lyingS: 'Berbaring', mixedS: 'Campuran', partialS: 'Sebagian teramati', unobservedS: 'Kurang terlihat', gapS: 'Celah antar sampel' };
function setPill(id, text, kind){ $(id).textContent = text; $(id).className = 'status-pill ' + kind; }
function herdState(){
  if (!fbConnected || !hasAccess('monitor') || !herdResolved) return 'checking';
  if (herdFailed) return 'error';
  if (!herdView.present) return 'empty';
  return herdView.stale ? 'stale' : 'fresh';
}
function latestHerdDay(){ return herdView.days.find(d => d.day === herdView.latest?.day) || null; }
function renderConditions(){
  const synthetic = !!window.SCS_SYNTHETIC;
  $('condSynthetic').hidden = !synthetic;
  const view = sensorView, ready = fbConnected && hasAccess('monitor');
  const now = window.SCSFirebase?.now() || Date.now();
  const hv = herdFailed ? SCSHerd.view(null) : SCSHerd.view(herdDays, now);
  const state = herdState(), day = latestHerdDay();
  const thiThreshold = ready && controlLoaded ? appliedCfg.profiles.thi.threshold : null;
  const stress = SCSHerd.evaluateCowStress({
    thi: view.thi,
    thiValid: view.thiValid,
    online: ready && view.online,
    thiThreshold,
    herdDays: herdFailed ? null : herdDays,
    now
  });
  setPill('condLevelPill', stress.pill, stress.tone);
  const levelEl = $('condLevelValue');
  levelEl.textContent = stress.label;
  levelEl.classList.toggle('no-data', stress.level === null);
  const fmtThi = v => NUM_ID.format(Math.round(v * 10) / 10);
  $('condLevelBounds').textContent = stress.level !== null
    ? `THI ${fmtThi(stress.thi)} · mendekati threshold ${fmtThi(stress.approachBound)} · threshold ${fmtThi(stress.thiThreshold)}`
    : !ready
      ? 'Menunggu akun dan data kandang.'
      : !controlLoaded
        ? 'Menunggu threshold THI tersimpan dari perangkat.'
        : !view.online
          ? 'Pembacaan sensor tidak terkini. Nilai lama tidak dinilai.'
          : 'THI belum tersedia (memerlukan minimal 1 DS dan 1 DHT terkini).';
  const c = stress.confirmation, sc = SCSHerd.STRESS_CONFIG;
  const pct = v => `${NUM_ID.format(v * 100)}%`;
  $('condLevelBehavior').textContent = state === 'checking'
    ? 'Memeriksa umpan pengamatan…'
    : state === 'error'
      ? 'Konfirmasi perilaku belum tersedia (umpan kamera tidak terbaca).'
      : !c.available
        ? `Konfirmasi perilaku belum tersedia (${Math.round(c.currentObservedMin)}/${sc.minCurrentObservedMinutes} menit terkini · ${c.baselineDays}/${sc.minBaselineDays} hari baseline).`
        : c.confirmed
          ? `Berdiri meningkat (${pct(c.currentShare)} vs baseline ${pct(c.baselineShare)}, ${c.baselineDays} hari).`
          : `Postur masih dalam baseline (${pct(c.currentShare)} berdiri vs baseline ${pct(c.baselineShare)}, ${c.baselineDays} hari).`;
  const lw = hv.latestWindow;
  if (state === 'checking') {
    setPill('condLevelPersonPill', 'MEMERIKSA UMPAN', 'neutral');
    $('condLevelPerson').textContent = 'Memeriksa umpan pengamatan…';
  } else if (state === 'error') {
    setPill('condLevelPersonPill', 'UMPAN TIDAK TERBACA', 'neutral');
    $('condLevelPerson').textContent = 'Info orang tidak tersedia; tidak mengubah level.';
  } else if (!lw || lw.samples === 0 || !lw.countData || lw.ageMs > SCSHerd.PERSON_STALE_AFTER_MS || lw.ageMs < -600000) {
    setPill('condLevelPersonPill', lw && (lw.samples === 0 || !lw.countData) ? 'BELUM ADA HITUNGAN' : lw ? 'TIDAK TERBARU' : 'BELUM ADA UMPAN', 'neutral');
    $('condLevelPerson').textContent = 'Info orang belum tersedia atau >3 menit; tidak mengubah level.';
  } else if (lw.countData.personMax > 0) {
    setPill('condLevelPersonPill', 'ADA ORANG DI KANDANG', 'neutral');
    $('condLevelPerson').textContent = `${Math.round(lw.countData.personMax)} maks · ${formatAge(lw.ageMs)} · info konteks saja, tidak mengubah level.`;
  } else {
    setPill('condLevelPersonPill', 'TIDAK ADA DETEKSI', 'neutral');
    $('condLevelPerson').textContent = `${formatAge(lw.ageMs)} · tidak mengubah level.`;
  }
  const basis = appliedCfg.controlBasis, profile = profileOf(basis);
  const value = basis === 'thi' ? view.thi : view.avg, available = SCSTelemetry.finite(value);
  const parts = [];
  if (SCSTelemetry.finite(view.avg)) parts.push(`Suhu rata-rata ${view.avg.toFixed(1)} °C`);
  if (SCSTelemetry.finite(view.thi)) parts.push(`THI agregat ${view.thi.toFixed(1)}`);
  if (!ready || !view.online || !parts.length){
    setPill('condHeatPill', ready && telemetryResolved ? 'DATA TIDAK TERKINI' : 'MENUNGGU DATA', 'neutral');
    $('condHeatDetail').textContent = ready && telemetryResolved ? 'Tidak ada pembacaan sensor yang terkini. Paparan panas tidak dinilai dari nilai lama.' : 'Menunggu pembacaan sensor pertama.';
  } else {
    const reached = controlLoaded && available && value >= profile.threshold;
    const near = controlLoaded && available && basis === 'temperature' && zoneOf(value, profile) === 'warn';
    if (!controlLoaded) setPill('condHeatPill', 'MONITORING', 'neutral');
    else if (isManualMode()) setPill('condHeatPill', 'MODE MANUAL', 'neutral');
    else if (!available) setPill('condHeatPill', 'MENUNGGU DATA', 'neutral');
    else if (reached) setPill('condHeatPill', 'THRESHOLD TERCAPAI', 'bahaya');
    else if (near) setPill('condHeatPill', 'MENDEKATI THRESHOLD', 'waspada');
    else setPill('condHeatPill', 'DI BAWAH THRESHOLD', 'normal');
    const limit = !controlLoaded ? ' Threshold belum dimuat.' : isManualMode() ? ' Mode manual: threshold tidak dipakai.' : ` Threshold terapan ${basisName(appliedCfg)}: ${profile.threshold.toFixed(1)}${basisUnit(appliedCfg)}.`;
    $('condHeatDetail').textContent = parts.join(' · ') + '.' + limit;
  }
  const spray = $('sprinklerText').textContent;
  setPill('condSprayPill', ready ? spray : 'BELUM DIKETAHUI', ready && sensorView.ssr === 1 ? 'normal' : 'neutral');
  $('condSprayDetail').textContent = ready && view.online ? `${$('cyclePhase').textContent} ${$('cycleQuota').textContent}` : 'Menunggu laporan perangkat yang terkini. Nilai lama tidak dipakai.';
  const link = document.querySelector('.cond-link');
  link.disabled = !ready;
  const pending = { checking: ['MEMERIKSA UMPAN', 'Memeriksa umpan pengamatan…'], error: ['UMPAN TIDAK TERBACA', 'Umpan pengamatan tidak dapat dibaca. Tidak ada nilai yang ditampilkan.'],
    empty: ['BELUM ADA UMPAN', 'Belum ada pengamatan kamera yang dikirim. Kosong bukan berarti sapi tidak aktif atau kondisi normal.'] };
  if (pending[state]){
    for (const id of ['condPosture', 'condPerson']){ setPill(id + 'Pill', pending[state][0], 'neutral'); $(id + 'Detail').textContent = pending[state][1]; }
    return;
  }
  const names = day ? Object.keys(day.zones) : [];
  const coverage = names.map(n => day.zones[n].coveragePct);
  const age = herdView.latest ? `terakhir diproses ${formatStamp(herdView.latest.windowEndTs)} (${formatAge(herdView.latest.ageMs)})` : '';
  const stale = state === 'stale';
  setPill('condPosturePill', stale ? 'UMPAN LAMA' : 'TERAMATI', 'neutral');
  $('condPostureDetail').textContent = names.length
    ? `${names.length} zona, cakupan pengamatan ${NUM_ID.format(Math.min(...coverage))}–${NUM_ID.format(Math.max(...coverage))}% dari ${formatDuration(day.windowS)} video yang diproses pada ${day.day}; ${age}.`
    : `Tidak ada zona valid pada ${herdView.latest.day}; ${age}.`;
  const known = day && day.personFrames !== null && day.samples;
  setPill('condPersonPill', stale ? 'UMPAN LAMA' : !known ? 'TIDAK DIKETAHUI' : day.personFrames > 0 ? 'ORANG TERDETEKSI' : 'TIDAK ADA DETEKSI', 'neutral');
  $('condPersonDetail').textContent = known
    ? `${day.personFrames} dari ${day.samples} sampel memuat orang pada ${day.day}. ${day.personFrames > 0 ? 'Aktivitas orang dapat memengaruhi postur yang terbaca.' : 'Hasil nol bukan bukti tidak ada orang.'}`
    : 'Jumlah sampel dengan orang tidak tersedia pada umpan ini.';
}
function herdZoneCard(name, zone){
  const card = document.createElement('article');
  card.className = 'card zone-card';
  const title = document.createElement('h3'); title.textContent = name.replace(/_/g, ' · ');
  const cover = document.createElement('div'); cover.className = 'coverage';
  const bar = document.createElement('div'); bar.className = 'coverage-bar'; bar.setAttribute('aria-hidden', 'true');
  const fill = document.createElement('i'); fill.style.width = Math.min(100, zone.coveragePct) + '%'; bar.append(fill);
  const text = document.createElement('p');
  const strong = document.createElement('b'); strong.textContent = NUM_ID.format(zone.coveragePct) + '%';
  text.append(strong, `postur teramati dari ${formatDuration(zone.windowS)} yang diproses (${zone.windows} jendela)`);
  cover.append(bar, text);
  const list = document.createElement('dl'); list.className = 'duration-list';
  for (const [key, label] of Object.entries(ZONE_LABELS)){
    const dt = document.createElement('dt'); dt.textContent = label;
    const dd = document.createElement('dd'); dd.textContent = formatDuration(zone[key]);
    list.append(dt, dd);
  }
  card.append(title, cover, list);
  const reasons = Object.entries(zone.reasonsS).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  if (reasons.length){
    const p = document.createElement('p'); p.className = 'zone-reasons';
    p.textContent = 'Alasan kurang terlihat: ' + reasons.map(([k, v]) => `${k.replace(/_/g, ' ')} ${formatDuration(v)}`).join(', ') + '.';
    card.append(p);
  }
  return card;
}
const formatShortHm = ts => new Date(ts).toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', hour12: false }).replace(/\./g, ':');
let herdExportDirty = false, exportingHerd = false;
function setHerdExportStatus(msg, kind = ''){
  const el = $('herdExportStatus'); if (!el) return;
  el.textContent = msg || '';
  if (kind) el.dataset.kind = kind; else delete el.dataset.kind;
}
function syncHerdExportControls(){
  const from = $('herdExportFrom'), to = $('herdExportTo'), wrap = $('herdExportToWrap');
  const isRange = $('herdExportRange')?.checked;
  if (wrap) wrap.hidden = !isRange;
  if ($('herdExportFromLabel')) $('herdExportFromLabel').textContent = isRange ? 'Dari tanggal' : 'Tanggal (WIB)';
  const fallbackDay = selectedHerdDay || herdView?.latest?.day || SCS.wibDateStr();
  if (from && (!from.value || !herdExportDirty)) from.value = fallbackDay;
  if (to && (!to.value || !herdExportDirty)) to.value = fallbackDay;
  if ($('btnExportHerd')) $('btnExportHerd').disabled = !fbConnected || !hasAccess('monitor') || exportingHerd;
}
const formatHerdWindowRange = (startTs, endTs, ageMs) => `Jendela ${formatShortHm(startTs)}–${formatShortHm(endTs)} WIB (${formatAge(ageMs)}).`;
function currentCamera(){
  const status = latestLiveCamStatus;
  if (!fbConnected || !hasAccess('monitor') || !status?.cameraConnected || !status.lastFrameTs) return null;
  const age = (window.SCSFirebase?.now() || Date.now()) - status.lastFrameTs;
  return age >= -5000 && age <= 15000 ? status : null;
}
function renderCameraCounts(state){
  const camera = currentCamera();
  const counts = camera?.counts;
  const posture = counts?.cow_standing != null && counts.cow_lying != null;
  const people = counts?.person != null;
  const stamp = camera && formatLiveTime(camera.lastFrameTs);
  function show(id, value){
    const el = $(id);
    el.textContent = String(value);
    el.parentElement.classList.remove('no-data');
  }
  $('herdPostureSource').textContent = posture ? 'Kamera langsung' : 'Jendela pengamatan terbaru';
  $('herdPersonSource').textContent = people ? 'Kamera langsung' : 'Jendela pengamatan terbaru';
  if (posture){
    show('herdStandingCount', counts.cow_standing);
    show('herdLyingCount', counts.cow_lying);
    setPill('herdPosturePill', 'KAMERA LIVE', 'normal');
    $('herdPostureDetail').textContent = stamp;
  } else renderHerdPosture(state);
  if (people){
    show('herdPersonCount', counts.person);
    setPill('herdPersonPill', 'KAMERA LIVE', 'normal');
    $('herdPersonDetail').textContent = stamp;
  } else renderHerdPerson(state);
}
function renderHerdPosture(state){
  const standEl = $('herdStandingCount'), lieEl = $('herdLyingCount'), detailEl = $('herdPostureDetail');
  if (!standEl || !lieEl || !detailEl) return;
  const p = SCSHerd.postureSummary(herdView, { state });
  if (!p.available) {
    standEl.textContent = '—';
    lieEl.textContent = '—';
    standEl.parentElement?.classList.add('no-data');
    lieEl.parentElement?.classList.add('no-data');
    setPill('herdPosturePill', p.pill, 'neutral');
    detailEl.textContent = p.state === 'checking'
      ? 'Memeriksa umpan pengamatan…'
      : p.state === 'error'
        ? 'Umpan pengamatan tidak dapat dibaca. Tidak ada data yang ditampilkan.'
        : p.state === 'empty'
          ? 'Belum ada jendela pengamatan dari kamera.'
          : p.state === 'no_counts'
            ? 'Rekaman terbaru belum memuat data hitungan postur sapi.'
            : `Jendela terakhir berakhir ${formatStamp(p.endTs)} (${formatAge(p.ageMs)}). Nilai lama tidak ditampilkan sebagai kondisi terkini.`;
    return;
  }
  standEl.textContent = String(p.standing);
  lieEl.textContent = String(p.lying);
  standEl.parentElement?.classList.remove('no-data');
  lieEl.parentElement?.classList.remove('no-data');
  setPill('herdPosturePill', 'TERKINI', 'normal');
  detailEl.textContent = `Rata-rata per jendela · ${formatHerdWindowRange(p.startTs, p.endTs, p.ageMs)}`;
}
function renderHerdPerson(state){
  const countEl = $('herdPersonCount'), detailEl = $('herdPersonDetail');
  if (!countEl || !detailEl) return;
  const wrap = countEl.parentElement;
  const setNeutral = (pill, detail) => {
    countEl.textContent = '—';
    wrap?.classList.add('no-data');
    setPill('herdPersonPill', pill, 'neutral');
    detailEl.textContent = detail;
  };
  if (state === 'checking'){ setNeutral('MEMERIKSA UMPAN', 'Memeriksa umpan pengamatan…'); return; }
  if (state === 'error'){ setNeutral('UMPAN TIDAK TERBACA', 'Umpan pengamatan tidak dapat dibaca. Tidak ada data yang ditampilkan.'); return; }
  const lw = herdView.latestWindow;
  if (state === 'empty' || !lw){ setNeutral('BELUM ADA UMPAN', 'Belum ada jendela pengamatan dari kamera.'); return; }
  if (lw.samples === 0 || !lw.countData){ setNeutral('BELUM ADA DATA HITUNGAN', 'Rekaman terbaru belum memuat data hitungan orang.'); return; }
  if (lw.ageMs > SCSHerd.PERSON_STALE_AFTER_MS || lw.ageMs < -600000){
    setNeutral('TIDAK TERBARU', `Jendela terakhir berakhir ${formatStamp(lw.endTs)} (${formatAge(lw.ageMs)}). Nilai lama tidak ditampilkan sebagai kondisi terkini.`);
    return;
  }
  countEl.textContent = String(Math.round(lw.countData.personMax));
  wrap?.classList.remove('no-data');
  setPill('herdPersonPill', 'TERKINI', 'normal');
  detailEl.textContent = `Rata-rata ${NUM_ID.format(lw.countData.personMean)} orang · ${formatHerdWindowRange(lw.startTs, lw.endTs, lw.ageMs)}`;
}
function renderCowStallDetail(cow, summary) {
  const detail = $('cowStallDetail');
  if (!detail) return;
  if (!cow) { detail.hidden = true; detail.replaceChildren(); return; }
  const postureText = cow.posture === 'standing' ? 'Berdiri'
    : cow.posture === 'lying' ? 'Berbaring'
    : cow.posture === 'stale' ? 'Data lama'
    : cow.posture === 'unobserved' ? 'Tidak terdeteksi'
    : 'Belum ada umpan';
  const sourceText = summary.postureSource === 'live' ? 'Kamera live'
    : summary.postureSource === 'history' ? `Rekaman ${summary.day}`
    : summary.postureSource === 'herd' ? 'Jendela pengamatan terbaru'
    : summary.postureSource === 'stale' ? 'Data pengamatan lama'
    : 'Belum ada umpan';
  detail.hidden = false;
  detail.replaceChildren();
  const head = document.createElement('div');
  head.className = 'cow-stall-detail-head';
  const titleWrap = document.createElement('div');
  titleWrap.className = 'cow-stall-detail-title';
  const h3 = document.createElement('h3');
  h3.textContent = `Rincian ${cow.displayName}${cow.displayName === cow.stallLabel ? '' : ` (${cow.stallLabel})`}`;
  const pill = document.createElement('span');
  pill.className = 'status-pill ' + (cow.tone === 'ringan' ? 'waspada' : cow.tone);
  pill.textContent = cow.score !== null ? `${cow.score}% · ${cow.category.toUpperCase()}` : cow.category.toUpperCase();
  titleWrap.append(h3, pill);
  const actions = document.createElement('div');
  actions.className = 'cow-stall-detail-actions';
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'icon-button';
  closeBtn.setAttribute('aria-label', `Tutup rincian ${cow.displayName}`);
  closeBtn.innerHTML = '<svg class="icon" aria-hidden="true"><use href="#i-close"/></svg>';
  closeBtn.addEventListener('click', () => {
    const returnId = cow.id;
    selectedStallId = null;
    renderCowStalls(herdState(), selectedHerdDay);
    document.querySelector(`.cow-stall-card[data-stall-id="${returnId}"]`)?.focus();
  });
  actions.append(closeBtn);
  head.append(titleWrap, actions);

  const grid = document.createElement('div');
  grid.className = 'cow-stall-detail-grid';
  const addItem = (label, value) => {
    const row = document.createElement('div');
    row.className = 'cow-stall-detail-item';
    const s = document.createElement('span');
    s.textContent = label;
    const b = document.createElement('b');
    b.textContent = value;
    row.append(s, b);
    grid.append(row);
  };
  addItem('Skor indikasi stres', cow.score !== null ? `${cow.score}% (${cow.category})` : cow.category);
  addItem('Postur (bobot 30%)', cow.posturePts !== null ? `${postureText} · ${cow.posturePts}/30 poin` : postureText);
  addItem('Suhu lokal', cow.tempC !== null ? `${NUM_ID.format(cow.tempC)} °C` : '—');
  addItem('Kelembapan lokal', cow.rhPct !== null ? `${NUM_ID.format(cow.rhPct)}%` : '—');
  addItem('Iklim lokal (bobot 70%)', cow.thi !== null ? `THI ${NUM_ID.format(cow.thi)} · ${cow.climatePts}/70 poin` : (cow.climateMode === 'temp_only' ? `Estimasi suhu tanpa RH · ${cow.climatePts}/70 poin` : '—'));
  addItem('Sumber postur', sourceText);
  addItem('Durasi hari ini (berdiri / berbaring)', `${NUM_ID.format(cow.standingHours)} jam / ${NUM_ID.format(cow.lyingHours)} jam`);
  addItem('Cakupan & terakhir terlihat', `${NUM_ID.format(cow.observedPct)}% · ${cow.lastSeenTs > 0 ? formatStamp(cow.lastSeenTs) : 'Belum terlihat'}`);
  detail.append(head, grid);

  if (cow.flagged) {
    const flagBanner = document.createElement('div');
    flagBanner.className = 'cow-stall-flag-banner';
    const tag = document.createElement('span');
    tag.className = 'cow-stall-flag-tag';
    tag.textContent = 'BERBARING RENDAH';
    const text = document.createElement('span');
    text.textContent = `Indikator sementara: proporsi berbaring ${cow.displayName} lebih rendah daripada median kandang.`;
    flagBanner.append(tag, text);
    detail.append(flagBanner);
  }
  if (summary.personPresent) {
    const personNote = document.createElement('p');
    personNote.className = 'cow-stall-detail-note';
    personNote.textContent = 'Catatan kehadiran orang: terdeteksi orang di kandang pada jendela ini sehingga postur berdiri dapat dipengaruhi aktivitas petugas.';
    detail.append(personNote);
  }
  const mapNote = document.createElement('p');
  mapNote.className = 'cow-stall-detail-note';
  mapNote.textContent = 'Iklim lokal memakai rata-rata suhu dan kelembapan yang tersedia di area petak. Skor adalah indikator risiko stres panas, bukan diagnosis kesehatan.';
  detail.append(mapNote);
}

function renderCowStalls(state, dayKey){
  const grid = $('cowStallGrid'), empty = $('cowStallEmpty'), pill = $('cowStallPill'), badges = $('cowStallBadges'), note = $('cowStallPersonNote');
  if (!grid || !empty || !pill) return;
  grid.replaceChildren();
  const nowMs = window.SCSFirebase?.now() || Date.now();
  const summary = SCSHerd.computeCowStalls({
    roster: COW_ROSTER,
    herdView: state === 'fresh' || state === 'stale' ? herdView : null,
    dayKey,
    liveStatus: currentCamera(),
    telemetry: { online: sensorView.online, s: sensorView.s, h: sensorView.h, ts: sensorView.ts },
    sensorLogs: logs,
    nowMs
  });
  if (note) {
    note.hidden = !summary.personPresent;
    note.textContent = summary.personPresent ? 'Terdeteksi orang di kandang pada jendela ini — postur berdiri dapat dipengaruhi kehadiran petugas, bukan semata-mata beban panas.' : '';
  }
  const setStallBadges = items => {
    if (!badges) {
      if (items.length) setPill('cowStallPill', items[0][0], items[0][1]);
      return;
    }
    badges.replaceChildren();
    items.forEach(([text, kind], idx) => {
      const span = document.createElement('span');
      if (idx === 0) span.id = 'cowStallPill';
      span.className = 'status-pill ' + kind;
      span.textContent = text;
      badges.append(span);
    });
  };
  const beratCount = summary.cows.filter(c => c.category === 'Indikasi Berat').length;
  if (state === 'checking' && !summary.hasStallData) {
    setStallBadges([['MEMERIKSA UMPAN', 'neutral']]);
    empty.textContent = 'Memeriksa umpan pengamatan…';
    empty.hidden = false;
    renderCowStallDetail(null, summary);
    return;
  }
  if (!summary.hasStallData) {
    setStallBadges([['MENUNGGU DATA PETAK', 'neutral']]);
    empty.textContent = 'Menunggu data petak dari PC kandang.';
    empty.hidden = false;
    renderCowStallDetail(null, summary);
    return;
  }
  if (summary.isStale) {
    setStallBadges([['DATA LAMA', 'neutral']]);
  } else if (summary.sensorStatus === 'waiting') {
    setStallBadges([['MENUNGGU SENSOR', 'neutral']]);
  } else if (summary.sensorStatus === 'no_sensor_data') {
    setStallBadges([['TANPA DATA SENSOR', 'neutral']]);
  } else if (beratCount > 0 || summary.flaggedCount > 0) {
    const items = [];
    if (beratCount > 0) items.push([`${beratCount} INDIKASI BERAT`, 'bahaya']);
    if (summary.flaggedCount > 0) items.push([`${summary.flaggedCount} BERBARING RENDAH`, 'waspada']);
    setStallBadges(items);
  } else if (summary.postureSource === 'live') {
    setStallBadges([['KAMERA LIVE', 'normal']]);
  } else {
    setStallBadges([[`${summary.cows.length} SAPI`, 'normal']]);
  }
  empty.hidden = true;
  let selectedCow = null;
  for (const cow of summary.cows) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'cow-stall-card';
    card.dataset.stallId = cow.id;
    card.dataset.tone = cow.tone;
    const visibilityText = cow.posture === 'standing' ? 'Terlihat · Berdiri'
      : cow.posture === 'lying' ? (cow.postureInferred ? 'Berbaring' : 'Terlihat · Berbaring')
      : cow.posture === 'unobserved' ? cow.category
      : '';
    if (visibilityText) card.dataset.visibility = cow.posture === 'unobserved' ? 'unseen' : 'seen';
    const isSelected = selectedStallId === cow.id;
    card.setAttribute('aria-pressed', String(isSelected));
    card.setAttribute('aria-controls', 'cowStallDetail');
    if (cow.flagged) card.dataset.flagged = 'true';
    const cowLabel = cow.displayName === cow.stallLabel ? cow.stallLabel : `${cow.displayName} (${cow.stallLabel})`;
    card.setAttribute('aria-label', [cowLabel, visibilityText, cow.score !== null ? `${cow.score}%` : '', cow.category === visibilityText ? '' : cow.category, cow.flagged ? 'berbaring rendah' : ''].filter(Boolean).join(', '));
    if (isSelected) selectedCow = cow;

    const name = document.createElement('span');
    name.className = 'cow-stall-name';
    name.textContent = cow.displayName;
    card.append(name);
    if (cow.displayName !== cow.stallLabel) {
      const sub = document.createElement('span');
      sub.className = 'cow-stall-sub';
      sub.textContent = cow.stallLabel;
      card.append(sub);
    }
    const box = document.createElement('span');
    box.className = 'cow-stall-box';
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'cow-stall-svg');
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', '#i-cow-topdown');
    svg.append(use);
    box.append(svg);

    card.append(box);
    if (visibilityText) {
      const pos = document.createElement('span');
      pos.className = 'cow-stall-posture';
      pos.textContent = visibilityText;
      card.append(pos);
    }
    if (cow.category !== visibilityText) {
      if (cow.score !== null) {
        const score = document.createElement('span');
        score.className = 'cow-stall-score';
        score.textContent = `${cow.score}%`;
        card.append(score);
      }
      const cat = document.createElement('span');
      cat.className = 'cow-stall-cat';
      cat.textContent = cow.category;
      card.append(cat);
      if (cow.score !== null) cat.dataset.scored = '';
    }
    card.addEventListener('click', () => {
      selectedStallId = selectedStallId === cow.id ? null : cow.id;
      renderCowStalls(herdState(), selectedHerdDay);
    });
    grid.append(card);
  }
  renderCowStallDetail(selectedCow, summary);
}
function renderHerd(){
  herdView = herdFailed ? SCSHerd.view(null) : SCSHerd.view(herdDays, window.SCSFirebase?.now() || Date.now());
  $('herdSynthetic').hidden = !window.SCS_SYNTHETIC;
  const state = herdState();
  const texts = {
    checking: ['MEMERIKSA UMPAN', 'Memeriksa umpan aktivitas…'],
    error: ['UMPAN TIDAK TERBACA', 'Umpan aktivitas tidak dapat dibaca. Periksa koneksi atau izin akun. Tidak ada data yang ditampilkan.'],
    empty: ['BELUM ADA UMPAN', 'Riwayat pengamatan zona belum tersedia. Hitungan kamera langsung ditampilkan terpisah.'],
    stale: ['UMPAN LAMA', 'Pengamatan terakhir lebih tua dari 24 jam. Data di bawah adalah catatan lama, bukan kondisi sekarang.'],
    fresh: ['UMPAN TERKINI', 'Durasi di bawah hanya mencakup rentang video yang benar-benar diproses, bukan seluruh hari.']
  }[state];
  setPill('herdPill', texts[0], 'neutral');
  $('herdMessage').textContent = texts[1];
  const live = state === 'fresh' || state === 'stale';
  const meta = $('herdMeta'), controls = $('herdControls'), zones = $('herdZones'), select = $('herdDay');
  meta.hidden = controls.hidden = !live;
  renderCameraCounts(state);
  zones.replaceChildren();
  meta.replaceChildren();
  document.querySelectorAll('.herd-quality').forEach(n => n.remove());
  if (!live){
    select.replaceChildren(); selectedHerdDay = null;
    renderCowStalls(state, null); syncHerdExportControls();
    return;
  }
  const days = herdView.days.filter(d => Object.keys(d.zones).length).slice().reverse();
  if (!days.some(d => d.day === selectedHerdDay)) selectedHerdDay = herdView.latest.day;
  if (!days.some(d => d.day === selectedHerdDay) && days.length) selectedHerdDay = days[0].day;
  select.replaceChildren(...days.map(d => { const o = document.createElement('option'); o.value = d.day; o.textContent = `${d.day} · ${d.segments} rekaman`; return o; }));
  select.value = selectedHerdDay;
  renderCowStalls(state, selectedHerdDay);
  syncHerdExportControls();
  syncLogExportControls();
  const day = days.find(d => d.day === selectedHerdDay);
  const add = (label, value) => { const s = document.createElement('span'); s.append(label + ' '); const b = document.createElement('b'); b.textContent = value; s.append(b); meta.append(s); };
  add('Terakhir diproses', `${formatStamp(herdView.latest.windowEndTs)} · ${formatAge(herdView.latest.ageMs)}`);
  if (day) add('Rentang diproses hari ini', `${formatDuration(day.windowS)} dari ${day.segments} rekaman`);
  const notes = [];
  if (herdView.unknownBoundary) notes.push(`${herdView.unknownBoundary} rekaman melewati tengah malam tanpa bukti waktu, tidak dihitung`);
  if (herdView.overlapDropped) notes.push(`${herdView.overlapDropped} jendela tumpang tindih tidak dihitung ganda`);
  if (herdView.invalidSegments) notes.push(`${herdView.invalidSegments} rekaman tidak valid ditolak`);
  document.querySelectorAll('.herd-quality').forEach(n => n.remove());
  if (notes.length){
    const details = document.createElement('details'); details.className = 'herd-quality';
    const summary = document.createElement('summary'); summary.textContent = 'Catatan kualitas umpan';
    const ul = document.createElement('ul'); ul.append(...notes.map(n => { const li = document.createElement('li'); li.textContent = n; return li; }));
    details.append(summary, ul); meta.after(details);
  }
  if (day) for (const name of Object.keys(day.zones).sort()) zones.append(herdZoneCard(name, day.zones[name]));
}
$('herdDay').onchange = e => { selectedHerdDay = e.target.value; renderHerd(); };
$('herdExportSingle').onchange = () => { setHerdExportStatus(''); syncHerdExportControls(); };
$('herdExportRange').onchange = () => { setHerdExportStatus(''); syncHerdExportControls(); };
$('herdExportFrom').oninput = () => { herdExportDirty = true; setHerdExportStatus(''); };
$('herdExportTo').oninput = () => { herdExportDirty = true; setHerdExportStatus(''); };
$('btnExportHerd').onclick = async () => {
  if (!fbConnected || !hasAccess('monitor') || !window.SCSFirebase?.readHerdDaysRange || exportingHerd) return;
  const fromDay = $('herdExportFrom').value;
  const toDay = $('herdExportRange').checked ? $('herdExportTo').value : fromDay;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fromDay) || !/^\d{4}-\d{2}-\d{2}$/.test(toDay)){
    setHerdExportStatus('Pilih tanggal WIB yang valid.', 'err'); return;
  }
  if (fromDay > toDay){
    setHerdExportStatus('Tanggal awal harus sama atau sebelum tanggal akhir.', 'err'); return;
  }
  const dates = SCSHerd.listDays(fromDay, toDay);
  if (!dates){
    setHerdExportStatus(`Rentang tanggal maksimal ${SCSHerd.MAX_EXPORT_DAYS} hari.`, 'err'); return;
  }
  exportingHerd = true; syncHerdExportControls();
  setHerdExportStatus('Mengunduh data aktivitas…');
  try {
    const daysByDate = await SCSFirebase.readHerdDaysRange(dates);
    const rows = SCSHerd.summarizeBlocks(daysByDate, fromDay, toDay);
    const csv = SCSHerd.toCsv(rows);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `costmosys-aktivitas-sapi_${fromDay}_${toDay}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
    const withData = rows.filter(r => r.hasData).length;
    setHerdExportStatus(`CSV siap (${rows.length} blok 1 jam, ${withData} blok berisi data).`);
  } catch {
    setHerdExportStatus('Gagal membaca data aktivitas dari Firebase.', 'err');
  } finally {
    exportingHerd = false; syncHerdExportControls();
  }
};
document.querySelector('.cond-link').addEventListener('click', () => showPage('herd'));
setInterval(() => { renderHerd(); renderConditions(); }, 30000);

async function setSprinkler(on, reason){
  if (!hasAccess('operate') || !fbConnected || !controlLoaded || !sensorView.online || !transportConnected || CFG.mode !== 'manual' || !window.SCSFirebase){ $('sprinklerReason').textContent = 'Izin, koneksi, atau mode belum siap; perintah tidak dikirim.'; return; }
  try { await SCSFirebase.pushOverride(on, reason); }
  catch { $('sprinklerReason').textContent = 'Perintah gagal dikirim.'; return; }
  $('sprinklerReason').textContent = 'Perintah dikirim, menunggu perangkat…';
}
function renderSprinkler(){
  const cycle=sensorView.cycle;
  const known=cycle?.capable;
  const remain=known && Number.isInteger(cycle.remainSec) ? `${Math.floor(cycle.remainSec / 60)} menit ${cycle.remainSec % 60} detik` : 'belum diketahui';
  const autoBlocked = !cycle?.ntpValid || !cycle?.day || Number.isInteger(cycle?.today) && cycle.today >= appliedCfg.maxCyclesPerDay;
  const idleText = isManualMode() ? 'Mode manual · tidak ada mulai otomatis.' : autoBlocked ? 'Siklus sedang tidak menyemprot. Mulai otomatis sedang diblokir.' : 'Siklus sedang tidak menyemprot. Syarat mulai diperiksa perangkat.';
  $('cyclePhase').textContent=!known ? 'Status siklus belum diketahui.' : cycle.source==='manual' && cycle.phase==='spraying' ? 'Semprot manual · tanpa batas durasi otomatis.' : cycle.phase==='spraying' ? `Sedang menyemprot · sisa ${remain}.` : cycle.phase==='cooldown' ? `Cooldown sejak mati · sisa ${remain}.${isManualMode() ? ' Tidak membatasi tombol manual.' : ''}` : cycle.phase==='idle' ? idleText : 'Fase siklus belum diketahui.';
  $('cycleQuota').textContent=!known || !controlLoaded || !Number.isInteger(cycle.today) ? 'Jumlah semprot otomatis belum diketahui.' : !cycle.ntpValid || !cycle.day ? `Waktu WIB perangkat belum tersedia. Catatan ${cycle.today} mulai otomatis; tidak ada mulai otomatis baru sampai waktu valid.` : `${cycle.today}/${appliedCfg.maxCyclesPerDay} mulai otomatis · ${cycle.day} WIB${cycle.today>=appliedCfg.maxCyclesPerDay ? ' · batas harian tercapai' : ''}. Kuota bersama profil Suhu dan THI.`;
  const box = $('sprinklerState');
  if (sensorView.ssr === null){
    box.className = 'sprinkler unknown'; $('sprinklerText').textContent = 'BELUM DIKETAHUI';
    $('sprinklerTimer').textContent = 'Menunggu status sprinkler terbaru.';
    return;
  }
  box.className = 'sprinkler ' + (sprinklerOn ? 'on' : 'off');
  $('sprinklerText').textContent = sprinklerOn ? 'MENYEMPROT' : 'MATI';
  if (appliedCfg.mode==='manual') $('sprinklerTimer').textContent=sprinklerOn ? 'Manual · menyala sampai dimatikan, di luar batas otomatis.' : 'Mode manual · gunakan tombol.';
  else $('sprinklerTimer').textContent=known && cycle.phase==='spraying' ? `Sisa semprot dari perangkat: ${remain}.` : known && cycle.phase==='cooldown' ? `Sisa cooldown dari perangkat: ${remain}.` : 'Status relay mengikuti laporan perangkat.';
}
setInterval(renderSprinkler, 1000);

function autoControl(){
  if (!sensorView.online){ $('sprinklerReason').textContent = 'Tidak ada status perangkat terbaru. Nilai lama tidak dipakai sebagai data live.'; return; }
  if (appliedCfg.mode === 'manual'){ $('sprinklerReason').textContent = 'Mode manual · status mengikuti laporan perangkat.'; return; }
  if (!firmwareReady()){ $('sprinklerReason').textContent='Perangkat belum mengonfirmasi kebijakan otomatis yang didukung. Status relay mengikuti laporan perangkat.'; return; }
  if (sensorView.controlBasis!==appliedCfg.controlBasis || telemetry.autoSrc && telemetry.autoSrc!==appliedCfg.autoSrc){
    $('sprinklerReason').textContent='Setting tersimpan; menunggu ESP kanan menerapkan pengaturan yang dipilih.'; return;
  }
  const scheduleOnly = appliedCfg.autoSrc === 'schedule' && scheduleReady();
  if (sensorView.cycle?.phase==='spraying'){
    $('sprinklerReason').textContent = scheduleOnly ? 'Jadwal aktif. Semprot berhenti saat durasi habis atau jendela jadwal berakhir.' : 'Siklus berjalan sesuai durasi perangkat. Turun melewati threshold bukan syarat berhenti.';
    return;
  }
  if (appliedCfg.mode==='auto' && (!sensorView.cycle?.ntpValid || !sensorView.cycle.day)){ $('sprinklerReason').textContent='Waktu WIB perangkat belum tersedia. Mulai otomatis diblokir; kuota tidak dihitung dari tanggal browser.'; return; }
  if (appliedCfg.mode==='auto' && sensorView.cycle.today===null){ $('sprinklerReason').textContent='Kuota perangkat belum diketahui. Kelayakan mulai otomatis tidak dapat dipastikan.'; return; }
  if (appliedCfg.mode==='auto' && sensorView.cycle.today>=appliedCfg.maxCyclesPerDay){ $('sprinklerReason').textContent='Batas mulai otomatis hari ini tercapai. Berganti profil atau mode tidak mengatur ulang kuota. Manual tidak termasuk batas otomatis.'; return; }
  if (sensorView.cycle.phase==='cooldown'){ $('sprinklerReason').textContent='Cooldown dilaporkan ESP kanan. Threshold tercapai tidak memotong cooldown dari semprot otomatis sebelumnya.'; return; }
  if (appliedCfg.mode==='auto' && !sensorView.cycle.phase){ $('sprinklerReason').textContent='Fase siklus perangkat belum diketahui. Kelayakan mulai otomatis tidak dapat dipastikan.'; return; }
  if (scheduleOnly){
    $('sprinklerReason').textContent = telemetry.sch === 1 || telemetry.sch === true ? 'Jendela jadwal aktif · menunggu perangkat memulai semprot.' : 'Menunggu jendela jadwal aktif.';
    return;
  }
  const available=appliedCfg.controlBasis==='thi' ? SCSTelemetry.finite(sensorView.thi) : SCSTelemetry.finite(sensorView.avg);
  if(appliedCfg.mode==='auto' && !available){ $('sprinklerReason').textContent=`Otomatis ${basisName(appliedCfg)} diblokir: ${appliedCfg.controlBasis==='thi' ? 'belum ada suhu DS dan RH DHT terkini.' : 'belum ada suhu DS terkini.'}`; return; }
  const value=metricValue(sensorView,appliedCfg);
  $('sprinklerReason').textContent=`${basisName(appliedCfg)} ${fmtValue(value)}${basisUnit(appliedCfg)} · threshold ${appliedCfg.threshold.toFixed(1)}${basisUnit(appliedCfg)}. Proteksi otomatis tetap aktif.`;
}

function onNewData(raw){
  telemetry = raw;
  refreshTelemetry();
  if (!raw || !sensorView.online || raw.ts === lastUpdate) return;
  lastUpdate = raw.ts;
  history.push({ t: lastUpdate, s: temps, h: humidities, avg:sensorView.avg, humidityAvg:sensorView.humidityAvg,thi:sensorView.thi });
  if (history.length > 1800) history = history.slice(-1800);
  localStorage.setItem('scs_hist', JSON.stringify(history.slice(-600)));
  drawChart();
}

function drawChart(){
  const c = $('chart'), ctx = c.getContext('2d');
  if (!c.clientWidth) return;
  const T = chartTheme();
  const dpr = Math.max(1, Math.ceil(window.devicePixelRatio || 1));
  const W = c.clientWidth, H = c.clientHeight || 250;
  c.width = W * dpr; c.height = H * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0,0,W,H);
  const end = Date.now(), start = Math.max(end - chartHours * 3600000, chartFloor);
  const data = chartLogs.concat(history).filter(d => d.t >= start && d.t <= end).sort((a, b) => a.t - b.t);
  const sparse = data.length < 2;
  $('chartEmpty').hidden = !sparse;
  ctx.font = '400 12px Manrope,"Segoe UI",sans-serif';
  if (sparse){ chartPlot = null; showChartTip(); return; }
  const rh = $('chartMetric').value === 'humidity';
  const thi=$('chartMetric').value==='thi';
  const showThreshold=!rh && isAppliedBasis(thi ? 'thi' : 'temperature');
  const threshold=profileOf(thi ? 'thi' : 'temperature').threshold;
  const avgValue = (value, arr) => SCSTelemetry.finite(value) ? value : (Array.isArray(arr) ? SCSTelemetry.average(arr) : null);
  const seriesValue = (row) => thi ? row.thi : rh ? avgValue(row.humidityAvg, row.h) : avgValue(row.avg, row.s);
  let mn = 99, mx = -99;
  data.forEach(d => {
    const v = seriesValue(d);
    if (SCSTelemetry.finite(v)){ mn = Math.min(mn, v); mx = Math.max(mx, v); }
  });
  if (rh){ mn = 0; mx = 100; }
  else {
    if (mx < mn){ mn = thi ? 60 : 20; mx = thi ? 100 : 40; }
    if (showThreshold){ mn = Math.min(mn, threshold - 2); mx = Math.max(mx, threshold + 2); }
    const minSpan = thi ? 10 : 6;
    const pad = thi ? 1 : 0.5;
    mn -= pad; mx += pad;
    if (mx - mn < minSpan){
      const mid = (mn + mx) / 2;
      mn = mid - minSpan / 2;
      mx = mid + minSpan / 2;
    }
  }
  const L = 44, R = W - 12, B = H - 34;
  const X = t => L + (t - start) / Math.max(1, end - start) * (R - L);
  const Y = v => 12 + (1-(v-mn)/(mx-mn))*(B-12);
  ctx.strokeStyle=T.grid; ctx.fillStyle=T.txt; ctx.lineWidth=1;
  for(let k=0;k<=4;k++){ const v=mn+(mx-mn)*k/4, y=Y(v);
    ctx.beginPath(); ctx.moveTo(L,y); ctx.lineTo(W-8,y); ctx.stroke();
    ctx.fillText(v.toFixed(1)+(thi?'':rh?'%':'°'), 4, y+4); }
  if (showThreshold){
    const yT = Y(threshold);
    ctx.setLineDash([6,4]); ctx.strokeStyle=T.threshold; ctx.lineWidth=1.5;
    ctx.beginPath(); ctx.moveTo(L,yT); ctx.lineTo(W-8,yT); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle=T.threshold; ctx.fillText('threshold '+threshold.toFixed(1)+(thi?' THI':'°C'), L+8, yT-6);
  }
  const draw = (color, get) => {
    ctx.strokeStyle=color; ctx.lineWidth = 2.5; ctx.lineJoin='round'; ctx.beginPath();
    let drawing = false, previous = null;
    data.forEach(d=>{
      const value = get(d);
      if (!SCSTelemetry.finite(value)){ drawing = false; return; }
      if (previous !== null && d.t - previous > 75000) drawing = false;
      const y = Y(value); drawing ? ctx.lineTo(X(d.t),y) : ctx.moveTo(X(d.t),y);
      drawing = true; previous = d.t;
    });
    ctx.stroke();
  };
  draw(thi ? T.thi : T.avg, seriesValue);
  drawTimeAxis(ctx, T, start, end, L, R, B);
  const unit = thi ? '' : rh ? ' %RH' : ' °C';
  chartPlot = { data, X, Y, value: seriesValue, B, color: thi ? T.thi : T.avg, label: v => `${thi ? 'THI ' : ''}${v.toFixed(1)}${unit}` };
  showChartTip();
}
function nearestChartPoint(x){
  let best = null, gap = 28;
  chartPlot.data.forEach(d => {
    const value = chartPlot.value(d);
    if (!SCSTelemetry.finite(value)) return;
    const dx = Math.abs(chartPlot.X(d.t) - x);
    if (dx <= gap){ gap = dx; best = { t: d.t, value }; }
  });
  return best;
}
function wibClock(t){
  const d = new Date(t + 7 * 3600000);
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')} WIB`;
}
function showChartTip(){
  const tip = $('chartTip'), cursor = $('chartCursor'), dot = $('chartDot');
  const point = chartPlot && chartPointerX !== null ? nearestChartPoint(chartPointerX) : null;
  tip.hidden = cursor.hidden = dot.hidden = !point;
  if (!point) return;
  const c = $('chart'), ox = c.offsetLeft + c.clientLeft, oy = c.offsetTop + c.clientTop;
  const x = chartPlot.X(point.t), y = chartPlot.Y(point.value);
  tip.querySelector('b').textContent = chartPlot.label(point.value);
  tip.querySelector('span').textContent = wibClock(point.t);
  cursor.style.left = `${ox + x}px`; cursor.style.top = `${oy + 12}px`; cursor.style.height = `${chartPlot.B - 12}px`;
  dot.style.left = `${ox + x}px`; dot.style.top = `${oy + y}px`; dot.style.color = chartPlot.color;
  const w = tip.offsetWidth, h = tip.offsetHeight;
  tip.style.left = `${ox + Math.min(Math.max(x - w / 2, 4), c.clientWidth - w - 4)}px`;
  tip.style.top = `${oy + (y - h - 14 >= 4 ? y - h - 14 : y + 14)}px`;
}
function drawTimeAxis(ctx, T, start, end, L, R, B){
  const wib = 7 * 3600000;
  const step = [5, 10, 15, 30, 60, 120, 180, 240, 360].find(m => (end - start) / 60000 / m <= Math.max(2, Math.floor((R - L) / 50))) * 60000 || 21600000;
  ctx.save();
  ctx.strokeStyle = T.grid; ctx.fillStyle = T.txt; ctx.lineWidth = 1; ctx.textAlign = 'center';
  for (let tick = Math.ceil((start + wib) / step) * step - wib; tick <= end; tick += step){
    const x = L + (tick - start) / Math.max(1, end - start) * (R - L);
    ctx.beginPath(); ctx.moveTo(x, B); ctx.lineTo(x, B + 4); ctx.stroke();
    if (x - L < 18 || R - x < 18) continue;
    const t = new Date(tick + wib);
    ctx.fillText(`${String(t.getUTCHours()).padStart(2, '0')}:${String(t.getUTCMinutes()).padStart(2, '0')}`, x, B + 20);
  }
  ctx.textAlign = 'left'; ctx.font = '600 11px Manrope,"Segoe UI",sans-serif';
  ctx.fillText('WIB', 4, B + 20);
  ctx.restore();
}
window.addEventListener('resize', drawChart);
function trackChartPointer(e){
  chartPointerX = e.clientX - $('chart').getBoundingClientRect().left - $('chart').clientLeft;
  showChartTip();
}
function hideChartTip(){ chartPointerX = null; showChartTip(); }
$('chart').addEventListener('pointermove', trackChartPointer);
$('chart').addEventListener('pointerdown', trackChartPointer);
$('chart').addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') hideChartTip(); });
document.addEventListener('pointerdown', e => { if (e.target !== $('chart')) hideChartTip(); });
function syncChartRange(){
  $('chartRangeTag').textContent = `${chartHours} JAM`;
  $('chartHint').textContent = `${chartHours} jam terakhir, waktu WIB. Celah pada garis berarti data tidak tersedia.`;
  $('chart').setAttribute('aria-label', `Grafik tren sensor ${chartHours} jam terakhir, waktu WIB. Nilai terbaru tersedia di kartu sensor.`);
  $('btnChartHoursUp').disabled = chartHours >= 24;
  $('btnChartHoursDown').disabled = chartHours <= 1;
}
function setChartHours(h){
  chartHours = Math.min(24, Math.max(1, Math.round(h)));
  $('chartHours').value = chartHours;
  syncChartRange(); drawChart();
}
$('chartHours').addEventListener('input', () => {
  const h = Number($('chartHours').value);
  if (!Number.isInteger(h) || h < 1 || h > 24) return;
  chartHours = h; syncChartRange(); drawChart();
});
$('chartHours').addEventListener('change', () => {
  const h = Number($('chartHours').value);
  setChartHours($('chartHours').value !== '' && Number.isFinite(h) ? h : chartHours);
});
$('btnChartHoursUp').onclick = () => setChartHours(chartHours + 1);
$('btnChartHoursDown').onclick = () => setChartHours(chartHours - 1);
syncChartRange();
$('chartMetric').onchange = () => { renderLegend(); drawChart(); };
$('btnClearChart').onclick = ()=>{ history=[]; chartFloor = Date.now(); localStorage.removeItem('scs_hist'); drawChart(); };

function addLogRow(avg){
  if (!sensorView.online) return;
  const row = { t: telemetry.ts, s: temps.slice(), h: humidities.slice(), avg:sensorView.avg,
    humidityAvg:sensorView.humidityAvg,thi:sensorView.thi, spray: sprinklerOn?1:0 };
  logs.unshift(row); logs = logs.slice(0,120);
  localStorage.setItem('scs_logs', JSON.stringify(logs));
  renderLogs();
}
function logAvgTemp(r){
  return SCSTelemetry.finite(r.avg) ? r.avg : (Array.isArray(r.s) ? SCSTelemetry.average(r.s) : null);
}
function logAvgRh(r){
  return SCSTelemetry.finite(r.humidityAvg) ? r.humidityAvg : (Array.isArray(r.h) ? SCSTelemetry.average(r.h) : null);
}
function logBasisValue(r){
  return appliedCfg.controlBasis === 'thi' ? r.thi : logAvgTemp(r);
}
function logBasisStatus(r){
  const value = logBasisValue(r);
  if (!SCSTelemetry.finite(value)) return `${basisName(appliedCfg)}: TIDAK VALID`;
  return `${basisName(appliedCfg)}: ${value >= appliedCfg.threshold ? '≥ THRESHOLD' : '< THRESHOLD'}`;
}
function renderLogs(){
  const f = $('filterSensor').value;
  const tb = $('logBody'); tb.innerHTML='';
  const rows = logs.filter(r => f==='all' ? true : SCSTelemetry.finite(logBasisValue(r)) && (f==='panas' ? logBasisValue(r)>=appliedCfg.threshold : logBasisValue(r)<appliedCfg.threshold));
  if (!rows.length){ tb.innerHTML = '<tr><td colspan="6" class="empty">Belum ada riwayat sensor untuk filter ini.</td></tr>'; }
  rows.forEach(r=>{
    const tr = document.createElement('tr');
    const time = new Date(r.t).toLocaleTimeString('id-ID',{timeZone:'Asia/Jakarta',hour:'2-digit',minute:'2-digit',second:'2-digit'});
    tr.innerHTML = `<td>${time}</td><td><b>${fmtValue(logAvgTemp(r))}</b></td><td>${fmtValue(logAvgRh(r))}</td><td>${fmtValue(r.thi)}</td><td>${logBasisStatus(r)}</td><td>${r.spray?'ON':'OFF'}</td>`;
    tb.appendChild(tr);
  });
  $('logCount').textContent = `${logs.length}/120 baris terbaru`;
}
$('filterSensor').onchange = renderLogs;
$('btnLogNow').onclick = ()=> addLogRow(sensorView.avg);
$('btnClearLog').onclick = async ()=>{
  if (await askConfirm('Hapus semua log?', 'Semua baris log di browser akan hilang. Data di Firebase tetap ada.')){
    logs=[]; localStorage.removeItem('scs_logs'); renderLogs();
  }
};
$('btnClearEvents').onclick = async ()=>{
  if (await askConfirm('Hapus semua event?', 'Semua event di browser akan hilang. Data di Firebase tetap ada.')){
    events=[]; localStorage.removeItem('scs_events'); renderEvents();
  }
};
let confirmRes = null, confirmReturnFocus = null;
function askConfirm(title, msg, { yes = 'Ya, hapus', alt = '', tone = 'red' } = {}){
  confirmReturnFocus = document.activeElement;
  $('confirmTitle').textContent = title || 'Yakin?';
  $('confirmMsg').textContent = msg || '';
  $('confirmYes').textContent = yes;
  $('confirmYes').className = `btn ${tone}`;
  $('confirmYes').hidden = !yes;
  $('confirmAlt').textContent = alt;
  $('confirmAlt').hidden = !alt;
  $('confirmOverlay').hidden = false;
  $('confirmNo').focus();
  return new Promise((res) => { confirmRes = res; });
}
function closeConfirm(v){
  $('confirmOverlay').hidden = true;
  if (confirmRes && confirmReturnFocus?.isConnected) confirmReturnFocus.focus();
  if (confirmRes){ const r = confirmRes; confirmRes = null; r(v); }
}
$('btnExport').onclick = ()=>{
  let csv = '\uFEFFwaktu_wib,suhu_rata_rata_c,kelembapan_rata_rata_rh,thi,status_dasar_terpilih,sprinkler\r\n';
  [...logs].reverse().forEach(r=>{
    const w = new Date(r.t).toLocaleString('id-ID',{timeZone:'Asia/Jakarta'});
    const avgTemp = logAvgTemp(r), avgRh = logAvgRh(r);
    csv += `"${w}",` + [avgTemp,avgRh,r.thi].map(v=>SCSTelemetry.finite(v)?v:'').join(',') + `,"${logBasisStatus(r)}",${r.spray?'ON':'OFF'}\r\n`;
  });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
  a.download = 'costmosys-riwayat-sensor.csv'; a.click(); URL.revokeObjectURL(a.href);
};

let logExportDirty = false, exportingLogHourly = false;
function setLogExportStatus(msg, kind = ''){
  const el = $('logExportStatus'); if (!el) return;
  el.textContent = msg || '';
  if (kind) el.dataset.kind = kind; else delete el.dataset.kind;
}
function syncLogExportControls(){
  const from = $('logExportFrom'), to = $('logExportTo'), wrap = $('logExportToWrap');
  const isRange = $('logExportRange')?.checked;
  if (wrap) wrap.hidden = !isRange;
  if ($('logExportFromLabel')) $('logExportFromLabel').textContent = isRange ? 'Dari tanggal' : 'Tanggal (WIB)';
  const fallbackDay = SCS.wibDateStr(window.SCSFirebase?.now?.() || Date.now());
  if (from && (!from.value || !logExportDirty)) from.value = fallbackDay;
  if (to && (!to.value || !logExportDirty)) to.value = fallbackDay;
  if ($('btnExportLogHourly')) $('btnExportLogHourly').disabled = !fbConnected || !hasAccess('monitor') || exportingLogHourly;
}
if ($('logExportSingle')) $('logExportSingle').onchange = () => { setLogExportStatus(''); syncLogExportControls(); };
if ($('logExportRange')) $('logExportRange').onchange = () => { setLogExportStatus(''); syncLogExportControls(); };
if ($('logExportFrom')) $('logExportFrom').oninput = () => { logExportDirty = true; setLogExportStatus(''); };
if ($('logExportTo')) $('logExportTo').oninput = () => { logExportDirty = true; setLogExportStatus(''); };
if ($('btnExportLogHourly')) $('btnExportLogHourly').onclick = async () => {
  if (!fbConnected || !hasAccess('monitor') || !window.SCSFirebase?.readTelemetryLogsRange || exportingLogHourly) return;
  const fromDay = $('logExportFrom').value;
  const toDay = $('logExportRange').checked ? $('logExportTo').value : fromDay;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fromDay) || !/^\d{4}-\d{2}-\d{2}$/.test(toDay)){
    setLogExportStatus('Pilih tanggal WIB yang valid.', 'err'); return;
  }
  if (fromDay > toDay){
    setLogExportStatus('Tanggal awal harus sama atau sebelum tanggal akhir.', 'err'); return;
  }
  const bounds = SCSTelemetry.dayRangeBoundsWib(fromDay, toDay);
  if (!bounds){
    setLogExportStatus(`Rentang tanggal maksimal ${SCSTelemetry.MAX_EXPORT_DAYS} hari.`, 'err'); return;
  }
  exportingLogHourly = true; syncLogExportControls();
  setLogExportStatus('Mengunduh riwayat sensor dari Firebase…');
  try {
    const rawRows = await SCSFirebase.readTelemetryLogsRange(bounds.startMs, bounds.endMs);
    const rows = SCSTelemetry.summarizeHourly(rawRows, fromDay, toDay);
    const csv = SCSTelemetry.toHourlyCsv(rows);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `costmosys-riwayat-sensor-per-jam_${fromDay}_${toDay}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
    const withData = rows.filter(r => r.hasData).length;
    setLogExportStatus(`CSV siap (${rows.length} jam, ${withData} jam berisi data dari ${rawRows.length} sampel).`);
  } catch {
    setLogExportStatus('Gagal membaca riwayat sensor dari Firebase.', 'err');
  } finally {
    exportingLogHourly = false; syncLogExportControls();
  }
};

function pushEvent(msg){
  events.unshift({ t: Date.now(), msg }); events = events.slice(0,50);
  localStorage.setItem('scs_events', JSON.stringify(events));
  if (fbConnected && window.SCSFirebase) SCSFirebase.pushEvent(msg).catch(()=>{});
  renderEvents();
}
function renderEvents(){
  const ul = $('eventList'); ul.innerHTML = events.length?'':'<li class="hint">Belum ada aktivitas.</li>';
  events.forEach(e=>{
    const li = document.createElement('li');
    const text = document.createElement('div'); text.textContent = e.msg;
    const stamp = document.createElement('div'); stamp.className='t'; stamp.textContent = new Date(e.t).toLocaleString('id-ID',{timeZone:'Asia/Jakarta'})+' WIB';
    li.append(text, stamp);
    ul.appendChild(li);
  });
}

function curAutoSrc(){
  if (typeof SCS !== 'undefined' && SCS.autoSrcOf) return SCS.autoSrcOf(CFG);
  return CFG.autoSrc || (CFG.schedOn ? 'schedule' : 'threshold');
}
function schedSlots(){ return SCS.schedulesOf(CFG, SCS.wibDateStr()); }
function schedActiveNow(){
  return SCS.anyScheduleActive(Date.now(), schedSlots());
}
function pad2(n){ return String(n).padStart(2, '0'); }
function wibHMplus(offsetMs){
  const t = new Date(Date.now() + (offsetMs || 0));
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(t);
  const g = (x) => p.find((y) => y.type === x).value;
  return `${pad2((+g('hour')) % 24)}:${g('minute')}`;
}
function clampToday(iso, hm){
  if (iso !== SCS.wibDateStr()) return hm;
  const min = wibHMplus(60000);
  return hm < min ? min : hm;
}
function renderSchedList(){
  const box = $('schedList'); if (!box) return;
  const locked = !hasAccess('settings') || CFG.mode !== 'auto' || !fbConnected || !controlLoaded || !transportConnected || !firmwareReady() || savingSettings;
  box.innerHTML = '';
  const slots = schedSlots();
  if (!slots.length){
    box.innerHTML = '<div class="hint sched-empty">Belum ada jadwal. Pilih Tambah jadwal.</div>';
  }
  slots.forEach((s, i) => {
    const f = SCS.formatIDDate(s.date);
    const row = document.createElement('div');
    row.className = 'sched-row';
    row.innerHTML = `<span class="sched-num">${i + 1}</span>
      <div class="sched-groups">
        <button class="pick-btn" data-pick="date" data-i="${i}" data-pop-anchor ${locked ? 'disabled' : ''} title="Pilih tanggal"><svg class="icon" aria-hidden="true"><use href="#i-calendar"/></svg><span>${f || s.date}</span></button>
        <button class="pick-btn" data-pick="time" data-i="${i}" data-pop-anchor ${locked ? 'disabled' : ''} title="Pilih jam (24 jam)"><svg class="icon" aria-hidden="true"><use href="#i-history"/></svg><span>${s.start}</span></button>
        <div class="sched-group"><span>Lebar jendela jadwal</span><div class="sched-inline step">
          <button data-dec="${i}" title="Kurangi 1 menit" ${locked ? 'disabled' : ''}>−</button><b data-durv="${i}">${s.dur}</b><button data-inc="${i}" title="Tambah 1 menit" ${locked ? 'disabled' : ''}>+</button><i>mnt</i>
        </div></div>
      </div>
      <button class="btn red small sched-del" data-del="${i}" title="Hapus jadwal ini" aria-label="Hapus jadwal ${i + 1}" ${locked ? 'disabled' : ''}><svg class="icon" aria-hidden="true"><use href="#i-close"/></svg></button>`;
    box.appendChild(row);
  });
  box.querySelectorAll('[data-pick]').forEach((b) => {
    b.onclick = (e) => { e.stopPropagation(); openSlotPicker(b); };
  });
  function stepDur(i, d){
    const arr = [...schedSlots()];
    if (!arr[i]) return;
    arr[i].dur = Math.min(180, Math.max(1, arr[i].dur + d));
    CFG.schedules = arr; markSettingsDirty();
    const b = box.querySelector(`[data-durv="${i}"]`);
    if (b) b.textContent = arr[i].dur;
    updateSchedHint(); updateModeInfo();
  }
  function holdStep(btn, fn){
    const start = (e) => {
      e.preventDefault();
      fn();
      const t1 = setTimeout(() => {
        const iv = setInterval(fn, 80);
        btn._stop = () => { clearTimeout(t1); clearInterval(iv); };
      }, 400);
      btn._t1 = t1;
    };
    const stop = () => { clearTimeout(btn._t1); if (btn._stop) btn._stop(); };
    btn.addEventListener('pointerdown', start);
    ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => btn.addEventListener(ev, stop));
    btn.addEventListener('click', e => { if (e.detail === 0) fn(); });
  }
  box.querySelectorAll('[data-inc]').forEach((b) => holdStep(b, () => stepDur(+b.dataset.inc, 1)));
  box.querySelectorAll('[data-dec]').forEach((b) => holdStep(b, () => stepDur(+b.dataset.dec, -1)));
  box.querySelectorAll('[data-del]').forEach((btn) => {
    btn.onclick = () => {
      const cur = readSchedList(true);
      cur.splice(+btn.dataset.del, 1);
      CFG.schedules = cur;
      markSettingsDirty(); syncButtons();
    };
  });
  const add = $('btnAddSched'); if (add) add.disabled = locked || schedSlots().length >= 6;
}
function readSchedList(keepPast){
  const now = Date.now();
  const out = [];
  schedSlots().forEach((s) => {
    if (out.some((o) => o.date === s.date && o.start === s.start)) return;
    if (!keepPast && SCS.slotState(s, now) === 'past') return;
    out.push(s);
  });
  return out.slice(0, 6);
}
const PICKER_SCROLL_CLOSE_PX = 24;
let popEl = null;
const popScrollOrigins = new Map();
function popScrollTarget(target){
  return target === document || target === document.documentElement || target === document.body || target === window ? window : target;
}
function popScrollPos(target){
  return target === window ? { x: window.scrollX, y: window.scrollY } : { x: target?.scrollLeft || 0, y: target?.scrollTop || 0 };
}
function popScroll(e){
  if (!popEl) return;
  const target = popScrollTarget(e.target);
  const pos = popScrollPos(target);
  const origin = popScrollOrigins.get(target);
  if (!origin){ popScrollOrigins.set(target, pos); return; }
  if (Math.hypot(pos.x - origin.x, pos.y - origin.y) > PICKER_SCROLL_CLOSE_PX) closePicker();
}
function closePicker(){
  if (!popEl) return;
  popEl.remove(); popEl = null;
  popScrollOrigins.clear();
  document.removeEventListener('pointerdown', popOutside, true);
  window.removeEventListener('scroll', popScroll, true);
  window.removeEventListener('resize', closePicker);
  document.removeEventListener('keydown', popEsc);
}
function popOutside(e){
  if (!popEl) return;
  if (e.target.closest && e.target.closest('[data-pop-anchor]')) return;
  if (!popEl.contains(e.target)) closePicker();
}
function popEsc(e){ if (e.key === 'Escape') closePicker(); }
function openPop(anchor, key, html){
  if (popEl && popEl.dataset.for === key){ closePicker(); return null; }
  closePicker();
  popEl = document.createElement('div');
  popEl.className = 'picker-pop';
  popEl.dataset.for = key;
  popEl.innerHTML = html;
  document.body.appendChild(popEl);
  placePop(anchor);
  popScrollOrigins.set(window, popScrollPos(window));
  for (let node = anchor; node && node !== document.documentElement; node = node.parentElement) {
    popScrollOrigins.set(node, popScrollPos(node));
  }
  document.addEventListener('pointerdown', popOutside, true);
  window.addEventListener('scroll', popScroll, true);
  window.addEventListener('resize', closePicker);
  document.addEventListener('keydown', popEsc);
  return popEl;
}
function placePop(anchor){
  if (!popEl || !anchor) return;
  popEl.style.visibility = 'hidden';
  const r = anchor.getBoundingClientRect();
  const pw = popEl.offsetWidth, ph = popEl.offsetHeight;
  const x = Math.min(r.left, window.innerWidth - pw - 12);
  let y = r.bottom + 6;
  if (y + ph > window.innerHeight - 12) y = r.top - ph - 6;
  if (y < 12) y = Math.max(12, Math.min(r.bottom + 6, window.innerHeight - ph - 12));
  popEl.style.left = Math.max(12, x) + 'px';
  popEl.style.top = Math.max(0, y) + 'px';
  popEl.style.visibility = '';
}
const ID_MON = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const ID_DOW = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
function openSlotPicker(btn){
  const i = +btn.dataset.i, type = btn.dataset.pick;
  const slots = [...schedSlots()];
  const s = slots[i];
  if (!s) return;
  if (type === 'date') openDatePop(btn, i, s);
  else openTimePop(btn, i, s);
}
function commitSlots(slots, msg){
  CFG.schedules = slots.slice(0, 6);
  markSettingsDirty(); syncButtons(); updateSchedHint();
}
function openDatePop(btn, i, s){
  const today = SCS.wibDateStr();
  const cur = /^\d{4}-\d{2}-\d{2}$/.test(s.date) ? s.date : today;
  let vy = +cur.slice(0, 4), vm = +cur.slice(5, 7);
  const el = openPop(btn, i + '-date', '<div class="pk-cal"></div>');
  if (!el) return;
  const box = el.querySelector('.pk-cal');
  function draw(){
    const first = new Date(Date.UTC(vy, vm - 1, 1));
    const lead = (first.getUTCDay() + 6) % 7;
    const dim = new Date(Date.UTC(vy, vm, 0)).getUTCDate();
    let h = `<div class="pk-head"><button data-nav="-1"${vy === 2026 && vm === 1 ? ' disabled' : ''}>‹</button><b>${ID_MON[vm - 1]} ${vy}</b><button data-nav="1"${vy === 2030 && vm === 12 ? ' disabled' : ''}>›</button></div>`;
    h += '<div class="pk-dow">' + ID_DOW.map((d) => `<span>${d}</span>`).join('') + '</div><div class="pk-grid">';
    for (let k = 0; k < lead; k++) h += '<span></span>';
    for (let d = 1; d <= dim; d++){
      const iso = `${vy}-${pad2(vm)}-${pad2(d)}`;
      const dis = iso < today || iso > '2030-12-31';
      h += `<button data-day="${iso}"${dis ? ' disabled' : ''} class="${iso === s.date ? 'sel' : ''}">${d}</button>`;
    }
    h += '</div><div class="pk-foot"><button data-today>Hari ini</button><button data-close>Tutup</button></div>';
    box.innerHTML = h;
    box.querySelectorAll('[data-nav]').forEach((b) => {
      b.onclick = () => {
        vm += +b.dataset.nav;
        if (vm < 1){ vm = 12; vy--; } if (vm > 12){ vm = 1; vy++; }
        if (vy < 2026 || (vy === 2026 && vm < 1)){ vy = 2026; vm = 1; }
        if (vy > 2030 || (vy === 2030 && vm > 12)){ vy = 2030; vm = 12; }
        draw();
      };
    });
    box.querySelectorAll('[data-day]').forEach((b) => {
      b.onclick = () => {
        const arr = [...schedSlots()];
        if (!arr[i]){ closePicker(); return; }
        const day = b.dataset.day;
        arr[i] = { ...arr[i], date: day, start: clampToday(day, arr[i].start) };
        commitSlots(arr);
        closePicker();
      };
    });
    box.querySelector('[data-today]').onclick = () => {
      const arr = [...schedSlots()];
      if (!arr[i]){ closePicker(); return; }
      const day = SCS.wibDateStr();
      arr[i] = { ...arr[i], date: day, start: clampToday(day, arr[i].start) };
      commitSlots(arr);
      closePicker();
    };
    box.querySelector('[data-close]').onclick = closePicker;
    placePop(btn);
  }
  draw();
}
function openTimePop(btn, i, s){
  const today = SCS.wibDateStr();
  let curDate = /^\d{4}-\d{2}-\d{2}$/.test(s.date) ? s.date : today;
  let minH = -1, minM = 0;
  function refreshMin(){
    if (curDate <= today){
      const t = new Date(Date.now() + 60000);
      const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(t);
      const g = (x) => p.find((y) => y.type === x).value;
      minH = (+g('hour')) % 24; minM = +g('minute');
    } else { minH = -1; minM = 0; }
  }
  function addDays(iso, n){
    const p = iso.split('-').map(Number);
    return new Date(Date.UTC(p[0], p[1] - 1, p[2]) + n * 86400000).toISOString().slice(0, 10);
  }
  const parts = (s.start || '09:00').split(':');
  let hh = Math.min(23, Math.max(0, parseInt(parts[0]) || 0));
  let mi = Math.min(59, Math.max(0, parseInt(parts[1]) || 0));
  refreshMin();
  if (hh < minH || (hh === minH && mi < minM)){ hh = minH; mi = minM; }
  const el = openPop(btn, i + '-time', `<div class="pk-date" data-v="date"></div><div class="pk-time">
      <div class="pk-col"><button data-s="h" data-d="1" aria-label="Tambah jam">▲</button><input data-v="h" aria-label="Jam WIB" value="${pad2(hh)}" inputmode="numeric" maxlength="2" autocomplete="off" /><button data-s="h" data-d="-1" aria-label="Kurangi jam">▼</button><span>Jam</span></div>
      <div class="pk-sep">:</div>
      <div class="pk-col"><button data-s="m" data-d="1" aria-label="Tambah menit">▲</button><input data-v="m" aria-label="Menit WIB" value="${pad2(mi)}" inputmode="numeric" maxlength="2" autocomplete="off" /><button data-s="m" data-d="-1" aria-label="Kurangi menit">▼</button><span>Menit</span></div>
    </div>
    <div class="pk-foot"><span class="hint">24 jam • WIB</span><span><button data-close>Batal</button> <button data-ok class="btn blue small">OK</button></span></div>`);
  if (!el) return;
  const vH = el.querySelector('[data-v="h"]'), vM = el.querySelector('[data-v="m"]'), vD = el.querySelector('[data-v="date"]');
  function paintDate(){ if (vD) vD.textContent = SCS.formatIDDate(curDate) || curDate; }
  function paint(){ if (document.activeElement !== vH) vH.value = pad2(hh); if (document.activeElement !== vM) vM.value = pad2(mi); paintDate(); }
  function rollHour(d){
    if (d > 0){
      if (hh >= 23){
        const nx = addDays(curDate, 1);
        if (nx <= '2030-12-31'){ curDate = nx; hh = 0; }
      } else hh++;
    } else {
      if (hh <= 0){
        const pv = addDays(curDate, -1);
        if (pv >= today){ curDate = pv; hh = 23; }
      } else hh--;
    }
    refreshMin();
  }
  function step(which, d){
    if (which === 'h') rollHour(d);
    else {
      mi += d;
      if (mi > 59){ mi = 0; rollHour(1); }
      else if (mi < 0){ mi = 59; rollHour(-1); }
    }
    if (minH >= 0 && (hh < minH || (hh === minH && mi < minM))){ hh = minH; mi = minM; }
    paint();
  }
  function readInputs(){
    let h = parseInt((vH.value || '').replace(/\D/g, '').slice(-2), 10);
    let m = parseInt((vM.value || '').replace(/\D/g, '').slice(-2), 10);
    if (!isFinite(h)) h = hh; if (!isFinite(m)) m = mi;
    h = Math.min(23, Math.max(0, h)); m = Math.min(59, Math.max(0, m));
    if (h < minH || (h === minH && m < minM)){ h = minH; m = minM; }
    hh = h; mi = m; paint();
  }
  vH.addEventListener('change', readInputs);
  vM.addEventListener('change', readInputs);
  let repT = null, repI = null;
  function stopRep(){ clearTimeout(repT); clearInterval(repI); repT = repI = null; }
  el.querySelectorAll('[data-s]').forEach((b) => {
    const w = b.dataset.s, d = +b.dataset.d;
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      step(w, d);
      stopRep();
      repT = setTimeout(() => { repI = setInterval(() => step(w, d), 70); }, 380);
    });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => b.addEventListener(ev, stopRep));
    b.addEventListener('click', e => { stopRep(); if (e.detail === 0) step(w, d); });
  });
  el.querySelector('[data-close]').onclick = () => { stopRep(); closePicker(); };
  el.querySelector('[data-ok]').onclick = () => {
    stopRep();
    readInputs();
    const arr = [...schedSlots()];
    if (!arr[i]){ closePicker(); return; }
    arr[i] = { ...arr[i], date: curDate, start: pad2(hh) + ':' + pad2(mi) };
    commitSlots(arr);
    closePicker();
  };
}
function syncButtons(){
  if (typeof closePicker === 'function') closePicker();
  $('btnAuto').classList.toggle('active', CFG.mode==='auto');
  $('btnManual').classList.toggle('active', CFG.mode==='manual');
  $('btnAuto').setAttribute('aria-pressed', String(CFG.mode==='auto'));
  $('btnManual').setAttribute('aria-pressed', String(CFG.mode==='manual'));
  $('btnSprayOn').disabled = $('btnSprayOff').disabled = !hasAccess('operate') || CFG.mode!=='manual' || !controlLoaded || !fbConnected || !sensorView.online || !transportConnected;
  $('btnManual').disabled = !hasAccess('operate') || !fbConnected || !controlLoaded || !transportConnected || !sensorView.online || savingSettings;
  $('btnAuto').disabled = $('btnManual').disabled || !firmwareReady() || (appliedCfg.mode !== 'auto' && !hasAccess('settings'));
  if (autoSetupOpen && (!hasAccess('settings') || !hasAccess('operate'))) closeAutoSetup();
  const locked = settingsLocked();
  const src = curAutoSrc();
  const isThresh = src === 'threshold';
  $('basisTemperature').checked = isThresh && CFG.controlBasis === 'temperature';
  $('basisThi').checked = isThresh && CFG.controlBasis === 'thi';
  $('srcSchedule').checked = !isThresh;
  $('basisTemperature').disabled = $('basisThi').disabled = $('srcSchedule').disabled = locked;
  ['inMaxCycles','inMaxDur','inCooldown'].forEach(id => { $(id).disabled = locked; });
  $('inThreshold').disabled = $('rangeThreshold').disabled = locked || !isThresh;
  $('btnSaveCfg').disabled = locked || !isThresh && !scheduleReady();
  $('btnResetCfg').disabled = !canResetSettings();
  $('btnResetCfg').hidden = CFG.mode !== 'auto' || autoSetupOpen;
  $('btnAutoSetupCancel').hidden = !autoSetupOpen;
  $('btnAutoSetupCancel').disabled = savingSettings;
  $('controlHint').textContent = autoSetupOpen ? 'Pilih threshold atau jadwal. Mode otomatis aktif setelah pengaturan diterapkan.' : CFG.mode === 'auto' ? 'Perubahan berlaku setelah disimpan.' : 'Mode manual aktif. Memilih Otomatis membuka pengaturan ini untuk diatur dan diterapkan lebih dulu.';
  $('btnSaveCfg').textContent = savingSettings ? (autoSetupOpen ? 'Mengaktifkan otomatis…' : 'Menyimpan pengaturan…') : !fbConnected ? 'Masuk untuk mengatur' : !controlLoaded ? 'Menunggu pengaturan perangkat' : locked ? 'Pengaturan terkunci' : autoSetupOpen ? 'Terapkan dan aktifkan otomatis' : 'Simpan pengaturan';
  $('btnSaveCfg').setAttribute('aria-busy', String(savingSettings));
  const thi=CFG.controlBasis==='thi';
  for(const id of ['inThreshold','rangeThreshold']){ $(id).min=thi ? 0 : -55; $(id).max=thi ? 120 : 125; $(id).value=CFG.threshold; }
  $('thresholdInputLabel').textContent=`Threshold semprot ${basisName(CFG)}${thi ? ' (indeks)' : ' (°C)'}`;
  $('scheduleTitle').textContent='Jendela jadwal (maks 6×)';
  $('controlBasisHint').textContent = isThresh
    ? `Profil ${basisName(CFG)} berjalan sepanjang waktu memakai ${thi ? 'suhu dan kelembapan' : 'suhu'} terbaru. Batas harian dipakai bersama.`
    : 'Sprinkler menyala sesuai jendela waktu WIB tanpa threshold suhu atau THI.';
  $('basisTemperatureHint').textContent = 'Minimal 1 DS terbaca · sepanjang waktu';
  $('basisThiHint').textContent = 'Minimal 1 DS + 1 DHT terbaca · sepanjang waktu';
  $('inMaxDur').value = CFG.maxDuration / 60; $('inCooldown').value = CFG.cooldown / 60; $('inMaxCycles').value = CFG.maxCyclesPerDay;
  $('protectionTitle').textContent = isThresh ? 'Threshold & proteksi' : 'Durasi & proteksi';
  $('threshGroup').style.display = isThresh ? '' : 'none';
  $('cycleHelp').textContent = isThresh
    ? 'Threshold memulai semprot. Durasi habis atau sensor tidak tersedia bisa menghentikannya. Cooldown mulai setelah semprot otomatis berhenti.'
    : 'Mulai dalam jendela jadwal tanpa threshold. Berhenti saat durasi habis atau jendela berakhir. Cooldown mulai setelah semprot otomatis berhenti.';
  $('controlSaveNote').textContent = isThresh ? 'Mode threshold memakai pembacaan sensor terkini.' : 'Mode jadwal memakai waktu WIB perangkat.';
  $('schedGroup').style.display = isThresh ? 'none' : '';
  renderSchedList();
  updateSchedHint();
  updateModeInfo();
}
async function setMode(mode){
  if (!hasAccess('operate') || !fbConnected || !controlLoaded || !transportConnected || !sensorView.online || (mode==='auto' && !firmwareReady())){
    $('settingsStatus').textContent='Perangkat harus terhubung sebelum mode dapat diubah.'; return;
  }
  const revision=accessRevision;
  try { await SCSFirebase.pushControl({mode}); if(revision!==accessRevision)return; CFG.mode=mode; saveCfg(); syncButtons(); }
  catch { if(revision===accessRevision)$('settingsStatus').textContent='Perubahan mode gagal dikirim.'; }
}
function openAutoSetup(){
  if (!hasAccess('operate') || !hasAccess('settings') || !fbConnected || !controlLoaded || !transportConnected || !sensorView.online || !firmwareReady()) return;
  CFG=SCSControl.normalize(appliedCfg); settingsDirty=false; saveCfg();
  autoSetupOpen=true;
  autoSetupReturnFocus=document.activeElement;
  $('autoSetupBox').append(document.querySelector('.control-card'));
  $('autoSetupOverlay').hidden=false;
  $('settingsStatus').textContent='';
  syncButtons(); renderSensors(); drawChart();
  $('autoSetupBox').querySelector('input:checked:not(:disabled)')?.focus();
}
function closeAutoSetup(applied=false){
  if (!autoSetupOpen) return;
  autoSetupOpen=false;
  $('autoSetupOverlay').hidden=true;
  document.querySelector('.settings-section').append(document.querySelector('.control-card'));
  if (!applied){ CFG=SCSControl.normalize(appliedCfg); settingsDirty=false; saveCfg(); $('settingsStatus').textContent=''; }
  syncButtons(); renderSensors(); drawChart();
  if (autoSetupReturnFocus?.isConnected) autoSetupReturnFocus.focus();
  autoSetupReturnFocus=null;
}
$('btnAuto').onclick = ()=> appliedCfg.mode === 'auto' ? setMode('auto') : openAutoSetup();
$('btnAutoSetupCancel').onclick = ()=> closeAutoSetup();
$('autoSetupOverlay').addEventListener('pointerdown', (e) => { if (e.target === $('autoSetupOverlay') && !savingSettings) closeAutoSetup(); });
$('btnManual').onclick = ()=>setMode('manual');
$('btnSprayOn').onclick = ()=> setSprinkler(true, 'tombol manual');
$('btnSprayOff').onclick = ()=> setSprinkler(false, 'tombol manual');
async function fbPushControl(submitted=SCSControl.normalize(SCSControl.capture(CFG)), { mode=null, event=null } = {}){
  if (!hasAccess('settings') || !fbConnected || !controlLoaded || !transportConnected || !firmwareReady() || !window.SCSFirebase){
    $('settingsStatus').textContent='Belum dikirim: perangkat belum terhubung. Coba lagi saat status TERHUBUNG.'; return;
  }
  if (submitted.autoSrc === 'schedule' && !scheduleReady()){
    $('settingsStatus').textContent='Belum dikirim: perbarui firmware ESP kanan untuk jadwal tanpa threshold.'; return;
  }
  const revision=accessRevision;
  savingSettings=true; syncButtons();
  try {
    await SCSFirebase.pushControl({ ...SCSAccess.settingsPayload(SCSControl.toFirebase(submitted)), ...(mode ? { mode } : {}) });
    if(revision!==accessRevision)return;
    submitted.mode=mode || appliedCfg.mode;
    appliedCfg=submitted; CFG=SCSControl.normalize(submitted); settingsDirty=false; saveCfg();
    $('settingsStatus').textContent=window.SCS_SYNTHETIC ? `Profil ${basisName(submitted)} diterapkan pada simulasi lokal. Tidak dikirim ke Firebase atau perangkat.` : `Profil ${basisName(submitted)} tersimpan. Menunggu laporan perangkat untuk memastikan penerapan.`;
    pushEvent(event || (submitted.autoSrc==='schedule' ? `Pengaturan ${basisName(submitted)}: sesuai jadwal` : `Pengaturan ${basisName(submitted)}: threshold ${submitted.threshold}${basisUnit(submitted)}`));
    return true;
  } catch {
    if(revision!==accessRevision)return;
    CFG=SCSControl.normalize(submitted); settingsDirty=true; saveCfg();
    $('settingsStatus').textContent=mode ? 'Gagal menerapkan. Mode tetap manual; coba lagi.' : 'Gagal menyimpan. Perubahan belum diterapkan; coba lagi.';
  }
  finally { savingSettings=false; syncButtons(); refreshTelemetry(); drawChart(); }
}
function updateModeInfo(){
  const el = $('modeInfo'); if (!el) return;
  const cfg=appliedCfg;
  if (cfg.mode !== 'auto'){
    el.textContent = 'Manual menyala sampai dimatikan, termasuk saat internet putus. Durasi, cooldown, dan batas harian otomatis tidak membatasi manual. Uji tanpa beban AC dahulu.';
    return;
  }
  const start = cfg.autoSrc==='schedule'
    ? (legacyScheduleFirmware() ? 'Firmware lama: jadwal masih memerlukan threshold. Perbarui firmware untuk jadwal tanpa threshold.' : 'Mulai sesuai jadwal WIB, tanpa threshold.')
    : `Mulai saat ${basisName(cfg)} ≥ ${cfg.threshold.toFixed(1)}${basisUnit(cfg)}. Tanpa pembacaan sensor, otomatis mati.`;
  el.textContent=`${start} Semprot maksimal ${cfg.maxDuration / 60} menit, cooldown ${cfg.cooldown / 60} menit setelah semprot otomatis berhenti, maksimal ${cfg.maxCyclesPerDay} mulai per hari WIB.`;
}
function updateSchedHint(){
  const el = $('schedHint'); if (!el) return;
  if (curAutoSrc() === 'threshold'){ el.textContent = ''; el.style.display = 'none'; return; }
  el.style.display = '';
  const slots = schedSlots();
  if (legacyScheduleFirmware()){ el.textContent = 'Jadwal tanpa threshold memerlukan firmware ESP kanan yang baru. Pengaturan jadwal belum dapat diterapkan.'; return; }
  if (!slots.length){ el.textContent = 'Belum ada jadwal. Tambahkan minimal satu.'; return; }
  const now = Date.now();
  const run = SCS.anyScheduleActive(now, slots);
  const nx = SCS.nextSchedule(now, slots);
  const daftar = slots.map((s) => SCS.formatIDSlot(s)).join(', ');
  el.textContent = `${slots.length} jendela: ${daftar}. ` + (run ? 'Jendela sedang aktif.' : (nx ? `Berikutnya ${SCS.formatIDSlot(nx)}.` : ''));
}
let fbTries = 0, authResolved=false, sessionWaitTimer=null;
function sessionStatus(message, failed=false){
  if (authResolved) return;
  $('sessionMessage').textContent=message;
  $('sessionPanel').setAttribute('aria-busy',String(!failed));
  if (failed) $('sessionPanel').dataset.failed=''; else delete $('sessionPanel').dataset.failed;
  $('appShell').dataset.state=failed ? 'failed' : 'loading';
  $('appShell').setAttribute('aria-busy',String(!failed));
  $('sessionRetry').hidden=!failed;
}
function sessionFailed(){
  sessionStatus('Sesi belum dapat diperiksa. Periksa koneksi internet lalu coba muat ulang.',true);
}
function setFbStatus(msg, kind){
  const el = $('fbStatus'); if (!el) return;
  el.textContent = msg || '';
  el.dataset.kind = kind || 'login';
  if (!authResolved && msg) sessionStatus(kind==='err' ? 'Sesi belum dapat diperiksa. Periksa koneksi internet lalu coba muat ulang.' : msg,kind==='err');
  const notice=$('connectionNotice');
  notice.textContent=kind==='err' && fbConnected ? msg : '';
  notice.hidden=!notice.textContent;
}
function accountNameOf(email){
  if (typeof email !== 'string') return 'Pengelola';
  const at=email.indexOf('@');
  return at > 0 ? email.slice(0,at).trim() || 'Pengelola' : 'Pengelola';
}
function setAuthView(ok, email=''){
  authResolved=true;
  clearTimeout(sessionWaitTimer);
  $('sessionPanel').hidden=true;
  delete $('sessionPanel').dataset.failed;
  $('sessionRetry').hidden=true;
  $('sessionPanel').setAttribute('aria-busy','false');
  $('appShell').dataset.state=ok ? 'ready' : 'loading';
  $('appShell').setAttribute('aria-busy','false');
  if (!ok){ closeSide(); closePicker(); closeConfirm(false); }
  const nextView=ok ? $('appShell') : $('authPanel');
  if (nextView.hidden){ nextView.classList.remove('view-in'); void nextView.offsetWidth; nextView.classList.add('view-in'); }
  $('appShell').hidden=!ok;
  $('appShell').inert=!ok;
  $('authPanel').hidden=ok;
  $('authPanel').inert=ok;
  $('btnLogout').hidden=!ok;
  $('accountEmail').textContent=ok ? email || 'Akun terautentikasi' : 'Akun terautentikasi';
  $('profileEmail').textContent=ok ? email : '';
  $('profileMenu').hidden=true;
  $('profileBtn').setAttribute('aria-expanded','false');
  const name=ok ? accountNameOf(email) : 'Pengelola';
  $('greetingName').textContent=name.charAt(0).toUpperCase()+name.slice(1);
  $('accountName').textContent=name;
  $('accountName').title=name;
  const initial=Array.from(name)[0].toUpperCase();
  $('accountAvatar').textContent=initial;
  const avatar=document.querySelector('.topbar-avatar');
  avatar.textContent=initial;
  avatar.setAttribute('aria-label', `Buka profil ${name}`);
  if (ok){
    let page='dash';
    try { page=localStorage.getItem('scs_page') || 'dash'; } catch {}
    showPage(page);
    requestAnimationFrame(drawChart);
    $('mainContent').focus({preventScroll:true});
  } else {
    document.title='Masuk — COSTMOSYS';
    $('connectionNotice').hidden=true;
    $('loginPassword').value='';
    $('loginPassword').type='password';
    $('togglePassword').setAttribute('aria-pressed','false');
    $('togglePassword').setAttribute('aria-label','Tampilkan password');
    $('loginEmail').focus({preventScroll:true});
  }
}
function fbConnect(){
  $('btnLogin').disabled=true;
  if (!window.SCSFirebase){
    fbTries++;
    setFbStatus(fbTries > 12
      ? 'SDK login belum termuat. Periksa internet dan akses gstatic.com, lalu muat ulang. Untuk preview lokal, gunakan http://localhost, bukan file://.'
      : 'Memuat Firebase SDK…', fbTries>12 ? 'err' : 'sim');
    setTimeout(()=>{ if (!fbConnected) fbConnect(); }, 800);
    return;
  }
  setFbStatus('Menghubungkan ke Firebase…', 'sim');
  SCSFirebase.connect({
    onAccess: record=>{
      telemetryResolved=false;herdResolved=false;herdFailed=false;herdDays=null;
      accessRevision++;
      accessState=SCSAccess.normalize(record);window.smartcowAccess=accessState;
      closePicker();closeConfirm(false);
      controlLoaded=false;settingsDirty=false;telemetry=null;lastUpdate=null;history=[];chartLogs=[];logs=[];events=[];
      $('settingsStatus').textContent='';
      sprinklerOn=false;
      localStorage.removeItem('scs_logs');localStorage.removeItem('scs_events');localStorage.removeItem('scs_hist');
      renderLogs();renderEvents();refreshTelemetry();drawChart();
      applyAccessView();window.SCSAdmin?.sync();window.SCSOta?.sync(selectedPage==='ota');
    },
    onStatus: (msg, kind)=>{ setFbStatus(msg, kind); setConn(kind); },
    onTransport: (online)=>{ transportConnected=online; syncButtons(); refreshTelemetry(); },
    onAuthError: ()=>{ sessionFailed(); setFbStatus('Sesi tidak dapat diperiksa. Periksa koneksi lalu muat ulang.','err'); },
    onAuth: (ok, email)=>{
      fbConnected=ok;
      $('btnLogin').disabled=false;
      setAuthView(ok, email);
      if(!ok){accessState=null;window.smartcowAccess=null;window.SCSAdmin?.sync();}
      applyAccessView();
      if (!ok){ controlLoaded=false; settingsDirty=false; telemetry=null; telemetryResolved=false; herdResolved=false; herdFailed=false; herdDays=null; transportConnected=false; lastUpdate=null; history=[]; chartLogs=[]; logs=[]; events=[]; sprinklerOn=false; renderLogs(); renderEvents(); renderHerd(); drawChart(); }
      setFbStatus(ok ? '' : 'Masuk dengan akun Firebase yang sudah ada.', 'login'); syncButtons(); refreshTelemetry();
    },
    onControl: (ctl)=>{
      if (!fbConnected || !hasAccess('monitor')) return;
      if (!ctl){ controlLoaded=false; syncButtons(); refreshTelemetry(); drawChart(); return; }
      controlLoaded=true;
      appliedCfg=SCSControl.fromFirebase(ctl);
      if (!settingsDirty && !savingSettings) CFG=SCSControl.normalize(appliedCfg);
      else CFG.mode=appliedCfg.mode;
      saveCfg(); syncButtons(); refreshTelemetry(); renderLogs(); drawChart();
    },
    onTelemetry: (p)=>{
      if (fbConnected && hasAccess('monitor')) telemetryResolved=true;
      if (!fbConnected || !hasAccess('monitor')) return;
      onNewData(p);
      if (sensorView.ssr !== null){
        sprinklerOn=sensorView.ssr===1;
        renderSprinkler();
      }
    },
    onSeedLogs: (rows)=>{ if (!fbConnected || !hasAccess('monitor')) return; chartLogs = rows.slice().reverse(); logs = SCS.pruneLogs(rows, 120); localStorage.setItem('scs_logs', JSON.stringify(logs)); renderLogs(); drawChart(); if (selectedPage === 'herd') renderCowStalls(herdState(), selectedHerdDay); },
    onEvents: (rows)=>{ if (!fbConnected || !hasAccess('monitor')) return; events=rows; renderEvents(); },
    onHerd: (days)=>{
      if (!fbConnected || !hasAccess('monitor')) return;
      herdResolved=true; herdFailed=days===null; herdDays=days;
      renderHerd(); renderConditions();
    }
  })
    .catch((e)=>{ sessionFailed(); setFbStatus('Firebase: ' + e.message, 'err'); setConn('err'); });
}
function setConn(kind){
  const b = $('connBadge');
  b.dataset.busy = String(kind==='sim');
  if (kind==='sim'){ b.textContent='MENGHUBUNGKAN…'; b.className='badge sim'; }
  if (kind==='live'){ b.textContent='TERHUBUNG'; b.className='badge live'; }
  if (kind==='err'){ b.textContent='KONEKSI GAGAL'; b.className='badge err'; }
  if (kind==='offline'){ b.textContent='OFFLINE / DATA LAMA'; b.className='badge offline'; }
  if (kind==='login'){ b.textContent='PERLU LOGIN'; b.className='badge sim'; }
}

$('loginForm').onsubmit = async (e)=>{
  e.preventDefault(); $('btnLogin').disabled=true; $('btnLogin').setAttribute('aria-busy','true'); $('loginButtonText').textContent='Memeriksa akun…'; setFbStatus('Memeriksa akun…','login');
  try { await SCSFirebase.login($('loginEmail').value.trim(),$('loginPassword').value); $('loginPassword').value=''; }
  catch { setFbStatus('Login gagal. Periksa email/password dan koneksi internet.','err'); }
  finally { $('btnLogin').disabled=false; $('btnLogin').setAttribute('aria-busy','false'); $('loginButtonText').textContent='Masuk ke dashboard'; }
};
$('togglePassword').onclick=()=>{
  const show=$('loginPassword').type==='password';
  $('loginPassword').type=show ? 'text' : 'password';
  $('togglePassword').setAttribute('aria-pressed', String(show));
  $('togglePassword').setAttribute('aria-label', show ? 'Sembunyikan password' : 'Tampilkan password');
};
$('btnLogout').onclick=async()=>{
  $('btnLogout').disabled=true;
  try { await SCSFirebase.logout(); }
  catch { setFbStatus('Gagal keluar. Periksa koneksi dan coba lagi.', 'err'); }
  finally { $('btnLogout').disabled=false; }
};

function readSettingsInputs(){
  const fields=[['inThreshold','threshold',CFG.controlBasis==='thi' ? 0 : -55,CFG.controlBasis==='thi' ? 120 : 125],
    ['inMaxDur','maxDuration',1,10800],['inCooldown','cooldown',0,86400],['inMaxCycles','maxCyclesPerDay',1,100]];
  for(const [id,key,min,max] of fields){
    if (key === 'threshold' && CFG.autoSrc === 'schedule') continue;
    const value=Number($(id).value) * (key==='maxDuration' || key==='cooldown' ? 60 : 1);
    if($(id).value.trim() && Number.isFinite(value)){
      const bounded=Math.max(min,Math.min(max,value));
      CFG[key]=key==='threshold' ? bounded : Math.round(bounded);
    }
  }
}
$('rangeThreshold').oninput = e => { $('inThreshold').value = e.target.value; readSettingsInputs(); markSettingsDirty(); };
$('inThreshold').oninput = e => { $('rangeThreshold').value = e.target.value; readSettingsInputs(); markSettingsDirty(); };
for(const id of ['inMaxCycles','inMaxDur','inCooldown']) $(id).oninput=()=>{readSettingsInputs();markSettingsDirty();};
function changeBasis(basis){ readSettingsInputs(); CFG=SCSControl.selectBasis(CFG,basis); CFG.autoSrc='threshold'; markSettingsDirty(); syncButtons(); }
$('basisTemperature').onchange=()=>changeBasis('temperature');
$('basisThi').onchange=()=>changeBasis('thi');
$('srcSchedule').onchange = () => { readSettingsInputs(); CFG.autoSrc = 'schedule'; markSettingsDirty(); syncButtons(); };
$('btnSaveCfg').onclick = async ()=>{
  const fields = curAutoSrc() === 'threshold' ? ['inThreshold','inMaxDur','inCooldown','inMaxCycles'] : ['inMaxDur','inCooldown','inMaxCycles'];
  for (const id of fields) if (!$(id).reportValidity()) return;
  CFG.autoSrc = $('srcSchedule').checked ? 'schedule' : 'threshold';
  readSettingsInputs();
  CFG.schedules = readSchedList();
  saveCfg(); syncButtons(); renderSensors(); drawChart();
  const mode = autoSetupOpen ? 'auto' : null;
  const lines = unusualLines(CFG);
  let submitted, event = mode ? `Mode otomatis diaktifkan: ${CFG.autoSrc==='schedule' ? 'sesuai jadwal WIB' : `${basisName(CFG)} threshold ${CFG.threshold}${basisUnit(CFG)}`}` : null;
  if (lines.length){
    const keep = mode ? 'Tetap terapkan' : 'Tetap simpan';
    const choice = await askConfirm('Pengaturan di luar rentang umum', unusualMessage(lines, `Pilih ${keep} jika nilai ini memang disengaja.`), { yes: 'Reset ke default', alt: keep, tone: 'blue' });
    if (!choice) return;
    if (choice === true){ submitted = SCSControl.resetDefaults(CFG); event = `Pengaturan direset ke default (${resetSummary})${mode ? ' lalu mode otomatis diaktifkan' : ''}`; }
  }
  if (await fbPushControl(submitted, { mode, event }) && mode) closeAutoSetup(true);
};
$('btnResetCfg').onclick = async ()=>{
  readSettingsInputs();
  CFG.schedules = readSchedList();
  const confirmed = await askConfirm('Reset pengaturan ke default?', `Threshold dan proteksi kedua profil menjadi: ${resetSummary}. Dasar kontrol, sumber otomatis, dan jadwal tidak berubah.`, { yes: 'Reset', tone: 'blue' });
  if (confirmed) fbPushControl(SCSControl.resetDefaults(CFG), { event: `Pengaturan direset ke default (${resetSummary})` });
};
$('btnAddSched').onclick = ()=>{
  const cur = readSchedList(true);
  if (cur.length >= 6) return;
  let ndate, ns;
  if (!cur.length){
    const t = SCS.wibDateStr(), p = t.split('-').map(Number);
    ndate = new Date(Date.UTC(p[0], p[1] - 1, p[2]) + 86400000).toISOString().slice(0, 10);
    ns = '09:00';
  } else {
    const last = cur[cur.length - 1];
    const h = SCS.hmToMin(last.start);
    const nh = isFinite(h) ? (h + 60) % 1440 : 9 * 60;
    ndate = last.date;
    if (isFinite(h) && nh <= h){
      const p = last.date.split('-').map(Number);
      ndate = new Date(Date.UTC(p[0], p[1] - 1, p[2]) + 86400000).toISOString().slice(0, 10);
    }
    ns = `${String(Math.floor(nh / 60)).padStart(2, '0')}:${String(nh % 60).padStart(2, '0')}`;
  }
  CFG.schedules = [...cur, { date: ndate, start: ns, dur: 10 }];
  markSettingsDirty(); syncButtons();
};

function mobileNavigation(){ return window.matchMedia('(max-width: 980px)').matches; }
function reducedMotion(){ return window.matchMedia('(prefers-reduced-motion: reduce)').matches; }
let sideOverlayTimer=null;
function syncScrollLock(){
  const drawer=$('sidebar').classList.contains('open') && mobileNavigation();
  document.body.style.overflow=drawer ? 'hidden' : '';
  document.querySelector('.workspace').inert=drawer;
}
function setSide(open){
  open=!!open && fbConnected;
  var sb = $('sidebar'); if (!sb) return;
  const wasOpen=sb.classList.contains('open');
  sb.classList.toggle('open',open);
  $('appShell').classList.toggle('sidebar-open',open);
  sb.setAttribute('aria-hidden',String(!open));
  sb.inert=!open;
  $('menuBtn').setAttribute('aria-expanded',String(open));
  $('menuBtn').setAttribute('aria-label',open ? 'Tutup navigasi' : 'Buka navigasi');
  const drawer=open && mobileNavigation();
  clearTimeout(sideOverlayTimer);
  const overlay=$('sideOverlay');
  if (drawer){
    overlay.hidden=false;
    void overlay.offsetWidth;
    overlay.classList.add('show');
  } else {
    overlay.classList.remove('show');
    if (!fbConnected || reducedMotion()) overlay.hidden=true;
    else sideOverlayTimer=setTimeout(()=>{ if (!$('sidebar').classList.contains('open') || !mobileNavigation()) overlay.hidden=true; },300);
  }
  syncScrollLock();
  if (drawer && (!wasOpen || document.querySelector('.workspace').contains(document.activeElement))) requestAnimationFrame(()=>{
    if (fbConnected && sb.classList.contains('open') && mobileNavigation()) $('sideClose').focus();
  });
  requestAnimationFrame(drawChart);
}
function openSide(){ closePicker(); setSide(true); }
function closeSide(){ const wasOpen=$('sidebar').classList.contains('open'); setSide(false); if(wasOpen && fbConnected) $('menuBtn').focus(); }
let selectedPage='dash';
function applyAccessView(){
  const loading=!authResolved,monitor=hasAccess('monitor'),admin=hasAccess('admin');
  $('adminNav').hidden=$('profileAdmin').hidden=$('otaNav').hidden=!admin;
  $('profileRole').textContent=admin?'Admin':accessState?.enabled?'User':'Akses belum aktif';
  document.querySelectorAll('[data-permission]').forEach(n=>{n.hidden=!loading&&!hasAccess(n.dataset.permission);});
  document.querySelectorAll('.side-link[data-page]').forEach(n=>{if(n.dataset.page!=='admin'&&n.dataset.page!=='ota')n.hidden=!loading&&n.dataset.page!=='dash'&&!monitor;});
  $('accessNotice').textContent=accessState?.enabled?'Akun ini belum memiliki izin Kandang A. Hubungi Admin.':'Akses Kandang A belum aktif. Hubungi Admin untuk mendapatkan izin.';
  if(!loading&&((selectedPage==='admin'||selectedPage==='ota')&&!admin || ['log','event','herd'].includes(selectedPage)&&!monitor))selectedPage='dash';
  document.querySelectorAll('main.container > section').forEach(n=>{
    let permitted=true;
    if(n.id==='accessNotice')permitted=!loading&&!monitor;
    else if(n.dataset.page==='admin'||n.dataset.page==='ota')permitted=admin;
    else if(n.matches('.summary-grid,.command-grid,.insights-grid,.cond-section,.live-cam-section,.settings-section') || ['log','event','herd'].includes(n.dataset.page))permitted=loading||monitor;
    n.hidden=!permitted || (!!n.dataset.page&&n.dataset.page!==selectedPage);
    n.style.display=n.hidden?'none':'';
  });
  document.querySelectorAll('.side-link[data-page]').forEach(b=>{b.classList.toggle('active',b.dataset.page===selectedPage);if(b.dataset.page===selectedPage)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');});
  if(fbConnected){document.title=`${PAGE_TITLES[selectedPage]} — COSTMOSYS`;$('pageBreadcrumb').textContent=PAGE_TITLES[selectedPage];}
  syncHerdExportControls();
  syncLogExportControls();
  liveCamController?.sync();
}
function showPage(p){
  if (!['log','event','herd','admin','ota'].includes(p)) p = 'dash';
  if((p==='admin'||p==='ota')&&!hasAccess('admin') || ['log','event','herd'].includes(p)&&!hasAccess('monitor'))p='dash';
  selectedPage=p;
  let pageIndex=0;
  document.querySelectorAll('main.container > section').forEach((s) => {
    var show = (!s.dataset.page || s.dataset.page === p);
    if (show){
      s.style.display = '';
      s.classList.remove('page-in');
      s.style.setProperty('--page-delay',`${Math.min(pageIndex++ * 40,160)}ms`);
      void s.offsetWidth;
      s.classList.add('page-in');
    } else {
      s.classList.remove('page-in');
      s.style.display = 'none';
    }
  });
  document.querySelectorAll('.side-link[data-page]').forEach((b) => { b.classList.toggle('active', b.dataset.page === p); if(b.dataset.page===p) b.setAttribute('aria-current','page'); else b.removeAttribute('aria-current'); });
  applyAccessView();
  document.title = `${PAGE_TITLES[p]} — COSTMOSYS`;
  if(fbConnected)try { localStorage.setItem('scs_page', p); } catch {}
  closeSide();
  window.scrollTo(0, 0);
  if(fbConnected) $('mainContent').focus({preventScroll:true});
  if (p === 'dash' && typeof drawChart === 'function') drawChart();
  if (p === 'ota') window.SCSOta?.sync(true);
}
applyTheme(curTheme());
$('themeBtn').onclick = (e)=> applyTheme((themeTarget ?? curTheme()) === 'light' ? 'dark' : 'light', e.currentTarget);
$('menuBtn').addEventListener('click', ()=>{ if ($('sidebar').classList.contains('open')) closeSide(); else openSide(); });
$('sideClose').addEventListener('click', (e) => { e.stopPropagation(); closeSide(); });
$('sideOverlay').addEventListener('click', closeSide);
document.addEventListener('click', (e) => {
  if (e.target && e.target.closest && e.target.closest('#sideClose')) closeSide();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape'){
    if (selectedStallId && selectedPage === 'herd'){
      const returnId = selectedStallId;
      selectedStallId = null;
      renderCowStalls(herdState(), selectedHerdDay);
      document.querySelector(`.cow-stall-card[data-stall-id="${returnId}"]`)?.focus();
      return;
    }
    const confirmOpen = !$('confirmOverlay').hidden, pickerOpen = !!popEl;
    closeSide(); closeConfirm(false); closePicker();
    if (autoSetupOpen && !confirmOpen && !pickerOpen && !savingSettings) closeAutoSetup();
  }
  if (e.key === 'Tab'){
    const modal = !$('confirmOverlay').hidden ? $('confirmOverlay') : autoSetupOpen ? $('autoSetupOverlay') : mobileNavigation() && $('sidebar').classList.contains('open') ? $('sidebar') : null;
    if (!modal) return;
    const focusable=[...modal.querySelectorAll('button:not(:disabled), a[href], input:not(:disabled)')].filter(el=>el.getClientRects().length);
    const first=focusable[0], last=focusable.at(-1);
    if(e.shiftKey && document.activeElement===first){ e.preventDefault(); last.focus(); }
    else if(!e.shiftKey && document.activeElement===last){ e.preventDefault(); first.focus(); }
  }
});
$('confirmYes').onclick = () => closeConfirm(true);
$('confirmAlt').onclick = () => closeConfirm('alt');
$('confirmNo').onclick = () => closeConfirm(false);
$('confirmOverlay').addEventListener('pointerdown', (e) => { if (e.target === $('confirmOverlay')) closeConfirm(false); });
document.querySelectorAll('.side-link[data-page]').forEach((b) => { b.addEventListener('click', () => showPage(b.dataset.page)); });
const formatLiveTime = ts => new Date(ts).toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).replace(/\./g, ':') + ' WIB';
function renderLiveCam(state){
  latestLiveCamStatus = state?.status || null;
  $('liveCamSynthetic').hidden = !window.SCS_SYNTHETIC;
  setPill('liveCamPill', state.pillText, state.pillKind);
  $('liveCamStage').dataset.state = state.streamLoaded ? 'live' : state.mode;
  const img = $('liveCamImg');
  if (state.streamUrl){
    img.hidden = false;
    if (img.getAttribute('src') !== state.streamUrl) img.setAttribute('src', state.streamUrl);
  } else {
    img.hidden = true;
    if (img.hasAttribute('src')) img.removeAttribute('src');
  }
  $('liveCamFallbackTitle').textContent = state.message || 'Kamera live tidak tersedia';
  $('liveCamFallbackDetail').textContent = state.detail || '';
  const allowed = Boolean(fbConnected && hasAccess('monitor'));
  const toggleBtn = $('btnLiveCamToggle');
  toggleBtn.disabled = !allowed;
  toggleBtn.textContent = state.paused ? 'Lanjutkan' : 'Jeda';
  toggleBtn.setAttribute('aria-pressed', String(state.paused));
  $('btnLiveCamRetry').disabled = !allowed;
  const parts = SCSLiveCamera.formatStatusParts(state.status, formatLiveTime);
  $('liveCamConnText').textContent = parts.connText;
  $('liveCamCounts').textContent = parts.countsText;
  $('liveCamFps').textContent = parts.fpsText;
  $('liveCamUpdated').textContent = parts.updatedText;
  if (selectedPage === 'herd'){
    const feed = herdState();
    renderCameraCounts(feed);
    renderCowStalls(feed, selectedHerdDay);
  }
}
var liveCamController = SCSLiveCamera.createController({
  baseUrl: () => window.SCS_SYNTHETIC?.liveBaseUrl ?? LIVE_CAMERA_BASE_URL,
  getToken: forceRefresh => window.SCSFirebase?.getIdToken ? window.SCSFirebase.getIdToken(forceRefresh) : Promise.resolve(null),
  isSignedIn: () => Boolean(fbConnected && hasAccess('monitor')),
  isPanelVisible: () => selectedPage === 'herd' && !$('liveCamSection').hidden,
  isDocumentVisible: () => document.visibilityState !== 'hidden',
  onState: renderLiveCam
});
$('liveCamImg').addEventListener('load', () => liveCamController.onStreamLoad());
$('liveCamImg').addEventListener('error', () => liveCamController.onStreamError());
$('btnLiveCamToggle').addEventListener('click', () => liveCamController.setPaused(!liveCamController.isPaused()));
$('btnLiveCamRetry').addEventListener('click', () => liveCamController.retry());
document.addEventListener('visibilitychange', () => liveCamController.sync());
window.addEventListener('pagehide', () => liveCamController.destroy());
history=[]; chartLogs=[]; logs=[]; events=[];
renderLegend(); buildLogHead(); syncButtons(); renderSensors(); renderLogs(); renderEvents(); drawChart(); renderSprinkler(); renderHerd(); renderConditions();
try { showPage(localStorage.getItem('scs_page') || 'dash'); } catch { showPage('dash'); }
document.title='Memuat — COSTMOSYS';
$('localPreviewNotice').hidden=!['localhost','127.0.0.1','::1','[::1]'].includes(location.hostname);
window.addEventListener('resize',()=>setSide($('sidebar').classList.contains('open') && mobileNavigation()));
sessionWaitTimer=setTimeout(sessionFailed,15000);
fbConnect();
setInterval(refreshTelemetry,1000);
setInterval(() => { updateSchedHint(); updateModeInfo(); }, 30000);
