(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SCSEspWifi = api;
})(typeof self !== 'undefined' ? self : globalThis, () => {
  const ONLINE_WINDOW_MS = 90000;
  const ACK_TIMEOUT_MS = 45000;
  const EXPIRED_NOTICE_MS = 600000;
  const AP_SSID = 'COSTMOSYS-ESP-Kanan';
  const PORTAL_ADDRESS = '192.168.4.1';

  const finite = value => Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : null;

  function wifiView(status, commands, nowMs) {
    const lastSeen = finite(status?.lastSeen);
    const saved = Array.isArray(status?.wifiSaved) ? status.wifiSaved.filter(s => typeof s === 'string' && s) : [];
    const ack = commands?.wifiResetAck;
    const ackTs = finite(ack?.ts);
    const pendingAt = finite(commands?.wifiReset?.at);
    const switching = ack?.result === 'accepted' && ackTs !== null && (lastSeen === null || ackTs > lastSeen);
    const online = !switching && lastSeen !== null && nowMs - lastSeen <= ONLINE_WINDOW_MS;
    const base = { lastSeen, saved, online, switching, network: online ? (status?.ssid || '—') : 'Tidak terhubung' };

    if (pendingAt !== null && nowMs - pendingAt <= ACK_TIMEOUT_MS) {
      return { ...base, state: 'waiting', canReset: false, text: 'Menunggu ESP Kanan menerima perintah…' };
    }
    if (switching) {
      const from = ack.ssid ? `dari ${ack.ssid}` : 'dari Wi-Fi sebelumnya';
      return { ...base, state: 'switching', network: 'Sedang pindah jaringan', canReset: false,
        text: `ESP Kanan sudah memutus ${from}. Bila tidak ada Wi-Fi tersimpan lain di sekitar, sambungkan HP ke hotspot ${AP_SSID} lalu buka ${PORTAL_ADDRESS}.` };
    }
    if (pendingAt !== null) {
      return { ...base, state: 'unanswered', canReset: online,
        text: 'ESP Kanan belum mengambil perintah reset. Perintah otomatis kedaluwarsa bila baru diterima lebih dari 2 menit kemudian.' };
    }
    if (ack?.result === 'expired' && ackTs !== null && nowMs - ackTs <= EXPIRED_NOTICE_MS) {
      return { ...base, state: 'expired', canReset: online,
        text: 'Perintah terakhir kedaluwarsa karena ESP Kanan baru menerimanya lebih dari 2 menit kemudian.' };
    }
    return { ...base, state: 'idle', canReset: online,
      text: online ? '' : 'Reset Wi-Fi tersedia saat ESP Kanan terhubung ke dashboard.' };
  }

  function confirmCopy(ssid) {
    const current = ssid || 'Wi-Fi saat ini';
    return `ESP Kanan akan memutus ${current}, lalu mencoba Wi-Fi tersimpan lain. Bila tidak ada yang ditemukan, ESP membuka AP Pairing: hotspot ${AP_SSID} di ${PORTAL_ADDRESS}. Wi-Fi tersimpan tidak dihapus. ${current} dilewati selama 5 menit, setelah itu semua Wi-Fi tersimpan dicari lagi. Sensor dan sprinkler tetap berjalan lokal, tetapi dashboard tidak menerima data sampai ESP tersambung kembali.`;
  }

  function initDom() {
    const el = id => document.getElementById(id);
    const card = el('espWifiCard');
    if (!card) return null;
    let stop = null, timer = null, status = null, commands = {}, sending = false, epoch = 0;
    const now = () => window.SCSFirebase?.now?.() ?? Date.now();
    const stamp = ms => new Date(ms).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' }).replace(/\./g, ':') + ' WIB';

    function render() {
      const view = wifiView(status, commands, now());
      const pill = el('espWifiState');
      pill.textContent = view.online ? 'Terhubung' : view.switching ? 'Pindah jaringan' : 'Offline';
      pill.classList.toggle('is-active', view.online);
      el('espWifiSsid').textContent = view.network;
      el('espWifiSeen').textContent = view.lastSeen ? stamp(view.lastSeen) : 'Belum ada data';
      const current = view.online ? status?.ssid : '';
      el('espWifiSaved').replaceChildren(...(view.saved.length ? view.saved : ['Belum dilaporkan perangkat']).map(ssid => {
        const item = document.createElement('li');
        item.textContent = ssid;
        if (!view.saved.length) item.className = 'is-empty';
        else if (ssid === current) item.className = 'is-current';
        return item;
      }));
      el('espWifiFeedback').textContent = view.text;
      el('btnWifiReset').disabled = sending || !view.canReset;
    }

    async function reset() {
      const view = wifiView(status, commands, now());
      if (sending || !view.canReset) return;
      const current = epoch;
      const ok = await window.askConfirm('Reset Wi-Fi ESP Kanan?', confirmCopy(status?.ssid), { yes: 'Reset Wi-Fi', tone: 'blue' });
      if (!ok || current !== epoch || !wifiView(status, commands, now()).canReset) return;
      sending = true;
      render();
      try {
        await window.SCSFirebase.requestWifiReset();
      } catch (error) {
        if (current === epoch) el('espWifiFeedback').textContent = error?.code === 'PERMISSION_DENIED' ? 'Perintah ditolak. Hanya Admin yang dapat mereset Wi-Fi.' : 'Perintah gagal dikirim. Periksa koneksi lalu coba lagi.';
        return;
      } finally {
        sending = false;
        if (current === epoch) el('btnWifiReset').disabled = !wifiView(status, commands, now()).canReset;
      }
      render();
    }

    function sync(isAdmin) {
      epoch++;
      stop?.(); stop = null;
      clearInterval(timer); timer = null;
      status = null; commands = {}; sending = false;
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
    wifiView,
    confirmCopy,
    sync: isAdmin => controller?.sync(isAdmin)
  };
});
