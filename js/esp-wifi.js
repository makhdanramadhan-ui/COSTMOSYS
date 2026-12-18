(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SCSEspWifi = api;
})(typeof self !== 'undefined' ? self : globalThis, () => {
  const ONLINE_WINDOW_MS = 90000;
  const ACK_TIMEOUT_MS = 45000;
  const AP_SSID = 'COSTMOSYS-ESP-Kanan';
  const PORTAL_ADDRESS = '192.168.4.1';

  function deviceView(status, nowMs) {
    const lastSeen = Number(status?.lastSeen);
    const seen = Number.isFinite(lastSeen) && lastSeen > 0 ? lastSeen : null;
    const online = seen !== null && nowMs - seen <= ONLINE_WINDOW_MS;
    const ssid = typeof status?.ssid === 'string' ? status.ssid : '';
    const saved = Array.isArray(status?.wifiSaved) ? status.wifiSaved.filter(s => typeof s === 'string' && s) : [];
    return { online, ssid: online ? ssid : '', saved, lastSeen: seen };
  }

  function requestView(request, commands, nowMs, lastSeen = null) {
    if (!request) return { state: 'idle', busy: false, text: '' };
    const ack = commands?.wifiResetAck;
    if (ack?.id === request.id) {
      if (ack.result === 'accepted') {
        const from = ack.ssid ? `dari ${ack.ssid}` : 'dari Wi-Fi saat ini';
        const reportedSince = Number.isFinite(ack.ts) && lastSeen > ack.ts;
        return { state: 'accepted', busy: !reportedSince, text: `ESP Kanan memutus ${from}. Bila tidak ada Wi-Fi tersimpan lain di sekitar, sambungkan HP ke hotspot ${AP_SSID} lalu buka ${PORTAL_ADDRESS}.` };
      }
      return { state: 'expired', busy: false, text: 'Perintah kedaluwarsa karena ESP Kanan baru menerimanya lebih dari 2 menit kemudian. Tekan Reset Wi-Fi lagi bila masih diperlukan.' };
    }
    if (nowMs - request.sentAt > ACK_TIMEOUT_MS) {
      return { state: 'timeout', busy: false, text: 'ESP Kanan belum merespons. Pastikan perangkat menyala dan terhubung internet.' };
    }
    return { state: 'waiting', busy: true, text: 'Menunggu ESP Kanan menerima perintah…' };
  }

  function confirmCopy(ssid) {
    const current = ssid || 'Wi-Fi saat ini';
    return `ESP Kanan akan memutus ${current}, lalu mencoba Wi-Fi tersimpan lain. Bila tidak ada yang ditemukan, ESP membuka AP Pairing: hotspot ${AP_SSID} di ${PORTAL_ADDRESS}. Wi-Fi tersimpan tidak dihapus. ${current} dilewati selama 5 menit, setelah itu semua Wi-Fi tersimpan dicari lagi. Sensor dan sprinkler tetap berjalan lokal, tetapi dashboard tidak menerima data sampai ESP tersambung kembali.`;
  }

  function initDom() {
    const el = id => document.getElementById(id);
    const card = el('espWifiCard');
    if (!card) return null;
    let stop = null, timer = null, status = null, commands = {}, request = null, epoch = 0;
    const now = () => window.SCSFirebase?.now?.() ?? Date.now();
    const stamp = ms => new Date(ms).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' }).replace(/\./g, ':') + ' WIB';

    function render() {
      const device = deviceView(status, now());
      const req = requestView(request, commands, now(), device.lastSeen);
      const state = el('espWifiState');
      state.textContent = device.online ? 'Terhubung' : 'Offline';
      state.classList.toggle('is-active', device.online);
      el('espWifiSsid').textContent = device.online ? (device.ssid || '—') : 'Tidak terhubung';
      el('espWifiSeen').textContent = device.lastSeen ? stamp(device.lastSeen) : 'Belum ada data';
      const list = el('espWifiSaved');
      list.replaceChildren(...(device.saved.length ? device.saved : ['Belum dilaporkan perangkat']).map(ssid => {
        const item = document.createElement('li');
        item.textContent = ssid;
        if (!device.saved.length) item.className = 'is-empty';
        else if (device.online && ssid === device.ssid) item.className = 'is-current';
        return item;
      }));
      el('espWifiFeedback').textContent = req.text || (device.online ? '' : 'Reset Wi-Fi tersedia saat ESP Kanan terhubung ke dashboard.');
      el('btnWifiReset').disabled = !device.online || req.busy;
    }

    async function reset() {
      const device = deviceView(status, now());
      if (!device.online || requestView(request, commands, now(), device.lastSeen).busy) return;
      const current = epoch;
      const ok = await window.askConfirm('Reset Wi-Fi ESP Kanan?', confirmCopy(device.ssid), { yes: 'Reset Wi-Fi', tone: 'blue' });
      if (!ok || current !== epoch) return;
      el('btnWifiReset').disabled = true;
      try {
        const id = await window.SCSFirebase.requestWifiReset();
        if (current === epoch) request = { id, sentAt: now() };
      } catch (error) {
        if (current === epoch) el('espWifiFeedback').textContent = error?.code === 'PERMISSION_DENIED' ? 'Perintah ditolak. Hanya Admin yang dapat mereset Wi-Fi.' : 'Perintah gagal dikirim. Periksa koneksi lalu coba lagi.';
        return;
      }
      render();
    }

    function sync(isAdmin) {
      epoch++;
      stop?.(); stop = null;
      clearInterval(timer); timer = null;
      status = null; commands = {}; request = null;
      card.hidden = !isAdmin;
      if (!isAdmin) return;
      render();
      try {
        stop = window.SCSFirebase.subscribeWifiReset(
          value => { status = value; render(); },
          value => { commands = value || {}; render(); },
          () => { el('espWifiFeedback').textContent = 'Status ESP Kanan tidak dapat dimuat. Periksa koneksi.'; }
        );
      } catch {
        el('espWifiFeedback').textContent = 'Status ESP Kanan tidak dapat dimuat.';
        return;
      }
      timer = setInterval(render, 5000);
    }

    el('btnWifiReset').onclick = reset;
    return { sync };
  }

  const controller = typeof document !== 'undefined' ? initDom() : null;

  return {
    ONLINE_WINDOW_MS,
    ACK_TIMEOUT_MS,
    deviceView,
    requestView,
    confirmCopy,
    sync: isAdmin => controller?.sync(isAdmin)
  };
});
