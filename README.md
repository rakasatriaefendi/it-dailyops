# IT DailyOps BHCC V2.0

IT DailyOps is the internal reporting application for the Bogor Heart and Cancer Center IT division. It supports daily checklists, individual and batch submission, private photo evidence, special activities, calendar history, audit, PDF, and Excel. Production uses Cloudflare Workers, Static Assets, D1 and Access with a private Backblaze B2 bucket.

## Run V2 locally on Windows

Install Node.js 22 or newer. Use Python 3.13 for the migration and backup utilities.

```powershell
npm.cmd ci
npm.cmd run db:migrate
npm.cmd run dev
```

Open [http://127.0.0.1:8787](http://127.0.0.1:8787). Wrangler binds only to loopback and uses local emulation with `operator@example.test`. The data created there lives under ignored `.wrangler/`. Seven routine templates are seeded by migrations. To show V1 reports, activities and photos in V2, follow [migration instructions](MIGRATION.md).

## Project layout

| Path | Contents |
|---|---|
| `src/web/` | React pages, mobile navigation, image upload and browser exports |
| `src/worker/` | Hono API, Access token checks, D1 lifecycle, and B2 and local R2 photo adapters |
| `src/shared/` | Domain types, WIB conversion, display labels and naming |
| `migrations/` | D1 schema and seed SQL |
| `public/` | Manifest, icons, service worker and static security headers |
| `scripts/` | Verified legacy import, D1 and photo backups, and local restore |
| `tests/` | API integration and Playwright desktop and mobile checks |
| `wrangler.jsonc` | Loopback-only local resources |
| `wrangler.production.example.jsonc` | Cloudflare production configuration template |
| `templates/`, `static/`, `*.bat` | V1 local interface and rollback launchers |

```powershell
npm.cmd run check
npm.cmd run lint
npm.cmd test
npm.cmd run build
npm.cmd run test:browser
```

See [architecture](ARCHITECTURE.md), [schema](DATABASE_SCHEMA.md), [requirements](REQUIREMENTS.md), [Cloudflare setup](CLOUDFLARE_SETUP.md), [deployment](DEPLOYMENT.md), [backup and restore](BACKUP_RESTORE.md), [security](SECURITY.md), and [test results](TEST_REPORT.md).

## V1 rollback reference

MVP single-user, local-first untuk rutinitas dan riwayat pekerjaan IT. Bukan SIMRS atau alat monitoring otomatis; seluruh checklist diisi manual. Tidak membutuhkan VPS, cloud, atau akun pihak ketiga. Koneksi internet dibutuhkan saat instalasi paket pertama.

## Windows 10/11
1. Ekstrak ZIP ke folder tetap, misalnya `D:\IT-DailyOps-BHCC` (jangan gunakan folder sementara atau folder sinkron cloud pribadi).
2. Pastikan Python 3.11–3.13 tersedia (`py --version` atau `python --version`). Jalankan `SETUP.bat` sekali.
3. Jalankan `START-LOCAL.bat`. Buat password aplikasi baru minimal 12 karakter saat pertama kali. Input password memang tidak tampak saat diketik. Jangan gunakan password SIMRS.
4. Buka http://127.0.0.1:8000 di laptop. Login. Data otomatis dibuat pada start pertama, termasuk 7 master rutinitas dan 4 kegiatan khusus tanggal 26, 27, 28, dan 30 November 2026. Tidak ada checklist lama yang dianggap selesai.
5. Pilih tanggal pada kalender. Buat laporan, isi status, catatan dan foto. Untuk normal perlu foto atau alasan dalam catatan. Kendala dan tidak berlaku memerlukan catatan. Simpan draft berkala. Setelah dikirim, checklist tidak dapat diedit lewat UI. Untuk menambah rutinitas, simpan draft dahulu, buka 'Tambahkan rutinitas baru'. Centang agar menjadi master laporan berikutnya. Profil dapat mengubah nama, divisi, instansi dan menonaktifkan rutinitas tanpa menghapus histori.
6. Kegiatan khusus berada di menu Riwayat dan di halaman tanggal. Foto historis belum disediakan; dapat ditambahkan setelah mendapat izin.

## Akses HP (opsional, hanya jaringan yang disetujui)
Mode LAN MVP memakai HTTP tanpa TLS: login, cookie dan foto tidak dienkripsi selama transit. Jangan gunakan jaringan produksi/klinis (termasuk SIMRS) tanpa persetujuan dan pengamanan yang ditetapkan tim IT. Untuk uji awal gunakan hotspot/jaringan terisolasi yang disetujui. Jangan memotret data pasien, kredensial, layar klinis, atau perangkat/area yang tidak diizinkan. Tidak mengubah IP, VLAN atau aturan jaringan produksi.
- Hentikan START-LOCAL dengan Ctrl+C. Jalankan START-LAN.bat, baca peringatan dan konfirmasi bila telah diizinkan.
- Di CMD laptop, `ipconfig`, lihat IPv4 adapter Wi-Fi yang tersambung. Di HP, buka `http://<IPv4-laptop>:8000` (contoh `http://192.168.130.50:8000` bukan IP yang sudah diverifikasi).
- Jika tidak dapat diakses, cek apakah HP dan laptop dapat berkomunikasi, client isolation/VLAN, VPN, dan kebijakan firewall. Jangan matikan firewall. Jika diperlukan, minta IT membuat aturan khusus TCP 8000 dengan scope subnet/IP HP yang disetujui. Jangan membuka port internet atau port forwarding. IP DHCP dapat berubah. Jika laptop sleep/off, aplikasi tidak dapat dibuka.
- Untuk produksi, gunakan host internal resmi, HTTPS, kontrol akses dan backup terkelola. MVP ini bukan sistem resmi yang telah diaudit keamanan.

## Penyimpanan dan backup
`data/dailyops.sqlite3`: profil, master tugas, snapshot laporan, status, catatan, metadata foto dan kegiatan khusus. `data/photos/`: foto JPEG yang diunggah (dikompresi maksimum 1800px; EXIF dibuang). Foto asli tidak disimpan. JPG, PNG, WEBP saja; maksimal 10 MB per foto. HEIC perlu dikonversi atau ambil foto format kompatibel. Data persisten, bukan cache browser. Folder data jangan dihapus saat update. Database dan folder foto harus selalu dipindah/backup bersama. SQLite WAL digunakan.
- Stop server, jalankan BACKUP.bat. ZIP muncul di folder backups. Untuk drive eksternal gunakan `.venv\Scripts\python.exe backup.py --dest E:\DailyOpsBackup` saat server berhenti. Backup mengandung data internal dan password hash/secret; simpan pada media terenkripsi yang disetujui, bukan cloud pribadi. Salin backup ke media fisik terpisah sesuai kebijakan IT, dan uji pemulihan berkala.
- Restore: stop server. Pindahkan folder data saat ini ke lokasi aman (jangan langsung hapus). Ekstrak ZIP backup ke root proyek sehingga `data/dailyops.sqlite3` dan `data/photos/` kembali. Jalankan START-LOCAL. Password mengikuti backup.
- Reset password dari terminal folder proyek (server stop): `.venv\Scripts\python.exe start.py --reset-password`. Gunakan password baru; untuk insiden keamanan minta tim IT rotasi secret juga.

## Batasan MVP
Satu akun lokal, satu laporan per tanggal, belum ada export PDF, approval atasan, edit revisi formal, audit trail penuh, backup otomatis, HTTPS, atau sinkronisasi cloud. Belum diuji pada Wi-Fi SIMRS dan Windows/HP aktual. Jangan gunakan sebagai pengganti log resmi sampai disetujui. Kegiatan awal disalin dari catatan pengguna, bukan diverifikasi independen.
