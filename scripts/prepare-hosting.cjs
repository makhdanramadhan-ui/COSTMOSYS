const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const assets = ['index.html','manifest.webmanifest','sw.js','css/style.css','js/core.js','js/control.js','js/telemetry.js','js/weather.js','js/herd.js','js/config.js',
  'js/live-camera.js','js/firebase-public.js','js/firebase.js','js/app.js','js/access.js','js/admin.js','js/esp-wifi.js','js/ota.js','js/pwa.js','js/i18n.js',
  'assets/farm-scene.svg','assets/icon-192.png','assets/icon-512.png','assets/apple-touch-icon.png'];
const output = path.join(root,'public');
fs.mkdirSync(output,{recursive:true});
function check(dir){
  for (const entry of fs.readdirSync(dir,{withFileTypes:true})){
    const full = path.join(dir,entry.name);
    if (entry.isSymbolicLink()) throw new Error('Symlink is not a hosting asset: '+full);
    if (entry.isDirectory()) check(full);
    else if (!assets.includes(path.relative(output,full).split(path.sep).join('/')))
      throw new Error('Unexpected file in public/: '+full+' (inspect it before deployment)');
  }
}
check(output);
for (const asset of assets){
  const source=path.join(root,asset), target=path.join(output,asset);
  if (!asset.endsWith('.png')) {
    const text=fs.readFileSync(source,'utf8');
    if (/\b(?:DATABASE_SECRET|WIFI_PASSWORD)\b|\bpassword\s*:\s*['"][^'"]+['"]/i.test(text))
      throw new Error('Credential-like literal in public asset: '+asset);
  }
  fs.mkdirSync(path.dirname(target),{recursive:true});
  fs.copyFileSync(source,target);
}
console.log('Prepared '+assets.length+' allowlisted web assets in public/ (no firmware/local credential config).');
