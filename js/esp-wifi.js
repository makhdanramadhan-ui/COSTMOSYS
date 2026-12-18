(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SCSEspWifi = api;
})(typeof self !== 'undefined' ? self : globalThis, () => {
  const ONLINE_WINDOW_MS = 90000;
  const ACK_TIMEOUT_MS = 45000;
  const CONNECT_TIMEOUT_MS = 90000;
  const RECENT_MS = 600000;
  const MAX_SAVED_WIFI = 5;
  const AP_SSID = 'COSTMOSYS-ESP-Kanan';
  const PORTAL_ADDRESS = '192.168.4.1';

  const finite = value => Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : null;

  function signalLabel(rssi) {
    if (rssi >= -60) return 'Kuat';
    if (rssi >= -75) return 'Sedang';
    return 'Lemah';
  }

  function scanView(result, saved, current, nowMs) {
    const ts = finite(result?.ts);
    if (result?.action !== 'scan' || result.result !== 'ok' || ts === null || nowMs - ts > RECENT_MS) return null;
    const networks = (Array.isArray(result.networks) ? result.networks : [])
      .filter(n => typeof n?.ssid === 'string' && n.ssid)
      .map(n => ({ ssid: n.ssid, rssi: Number(n.rssi), secured: n.secured !== false, saved: saved.includes(n.ssid), current: n.ssid === current }));
    return { ts, networks };
  }

  function operationView(commands, nowMs, lastSeen) {
    const pending = commands?.wifi;
    const pendingAt = finite(pending?.at);
    if (pendingAt !== null && nowMs - pendingAt <= ACK_TIMEOUT_MS) {
      return { busy: true, text: pending.action === 'scan' ? 'Menunggu ESP Kanan memindai Wi-Fi sekitar…' : `Menunggu ESP Kanan menerima perintah pindah ke ${pending.ssid}…` };
    }
    const result = commands?.wifiResult;
    const ts = finite(result?.ts);
    if (result?.action !== 'connect' || ts === null) return null;
    const age = nowMs - ts;
    if (result.result === 'connecting') {
      if (age <= CONNECT_TIMEOUT_MS) return { busy: true, switching: lastSeen === null || ts > lastSeen, text: `ESP Kanan mencoba tersambung ke ${result.ssid}…` };
      return null;
    }
    if (age > RECENT_MS) return null;
    if (result.result === 'ok') return { busy: false, text: `ESP Kanan berhasil pindah ke ${result.ssid}.` };
    if (result.result === 'fail') {
      const back = result.fallback ? ` ESP kembali ke ${result.fallback}.` : '';
      return { busy: false, text: `Gagal tersambung ke ${result.ssid}: ${result.reason || 'alasan tidak diketahui'}.${back}` };
    }
    if (result.result === 'busy') return { busy: false, text: 'ESP Kanan masih memproses perintah Wi-Fi sebelumnya. Coba lagi sebentar.' };
    if (result.result === 'expired') return { busy: false, text: 'Perintah Wi-Fi terakhir kedaluwarsa karena ESP Kanan baru menerimanya lebih dari 2 menit kemudian.' };
    return null;
  }

  function wifiView(status, commands, nowMs) {
    const lastSeen = finite(status?.lastSeen);
    const saved = Array.isArray(status?.wifiSaved) ? status.wifiSaved.filter(s => typeof s === 'string' && s) : [];
    const ack = commands?.wifiResetAck;
    const ackTs = finite(ack?.ts);
    const resetAt = finite(commands?.wifiReset?.at);
    const resetSwitching = ack?.result === 'accepted' && ackTs !== null && (lastSeen === null || ackTs > lastSeen);
    const op = operationView(commands, nowMs, lastSeen);
    const switching = resetSwitching || !!op?.switching;
    const online = !switching && lastSeen !== null && nowMs - lastSeen <= ONLINE_WINDOW_MS;
    const current = online ? (status?.ssid || '') : '';
    const scan = scanView(commands?.wifiResult, saved, current, nowMs);
    const base = { lastSeen, saved, current, online, switching, scan, network: online ? (current || '—') : switching ? 'Sedang pindah jaringan' : 'Tidak terhubung' };

    if (resetAt !== null && nowMs - resetAt <= ACK_TIMEOUT_MS) {
      return { ...base, state: 'waiting', canAct: false, text: 'Menunggu ESP Kanan menerima perintah…' };
    }
    if (resetSwitching) {
      const from = ack.ssid ? `dari ${ack.ssid}` : 'dari Wi-Fi sebelumnya';
      return { ...base, state: 'switching', canAct: false,
        text: `ESP Kanan sudah memutus ${from}. Bila tidak ada Wi-Fi tersimpan lain di sekitar, sambungkan HP ke hotspot ${AP_SSID} lalu buka ${PORTAL_ADDRESS}.` };
    }
    if (op) return { ...base, state: op.busy ? 'busy' : 'result', canAct: online && !op.busy, text: op.text };
    if (resetAt !== null) {
      return { ...base, state: 'unanswered', canAct: online,
        text: 'ESP Kanan belum mengambil perintah reset. Perintah otomatis kedaluwarsa bila baru diterima lebih dari 2 menit kemudian.' };
    }
    if (ack?.result === 'expired' && ackTs !== null && nowMs - ackTs <= RECENT_MS) {
      return { ...base, state: 'expired', canAct: online,
        text: 'Perintah terakhir kedaluwarsa karena ESP Kanan baru menerimanya lebih dari 2 menit kemudian.' };
    }
    return { ...base, state: 'idle', canAct: online,
      text: online ? '' : 'Pengaturan Wi-Fi tersedia saat ESP Kanan terhubung ke dashboard.' };
  }

  function confirmCopy(ssid) {
    const current = ssid || 'Wi-Fi saat ini';
    return `ESP Kanan akan memutus ${current}, lalu mencoba Wi-Fi tersimpan lain. Bila tidak ada yang ditemukan, ESP membuka AP Pairing: hotspot ${AP_SSID} di ${PORTAL_ADDRESS}. Wi-Fi tersimpan tidak dihapus. ${current} dilewati selama 5 menit, setelah itu semua Wi-Fi tersimpan dicari lagi. Sensor dan sprinkler tetap berjalan lokal, tetapi dashboard tidak menerima data sampai ESP tersambung kembali.`;
  }

  function switchCopy(target, current) {
    const back = current ? ` Bila gagal, ESP kembali ke ${current}.` : '';
    return `ESP Kanan mencoba tersambung ke ${target} selama ±20 detik.${back} Sensor dan sprinkler tetap berjalan lokal selama perpindahan.`;
  }

  function evictionNote(saved, target) {
    if (saved.includes(target) || saved.length < MAX_SAVED_WIFI) return '';
    return `Wi-Fi tersimpan sudah ${MAX_SAVED_WIFI}. Bila berhasil, ${target} menggantikan ${saved[saved.length - 1]}.`;
  }

  function initDom() {
    const el = id => document.getElementById(id);
    const card = el('espWifiCard');
    if (!card) return null;
    let stop = null, timer = null, status = null, commands = {}, sending = false, epoch = 0, joinTarget = null;
    const now = () => window.SCSFirebase?.now?.() ?? Date.now();
    const stamp = ms => new Date(ms).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' }).replace(/\./g, ':') + ' WIB';
    const node = (tag, text, className) => { const n = document.createElement(tag); if (text) n.textContent = text; if (className) n.className = className; return n; };
    const failText = error => error?.code === 'PERMISSION_DENIED' ? 'Perintah ditolak. Hanya Admin yang dapat mengatur Wi-Fi.' : 'Perintah gagal dikirim. Periksa koneksi lalu coba lagi.';

    function savedChip(ssid, view) {
      const item = node('li');
      if (ssid === view.current) {
        const chip = node('span', ssid, 'esp-wifi-chip is-current');
        chip.title = 'Sedang terhubung';
        item.append(chip);
        return item;
      }
      const button = node('button', ssid, 'esp-wifi-chip');
      button.type = 'button';
      const found = view.scan?.networks.find(n => n.ssid === ssid);
      if (view.scan && !found) button.classList.add('is-away');
      button.title = view.scan ? (found ? `Terdeteksi · sinyal ${signalLabel(found.rssi)}` : 'Tidak terdeteksi pada pindaian terakhir') : `Pindah ke ${ssid}`;
      button.disabled = !view.canAct || sending;
      button.onclick = () => switchTo(ssid);
      item.append(button);
      return item;
    }

    function nearbyRow(network, view) {
      const row = node('li', null, 'esp-wifi-network');
      const info = node('div', null, 'esp-wifi-network-info');
      info.append(node('b', network.ssid));
      const meta = [`Sinyal ${signalLabel(network.rssi)} (${network.rssi} dBm)`, network.secured ? 'Berpassword' : 'Terbuka'];
      if (network.current) meta.push('Terhubung');
      else if (network.saved) meta.push('Tersimpan');
      info.append(node('span', meta.join(' · '), 'hint'));
      row.append(info);
      if (!network.current) {
        const action = node('button', 'Sambungkan', 'btn small');
        action.type = 'button';
        action.disabled = !view.canAct || sending;
        action.setAttribute('aria-label', `Sambungkan ke ${network.ssid}`);
        action.onclick = () => network.saved || !network.secured ? switchTo(network.ssid, network.saved ? undefined : '') : openJoin(network.ssid);
        row.append(action);
      }
      return row;
    }

    function render() {
      const view = wifiView(status, commands, now());
      const pill = el('espWifiState');
      pill.textContent = view.online ? 'Terhubung' : view.switching ? 'Pindah jaringan' : 'Offline';
      pill.classList.toggle('is-active', view.online);
      el('espWifiSsid').textContent = view.network;
      el('espWifiSeen').textContent = view.lastSeen ? stamp(view.lastSeen) : 'Belum ada data';
      el('espWifiSaved').replaceChildren(...(view.saved.length ? view.saved.map(ssid => savedChip(ssid, view)) : [node('li', 'Belum dilaporkan perangkat', 'is-empty')]));
      el('espWifiSavedHint').textContent = view.saved.length ? 'Pilih Wi-Fi tersimpan untuk memindahkan ESP Kanan.' : '';
      const nearby = el('espWifiNearby');
      nearby.hidden = !view.scan;
      if (view.scan) {
        el('espWifiNearbyTime').textContent = `Pindaian ${stamp(view.scan.ts)}`;
        el('espWifiNearbyList').replaceChildren(...(view.scan.networks.length ? view.scan.networks.map(n => nearbyRow(n, view)) : [node('li', 'Tidak ada Wi-Fi terdeteksi.', 'hint')]));
      }
      if (joinTarget && (!view.canAct || sending)) closeJoin();
      el('espWifiFeedback').textContent = view.text;
      el('btnWifiScan').disabled = el('btnWifiReset').disabled = sending || !view.canAct;
    }

    async function send(command) {
      const current = epoch;
      sending = true;
      render();
      try {
        await command();
      } catch (error) {
        if (current === epoch) { sending = false; render(); el('espWifiFeedback').textContent = failText(error); }
        return;
      }
      if (current === epoch) { sending = false; render(); }
    }

    async function confirmThen(title, message, yes, command) {
      if (sending || !wifiView(status, commands, now()).canAct) return;
      const current = epoch;
      const ok = await window.askConfirm(title, message, { yes, tone: 'blue' });
      if (!ok || current !== epoch || !wifiView(status, commands, now()).canAct) return;
      await send(command);
    }

    function switchTo(ssid, pass) {
      const view = wifiView(status, commands, now());
      const note = evictionNote(view.saved, ssid);
      return confirmThen(`Pindah ke ${ssid}?`, [switchCopy(ssid, view.current), note].filter(Boolean).join(' '), 'Pindah Wi-Fi',
        () => window.SCSFirebase.requestWifiCommand({ action: 'connect', ssid, pass }));
    }

    function openJoin(ssid) {
      joinTarget = ssid;
      const view = wifiView(status, commands, now());
      el('espWifiJoinTitle').textContent = `Password untuk ${ssid}`;
      el('espWifiJoinNote').textContent = [evictionNote(view.saved, ssid), 'Password dikirim lewat Firebase khusus Admin dan dihapus begitu diterima ESP.'].filter(Boolean).join(' ');
      el('espWifiPass').value = '';
      el('espWifiJoin').hidden = false;
      el('espWifiPass').focus();
    }

    function closeJoin() {
      joinTarget = null;
      el('espWifiPass').value = '';
      el('espWifiJoin').hidden = true;
    }

    el('espWifiJoin').onsubmit = async event => {
      event.preventDefault();
      const ssid = joinTarget, pass = el('espWifiPass').value;
      if (!ssid || !pass) return;
      closeJoin();
      await send(() => window.SCSFirebase.requestWifiCommand({ action: 'connect', ssid, pass }));
    };
    el('btnWifiJoinCancel').onclick = closeJoin;
    el('btnWifiScan').onclick = () => { if (!sending && wifiView(status, commands, now()).canAct) send(() => window.SCSFirebase.requestWifiCommand({ action: 'scan' })); };
    el('btnWifiReset').onclick = () => confirmThen('Reset Wi-Fi ESP Kanan?', confirmCopy(status?.ssid), 'Reset Wi-Fi', () => window.SCSFirebase.requestWifiReset());

    function sync(isAdmin) {
      epoch++;
      stop?.(); stop = null;
      clearInterval(timer); timer = null;
      status = null; commands = {}; sending = false;
      closeJoin();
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

    return { sync };
  }

  const controller = typeof document !== 'undefined' ? initDom() : null;

  return {
    ONLINE_WINDOW_MS,
    ACK_TIMEOUT_MS,
    CONNECT_TIMEOUT_MS,
    wifiView,
    signalLabel,
    evictionNote,
    confirmCopy,
    sync: isAdmin => controller?.sync(isAdmin)
  };
});
