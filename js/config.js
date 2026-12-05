const LIVE_CAMERA_BASE_URL = 'https://desktop-stbes5q.tail0c62af.ts.net';
const COW_ROSTER = Object.freeze([
  { id: 'S01', label: 'Sapi 1', centroidX: 585, spatialOrder: 4 },
  { id: 'S02', label: 'Sapi 2', centroidX: 385, spatialOrder: 2 },
  { id: 'S03', label: 'Sapi 3', centroidX: 257.5, spatialOrder: 1 },
  { id: 'S04', label: 'Sapi 4', centroidX: 220, spatialOrder: 0 },
  { id: 'S05', label: 'Sapi 5', centroidX: 562.5, spatialOrder: 3 },
  { id: 'S06', label: 'Sapi 6', centroidX: 765, spatialOrder: 5 },
  { id: 'S07', label: 'Sapi 7', centroidX: 957.5, spatialOrder: 6 },
  { id: 'S08', label: 'Sapi 8', centroidX: 1332.5, spatialOrder: 7 },
  { id: 'S09', label: 'Sapi 9', centroidX: 1670, spatialOrder: 8 },
  { id: 'S10', label: 'Sapi 10', centroidX: 1860, spatialOrder: 9 }
].map((item, idx, arr) => {
  const pos = arr.length > 1 ? item.spatialOrder / (arr.length - 1) : 0;
  return Object.freeze({
    id: item.id,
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
