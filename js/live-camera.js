(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SCSLiveCamera = api;
})(typeof self !== 'undefined' ? self : globalThis, () => {
  const CLASS_LABELS = {
    cow_standing: 'Sapi berdiri',
    cow_lying: 'Sapi berbaring',
    person: 'Orang'
  };
  const REFRESH_LEAD_MS = 5 * 60 * 1000;
  const FALLBACK_REFRESH_MS = 50 * 60 * 1000;
  const STATUS_INTERVAL_MS = 5000;
  const BACKOFF_BASE_MS = 2000;
  const BACKOFF_MAX_MS = 30000;

  function cleanBase(baseUrl) {
    if (typeof baseUrl !== 'string') return '';
    return baseUrl.trim().replace(/\/+$/, '');
  }

  function buildUrl(baseUrl, endpoint, token) {
    if (typeof token !== 'string' || !token.trim()) return null;
    return `${cleanBase(baseUrl)}${endpoint}?token=${encodeURIComponent(token.trim())}`;
  }

  function buildStreamUrl(baseUrl, token) {
    return buildUrl(baseUrl, '/live/stream.mjpg', token);
  }

  function buildStatusUrl(baseUrl, token) {
    return buildUrl(baseUrl, '/live/status.json', token);
  }

  function decodeBase64Url(segment) {
    const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
    const pad = normalized.length % 4;
    const padded = pad ? normalized + '='.repeat(4 - pad) : normalized;
    if (typeof atob === 'function') {
      const binary = atob(padded);
      const bytes = Uint8Array.from(binary, c => c.charCodeAt(0));
      return new TextDecoder().decode(bytes);
    }
    return Buffer.from(padded, 'base64').toString('utf8');
  }

  function decodeJwtExpMs(token) {
    if (typeof token !== 'string') return null;
    const parts = token.split('.');
    if (parts.length !== 3 || !parts[1]) return null;
    try {
      const payload = JSON.parse(decodeBase64Url(parts[1]));
      if (payload && typeof payload.exp === 'number' && Number.isFinite(payload.exp)) {
        return payload.exp * 1000;
      }
    } catch {}
    return null;
  }

  function refreshDelayMs(token, now = Date.now(), leadMs = REFRESH_LEAD_MS) {
    const expMs = decodeJwtExpMs(token);
    if (expMs === null) return FALLBACK_REFRESH_MS;
    const remaining = expMs - now;
    if (remaining <= 0) return 0;
    if (remaining <= leadMs) return Math.max(1000, Math.floor(remaining * 0.5));
    return remaining - leadMs;
  }

  function backoffDelayMs(attempt, baseMs = BACKOFF_BASE_MS, maxMs = BACKOFF_MAX_MS) {
    const n = Number.isFinite(attempt) ? Math.max(0, Math.floor(attempt)) : 0;
    return Math.min(maxMs, baseMs * Math.pow(2, n));
  }

  function finiteNonNeg(value) {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
  }

  function intNonNeg(value) {
    return Number.isInteger(value) && value >= 0 ? value : null;
  }

  function parseStallsMap(rawStalls) {
    if (!rawStalls || typeof rawStalls !== 'object' || Array.isArray(rawStalls)) return null;
    const out = {};
    for (const [id, posture] of Object.entries(rawStalls)) {
      if (/^S\d{2,3}$/.test(id) && (posture === 'standing' || posture === 'lying')) {
        out[id] = posture;
      }
    }
    return Object.keys(out).length ? out : null;
  }

  function parseStatus(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const rawCounts = raw.counts && typeof raw.counts === 'object' && !Array.isArray(raw.counts) ? raw.counts : {};
    const counts = {
      cow_standing: intNonNeg(rawCounts.cow_standing),
      cow_lying: intNonNeg(rawCounts.cow_lying),
      person: intNonNeg(rawCounts.person)
    };
    const lfw = raw.lastFirebaseWrite && typeof raw.lastFirebaseWrite === 'object' && !Array.isArray(raw.lastFirebaseWrite)
      ? {
          status: Number.isInteger(raw.lastFirebaseWrite.status) ? raw.lastFirebaseWrite.status : null,
          ts: finiteNonNeg(raw.lastFirebaseWrite.ts)
        }
      : null;
    const stalls = {};
    if (raw.stalls && typeof raw.stalls === 'object' && !Array.isArray(raw.stalls)) {
      for (const [id, val] of Object.entries(raw.stalls)) {
        if (val === 'standing' || val === 'cow_standing') stalls[id] = 'standing';
        else if (val === 'lying' || val === 'cow_lying') stalls[id] = 'lying';
      }
    }
    return {
      ok: raw.ok === true,
      cameraConnected: raw.cameraConnected === true,
      fps: finiteNonNeg(raw.fps),
      analysedFps: finiteNonNeg(raw.analysedFps),
      counts,
      stalls: parseStallsMap(raw.stalls),
      stalls,
      lastFrameTs: finiteNonNeg(raw.lastFrameTs),
      viewers: intNonNeg(raw.viewers),
      maxViewers: intNonNeg(raw.maxViewers),
      lastFirebaseWrite: lfw,
      error: typeof raw.error === 'string' ? raw.error : null
    };
  }

  function formatBusyDetail(maxViewers) {
    const n = intNonNeg(maxViewers) || 1;
    return `Siaran langsung hanya bisa ditonton ${n} orang sekaligus; coba lagi sebentar.`;
  }

  function resolveErrorState(httpStatus, body) {
    if (httpStatus === 503 || body?.error === 'busy' || body?.reason === 'viewer_limit_reached') {
      return {
        code: 'busy',
        pillText: 'PENONTON PENUH',
        pillKind: 'neutral',
        message: 'Kamera sedang ditonton pengguna lain',
        detail: formatBusyDetail(body?.maxViewers),
        needsTokenRefresh: false
      };
    }
    if (httpStatus === 401 || httpStatus === 403) {
      return {
        code: 'unauthorized',
        pillText: 'SESI KEDALUWARSA',
        pillKind: 'neutral',
        message: 'Sesi login tidak valid',
        detail: 'Sesi login Anda tidak berlaku atau kedaluwarsa. Muat ulang halaman.',
        needsTokenRefresh: true
      };
    }
    if (!httpStatus || httpStatus === 0 || httpStatus === 502 || httpStatus === 504) {
      return {
        code: 'unreachable',
        pillText: 'TIDAK TERJANGKAU',
        pillKind: 'neutral',
        message: 'PC kandang tidak terjangkau',
        detail: 'PC kandang atau layanan kamera belum dapat dihubungi; mungkin sedang mati atau tidak ada internet.',
        needsTokenRefresh: false
      };
    }
    return {
      code: 'unavailable',
      pillText: 'TIDAK TERSEDIA',
      pillKind: 'neutral',
      message: 'Kamera live tidak tersedia',
      detail: 'Layanan kamera kandang mengembalikan respons yang tidak valid.',
      needsTokenRefresh: false
    };
  }

  function formatStatusParts(status, formatTime) {
    if (!status) {
      return {
        connText: 'Kamera tidak terhubung',
        countsText: '',
        fpsText: '',
        updatedText: ''
      };
    }
    const connText = status.cameraConnected ? 'Kamera terhubung' : 'Kamera tidak terhubung';
    const countItems = [];
    for (const [key, label] of Object.entries(CLASS_LABELS)) {
      const value = status.counts[key];
      if (value !== null) countItems.push(`${label}: ${value}`);
    }
    const fpsParts = [];
    if (status.fps !== null) fpsParts.push(`${status.fps.toFixed(1).replace('.', ',')} FPS`);
    if (status.analysedFps !== null) fpsParts.push(`Analisis ${status.analysedFps.toFixed(1).replace('.', ',')} FPS`);
    const updatedText = status.lastFrameTs !== null
      ? `Pembaruan ${typeof formatTime === 'function' ? formatTime(status.lastFrameTs) : String(status.lastFrameTs)}`
      : 'Pembaruan —';
    return {
      connText,
      countsText: countItems.join(' · '),
      fpsText: fpsParts.join(' · '),
      updatedText
    };
  }

  function createController(options) {
    const getBaseUrl = typeof options.baseUrl === 'function' ? options.baseUrl : () => options.baseUrl;
    const getToken = options.getToken;
    const isSignedIn = options.isSignedIn;
    const isPanelVisible = options.isPanelVisible;
    const isDocumentVisible = options.isDocumentVisible;
    const fetchImpl = options.fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    const onState = options.onState;
    const now = options.now || (() => Date.now());
    const statusIntervalMs = options.statusIntervalMs || STATUS_INTERVAL_MS;
    const setTimer = options.setTimer || ((fn, ms) => setTimeout(fn, ms));
    const clearTimer = options.clearTimer || (id => clearTimeout(id));

    let active = false;
    let paused = false;
    let streamLoaded = false;
    let streamUrl = null;
    let currentToken = null;
    let status = null;
    let mode = 'idle';
    let pillText = 'TIDAK AKTIF';
    let pillKind = 'neutral';
    let message = 'Masuk untuk melihat umpan kamera kandang.';
    let detail = '';
    let backoffAttempt = 0;
    let runId = 0;
    let pollTimer = null;
    let retryTimer = null;
    let refreshTimer = null;
    let abortController = null;

    function clearTimers() {
      if (pollTimer !== null) { clearTimer(pollTimer); pollTimer = null; }
      if (retryTimer !== null) { clearTimer(retryTimer); retryTimer = null; }
      if (refreshTimer !== null) { clearTimer(refreshTimer); refreshTimer = null; }
      if (abortController) { abortController.abort(); abortController = null; }
    }

    function emit() {
      onState?.({
        active,
        paused,
        mode,
        pillText,
        pillKind,
        message,
        detail,
        streamUrl,
        streamLoaded,
        status
      });
    }

    function stopStream(nextMode, nextPill, nextMessage, keepStatus = false, nextDetail = '') {
      runId++;
      clearTimers();
      active = false;
      streamUrl = null;
      streamLoaded = false;
      mode = nextMode;
      pillText = nextPill;
      pillKind = 'neutral';
      message = nextMessage;
      detail = nextDetail;
      if (!keepStatus) status = null;
      emit();
    }

    function canStream() {
      return Boolean(isSignedIn() && !paused && isPanelVisible() && isDocumentVisible());
    }

    function scheduleTokenRefresh(token, generation, minDelayMs = 1000) {
      if (refreshTimer !== null) { clearTimer(refreshTimer); refreshTimer = null; }
      const delay = Math.max(minDelayMs, refreshDelayMs(token, now()));
      refreshTimer = setTimer(() => {
        refreshTimer = null;
        if (generation !== runId || !canStream()) return;
        refreshTokenAndReconnect(generation);
      }, delay);
    }

    function schedulePoll(generation) {
      if (pollTimer !== null) { clearTimer(pollTimer); pollTimer = null; }
      pollTimer = setTimer(() => {
        pollTimer = null;
        if (generation !== runId || !canStream()) return;
        pollStatus(generation, false);
      }, statusIntervalMs);
    }

    function scheduleRetry(generation) {
      if (retryTimer !== null) { clearTimer(retryTimer); retryTimer = null; }
      const delay = backoffDelayMs(backoffAttempt);
      backoffAttempt++;
      retryTimer = setTimer(() => {
        retryTimer = null;
        if (generation !== runId || !canStream()) return;
        pollStatus(generation, true);
      }, delay);
    }

    async function fetchStatus(token, generation) {
      const url = buildStatusUrl(getBaseUrl(), token);
      if (!url || !fetchImpl) return { ok: false, status: 0, body: null };
      if (abortController) abortController.abort();
      const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
      abortController = ctrl;
      try {
        const res = await fetchImpl(url, {
          method: 'GET',
          mode: 'cors',
          credentials: 'omit',
          cache: 'no-store',
          signal: ctrl ? ctrl.signal : undefined
        });
        if (generation !== runId) return { aborted: true };
        let body = null;
        try { body = await res.json(); } catch {}
        return { ok: res.ok, httpStatus: res.status, body };
      } catch (error) {
        if (error && error.name === 'AbortError') return { aborted: true };
        return { ok: false, httpStatus: 0, body: null };
      } finally {
        if (abortController === ctrl) abortController = null;
      }
    }

    async function ensureToken(forceRefresh) {
      if (!isSignedIn() || typeof getToken !== 'function') return null;
      try {
        const token = await getToken(Boolean(forceRefresh));
        return typeof token === 'string' && token.trim() ? token.trim() : null;
      } catch {
        return null;
      }
    }

    async function refreshTokenAndReconnect(generation) {
      const nextToken = await ensureToken(true);
      if (generation !== runId || !canStream()) return;
      if (!nextToken) {
        streamUrl = null;
        streamLoaded = false;
        mode = 'unauthorized';
        pillText = 'SESI KEDALUWARSA';
        pillKind = 'neutral';
        message = 'Sesi login tidak valid';
        detail = 'Sesi login Anda tidak berlaku atau kedaluwarsa. Muat ulang halaman.';
        emit();
        scheduleRetry(generation);
        return;
      }
      const changed = nextToken !== currentToken;
      currentToken = nextToken;
      scheduleTokenRefresh(currentToken, generation, changed ? 1000 : 30000);
      if (changed && status?.cameraConnected) {
        streamLoaded = false;
        streamUrl = buildStreamUrl(getBaseUrl(), currentToken);
        mode = 'connecting';
        pillText = 'MENGHUBUNGKAN…';
        pillKind = 'neutral';
        message = 'Memperbarui sesi kamera live…';
        detail = '';
        emit();
      }
    }

    async function pollStatus(generation, forceRefreshToken) {
      if (generation !== runId || !canStream()) return;
      const force = Boolean(forceRefreshToken || (currentToken && refreshDelayMs(currentToken, now()) === 0));
      const token = await ensureToken(force);
      if (generation !== runId || !canStream()) return;
      if (!token) {
        streamUrl = null;
        streamLoaded = false;
        status = null;
        mode = 'unauthorized';
        pillText = 'SESI KEDALUWARSA';
        pillKind = 'neutral';
        message = 'Sesi login tidak valid';
        detail = 'Sesi login Anda tidak berlaku atau kedaluwarsa. Muat ulang halaman.';
        emit();
        scheduleRetry(generation);
        return;
      }
      const prevToken = currentToken;
      currentToken = token;
      if (currentToken !== prevToken || refreshTimer === null) {
        scheduleTokenRefresh(currentToken, generation);
      }

      let result = await fetchStatus(currentToken, generation);
      if (result.aborted || generation !== runId || !canStream()) return;

      if (result.httpStatus === 401) {
        const refreshed = await ensureToken(true);
        if (generation !== runId || !canStream()) return;
        if (refreshed && refreshed !== currentToken) {
          currentToken = refreshed;
          scheduleTokenRefresh(currentToken, generation);
          result = await fetchStatus(currentToken, generation);
          if (result.aborted || generation !== runId || !canStream()) return;
        }
      }

      if (!result.ok) {
        const err = resolveErrorState(result.httpStatus, result.body);
        streamUrl = null;
        streamLoaded = false;
        status = null;
        mode = err.code;
        pillText = err.pillText;
        pillKind = err.pillKind;
        message = err.message;
        detail = err.detail;
        emit();
        scheduleRetry(generation);
        return;
      }

      const parsed = parseStatus(result.body);
      if (!parsed) {
        streamUrl = null;
        streamLoaded = false;
        status = null;
        mode = 'unavailable';
        pillText = 'TIDAK TERSEDIA';
        pillKind = 'neutral';
        message = 'Kamera live tidak tersedia';
        detail = 'Layanan kamera kandang mengembalikan respons yang tidak valid.';
        emit();
        scheduleRetry(generation);
        return;
      }

      status = parsed;
      backoffAttempt = 0;

      if (!parsed.cameraConnected) {
        streamUrl = null;
        streamLoaded = false;
        if (!parsed.lastFrameTs) {
          mode = 'starting';
          pillText = 'MEMULAI…';
          pillKind = 'neutral';
          message = 'Layanan kamera sedang dimulai';
          detail = 'Layanan kamera baru berjalan dan belum menerima frame pertama.';
        } else {
          mode = 'disconnected';
          pillText = 'KAMERA TERPUTUS';
          pillKind = 'neutral';
          message = 'CCTV belum terhubung ke PC kandang';
          detail = 'Model sedang berjalan, tetapi kamera CCTV belum terhubung ke PC kandang.';
        }
        emit();
        schedulePoll(generation);
        return;
      }

      if (!streamLoaded && parsed.viewers !== null && parsed.maxViewers !== null && parsed.viewers >= parsed.maxViewers) {
        streamUrl = null;
        streamLoaded = false;
        mode = 'busy';
        pillText = 'PENONTON PENUH';
        pillKind = 'neutral';
        message = 'Kamera sedang ditonton pengguna lain';
        detail = formatBusyDetail(parsed.maxViewers);
        emit();
        scheduleRetry(generation);
        return;
      }

      const nextStreamUrl = buildStreamUrl(getBaseUrl(), currentToken);
      if (streamUrl !== nextStreamUrl) {
        streamLoaded = false;
        streamUrl = nextStreamUrl;
        mode = 'connecting';
        pillText = 'MENGHUBUNGKAN…';
        pillKind = 'neutral';
        message = 'Menghubungkan kamera live…';
        detail = '';
      } else if (streamLoaded) {
        mode = 'live';
        pillText = 'LIVE';
        pillKind = 'normal';
        message = '';
        detail = '';
      }
      emit();
      schedulePoll(generation);
    }

    function sync() {
      if (!isSignedIn()) {
        backoffAttempt = 0;
        currentToken = null;
        stopStream('signed_out', 'TIDAK AKTIF', 'Masuk untuk melihat umpan kamera kandang.');
        return;
      }
      if (paused) {
        stopStream('paused', 'DIJEDA', 'Kamera live dijeda', true, 'Kamera live dijeda untuk menghemat bandwidth.');
        return;
      }
      if (!isPanelVisible() || !isDocumentVisible()) {
        stopStream('hidden', 'DIHENTIKAN', 'Kamera live berhenti saat panel atau tab tidak aktif.', true);
        return;
      }
      if (active) return;
      active = true;
      const generation = ++runId;
      mode = 'connecting';
      pillText = 'MENGHUBUNGKAN…';
      pillKind = 'neutral';
      message = 'Menghubungkan kamera live…';
      detail = '';
      emit();
      pollStatus(generation, false);
    }

    function onStreamLoad() {
      if (!active || !streamUrl) return;
      backoffAttempt = 0;
      streamLoaded = true;
      mode = 'live';
      pillText = 'LIVE';
      pillKind = 'normal';
      message = '';
      detail = '';
      emit();
    }

    async function onStreamError() {
      if (!active) return;
      const generation = runId;
      if (pollTimer !== null) { clearTimer(pollTimer); pollTimer = null; }
      streamUrl = null;
      streamLoaded = false;
      mode = 'unavailable';
      pillText = 'TIDAK TERSEDIA';
      pillKind = 'neutral';
      message = 'Kamera live tidak tersedia';
      detail = 'Memeriksa status layanan kamera kandang…';
      emit();

      if (!canStream()) return;
      if (currentToken) {
        const probe = await fetchStatus(currentToken, generation);
        if (probe.aborted || generation !== runId || !canStream()) return;
        if (!probe.ok) {
          const err = resolveErrorState(probe.httpStatus, probe.body);
          mode = err.code;
          pillText = err.pillText;
          pillKind = err.pillKind;
          message = err.message;
          detail = err.detail;
          emit();
        } else {
          const parsed = parseStatus(probe.body);
          if (parsed && parsed.viewers !== null && parsed.maxViewers !== null && parsed.viewers >= parsed.maxViewers) {
            mode = 'busy';
            pillText = 'PENONTON PENUH';
            pillKind = 'neutral';
            message = 'Kamera sedang ditonton pengguna lain';
            detail = formatBusyDetail(parsed.maxViewers);
            emit();
          } else if (parsed && !parsed.cameraConnected) {
            mode = parsed.lastFrameTs ? 'disconnected' : 'starting';
            pillText = parsed.lastFrameTs ? 'KAMERA TERPUTUS' : 'MEMULAI…';
            pillKind = 'neutral';
            message = parsed.lastFrameTs ? 'CCTV belum terhubung ke PC kandang' : 'Layanan kamera sedang dimulai';
            detail = parsed.lastFrameTs
              ? 'Model sedang berjalan, tetapi kamera CCTV belum terhubung ke PC kandang.'
              : 'Layanan kamera baru berjalan dan belum menerima frame pertama.';
            emit();
          }
        }
      }
      scheduleRetry(generation);
    }

    function retry() {
      backoffAttempt = 0;
      if (paused) paused = false;
      if (!canStream()) {
        sync();
        return;
      }
      active = false;
      sync();
    }

    function setPaused(nextPaused) {
      const next = Boolean(nextPaused);
      if (paused === next) return;
      paused = next;
      if (!paused) backoffAttempt = 0;
      sync();
    }

    function destroy() {
      runId++;
      clearTimers();
      active = false;
      streamUrl = null;
      streamLoaded = false;
    }

    return {
      sync,
      retry,
      setPaused,
      onStreamLoad,
      onStreamError,
      destroy,
      isPaused: () => paused
    };
  }

  return {
    CLASS_LABELS,
    REFRESH_LEAD_MS,
    FALLBACK_REFRESH_MS,
    STATUS_INTERVAL_MS,
    BACKOFF_BASE_MS,
    BACKOFF_MAX_MS,
    buildStreamUrl,
    buildStatusUrl,
    decodeJwtExpMs,
    refreshDelayMs,
    backoffDelayMs,
    parseStatus,
    resolveErrorState,
    formatStatusParts,
    createController
  };
});
