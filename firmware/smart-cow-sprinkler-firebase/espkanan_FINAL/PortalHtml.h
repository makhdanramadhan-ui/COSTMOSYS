#pragma once
#include <pgmspace.h>

const char PORTAL_HTML[] PROGMEM = R"rawliteral(<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Pengaturan Wi-Fi COSTMOSYS</title>
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:system-ui,-apple-system,sans-serif;background:#0b1524;color:#e6eef8;padding:14px;line-height:1.45}
.wrap{max-width:440px;margin:0 auto;display:flex;flex-direction:column;gap:12px}
.head{padding:4px 2px}
.brand{font-size:18px;font-weight:700;letter-spacing:.04em;color:#38bdf8}
.sub{font-size:13px;color:#94a3b8}
.card{background:#122035;border:1px solid #1e3352;border-radius:12px;padding:14px;display:flex;flex-direction:column;gap:10px}
.card-h{display:flex;justify-content:space-between;align-items:center;gap:8px}
h2{font-size:15px;font-weight:600;color:#f1f5f9}
.pill{font-size:12px;padding:4px 9px;border-radius:99px;background:#172a45;color:#94a3b8;display:inline-block;width:fit-content}
.pill.ok{background:#0f3a2e;color:#4ade80}
.list{display:flex;flex-direction:column;gap:8px}
.net{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:44px;padding:8px 10px;border-radius:9px;background:#0e1a2b;border:1px solid #1e3352;color:#e6eef8;text-align:left;cursor:pointer;width:100%;font-size:14px}
.net:active,.net.sel{border-color:#38bdf8;background:#132742}
.net-name{font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.net-meta{display:flex;align-items:center;gap:6px;font-size:12px;color:#94a3b8;flex-shrink:0}
.saved-row{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:44px;padding:6px 10px;border-radius:9px;background:#0e1a2b;border:1px solid #1e3352}
.saved-ssid{font-size:14px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
label{font-size:13px;color:#cbd5e1;display:block;margin-bottom:4px}
input{width:100%;min-height:44px;padding:10px 12px;border-radius:9px;border:1px solid #274066;background:#0b1524;color:#f8fafc;font-size:14px}
input:focus{outline:2px solid #38bdf8;border-color:#38bdf8}
.pw-wrap{display:flex;gap:8px}
.pw-wrap input{flex:1}
button{min-height:44px;padding:0 14px;border-radius:9px;border:none;font-size:14px;font-weight:600;cursor:pointer}
.btn-pri{background:#0ea5e9;color:#06121f;width:100%}
.btn-pri:disabled{opacity:.55;cursor:not-allowed}
.btn-sec{background:#1b2f4b;color:#e2e8f0;border:1px solid #2c476e}
.btn-del{background:#3b1822;color:#fda4af;border:1px solid #7f1d1d;min-height:44px;padding:0 12px;font-size:13px}
.note{font-size:12px;color:#94a3b8}
.msg{padding:10px 12px;border-radius:9px;font-size:13px;display:none}
.msg.show{display:block}
.msg.info{background:#122a47;color:#7dd3fc;border:1px solid #0284c7}
.msg.ok{background:#0c3528;color:#86efac;border:1px solid #16a34a}
.msg.err{background:#3b151e;color:#fca5a5;border:1px solid #dc2626}
.empty{font-size:13px;color:#94a3b8;padding:4px 0}
</style>
</head>
<body>
<div class="wrap">
  <div class="head">
    <div class="brand">COSTMOSYS</div>
    <div class="sub">Pengaturan Wi-Fi ESP Kanan</div>
  </div>
  <div class="card">
    <div class="card-h">
      <h2>Status Koneksi</h2>
      <span id="connPill" class="pill">Memeriksa...</span>
    </div>
    <div id="connDetail" class="note">Memuat status perangkat...</div>
  </div>
  <div class="card">
    <div class="card-h">
      <h2>Jaringan Sekitar</h2>
      <button id="btnScan" class="btn-sec" type="button">Pindai ulang</button>
    </div>
    <div id="scanList" class="list"><div class="empty">Memindai jaringan...</div></div>
  </div>
  <div class="card">
    <h2>Hubungkan ke Wi-Fi</h2>
    <form id="connForm" class="list">
      <div>
        <label for="ssid">SSID (pilih di atas atau ketik jaringan tersembunyi)</label>
        <input id="ssid" name="ssid" maxlength="32" required autocomplete="off" placeholder="Nama Wi-Fi">
      </div>
      <div>
        <label for="pass">Password</label>
        <div class="pw-wrap">
          <input id="pass" name="password" type="password" maxlength="64" autocomplete="off" placeholder="Kosongkan jika tanpa password">
          <button id="btnEye" class="btn-sec" type="button">Lihat</button>
        </div>
      </div>
      <div class="note">Jika kanal Wi-Fi berubah, koneksi HP ke hotspot ini mungkin terputus sebentar.</div>
      <button id="btnConn" class="btn-pri" type="submit">Hubungkan</button>
    </form>
    <div id="connMsg" class="msg"></div>
  </div>
  <div class="card">
    <h2>Jaringan Tersimpan</h2>
    <div id="savedList" class="list"><div class="empty">Memuat...</div></div>
  </div>
</div>
<script>
const $=id=>document.getElementById(id);
let pollTimer=null;
const lockSvg='<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>';
function esc(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function sigLabel(r){if(r>=-60)return 'Kuat';if(r>=-75)return 'Sedang';return 'Lemah';}
function showMsg(cls,txt){const m=$('connMsg');m.className='msg show '+cls;m.textContent=txt;}
async function loadStatus(){
  try{
    const r=await fetch('/api/status');
    const d=await r.json();
    const p=$('connPill');
    if(d.connected){
      p.textContent='Terhubung';
      p.className='pill ok';
      $('connDetail').textContent='SSID: '+d.ssid+' | IP: '+d.ip+' | Kanal: '+d.channel;
    }else{
      p.textContent='Belum terhubung';
      p.className='pill';
      $('connDetail').textContent='Hotspot aktif di 192.168.4.1 (kanal '+d.channel+').';
    }
    const sl=$('savedList');
    if(!d.saved||!d.saved.length){
      sl.innerHTML='<div class="empty">Belum ada jaringan tersimpan.</div>';
    }else{
      sl.innerHTML=d.saved.map((s,i)=>'<div class="saved-row"><span class="saved-ssid">'+(i===0?'&#9733; ':'')+esc(s)+'</span><button class="btn-del" type="button" onclick="forgetNet(\''+esc(s).replace(/'/g,"\\'")+'\')">Lupakan</button></div>').join('');
    }
    if(d.connectState==='connecting'){
      showMsg('info','Menghubungkan... Jika kanal berubah, sambungkan ulang ke hotspot atau cek IP baru.');
      $('btnConn').disabled=true;
    }else if(d.connectState==='ok'){
      showMsg('ok','Berhasil terhubung! IP baru: '+d.newIp+' (kanal '+d.newChannel+'). Kredensial disimpan.');
      $('btnConn').disabled=false;
      if(pollTimer){clearInterval(pollTimer);pollTimer=null;}
    }else if(d.connectState==='fail'){
      showMsg('err','Gagal terhubung: '+(d.failReason||'Timeout')+'. Kredensial tidak disimpan.');
      $('btnConn').disabled=false;
      if(pollTimer){clearInterval(pollTimer);pollTimer=null;}
    }
  }catch(e){}
}
async function loadScan(){
  try{
    const r=await fetch('/api/scan');
    const d=await r.json();
    if(d.scanning){
      $('btnScan').disabled=true;
      $('btnScan').textContent='Memindai...';
      setTimeout(loadScan,900);
      return;
    }
    $('btnScan').disabled=false;
    $('btnScan').textContent='Pindai ulang';
    const el=$('scanList');
    if(!d.networks||!d.networks.length){
      el.innerHTML='<div class="empty">Tidak ada jaringan ditemukan.</div>';
      return;
    }
    el.innerHTML=d.networks.map(n=>'<button type="button" class="net" data-ssid="'+esc(n.ssid)+'"><span class="net-name">'+esc(n.ssid)+'</span><span class="net-meta"><span>'+sigLabel(n.rssi)+' ('+n.rssi+' dBm)</span>'+(n.secured?lockSvg:'')+'</span></button>').join('');
    el.querySelectorAll('.net').forEach(b=>b.addEventListener('click',()=>{
      el.querySelectorAll('.net').forEach(x=>x.classList.remove('sel'));
      b.classList.add('sel');
      $('ssid').value=b.getAttribute('data-ssid');
      $('pass').focus();
    }));
  }catch(e){
    $('btnScan').disabled=false;
    $('btnScan').textContent='Pindai ulang';
  }
}
$('btnScan').addEventListener('click',async()=>{
  $('btnScan').disabled=true;
  $('btnScan').textContent='Memindai...';
  $('scanList').innerHTML='<div class="empty">Memindai jaringan sekitar...</div>';
  await fetch('/api/scan',{method:'POST'}).catch(()=>{});
  setTimeout(loadScan,800);
});
$('btnEye').addEventListener('click',()=>{
  const p=$('pass');
  const show=p.type==='password';
  p.type=show?'text':'password';
  $('btnEye').textContent=show?'Tutup':'Lihat';
});
$('connForm').addEventListener('submit',async e=>{
  e.preventDefault();
  const ssid=$('ssid').value.trim();
  const password=$('pass').value;
  if(!ssid){showMsg('err','SSID wajib diisi.');return;}
  $('btnConn').disabled=true;
  showMsg('info','Menghubungkan ke '+ssid+' (maks. 20 detik)...');
  try{
    const r=await fetch('/api/connect',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ssid,password})});
    if(!r.ok){showMsg('err','Permintaan ditolak.');$('btnConn').disabled=false;return;}
    if(pollTimer)clearInterval(pollTimer);
    pollTimer=setInterval(loadStatus,1000);
  }catch(err){
    showMsg('info','Koneksi ke hotspot terputus sementara saat perpindahan kanal. Muat ulang halaman jika hotspot kembali.');
    $('btnConn').disabled=false;
  }
});
async function forgetNet(ssid){
  await fetch('/api/forget',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ssid})}).catch(()=>{});
  loadStatus();
}
loadStatus();
loadScan();
</script>
</body>
</html>)rawliteral";
