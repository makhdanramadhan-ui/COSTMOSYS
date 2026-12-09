const LIVE_CAMERA_BASE_URL = 'https://desktop-stbes5q.tail0c62af.ts.net';
const COW_ROSTER = Object.freeze([
  { id: 'S01', name: 'Lissa', sensorPosition: 5 },
  { id: 'S11' },
  { id: 'S12' },
  { id: 'S13' },
  { id: 'S02', name: 'Jisoo', sensorPosition: 7 },
  { id: 'S03', name: 'Rosma', sensorPosition: 8 },
  { id: 'S04', name: 'Venus', sensorPosition: 9 },
  { id: 'S14' },
  { id: 'S05', name: 'Mawar', sensorPosition: 6 },
  { id: 'S15' },
  { id: 'S06', name: 'Bulan', sensorPosition: 4 },
  { id: 'S07', name: 'Eneng', sensorPosition: 3 },
  { id: 'S08', name: 'Jenie', sensorPosition: 2 },
  { id: 'S09', name: 'Dinda', sensorPosition: 1 },
  { id: 'S10', name: 'Citra', sensorPosition: 0 }
].map((item, idx) => {
  const pos = item.sensorPosition === undefined ? null : item.sensorPosition / 9;
  return Object.freeze({
    id: item.id,
    name: item.name,
    label: `Sapi ${idx + 1}`,
    sensorMapped: pos !== null,
    dsIdeal: pos === null ? null : pos * 5,
    dhtIdeal: pos === null ? null : pos * 3
  });
}));
let stored = {};
try { stored = JSON.parse(localStorage.getItem('scs_cfg') || '{}') || {}; } catch {}
let CFG = SCSControl.normalize(stored);
function saveCfg(){ SCSControl.capture(CFG); localStorage.setItem('scs_cfg',JSON.stringify(CFG)); }
