(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SCSPwa = api;
})(typeof self !== 'undefined' ? self : globalThis, () => {
  function detectPlatform(ua = '', maxTouchPoints = 0) {
    const s = String(ua || '');
    const isIpadOs = /Macintosh/i.test(s) && Number(maxTouchPoints) > 1;
    const os = /iPhone|iPad|iPod/i.test(s) || isIpadOs
      ? 'ios'
      : /Android/i.test(s)
        ? 'android'
        : /Windows/i.test(s)
          ? 'windows'
          : /Macintosh|Mac OS X/i.test(s)
            ? 'macos'
            : /Linux|X11|CrOS/i.test(s)
              ? 'linux'
              : 'other';
    const browser = /EdgA|EdgiOS|Edg\//i.test(s)
      ? 'edge'
      : /SamsungBrowser/i.test(s)
        ? 'samsung'
        : /Firefox|FxiOS/i.test(s)
          ? 'firefox'
          : /CriOS|Chrome/i.test(s)
            ? 'chrome'
            : /Safari/i.test(s)
              ? 'safari'
              : 'other';
    return { os, browser };
  }

  function instructionsFor(platform) {
    const { os, browser } = platform || { os: 'other', browser: 'other' };
    if (os === 'ios') {
      return {
        label: 'iPhone / iPad (iOS)',
        steps: browser === 'safari'
          ? [
            'Ketuk tombol Bagikan (ikon kotak dengan panah ke atas) di bilah bawah Safari.',
            'Gulir ke bawah lalu pilih "Tambahkan ke Layar Utama" (Add to Home Screen).',
            'Ketuk "Tambah" di pojok kanan atas. Ikon COSTMOSYS akan muncul seperti aplikasi biasa.'
          ]
          : [
            'Buka https://costmosys.web.app menggunakan browser Safari di iPhone/iPad.',
            'Ketuk tombol Bagikan (ikon kotak dengan panah ke atas) lalu pilih "Tambahkan ke Layar Utama".',
            'Ketuk "Tambah" agar COSTMOSYS tampil di layar utama sebagai aplikasi.'
          ]
      };
    }
    if (os === 'android') {
      return {
        label: 'Android',
        steps: [
          'Ketuk tombol menu (⋮) di pojok kanan atas browser (Chrome / Edge / Samsung Internet).',
          'Pilih "Tambahkan ke layar utama" atau "Instal aplikasi" (Install app).',
          'Konfirmasi dengan mengetuk "Instal". Aplikasi COSTMOSYS akan muncul di daftar aplikasi HP.'
        ]
      };
    }
    if (os === 'macos') {
      return {
        label: 'macOS',
        steps: browser === 'safari'
          ? [
            'Di Safari (macOS Sonoma atau lebih baru), buka menu File di bilah atas.',
            'Pilih "Add to Dock…" (Tambahkan ke Dock) lalu klik "Add".',
            'COSTMOSYS dapat dibuka langsung dari Dock seperti aplikasi desktop.'
          ]
          : [
            'Di Chrome atau Edge, klik ikon Instal (layar dengan panah) di sisi kanan bilah alamat.',
            'Atau buka menu browser (⋮ / …) lalu pilih "Instal COSTMOSYS".',
            'Klik "Instal" agar COSTMOSYS terbuka di jendela aplikasi sendiri.'
          ]
      };
    }
    if (os === 'windows' || os === 'linux') {
      const label = os === 'windows' ? 'Windows' : 'Linux';
      return {
        label,
        steps: browser === 'firefox'
          ? [
            'Browser Firefox desktop belum mendukung instalasi PWA secara bawaan.',
            'Buka https://costmosys.web.app di Chrome atau Edge untuk memasang sebagai aplikasi desktop.',
            'Setelah terbuka di Chrome/Edge, klik ikon Instal di bilah alamat atau klik lagi tombol ini.'
          ]
          : [
            'Klik ikon Instal (layar dengan panah ke bawah) di ujung kanan bilah alamat Chrome / Edge.',
            'Atau buka menu browser (⋮ / …) → "Simpan dan bagikan" / "Aplikasi" → "Instal COSTMOSYS".',
            'Klik "Instal" agar shortcut COSTMOSYS muncul di Start Menu / Desktop.'
          ]
      };
    }
    return {
      label: 'Perangkat Anda',
      steps: [
        'Buka menu browser lalu pilih "Instal aplikasi" atau "Tambahkan ke layar utama".',
        'Konfirmasi pemasangan agar COSTMOSYS dapat dibuka langsung sebagai aplikasi.'
      ]
    };
  }

  function isStandalone(win) {
    if (!win) return false;
    try {
      if (win.navigator && win.navigator.standalone === true) return true;
      if (typeof win.matchMedia === 'function') {
        if (win.matchMedia('(display-mode: standalone)').matches) return true;
        if (win.matchMedia('(display-mode: window-controls-overlay)').matches) return true;
      }
    } catch {}
    return false;
  }

  function init() {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }

    const btn = document.getElementById('pwaInstallBtn');
    const dialog = document.getElementById('pwaInstallDialog');
    const badge = document.getElementById('pwaPlatformBadge');
    const status = document.getElementById('pwaInstallStatus');
    const stepsList = document.getElementById('pwaInstallSteps');
    const triggerBtn = document.getElementById('pwaDialogInstallBtn');
    const closeBtn = document.getElementById('pwaDialogCloseBtn');
    if (!btn) return;

    let deferredPrompt = null;
    let installed = isStandalone(window);

    function syncButtonLabel() {
      const labelEl = btn.querySelector('.pwa-btn-label');
      if (labelEl) labelEl.textContent = installed ? 'Aplikasi Terpasang' : 'Unduh Aplikasi COSTMOSYS';
      btn.dataset.installed = installed ? 'true' : 'false';
    }

    function openGuide(message) {
      if (!dialog) return;
      const platform = detectPlatform(navigator.userAgent, navigator.maxTouchPoints || 0);
      const guide = instructionsFor(platform);
      if (badge) badge.textContent = guide.label;
      if (status) {
        status.textContent = message || (installed
          ? 'Aplikasi COSTMOSYS sudah terpasang dan aktif di perangkat ini.'
          : deferredPrompt
            ? 'Perangkat Anda mendukung pemasangan langsung 1 klik.'
            : 'Ikuti langkah singkat berikut untuk memasang COSTMOSYS sebagai aplikasi di perangkat Anda:');
      }
      if (stepsList) {
        stepsList.innerHTML = '';
        if (!installed) {
          for (const step of guide.steps) {
            const li = document.createElement('li');
            li.textContent = step;
            stepsList.appendChild(li);
          }
        }
        stepsList.hidden = installed;
      }
      if (triggerBtn) triggerBtn.hidden = installed || !deferredPrompt;
      if (typeof dialog.showModal === 'function') {
        if (!dialog.open) dialog.showModal();
      } else {
        dialog.setAttribute('open', '');
      }
    }

    async function promptInstall() {
      if (!deferredPrompt) return false;
      const promptEvent = deferredPrompt;
      deferredPrompt = null;
      try {
        await promptEvent.prompt();
        const choice = await promptEvent.userChoice;
        if (choice && choice.outcome === 'accepted') {
          installed = true;
          syncButtonLabel();
          if (dialog && dialog.open) dialog.close();
          return true;
        }
      } catch {}
      syncButtonLabel();
      return false;
    }

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredPrompt = e;
      syncButtonLabel();
    });

    window.addEventListener('appinstalled', () => {
      installed = true;
      deferredPrompt = null;
      syncButtonLabel();
      if (dialog && dialog.open) dialog.close();
    });

    btn.addEventListener('click', async () => {
      if (installed) {
        openGuide();
        return;
      }
      if (deferredPrompt) {
        const ok = await promptInstall();
        if (!ok) openGuide('Pemasangan dibatalkan. Anda dapat memasang kapan saja lewat langkah berikut:');
        return;
      }
      openGuide();
    });

    if (triggerBtn) {
      triggerBtn.addEventListener('click', async () => {
        await promptInstall();
      });
    }
    if (closeBtn && dialog) {
      closeBtn.addEventListener('click', () => {
        if (typeof dialog.close === 'function') dialog.close();
        else dialog.removeAttribute('open');
      });
    }
    if (dialog) {
      dialog.addEventListener('click', (e) => {
        if (e.target === dialog && typeof dialog.close === 'function') dialog.close();
      });
    }

    syncButtonLabel();
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
  }

  return { detectPlatform, instructionsFor, isStandalone };
});
