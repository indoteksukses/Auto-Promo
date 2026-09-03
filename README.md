# Telegram Promo User API v3.0 - Multi-Account

Aplikasi Node.js untuk mengelola promosi teks ke grup/channel Telegram yang memang mengizinkan promosi. BotFather bot dipakai sebagai panel kontrol, sedangkan pengiriman dilakukan oleh satu atau beberapa akun Telegram biasa melalui MTProto/User API.

## Perubahan utama v3.0

- Tambah akun Telegram baru tanpa menyalin session string ke browser atau Vercel.
- Session setiap akun dienkripsi AES-256-GCM sebelum disimpan di Supabase.
- Daftar akun dapat dicek, dinamai ulang, diaktifkan/nonaktifkan, dan dihapus.
- Dua mode rotasi akun:
  - `per_target`: akun bergantian untuk setiap target dalam satu putaran;
  - `per_run`: satu akun menangani satu putaran, lalu putaran berikutnya memakai akun selanjutnya.
- Cursor materi promo dan cursor akun disimpan terpisah.
- Target menyimpan akun terakhir yang dipakai untuk memudahkan diagnosis.
- Akun lama dari `TELEGRAM_USER_SESSION` dapat diimpor sekali ke database terenkripsi.
- Perlindungan rate limit:
  - `FLOOD_WAIT`: run dihentikan dan jadwal ditunda sesuai waktu tunggu;
  - `PEER_FLOOD`: akun dinonaktifkan dan otomatisasi dihentikan;
  - session dicabut/kedaluwarsa: akun terkait dinonaktifkan;
  - pengiriman yang gagal tidak dicoba ulang memakai akun lain untuk melewati pembatasan Telegram.

## Arsitektur

1. **Bot panel** (`TELEGRAM_BOT_TOKEN`)
   - menerima `/start`, perintah, dan tombol inline;
   - hanya dapat dikelola oleh `OWNER_TELEGRAM_ID`;
   - tidak perlu masuk ke grup target.

2. **Akun pengirim Telegram**
   - login melalui `/setup-userbot.html`;
   - menggunakan `TELEGRAM_API_ID` dan `TELEGRAM_API_HASH` milik Anda;
   - setiap akun aktif harus sudah join dan mempunyai izin mengirim di target.

3. **Supabase**
   - `promo_senders`: akun pengirim dan session terenkripsi;
   - `promo_messages`: materi promosi;
   - `promo_targets`: grup/channel target;
   - `promo_settings`: interval, status, cursor materi, cursor akun, dan mode rotasi;
   - `promo_run_logs`: hasil setiap run;
   - `promo_login_sessions`: state login sementara yang juga terenkripsi;
   - `promo_scheduler_config`: konfigurasi scheduler internal.

4. **Vercel worker dan Supabase Cron**
   - Supabase Cron memanggil worker setiap menit;
   - worker hanya mengirim saat `next_run_at` sudah jatuh tempo;
   - run lease mencegah dua proses pengiriman berjalan bersamaan.

## Alur penggunaan

1. Jalankan `SUPABASE_REPAIR_v3.0.sql` di Supabase SQL Editor.
2. Isi environment variables sesuai `.env.example`, terutama `SENDER_SESSION_ENCRYPTION_KEY`.
3. Deploy atau redeploy ke Vercel.
4. Buka `https://DOMAIN/setup-userbot.html`, masukkan `WEBHOOK_SETUP_KEY`, lalu tambahkan akun.
5. Pastikan setiap akun aktif sudah join ke grup target dan diizinkan mengirim promosi.
6. Buka bot panel, ketik `/start`, lalu tambahkan materi dan target.
7. Pilih mode rotasi, interval, lalu tekan Start.

Panduan lengkap ada di `INSTALL.md`. Ringkasan upgrade ada di `CARA_MUDAH_v3.0.md`.

## Perintah bot

```text
/start atau /promo      Buka Promo Manager
/promoaccounts          Kelola akun pengirim
/promostatus            Lihat status lengkap
/promointerval 15m      Atur interval
/promoadd <teks>        Tambah materi
/promolist              Daftar materi
/promotarget @username  Tambah target
/promogroups             Daftar target
/promostart              Mulai otomatisasi
/promostop               Hentikan otomatisasi
```

## Batasan yang disengaja

- Proyek ini mengirim promosi teks, bukan media album atau file.
- Link invite private seperti `t.me/+...` tidak dipakai sebagai target langsung. Gunakan username publik atau ID dialog yang sudah dikenal akun.
- Sistem tidak mencoba menyamarkan spam, mengganti akun untuk menerobos limit, atau menghindari moderasi grup.
- Mengaktifkan banyak akun tidak mengubah kewajiban untuk mematuhi aturan Telegram dan aturan setiap grup/channel.

## Validasi lokal

```bash
npm install
npm run check
npm test
```

Test suite mencakup enkripsi session, rotasi akun, rute aman, migrasi SQL, interval, dan pemetaan error Telegram.
Hasil pemeriksaan paket ini dirangkum di `VALIDATION.md`.
