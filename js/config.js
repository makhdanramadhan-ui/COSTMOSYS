const LIVE_CAMERA_BASE_URL = 'https://desktop-stbes5q.tail0c62af.ts.net';
const WEATHER_FALLBACK = Object.freeze({ apiKey: '38b3d4b28cc9bd53ae0431bef0d780c6', lat: -6.5564717, lon: 106.7178346 });
const COW_ROSTER = Object.freeze([
  { id: 'S01', name: 'Lissa' },
  { id: 'S11', occludedBy: 'S01' },
  { id: 'S12', occludedBy: 'S11' },
  { id: 'S13', occludedBy: 'S12' },
  { id: 'S02', name: 'Jisoo', occludedBy: 'S13' },
  { id: 'S03', name: 'Rosma', occludedBy: 'S02' },
  { id: 'S04', name: 'Venus', occludedBy: 'S03' },
  { id: 'S14' },
  { id: 'S05', name: 'Mawar' },
  { id: 'S15' },
  { id: 'S06', name: 'Bulan' },
  { id: 'S07', name: 'Eneng' },
  { id: 'S08', name: 'Jenie', occludedBy: 'S09' },
  { id: 'S09', name: 'Dinda', occludedBy: 'S10' },
  { id: 'S10', name: 'Citra' }
].map((item, idx) => Object.freeze({
  ...item,
  label: `Sapi ${idx + 1}`,
  climateGroup: idx < 7 ? 0 : 1
})));
let stored = {};
try { stored = JSON.parse(localStorage.getItem('scs_cfg') || '{}') || {}; } catch {}
let CFG = SCSControl.normalize(stored);
function saveCfg(){ SCSControl.capture(CFG); localStorage.setItem('scs_cfg',JSON.stringify(CFG)); }
