(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SCSOta = api;
})(typeof self !== 'undefined' ? self : globalThis, () => {
  const MIN_BIN_BYTES = 65536;
  const MAX_BIN_BYTES = 2 * 1024 * 1024;
  const ESP32_MAGIC = 0xE9;

  const TARGETS = Object.freeze({
    right: Object.freeze({
      key: 'right',
      name: 'ESP Kanan',
      role: 'Node utama · Relay, LCD, Wi-Fi, Firebase',
      mac: '68:09:47:4C:EA:24',
      endpoint: '/live/ota/right',
      oppositeToken: 'kiri'
    }),
    left: Object.freeze({
      key: 'left',
      name: 'ESP Kiri',
      role: 'Node sensor · ESP-NOW ke ESP Kanan',
      mac: '20:50:0D:19:E0:B4',
      endpoint: '/live/ota/left',
      oppositeToken: 'kanan'
    })
  });

  function cleanBase(baseUrl) {
    return typeof baseUrl === 'string' ? baseUrl.trim().replace(/\/+$/, '') : '';
  }

  function buildOtaUrl(baseUrl, path) {
    return `${cleanBase(baseUrl)}${path}`;
  }

  function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
    if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2).replace('.', ',')} MB`;
    if (bytes >= 1024) return `${(bytes / 1024).toFixed(1).replace('.', ',')} KB`;
    return `${Math.round(bytes)} B`;
  }

  function detectTargetMismatch(targetKey, filename) {
    const info = TARGETS[targetKey];
    if (!info || !filename) return null;
    const lower = String(filename).toLowerCase();
    if (lower.includes(info.oppositeToken)) {
      const other = targetKey === 'right' ? 'ESP Kiri' : 'ESP Kanan';
      return `Nama file memuat "${info.oppositeToken}", tetapi target yang dipilih adalah ${info.name}. Pastikan file tidak tertukar dengan ${other}.`;
    }
    return null;
  }

  function validateBinFile(fileLike, headerByte) {
    if (!fileLike) return { ok: false, error: 'Pilih file firmware (.bin) terlebih dahulu.' };
    const name = String(fileLike.name || '').trim();
    const size = Number(fileLike.size);
    if (!name.toLowerCase().endsWith('.bin')) {
      return { ok: false, error: 'File harus berekstensi .bin hasil compile ESP32.' };
    }
    if (!Number.isFinite(size) || size < MIN_BIN_BYTES) {
      return { ok: false, error: `Ukuran file terlalu kecil (${formatBytes(size)}). Pilih file .bin ESP32 yang valid.` };
    }
    if (size > MAX_BIN_BYTES) {
      return { ok: false, error: `Ukuran file melebihi batas 2 MB (${formatBytes(size)}).` };
    }
    if (headerByte !== undefined && headerByte !== null && headerByte !== ESP32_MAGIC) {
      return { ok: false, error: 'Header file tidak valid (bukan binary ESP32 berawalan 0xE9).' };
    }
    return { ok: true, name, size };
  }

  function buildConfirmCopy(targetKey, fileInfo, mismatchWarning) {
    const info = TARGETS[targetKey] || TARGETS.right;
    const baseEffect = targetKey === 'right'
      ? 'Relay sprinkler akan dimatikan sementara dan ESP Kanan akan restart otomatis setelah flash selesai.'
      : 'Perintah OTA akan dikirim ke ESP Kanan via LAN, diteruskan ke ESP Kiri lewat ESP-NOW, lalu ESP Kiri akan mengunduh firmware dan restart.';
    const warnPrefix = mismatchWarning ? `PERINGATAN: ${mismatchWarning} ` : '';
    return {
      title: `Yakin mau upload ke ${info.name}?`,
      message: `${warnPrefix}File "${fileInfo.name}" (${formatBytes(fileInfo.size)}) akan diunggah ke ${info.name} (MAC ${info.mac}). ${baseEffect}`,
      yes: `Ya, upload ke ${info.name}`
    };
  }

  function describeBridgeStatus(raw, httpStatus) {
    if (httpStatus === 401) {
      return { pillText: 'SESI KEDALUWARSA', pillKind: 'warn', detail: 'Sesi login tidak valid. Muat ulang halaman atau masuk ulang sebagai Admin.', ready: false };
    }
    if (httpStatus === 403) {
      return { pillText: 'AKSES DITOLAK', pillKind: 'bad', detail: 'Hanya akun Admin yang diizinkan menggunakan fitur Upload Firmware OTA.', ready: false };
    }
    if (!raw || typeof raw !== 'object') {
      return { pillText: 'TIDAK TERJANGKAU', pillKind: 'bad', detail: 'Bridge OTA di PC kandang belum terjangkau saat ini.', ready: false };
    }
    if (raw.configured === false) {
      return { pillText: 'TOKEN BELUM DIATUR', pillKind: 'warn', detail: 'Tambahkan ESP_OTA_PASSWORD di C:\\COSTMOSYS\\.env pada PC kandang untuk mengaktifkan OTA.', ready: false };
    }
    if (raw.busy) {
      const targetName = raw.activeTarget === 'left' ? 'ESP Kiri' : 'ESP Kanan';
      return { pillText: 'SEDANG UPLOAD', pillKind: 'warn', detail: `Proses OTA ke ${targetName} sedang berlangsung di PC kandang.`, ready: false };
    }
    if (!raw.espRightIp) {
      return { pillText: 'ESP KANAN OFFLINE', pillKind: 'warn', detail: `ESP Kanan (${raw.espRightMac || TARGETS.right.mac}) belum terdeteksi di tabel ARP LAN kandang.`, ready: false };
    }
    return {
      pillText: 'BRIDGE SIAP',
      pillKind: 'ok',
      detail: `PC kandang terhubung ke ESP Kanan (${raw.espRightIp}). Siap mengirim firmware .bin.`,
      ready: true
    };
  }

  function initDom() {
    if (typeof document === 'undefined') return null;
    const el = id => document.getElementById(id);
    if (!el('otaCardRight') || !el('otaCardLeft')) return null;

    const selected = { right: null, left: null };
    let uploading = false;

    const isAdmin = () => Boolean(window.SCSAccess?.can(window.smartcowAccess, 'admin'));
    const baseUrl = () => window.SCS_SYNTHETIC?.liveBaseUrl ?? (typeof LIVE_CAMERA_BASE_URL === 'string' ? LIVE_CAMERA_BASE_URL : '');

    function setBridgePill(text, kind) {
      const pill = el('otaBridgePill');
      if (!pill) return;
      pill.textContent = text;
      pill.className = `status-pill ${kind || 'neutral'}`;
    }

    function setCardStatus(targetKey, text, kind) {
      const node = el(targetKey === 'right' ? 'otaStatusRight' : 'otaStatusLeft');
      if (!node) return;
      node.textContent = text || '';
      node.dataset.tone = kind || '';
    }

    function syncButtons() {
      const admin = isAdmin();
      for (const key of ['right', 'left']) {
        const cap = key === 'right' ? 'Right' : 'Left';
        const btn = el(`btnOta${cap}`);
        const input = el(`otaFile${cap}`);
        if (input) input.disabled = !admin || uploading;
        if (btn) btn.disabled = !admin || uploading || !selected[key]?.valid;
      }
      const refreshBtn = el('btnOtaRefresh');
      if (refreshBtn) refreshBtn.disabled = !admin || uploading;
    }

    async function handleFileSelect(targetKey, file) {
      const cap = targetKey === 'right' ? 'Right' : 'Left';
      const metaEl = el(`otaMeta${cap}`);
      const warnEl = el(`otaWarn${cap}`);
      selected[targetKey] = null;
      if (warnEl) { warnEl.textContent = ''; warnEl.hidden = true; }
      if (!file) {
        if (metaEl) metaEl.textContent = 'Belum ada file .bin dipilih.';
        setCardStatus(targetKey, '', '');
        syncButtons();
        return;
      }
      let firstByte = null;
      try {
        const slice = await file.slice(0, 1).arrayBuffer();
        const bytes = new Uint8Array(slice);
        if (bytes.length > 0) firstByte = bytes[0];
      } catch {}
      const check = validateBinFile(file, firstByte);
      if (!check.ok) {
        if (metaEl) metaEl.textContent = `${file.name} (${formatBytes(file.size)})`;
        setCardStatus(targetKey, check.error, 'bad');
        syncButtons();
        return;
      }
      const mismatch = detectTargetMismatch(targetKey, file.name);
      if (warnEl && mismatch) {
        warnEl.textContent = mismatch;
        warnEl.hidden = false;
      }
      selected[targetKey] = { file, name: check.name, size: check.size, valid: true, mismatch };
      if (metaEl) metaEl.textContent = `${check.name} · ${formatBytes(check.size)} · header ESP32 valid`;
      setCardStatus(targetKey, '', '');
      syncButtons();
    }

    async function refreshStatus() {
      if (!isAdmin()) return;
      setBridgePill('MEMERIKSA…', 'neutral');
      el('otaBridgeDetail').textContent = 'Memeriksa koneksi bridge OTA di PC kandang…';
      el('otaEspIp').textContent = '—';
      el('otaLanIp').textContent = '—';
      try {
        const token = await window.SCSFirebase?.getIdToken?.(false);
        if (!token) {
          const info = describeBridgeStatus(null, 401);
          setBridgePill(info.pillText, info.pillKind);
          el('otaBridgeDetail').textContent = info.detail;
          return;
        }
        const resp = await fetch(buildOtaUrl(baseUrl(), '/live/ota/status'), {
          method: 'GET',
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store'
        });
        let raw = null;
        try { raw = await resp.json(); } catch {}
        const info = describeBridgeStatus(resp.ok ? raw : null, resp.status);
        setBridgePill(info.pillText, info.pillKind);
        el('otaBridgeDetail').textContent = info.detail;
        el('otaEspIp').textContent = raw?.espRightIp || 'Belum terdeteksi';
        el('otaLanIp').textContent = raw?.lanHostIp || '—';
      } catch {
        const info = describeBridgeStatus(null, 0);
        setBridgePill(info.pillText, info.pillKind);
        el('otaBridgeDetail').textContent = info.detail;
      }
    }

    async function runUpload(targetKey) {
      if (!isAdmin() || uploading) return;
      const entry = selected[targetKey];
      if (!entry?.valid || !entry.file) return;
      const copy = buildConfirmCopy(targetKey, entry, entry.mismatch);
      const confirmed = typeof window.askConfirm === 'function'
        ? await window.askConfirm(copy.title, copy.message, { yes: copy.yes, tone: targetKey === 'right' ? 'blue' : 'green' })
        : false;
      if (!confirmed || !isAdmin() || uploading) return;

      uploading = true;
      syncButtons();
      const targetName = TARGETS[targetKey].name;
      setCardStatus(targetKey, `Mengunggah ${entry.name} (${formatBytes(entry.size)}) ke ${targetName}… Jangan tutup halaman ini.`, 'busy');
      try {
        const token = await window.SCSFirebase?.getIdToken?.(true);
        if (!token) {
          setCardStatus(targetKey, 'Sesi login tidak valid. Silakan masuk ulang sebagai Admin.', 'bad');
          return;
        }
        const resp = await fetch(buildOtaUrl(baseUrl(), TARGETS[targetKey].endpoint), {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/octet-stream',
            'X-Firmware-Name': entry.name
          },
          body: entry.file
        });
        let body = null;
        try { body = await resp.json(); } catch {}
        if (resp.ok && body?.ok) {
          setCardStatus(targetKey, body.message || `Firmware berhasil dikirim ke ${targetName}.`, 'ok');
          const cap = targetKey === 'right' ? 'Right' : 'Left';
          const input = el(`otaFile${cap}`);
          if (input) input.value = '';
          selected[targetKey] = null;
          el(`otaMeta${cap}`).textContent = 'Belum ada file .bin dipilih.';
          const warnEl = el(`otaWarn${cap}`);
          if (warnEl) { warnEl.textContent = ''; warnEl.hidden = true; }
          refreshStatus();
        } else {
          setCardStatus(targetKey, body?.message || `Upload gagal (HTTP ${resp.status}). Periksa koneksi PC kandang dan ESP Kanan.`, 'bad');
        }
      } catch {
        setCardStatus(targetKey, 'Gagal menghubungi bridge OTA di PC kandang. Periksa koneksi internet dan status PC kandang.', 'bad');
      } finally {
        uploading = false;
        syncButtons();
      }
    }

    el('otaFileRight').addEventListener('change', e => handleFileSelect('right', e.target.files?.[0] || null));
    el('otaFileLeft').addEventListener('change', e => handleFileSelect('left', e.target.files?.[0] || null));
    el('btnOtaRight').addEventListener('click', () => runUpload('right'));
    el('btnOtaLeft').addEventListener('click', () => runUpload('left'));
    el('btnOtaRefresh').addEventListener('click', () => refreshStatus());
    syncButtons();

    return {
      sync(shouldRefresh = false) {
        syncButtons();
        if (shouldRefresh && isAdmin()) refreshStatus();
      }
    };
  }

  let controller = null;
  if (typeof document !== 'undefined') {
    controller = initDom();
  }

  return {
    TARGETS,
    MIN_BIN_BYTES,
    MAX_BIN_BYTES,
    ESP32_MAGIC,
    buildOtaUrl,
    formatBytes,
    detectTargetMismatch,
    validateBinFile,
    buildConfirmCopy,
    describeBridgeStatus,
    sync(shouldRefresh = false) {
      if (!controller && typeof document !== 'undefined') controller = initDom();
      controller?.sync(shouldRefresh);
    }
  };
});
