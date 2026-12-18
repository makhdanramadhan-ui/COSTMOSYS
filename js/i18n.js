(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SCSI18n = api;
})(typeof self !== 'undefined' ? self : globalThis, () => {
  const STORAGE_KEY = 'scs_lang';
  const ATTRS = ['placeholder', 'title', 'aria-label'];

  const EXACT = Object.freeze({
    'Memuat — COSTMOSYS': 'Loading — COSTMOSYS',
    'Memulihkan sesi dengan aman…': 'Restoring session safely…',
    'Coba muat ulang': 'Try reloading',
    'Pantau kandang.': 'Monitor the barn.',
    'Atur sprinkler.': 'Control the sprinkler.',
    'Pantau suhu, kelembapan, dan THI lingkungan kandang. Kelola sprinkler sesuai izin akun Anda.': 'Monitor barn temperature, humidity, and THI. Manage the sprinkler according to your account permissions.',
    'Kandang A': 'Barn A',
    'Monitoring dan sprinkler': 'Monitoring and sprinkler',
    'Akses pengelola kandang': 'Barn manager access',
    'COSTMOSYS · Akses pengelola': 'COSTMOSYS · Manager access',
    'Ruang privat': 'Private area',
    'Masuk ke panel': 'Sign in to panel',
    'Gunakan akun terdaftar untuk melihat sensor': 'Use a registered account to view sensors',
    'dan mengelola sprinkler.': 'and manage the sprinkler.',
    'Alamat email': 'Email address',
    'Masukkan password': 'Enter password',
    'Hanya untuk akun pengelola yang terdaftar.': 'For registered manager accounts only.',
    'Masuk ke dashboard': 'Sign in to dashboard',
    'Memeriksa sesi login…': 'Checking login session…',
    'Belum punya akses?': 'No access yet?',
    'Hubungi administrator kandang untuk mendapatkan akun. Tidak ada pendaftaran publik.': 'Contact the barn administrator for an account. Public sign-up is disabled.',
    'COSTMOSYS · Monitoring & sprinkler': 'COSTMOSYS · Monitoring & sprinkler',
    'Autentikasi Firebase': 'Firebase Authentication',
    'Lewati ke konten': 'Skip to content',
    'RUANG KENDALI': 'CONTROL ROOM',
    'Ruang kendali': 'Control room',
    'Overview': 'Overview',
    'Riwayat sensor': 'Sensor history',
    'Aktivitas sprinkler': 'Sprinkler activity',
    'Aktivitas Sapi': 'Cow Activity',
    'Dashboard Admin': 'Admin Dashboard',
    'Upload Firmware OTA': 'OTA Firmware Upload',
    'Unduh Aplikasi COSTMOSYS': 'Download COSTMOSYS App',
    'Aplikasi Terpasang': 'App Installed',
    'Instal sekarang': 'Install now',
    'Tutup': 'Close',
    'Mendukung Android, iOS/iPadOS, Windows, macOS, dan Linux tanpa toko aplikasi.': 'Supports Android, iOS/iPadOS, Windows, macOS, and Linux without an app store.',
    'Aplikasi COSTMOSYS sudah terpasang dan aktif di perangkat ini.': 'The COSTMOSYS app is already installed and active on this device.',
    'Perangkat Anda mendukung pemasangan langsung 1 klik.': 'Your device supports direct 1-click installation.',
    'Ikuti langkah singkat berikut untuk memasang COSTMOSYS sebagai aplikasi di perangkat Anda:': 'Follow these short steps to install COSTMOSYS as an app on your device:',
    'Pemasangan dibatalkan. Anda dapat memasang kapan saja lewat langkah berikut:': 'Installation was cancelled. You can install anytime using these steps:',
    'Pengelola': 'Manager',
    'Akun terautentikasi': 'Authenticated account',
    'Keluar dari akun': 'Sign out',
    'Keluar': 'Sign out',
    'Ganti tema': 'Switch theme',
    'Buka navigasi': 'Open navigation',
    'Tutup menu': 'Close menu',
    'Buka profil': 'Open profile',
    'Pilih bahasa': 'Choose language',
    'MENGHUBUNGKAN…': 'CONNECTING…',
    'TERHUBUNG': 'CONNECTED',
    'OFFLINE / DATA LAMA': 'OFFLINE / STALE DATA',
    'OFFLINE': 'OFFLINE',
    'Akses belum aktif': 'Access inactive',
    'Halo,': 'Hello,',
    'Selamat datang di COSTMOSYS.': 'Welcome to COSTMOSYS.',
    'Pantau': 'Monitor',
    'kondisi': 'conditions in',
    'Kandang A dalam satu tempat.': 'Barn A in one place.',
    'Kenali kondisi kandang. Kendalikan dengan data.': 'Know your barn. Control with data.',
    'Memuat waktu…': 'Loading time…',
    'Memeriksa izin akun…': 'Checking account permissions…',
    'Sprinkler kandang': 'Barn sprinkler',
    'BELUM DIKETAHUI': 'UNKNOWN',
    'MENYEMPROT': 'SPRAYING',
    'MATI': 'OFF',
    'NYALA': 'ON',
    'Menunggu data sensor…': 'Waiting for sensor data…',
    'Menunggu status sprinkler terbaru.': 'Waiting for latest sprinkler status.',
    'Tidak ada status perangkat terbaru. Nilai lama tidak dipakai sebagai data live.': 'No recent device status. Stale values are not used as live data.',
    'Status siklus belum diketahui.': 'Cycle status unknown.',
    'Jumlah semprot otomatis belum diketahui.': 'Automatic spray count unknown.',
    'Mode operasi': 'Operation mode',
    'Pilih cara mengelola sprinkler': 'Choose how to manage the sprinkler',
    'Otomatis': 'Automatic',
    'Manual': 'Manual',
    'Nyalakan manual': 'Turn on manually',
    'Matikan manual': 'Turn off manually',
    'Manual tidak termasuk batas harian otomatis dan menyala sampai dimatikan. Mode otomatis tetap berjalan meskipun halaman ini ditutup.': 'Manual spray does not count toward the daily automatic limit and stays on until turned off. Automatic mode keeps running even when this page is closed.',
    'Manual menyala sampai dimatikan, termasuk saat internet putus. Durasi, cooldown, dan batas harian otomatis tidak membatasi manual. Uji tanpa beban AC dahulu.': 'Manual stays on until turned off, even if internet drops. Duration, cooldown, and daily auto limit do not restrict manual mode. Test without AC load first.',
    'Suhu rata-rata': 'Average temperature',
    'Kelembapan udara': 'Air humidity',
    'Indeks THI kandang': 'Barn THI index',
    'Agregat suhu & kelembapan': 'Aggregate temperature & humidity',
    'MENUNGGU DATA': 'WAITING FOR DATA',
    'TERPANTAU': 'MONITORED',
    'NORMAL': 'NORMAL',
    'MENDEKATI THRESHOLD': 'APPROACHING THRESHOLD',
    'THRESHOLD TERCAPAI': 'THRESHOLD REACHED',
    'DATA LAMA': 'STALE DATA',
    'DATA PARSIAL': 'PARTIAL DATA',
    'Di bawah rentang pendekatan': 'Below approach band',
    'Mendekati threshold': 'Approaching threshold',
    'Threshold tercapai': 'Threshold reached',
    'Belum aktif': 'Not active',
    'Menunggu pengaturan tersimpan.': 'Waiting for saved settings.',
    'Titik terendah': 'Lowest point',
    'Titik tertinggi': 'Highest point',
    'Threshold suhu': 'Temperature threshold',
    'Threshold THI': 'THI threshold',
    'Min/maks antar titik · pembacaan terkini': 'Min/max across points · latest reading',
    'input RH untuk THI': 'RH input for THI',
    'RH rata-rata': 'Average RH',
    'Input rumus THI · pembacaan terkini': 'THI formula input · latest reading',
    'Cara menghitung THI': 'How THI is calculated',
    'Rata-rata suhu DS dan RH DHT terkini': 'Latest average DS temperature and DHT humidity',
    'Kondisi Sapi': 'Cow Condition',
    'Level ditentukan dari THI terhadap threshold kandang dengan konfirmasi postur kamera. Ini indikator risiko heat stress, bukan diagnosis kesehatan.': 'Level is determined from THI against the barn threshold with camera posture confirmation. This is a heat stress risk indicator, not a health diagnosis.',
    'Indikator risiko stres panas': 'Heat stress risk indicator',
    'THI kandang · konfirmasi postur kamera': 'Barn THI · camera posture confirmation',
    'Menunggu pembacaan THI terkini dan threshold tersimpan.': 'Waiting for latest THI reading and saved threshold.',
    'Konfirmasi perilaku': 'Behavioral confirmation',
    'Memeriksa umpan pengamatan…': 'Checking observation feed…',
    'Konteks orang di kandang': 'People in barn context',
    'MEMERIKSA UMPAN': 'CHECKING FEED',
    'Mengikuti threshold THI kandang (batas mendekati threshold −4 THI, konstanta sementara sebelum kalibrasi). Bukan diagnosis kesehatan; keberadaan orang hanya info konteks dan tidak mengubah level.': 'Follows the barn THI threshold (approach bound −4 THI, provisional constant prior to calibration). Not a health diagnosis; human presence is context only and does not change the level.',
    'Paparan panas kandang': 'Barn heat exposure',
    'Memuat pembacaan sensor…': 'Loading sensor readings…',
    'Mengukur lingkungan kandang dari sensor yang masih terkini, bukan respons sapi.': 'Measures barn environment from fresh sensors, not cow physiological response.',
    'Postur teramati': 'Observed posture',
    'Durasi postur hanya dari rentang video yang diproses, per zona, bukan jam berdiri satu sapi.': 'Posture duration comes only from processed video windows per zone, not one cow standing hours.',
    'Buka Aktivitas Sapi': 'Open Cow Activity',
    'Konteks orang': 'Human context',
    'Tidak ada deteksi orang bukan bukti tidak ada orang. Kehadiran dalam detik tidak dicatat.': 'No person detected is not proof no one is present. Sub-minute presence is not logged.',
    'Sprinkler dan cooldown': 'Sprinkler and cooldown',
    'Menunggu laporan perangkat…': 'Waiting for device report…',
    'Status dan siklus berasal dari laporan perangkat, bukan penghitung browser.': 'Status and cycle come from device telemetry, not browser counters.',
    'Stress Ringan': 'Mild Stress',
    'Stress Berat': 'Severe Stress',
    'Tren sensor': 'Sensor trend',
    '1 jam terakhir, waktu WIB. Celah pada garis berarti data tidak tersedia.': 'Last 1 hour, WIB time. Gaps in the line mean data was unavailable.',
    'Suhu rata-rata (°C)': 'Average temperature (°C)',
    'Kelembapan rata-rata (%RH)': 'Average humidity (%RH)',
    'THI agregat': 'Aggregate THI',
    'jam terakhir': 'hours ago',
    'Belum ada data sensor': 'No sensor data yet',
    'Grafik muncul setelah pembacaan diterima.': 'Chart appears once readings are received.',
    'Bersihkan grafik': 'Clear chart',
    'Garis putus-putus menandai threshold pada dasar kontrol yang tersimpan. Data yang hilang tidak dianggap nol.': 'Dashed line marks the threshold on the saved control basis. Missing data is never treated as zero.',
    'Pengaturan kontrol otomatis': 'Automatic control settings',
    'Perubahan berlaku setelah disimpan.': 'Changes take effect after saving.',
    'Reset ke default': 'Reset to default',
    'Fallback OpenWeather · semua DS mati': 'OpenWeather fallback · all DS sensors down',
    'Fallback OpenWeather · semua DHT mati': 'OpenWeather fallback · all DHT sensors down',
    'Memakai data fallback OpenWeather': 'Using OpenWeather fallback data',
    'Perangkat harus terhubung sebelum mode dapat diubah.': 'The device must be connected before the mode can be changed.',
    'Belum dikirim: perangkat belum terhubung. Coba lagi saat status TERHUBUNG.': 'Not sent: the device is not connected. Try again when the status is CONNECTED.',
    'Dasar kontrol': 'Control basis',
    'Suhu DS': 'DS Temperature',
    'Minimal 1 DS terbaca · sepanjang waktu': 'At least 1 DS valid · all day',
    'Minimal 1 DS + 1 DHT terbaca · sepanjang waktu': 'At least 1 DS + 1 DHT valid · all day',
    'Sesuai jadwal': 'By schedule',
    'Ikuti jendela waktu, tanpa threshold': 'Follow time windows, no threshold',
    'Profil terpilih berjalan sepanjang waktu memakai pembacaan sensor terbaru. Batas harian dipakai bersama.': 'Selected profile runs all day using the latest sensor readings. Daily limit is shared.',
    'Threshold & proteksi': 'Threshold & protection',
    'Threshold semprot suhu (°C)': 'Temperature spray threshold (°C)',
    'Threshold semprot THI': 'THI spray threshold',
    'Durasi semprot (menit)': 'Spray duration (minutes)',
    'Cooldown (menit)': 'Cooldown (minutes)',
    'Maksimal semprot per hari': 'Max sprays per day',
    'Cooldown baru dimulai setelah semprot otomatis berhenti.': 'Cooldown starts only after automatic spray stops.',
    'Batas ini menghitung mulai semprot otomatis per hari WIB pada perangkat, dipakai bersama profil Suhu dan THI. Semprot manual tidak termasuk batas otomatis dan menyala sampai dimatikan.': 'Counts automatic spray starts per WIB day on the device, shared across Temperature and THI profiles. Manual spray is excluded and stays on until turned off.',
    'Jendela jadwal (maks 6×)': 'Schedule windows (max 6×)',
    'Tambah jadwal': 'Add schedule',
    'Batal': 'Cancel',
    'Simpan pengaturan': 'Save settings',
    'Terapkan dan aktifkan otomatis': 'Apply and enable automatic',
    'Pembacaan suhu, kelembapan, dan THI dari perangkat.': 'Temperature, humidity, and THI readings from the device.',
    '120 pembacaan terakhir': 'Last 120 readings',
    'Ekspor CSV per jam (WIB)': 'Hourly CSV export (WIB)',
    'Satu tanggal': 'Single date',
    'Rentang tanggal': 'Date range',
    'Tanggal (WIB)': 'Date (WIB)',
    'Sampai tanggal': 'To date',
    'Ekspor CSV per jam': 'Export hourly CSV',
    'Menarik seluruh log tersimpan di Firebase pada rentang tanggal lalu menghitung rata-rata per jam WIB (maks 31 hari).': 'Fetches stored Firebase logs in the date range and computes hourly WIB averages (max 31 days).',
    'Log ESP kanan tiap 30 detik · waktu WIB · data hilang tidak dianggap nol': 'Right ESP log every 30 s · WIB time · missing data is never zero',
    'Semua kondisi': 'All conditions',
    'Hanya ≥ threshold': 'Only ≥ threshold',
    'Hanya < threshold': 'Only < threshold',
    'Export CSV': 'Export CSV',
    'Ekspor CSV': 'Export CSV',
    'Hapus lokal': 'Clear local',
    'Belum ada riwayat sensor.': 'No sensor history yet.',
    'Catat sekarang': 'Log now',
    'Operasi sprinkler dan perubahan pengaturan.': 'Sprinkler operations and settings changes.',
    '50 aktivitas terakhir': 'Last 50 events',
    'Catatan perangkat dan pengelola, diurutkan dari yang terbaru.': 'Device and manager events, sorted newest first.',
    'Belum ada aktivitas.': 'No activity yet.',
    'Durasi postur yang teramati per zona kamera, dengan cakupan pengamatan.': 'Observed posture duration per camera zone, with observation coverage.',
    'Pengamatan, bukan 24 jam penuh': 'Observed periods, not full 24 hours',
    'Kamera live': 'Live camera',
    'Umpan video kandang dengan deteksi YOLO secara langsung.': 'Live barn video feed with real-time YOLO detection.',
    'TIDAK AKTIF': 'INACTIVE',
    'Jeda': 'Pause',
    'Lanjutkan': 'Resume',
    'Muat ulang': 'Reload',
    'Kamera live tidak tersedia': 'Live camera unavailable',
    'Masuk untuk melihat umpan kamera kandang.': 'Sign in to view the barn camera feed.',
    'Kamera tidak terhubung': 'Camera disconnected',
    'Kamera terhubung': 'Camera connected',
    'Stream otomatis berhenti saat tab tidak aktif atau panel disembunyikan untuk menghemat unggahan kandang.': 'Stream pauses automatically when the tab is inactive or panel hidden to save barn uplink.',
    'Per sapi': 'Per cow',
    'Warna petak menunjukkan apakah sapi terlihat kamera. Skor stres dinilai terpisah: 70% iklim lokal dan 30% postur.': 'Stall color indicates camera visibility. Stress score is weighted 70% local climate and 30% posture.',
    'BELUM ADA DATA': 'NO DATA YET',
    'Postur sapi': 'Cow posture',
    'Jendela pengamatan terbaru': 'Latest observation window',
    'Berdiri': 'Standing',
    'Berbaring': 'Lying',
    'ekor': 'cows',
    'Kamera langsung': 'Live camera',
    'KAMERA LIVE': 'LIVE CAMERA',
    'Kamera langsung menghitung sapi yang terlihat. Jendela pengamatan menampilkan rata-rata.': 'Live counts show visible cows. Observation windows show averages.',
    'Riwayat pengamatan zona belum tersedia. Hitungan kamera langsung ditampilkan terpisah.': 'No zone history yet. Live camera counts are shown separately.',
    'Orang di kandang': 'People in barn',
    'orang': 'people',
    'Nol berarti kamera tidak mendeteksi orang, bukan jaminan kandang kosong.': 'Zero means no person was detected, not that the barn is necessarily empty.',
    'Status umpan pengamatan': 'Observation feed status',
    'Memeriksa umpan aktivitas…': 'Checking activity feed…',
    'Ekspor CSV 1 jam (WIB)': '1-hour CSV export (WIB)',
    'Nilai hanya berasal dari durasi kamera yang benar-benar diproses dan tidak diekstrapolasi ke 1 jam.': 'Values come strictly from processed camera duration and are not extrapolated to 1 hour.',
    'Zona kamera dapat saling tumpang tindih dan satu zona dapat memuat beberapa sapi. Durasi zona bukan jam berdiri atau berbaring satu sapi, tidak dijumlahkan antar zona, dan tidak diekstrapolasi ke 24 jam. Bagian yang tidak teramati tetap ditampilkan sebagai tidak teramati, bukan postur tebakan. Ini bukan penilaian stres atau kesehatan.': 'Camera zones may overlap and contain multiple cows. Zone duration is not single-cow standing or lying hours, is not summed across zones, and is not extrapolated to 24 hours. Unobserved periods remain marked unobserved. This is not a stress or health diagnosis.',
    'Kelola tim dan tentukan akses sesuai kebutuhan.': 'Manage team members and assign access as needed.',
    'Buat akun': 'Create account',
    'Tambahkan anggota ke Kandang A.': 'Add a member to Barn A.',
    'Jenis akun': 'Account type',
    'Nama': 'Name',
    'Opsional': 'Optional',
    'Nama anggota': 'Member name',
    'Password awal': 'Initial password',
    'Minimal 8 karakter': 'Minimum 8 characters',
    'Minimal 8 karakter. Sampaikan password secara privat.': 'Minimum 8 characters. Share the password privately.',
    'Izin Kandang A': 'Barn A permissions',
    'Suhu, kelembapan, THI & riwayat': 'Temperature, humidity, THI & history',
    'Pengaturan': 'Settings',
    'Threshold, jadwal & proteksi': 'Threshold, schedule & protection',
    'Operasi sprinkler': 'Sprinkler control',
    'Mode & kendali manual': 'Mode & manual control',
    'Pengaturan dan Operasi menyertakan Monitoring. Semua izin tidak menjadikan User sebagai Admin.': 'Settings and Control include Monitoring. Granting all permissions does not make a User an Admin.',
    'Akun saat ini:': 'Current account:',
    'Daftar Akun:': 'Account list:',
    'Buka Tindakan untuk mengelola akses User.': 'Open Actions to manage User access.',
    'Akun Admin dikelola melalui Firebase Console.': 'Admin accounts are managed via Firebase Console.',
    'Dikelola di Firebase Console': 'Managed in Firebase Console',
    'Tindakan': 'Actions',
    'Aktif': 'Active',
    'Nonaktif': 'Inactive',
    'Akses aktif': 'Access enabled',
    'Simpan perubahan': 'Save changes',
    'Hapus akun': 'Delete account',
    'Hapus akses akun?': 'Remove account access?',
    'Hapus akses': 'Remove access',
    'Yakin?': 'Are you sure?',
    'Ya, hapus': 'Yes, delete',
    'Unggah file .bin hasil compile ke ESP Kanan atau ESP Kiri melalui jembatan PC kandang.': 'Upload compiled .bin firmware to Right ESP or Left ESP through the barn PC bridge.',
    'Khusus Admin': 'Admin only',
    'Wi-Fi ESP Kanan': 'Right ESP Wi-Fi',
    'Pindai, pindah, atau reset Wi-Fi tanpa menghapus Wi-Fi tersimpan.': 'Scan, switch, or reset Wi-Fi without deleting saved Wi-Fi.',
    'Pindai Wi-Fi': 'Scan Wi-Fi',
    'Wi-Fi di sekitar ESP': 'Wi-Fi near the ESP',
    'Pilih Wi-Fi tersimpan untuk memindahkan ESP Kanan.': 'Choose a saved Wi-Fi to move the Right ESP.',
    'Password Wi-Fi': 'Wi-Fi password',
    'Sambungkan': 'Connect',
    'SSID tidak ditemukan': 'SSID not found',
    'Password salah atau ditolak': 'wrong or rejected password',
    'Timeout koneksi Wi-Fi': 'Wi-Fi connection timed out',
    'Wi-Fi belum tersimpan; masukkan password': 'Wi-Fi not saved yet; enter the password',
    'Perintah tidak valid': 'invalid command',
    'Password terlalu panjang': 'password too long',
    'alasan tidak diketahui': 'unknown reason',
    'Pindah Wi-Fi': 'Switch Wi-Fi',
    'Sedang terhubung': 'Currently connected',
    'Tidak terdeteksi pada pindaian terakhir': 'Not detected in the last scan',
    'Tidak ada Wi-Fi terdeteksi.': 'No Wi-Fi detected.',
    'Menunggu ESP Kanan memindai Wi-Fi sekitar…': 'Waiting for the Right ESP to scan nearby Wi-Fi…',
    'ESP Kanan masih memproses perintah Wi-Fi sebelumnya. Coba lagi sebentar.': 'The Right ESP is still processing the previous Wi-Fi command. Try again shortly.',
    'Perintah Wi-Fi terakhir kedaluwarsa karena ESP Kanan baru menerimanya lebih dari 2 menit kemudian.': 'The last Wi-Fi command expired because the Right ESP received it more than 2 minutes later.',
    'Pengaturan Wi-Fi tersedia saat ESP Kanan terhubung ke dashboard.': 'Wi-Fi settings are available while the Right ESP is connected to the dashboard.',
    'Perintah ditolak. Hanya Admin yang dapat mengatur Wi-Fi.': 'Command rejected. Only Admins can manage Wi-Fi.',
    'Jaringan': 'Network',
    'Terakhir terlihat': 'Last seen',
    'Wi-Fi tersimpan': 'Saved Wi-Fi',
    'Reset Wi-Fi': 'Reset Wi-Fi',
    'Terhubung': 'Connected',
    'Tidak terhubung': 'Not connected',
    'Belum ada data': 'No data yet',
    'Belum dilaporkan perangkat': 'Not reported by device yet',
    'Reset Wi-Fi ESP Kanan?': 'Reset Right ESP Wi-Fi?',
    'Menunggu ESP Kanan menerima perintah…': 'Waiting for the Right ESP to accept the command…',
    'Pindah jaringan': 'Switching network',
    'Sedang pindah jaringan': 'Switching network',
    'ESP Kanan belum mengambil perintah reset. Perintah otomatis kedaluwarsa bila baru diterima lebih dari 2 menit kemudian.': 'The Right ESP has not picked up the reset command. The command expires automatically if it is received more than 2 minutes later.',
    'Perintah terakhir kedaluwarsa karena ESP Kanan baru menerimanya lebih dari 2 menit kemudian.': 'The last command expired because the Right ESP received it more than 2 minutes later.',
    'Perintah gagal dikirim. Periksa koneksi lalu coba lagi.': 'The command could not be sent. Check the connection and try again.',
    'Status ESP Kanan tidak dapat dimuat. Periksa koneksi.': 'Right ESP status could not be loaded. Check the connection.',
    'Status ESP Kanan tidak dapat dimuat.': 'Right ESP status could not be loaded.',
    'Jembatan OTA PC Kandang': 'Barn PC OTA Bridge',
    'Memeriksa koneksi bridge OTA di PC kandang…': 'Checking OTA bridge connection on the barn PC…',
    'MEMERIKSA…': 'CHECKING…',
    'Periksa ulang': 'Check again',
    'IP ESP Kanan (LAN)': 'Right ESP IP (LAN)',
    'MAC ESP Kanan': 'Right ESP MAC',
    'IP LAN PC Kandang': 'Barn PC LAN IP',
    'ESP KANAN · NODE UTAMA': 'RIGHT ESP · MAIN NODE',
    'ESP Kanan': 'Right ESP',
    'MAC 68:09:47:4C:EA:24 · Relay sprinkler, LCD, Wi-Fi, dan Firebase. Upload langsung via HTTP LAN.': 'MAC 68:09:47:4C:EA:24 · Sprinkler relay, LCD, Wi-Fi, and Firebase. Direct upload via LAN HTTP.',
    'Pilih file .bin ESP Kanan': 'Choose Right ESP .bin file',
    'Belum ada file .bin dipilih.': 'No .bin file selected.',
    'Upload ke ESP Kanan': 'Upload to Right ESP',
    'ESP KIRI · NODE SENSOR': 'LEFT ESP · SENSOR NODE',
    'ESP Kiri': 'Left ESP',
    'MAC 20:50:0D:19:E0:B4 · Sensor ESP-NOW. Dipicu lewat ESP Kanan lalu mengunduh .bin via Wi-Fi LAN.': 'MAC 20:50:0D:19:E0:B4 · ESP-NOW sensors. Triggered via Right ESP then downloads .bin over LAN Wi-Fi.',
    'Pilih file .bin ESP Kiri': 'Choose Left ESP .bin file',
    'Upload ke ESP Kiri': 'Upload to Left ESP',
    'Pastikan file .bin sesuai dengan perangkat tujuan sebelum menekan tombol upload. ESP Kanan akan mematikan relay sementara dan restart otomatis saat flash. Untuk penggunaan pertama kali, firmware dengan dukungan OTA harus di-flash via kabel USB terlebih dahulu.': 'Verify the .bin file matches the target device before uploading. Right ESP turns off the relay temporarily and restarts automatically after flashing. For first-time use, OTA-capable firmware must be flashed via USB cable first.',
    'BRIDGE SIAP': 'BRIDGE READY',
    'TOKEN BELUM DIATUR': 'TOKEN NOT SET',
    'ESP KANAN OFFLINE': 'RIGHT ESP OFFLINE',
    'TIDAK TERJANGKAU': 'UNREACHABLE',
    'SEDANG UPLOAD': 'UPLOADING',
    'AKSES DITOLAK': 'ACCESS DENIED',
    'SESI KEDALUWARSA': 'SESSION EXPIRED',
    'Belum terdeteksi': 'Not detected yet',
    'Yakin mau upload ke ESP Kanan?': 'Upload firmware to Right ESP?',
    'Yakin mau upload ke ESP Kiri?': 'Upload firmware to Left ESP?',
    'Ya, upload ke ESP Kanan': 'Yes, upload to Right ESP',
    'Ya, upload ke ESP Kiri': 'Yes, upload to Left ESP',
    'ESP kanan · menunggu': 'Right ESP · waiting',
    'ESP kiri · menunggu': 'Left ESP · waiting',
    'ESP kanan · aktif': 'Right ESP · online',
    'ESP kiri · aktif': 'Left ESP · online',
    'ESP kanan · offline': 'Right ESP · offline',
    'ESP kiri · offline': 'Left ESP · offline',
    'Waktu (WIB)': 'Time (WIB)',
    'Suhu (°C)': 'Temp (°C)',
    'Kelembapan (%RH)': 'Humidity (%RH)',
    'Status': 'Status',
    'Sprinkler': 'Sprinkler',
    'DATA SINTETIS · bukan pembacaan kandang': 'SYNTHETIC DATA · not live barn readings',
    'DATA SINTETIS · simulasi kamera': 'SYNTHETIC DATA · simulated camera'
  });

  const PATTERNS = [
    [/^(\d+)\s+JAM$/, '$1 HR'],
    [/^(\d+)\s+jam terakhir,\s+waktu WIB\.\s+Celah pada garis berarti data tidak tersedia\.$/, 'Last $1 hours, WIB time. Gaps in the line mean data was unavailable.'],
    [/^(\d+)\s+baris$/, '$1 rows'],
    [/^(\d+)\s+akun$/, '$1 accounts'],
    [/^—\s+akun$/, '— accounts'],
    [/^Sapi\s+(\d+)$/, 'Cow $1'],
    [/^Sapi\s+(\d+)\s+·\s+(S\d+)$/, 'Cow $1 · $2'],
    [/^Rincian\s+(.+?)\s+\(Sapi\s+(\d+)\s+·\s+(S\d+)\)$/, 'Details for $1 (Cow $2 · $3)'],
    [/^(\d+)\s+INDIKASI BERAT$/, '$1 SEVERE INDICATION'],
    [/^(\d+)\s+BERBARING RENDAH$/, '$1 LOW LYING'],
    [/^Suhu lokal$/, 'Local temperature'],
    [/^Kelembapan lokal$/, 'Local humidity'],
    [/^Skor indikasi stres$/, 'Stress indication score'],
    [/^Postur terkini$/, 'Current posture'],
    [/^Menunggu data petak dari PC kandang\.$/, 'Waiting for stall data from barn PC.'],
    [/^(.+?)\s+—\s+COSTMOSYS$/, (m, p1) => `${EXACT[p1] || p1} — COSTMOSYS`],
    [/^ESP kanan · (.+)$/, 'Right ESP · $1'],
    [/^ESP kiri · (.+)$/, 'Left ESP · $1'],
    [/^PC kandang terhubung ke ESP Kanan \(([^)]+)\)\. Siap mengirim firmware \.bin\.$/, 'Barn PC connected to Right ESP ($1). Ready to send .bin firmware.'],
    [/^Tambahkan ESP_OTA_PASSWORD di C:\\COSTMOSYS\\\.env pada PC kandang untuk mengaktifkan OTA\.$/, 'Add ESP_OTA_PASSWORD to C:\\COSTMOSYS\\.env on the barn PC to enable OTA.'],
    [/^File "([^"]+)" \(([^)]+)\) akan diunggah ke ESP Kanan \(MAC ([^)]+)\)\. Relay sprinkler akan dimatikan sementara dan perangkat akan restart otomatis setelah flash selesai\.$/, 'File "$1" ($2) will be uploaded to Right ESP (MAC $3). The sprinkler relay will pause temporarily and the device will restart automatically after flashing.'],
    [/^File "([^"]+)" \(([^)]+)\) akan dikirim ke ESP Kiri \(MAC ([^)]+)\) melalui perintah ESP-NOW dari ESP Kanan lalu diunduh lewat LAN kandang\.$/, 'File "$1" ($2) will be sent to Left ESP (MAC $3) via ESP-NOW command from Right ESP and downloaded over the barn LAN.'],
    [/^(.+) · (.+) · header ESP32 valid$/, '$1 · $2 · valid ESP32 header'],
    [/^Menunggu ESP Kanan menerima perintah pindah ke (.+)…$/, 'Waiting for the Right ESP to accept the switch to $1…'],
    [/^ESP Kanan mencoba tersambung ke (.+)…$/, 'The Right ESP is trying to connect to $1…'],
    [/^ESP Kanan berhasil pindah ke (.+)\.$/, 'The Right ESP switched to $1.'],
    [/^Gagal tersambung ke (.+?): (.+?)\.(?: ESP kembali ke (.+)\.)?$/, (m, ssid, reason, back) => `Could not connect to ${ssid}: ${EXACT[reason] || reason}.${back ? ` The ESP returned to ${back}.` : ''}`],
    [/^Pindah ke (.+)\?$/, 'Switch to $1?'],
    [/^Pindah ke (.+)$/, 'Switch to $1'],
    [/^Password untuk (.+)$/, 'Password for $1'],
    [/^Sambungkan ke (.+)$/, 'Connect to $1'],
    [/^Pindaian (.+)$/, 'Scanned $1'],
    [/^Terdeteksi · sinyal (Kuat|Sedang|Lemah)$/, (m, s) => `Detected · ${({ Kuat: 'strong', Sedang: 'medium', Lemah: 'weak' })[s]} signal`],
    [/^Sinyal (Kuat|Sedang|Lemah) \((-?\d+) dBm\)(.*)$/, (m, s, dbm, rest) => `${({ Kuat: 'Strong', Sedang: 'Medium', Lemah: 'Weak' })[s]} signal (${dbm} dBm)${rest.replace(' · Berpassword', ' · Secured').replace(' · Terbuka', ' · Open').replace(' · Terhubung', ' · Connected').replace(' · Tersimpan', ' · Saved')}`],
    [/^ESP Kanan mencoba tersambung ke (.+?) selama ±20 detik\.(?: Bila gagal, ESP kembali ke (.+?)\.)? Sensor dan sprinkler tetap berjalan lokal selama perpindahan\.(?: Wi-Fi tersimpan sudah (\d+)\. Bila berhasil, (.+?) menggantikan (.+)\.)?$/, (m, target, back, max, added, old) => `The Right ESP will try to connect to ${target} for about 20 seconds.${back ? ` If it fails, the ESP returns to ${back}.` : ''} Sensors and the sprinkler keep running locally while switching.${max ? ` ${max} Wi-Fi networks are already saved. If it succeeds, ${added} replaces ${old}.` : ''}`],
    [/^(?:Wi-Fi tersimpan sudah (\d+)\. Bila berhasil, (.+?) menggantikan (.+?)\. )?Password dikirim lewat Firebase khusus Admin dan dihapus begitu diterima ESP\.$/, (m, max, added, old) => `${max ? `${max} Wi-Fi networks are already saved. If it succeeds, ${added} replaces ${old}. ` : ''}The password is sent through admin-only Firebase and deleted as soon as the ESP receives it.`],
    [/^ESP Kanan sudah memutus dari (.+)\. Bila tidak ada Wi-Fi tersimpan lain di sekitar, sambungkan HP ke hotspot (\S+) lalu buka (\S+)\.$/, (m, from, ap, addr) => `The Right ESP has disconnected from ${from === 'Wi-Fi sebelumnya' ? 'the previous Wi-Fi' : from}. If no other saved Wi-Fi is nearby, connect your phone to the ${ap} hotspot and open ${addr}.`],
    [/^ESP Kanan akan memutus (.+?), lalu mencoba Wi-Fi tersimpan lain\. Bila tidak ada yang ditemukan, ESP membuka AP Pairing: hotspot (\S+) di (\S+)\. Wi-Fi tersimpan tidak dihapus\. .+ dilewati selama 5 menit, setelah itu semua Wi-Fi tersimpan dicari lagi\. Sensor dan sprinkler tetap berjalan lokal, tetapi dashboard tidak menerima data sampai ESP tersambung kembali\.$/, (m, current, ap, addr) => { const name = current === 'Wi-Fi saat ini' ? 'the current Wi-Fi' : current; return `The Right ESP will disconnect from ${name}, then try other saved Wi-Fi. If none is found, it opens AP Pairing: the ${ap} hotspot at ${addr}. Saved Wi-Fi is not deleted. ${name} is skipped for 5 minutes, then all saved Wi-Fi is searched again. Sensors and the sprinkler keep running locally, but the dashboard receives no data until the ESP reconnects.`; }]
  ];

  function translateText(text, lang) {
    if (lang !== 'en' || typeof text !== 'string' || !text) return text;
    const trimmed = text.trim();
    if (!trimmed) return text;
    let mapped = EXACT[trimmed];
    if (!mapped) {
      for (const [re, repl] of PATTERNS) {
        if (re.test(trimmed)) {
          mapped = trimmed.replace(re, repl);
          break;
        }
      }
    }
    if (!mapped || mapped === trimmed) return text;
    const lead = text.slice(0, text.indexOf(trimmed));
    const tail = text.slice(text.indexOf(trimmed) + trimmed.length);
    return lead + mapped + tail;
  }

  function normalizeLang(lang) {
    return String(lang || '').toLowerCase() === 'en' ? 'en' : 'id';
  }

  let currentLang = 'id';
  try {
    if (typeof localStorage !== 'undefined') currentLang = normalizeLang(localStorage.getItem(STORAGE_KEY));
  } catch {}

  const origText = new WeakMap();
  const lastWrittenText = new WeakMap();
  const origAttrs = new WeakMap();
  const lastWrittenAttrs = new WeakMap();
  let observer = null;
  let applying = false;

  function processTextNode(node, lang) {
    const parentTag = node.parentElement?.tagName;
    if (parentTag === 'SCRIPT' || parentTag === 'STYLE') return;
    if (node.parentElement?.closest?.('[data-no-i18n]')) return;
    const val = node.nodeValue || '';
    if (!val.trim()) return;
    if (lang === 'en') {
      if (!origText.has(node) || lastWrittenText.get(node) !== val) {
        origText.set(node, val);
      }
      const source = origText.get(node);
      const translated = translateText(source, 'en');
      if (translated !== val) {
        lastWrittenText.set(node, translated);
        node.nodeValue = translated;
      }
    } else if (origText.has(node)) {
      const source = origText.get(node);
      if (val !== source) {
        node.nodeValue = source;
      }
      lastWrittenText.delete(node);
    }
  }

  function processElementAttrs(el, lang) {
    if (!el || el.nodeType !== 1 || el.closest?.('[data-no-i18n]')) return;
    for (const attr of ATTRS) {
      if (!el.hasAttribute(attr)) continue;
      const val = el.getAttribute(attr) || '';
      if (!val.trim()) continue;
      let oMap = origAttrs.get(el);
      let wMap = lastWrittenAttrs.get(el);
      if (lang === 'en') {
        if (!oMap) { oMap = new Map(); origAttrs.set(el, oMap); }
        if (!wMap) { wMap = new Map(); lastWrittenAttrs.set(el, wMap); }
        if (!oMap.has(attr) || wMap.get(attr) !== val) oMap.set(attr, val);
        const translated = translateText(oMap.get(attr), 'en');
        if (translated !== val) {
          wMap.set(attr, translated);
          el.setAttribute(attr, translated);
        }
      } else if (oMap && oMap.has(attr)) {
        const source = oMap.get(attr);
        if (val !== source) el.setAttribute(attr, source);
        wMap?.delete(attr);
      }
    }
  }

  function applyToRoot(targetRoot, lang) {
    if (typeof document === 'undefined' || !targetRoot) return;
    applying = true;
    try {
      const walker = document.createTreeWalker(targetRoot, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
      let node = walker.currentNode;
      while (node) {
        if (node.nodeType === 3) processTextNode(node, lang);
        else if (node.nodeType === 1) processElementAttrs(node, lang);
        node = walker.nextNode();
      }
      if (document.title) {
        const titleEl = document.querySelector('title');
        if (titleEl) processTextNode(titleEl.firstChild || titleEl, lang);
      }
    } finally {
      applying = false;
    }
  }

  function syncButtons() {
    if (typeof document === 'undefined') return;
    document.querySelectorAll('.lang-btn[data-lang]').forEach(btn => {
      const active = btn.dataset.lang === currentLang;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
  }

  function startObserver() {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined' || observer) return;
    observer = new MutationObserver(mutations => {
      if (applying || currentLang !== 'en') return;
      applying = true;
      try {
        for (const m of mutations) {
          if (m.type === 'characterData') {
            processTextNode(m.target, 'en');
          } else if (m.type === 'attributes') {
            processElementAttrs(m.target, 'en');
          } else if (m.type === 'childList') {
            for (const added of m.addedNodes) {
              if (added.nodeType === 3) processTextNode(added, 'en');
              else if (added.nodeType === 1) {
                processElementAttrs(added, 'en');
                const w = document.createTreeWalker(added, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
                let n = w.nextNode();
                while (n) {
                  if (n.nodeType === 3) processTextNode(n, 'en');
                  else if (n.nodeType === 1) processElementAttrs(n, 'en');
                  n = w.nextNode();
                }
              }
            }
          }
        }
      } finally {
        applying = false;
      }
    });
    observer.observe(document.documentElement, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ATTRS
    });
  }

  function setLang(lang) {
    currentLang = normalizeLang(lang);
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(STORAGE_KEY, currentLang);
    } catch {}
    if (typeof document !== 'undefined') {
      document.documentElement.lang = currentLang;
      syncButtons();
      applyToRoot(document.body, currentLang);
      startObserver();
      window.dispatchEvent(new CustomEvent('scs-lang-change', { detail: { lang: currentLang } }));
    }
    return currentLang;
  }

  function initDom() {
    if (typeof document === 'undefined') return;
    document.querySelectorAll('.lang-btn[data-lang]').forEach(btn => {
      btn.addEventListener('click', () => setLang(btn.dataset.lang));
    });
    document.documentElement.lang = currentLang;
    syncButtons();
    startObserver();
    if (currentLang === 'en') applyToRoot(document.body, 'en');
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initDom);
    else initDom();
  }

  return {
    EXACT,
    translateText,
    normalizeLang,
    getLang: () => currentLang,
    setLang,
    applyToRoot
  };
});
