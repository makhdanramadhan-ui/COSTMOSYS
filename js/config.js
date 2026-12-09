const LIVE_CAMERA_BASE_URL = 'https://desktop-stbes5q.tail0c62af.ts.net';
const COW_ROSTER = Object.freeze([
  { id: 'S01', name: 'Lissa' },
  { id: 'S11' },
  { id: 'S12' },
  { id: 'S13' },
  { id: 'S02', name: 'Jisoo' },
  { id: 'S03', name: 'Rosma' },
  { id: 'S04', name: 'Venus' },
  { id: 'S14' },
  { id: 'S05', name: 'Mawar' },
  { id: 'S15' },
  { id: 'S06', name: 'Bulan' },
  { id: 'S07', name: 'Eneng' },
  { id: 'S08', name: 'Jenie' },
  { id: 'S09', name: 'Dinda' },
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
