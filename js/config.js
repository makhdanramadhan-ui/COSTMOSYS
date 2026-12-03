const LIVE_CAMERA_BASE_URL = 'https://desktop-stbes5q.tail0c62af.ts.net';
let stored = {};
try { stored = JSON.parse(localStorage.getItem('scs_cfg') || '{}') || {}; } catch {}
let CFG = SCSControl.normalize(stored);
function saveCfg(){ SCSControl.capture(CFG); localStorage.setItem('scs_cfg',JSON.stringify(CFG)); }
