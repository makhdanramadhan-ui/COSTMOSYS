const LIVE_CAMERA_BASE_URL = 'https://desktop-stbes5q.tail0c62af.ts.net';
const COW_ROSTER = Object.freeze([
  { id: 'S01', name: 'Lissa', label: 'Sapi 1', centroidX: 585, spatialOrder: 5 },
  { id: 'S02', name: 'Jisoo', label: 'Sapi 2', centroidX: 385, spatialOrder: 7 },
  { id: 'S03', name: 'Rosma', label: 'Sapi 3', centroidX: 257.5, spatialOrder: 8 },
  { id: 'S04', name: 'Venus', label: 'Sapi 4', centroidX: 220, spatialOrder: 9 },
  { id: 'S05', name: 'Mawar', label: 'Sapi 5', centroidX: 562.5, spatialOrder: 6 },
  { id: 'S06', name: 'Bulan', label: 'Sapi 6', centroidX: 765, spatialOrder: 4 },
  { id: 'S07', name: 'Eneng', label: 'Sapi 7', centroidX: 957.5, spatialOrder: 3 },
  { id: 'S08', name: 'Jenie', label: 'Sapi 8', centroidX: 1332.5, spatialOrder: 2 },
  { id: 'S09', name: 'Dinda', label: 'Sapi 9', centroidX: 1670, spatialOrder: 1 },
  { id: 'S10', name: 'Citra', label: 'Sapi 10', centroidX: 1860, spatialOrder: 0 }
].map((item, idx, arr) => {
  const pos = arr.length > 1 ? item.spatialOrder / (arr.length - 1) : 0;
  return Object.freeze({
    id: item.id,
    name: item.name,
    label: item.label,
    centroidX: item.centroidX,
    order: idx,
    spatialOrder: item.spatialOrder,
    pos,
    dsIdeal: pos * 5,
    dhtIdeal: pos * 3
  });
}));
let stored = {};
try { stored = JSON.parse(localStorage.getItem('scs_cfg') || '{}') || {}; } catch {}
let CFG = SCSControl.normalize(stored);
function saveCfg(){ SCSControl.capture(CFG); localStorage.setItem('scs_cfg',JSON.stringify(CFG)); }
