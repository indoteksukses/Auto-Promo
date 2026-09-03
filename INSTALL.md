# Instalasi Telegram Promo User API v3.0

Panduan ini mencakup instalasi baru dan upgrade dari v2.5.

## 1. Persyaratan

- akun Vercel;
- project Supabase yang mendukung Cron/`pg_cron` dan `pg_net`;
- bot panel dari `@BotFather`;
- Telegram API ID dan API Hash dari `my.telegram.org`;
- satu atau beberapa akun Telegram biasa yang sah untuk mengirim ke grup target;
- Node.js 24 untuk pengujian lokal/deployment sesuai `package.json`.

Gunakan aplikasi ini hanya untuk target yang memberi izin promosi.

## 2. Siapkan bot panel

Buat bot melalui BotFather dan simpan token sebagai:

```text
TELEGRAM_BOT_TOKEN
```

Bot panel hanya menerima kontrol dari `OWNER_TELEGRAM_ID`. Bot panel tidak mengirim promosi dan tidak perlu masuk ke grup target.

## 3. Siapkan Telegram User API

Buat aplikasi Telegram sendiri, lalu simpan:

```text
TELEGRAM_API_ID
TELEGRAM_API_HASH
```

API ID/API Hash dipakai bersama oleh akun-akun pengirim. Session login setiap akun disimpan terpisah dan terenkripsi.

## 4. Siapkan Supabase

Untuk instalasi baru, jalankan seluruh isi:

```text
supabase.sql
```

Untuk upgrade, jalankan:

```text
SUPABASE_REPAIR_v3.0.sql
```

Keduanya idempotent. Script v3.0 menambahkan tabel/kolom baru tanpa menghapus materi promo dan target lama.

Setelah SQL selesai, ambil Project URL dan secret/service-role key:

```text
SUPABASE_URL=https://xxxx.supabase.co
SUPABASE_SECRET_KEY=sb_secret_xxxxx
```

`SUPABASE_SERVICE_ROLE_KEY` masih didukung sebagai fallback legacy. Jangan memakai anon/publishable key untuk backend ini.

## 5. Buat secret aplikasi

Buat nilai acak berbeda untuk:

```text
TELEGRAM_WEBHOOK_SECRET
WEBHOOK_SETUP_KEY
SENDER_SESSION_ENCRYPTION_KEY
```

Generator untuk encryption key:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

`SENDER_SESSION_ENCRYPTION_KEY` minimal 32 karakter dan harus tetap sama selama session akun masih disimpan. Simpan salinannya di password manager. Kehilangan key berarti akun harus login ulang.

`TELEGRAM_WEBHOOK_SECRET` hanya boleh berisi huruf, angka, garis bawah, dan tanda minus.

## 6. Environment Variables Vercel

Isi Production environment:

```text
TELEGRAM_BOT_TOKEN=
TELEGRAM_WEBHOOK_SECRET=
WEBHOOK_SETUP_KEY=
BASE_URL=https://nama-project-anda.vercel.app
OWNER_TELEGRAM_ID=

TELEGRAM_API_ID=
TELEGRAM_API_HASH=
SENDER_SESSION_ENCRYPTION_KEY=

SUPABASE_URL=
SUPABASE_SECRET_KEY=

PROMO_CRON_SECRET=
PROMO_SEND_DELAY_MS=3000
```

`PROMO_CRON_SECRET` opsional karena scheduler internal dapat memakai `WEBHOOK_SETUP_KEY` melalui header private.

Untuk upgrade v2.5, pertahankan sementara:

```text
TELEGRAM_USER_SESSION=session_lama
```

Hapus variable tersebut setelah akun lama berhasil diimpor ke database terenkripsi.

## 7. Deploy dan cek konfigurasi

Deploy ke Vercel. Gunakan header agar setup key tidak masuk URL/log:

```bash
curl -H "X-Setup-Key: NILAI_WEBHOOK_SETUP_KEY" \
  "https://DOMAIN-ANDA/api/setup?action=config"

curl -H "X-Setup-Key: NILAI_WEBHOOK_SETUP_KEY" \
  "https://DOMAIN-ANDA/api/setup?action=db"

curl -H "X-Setup-Key: NILAI_WEBHOOK_SETUP_KEY" \
  "https://DOMAIN-ANDA/api/setup?action=runtime"
```

Semua response harus memiliki `ok: true`. Pada pengecekan database, `schemaVersion` harus `3.0.0`.

## 8. Pasang webhook bot panel

```bash
curl -H "X-Setup-Key: NILAI_WEBHOOK_SETUP_KEY" \
  "https://DOMAIN-ANDA/api/setup?action=webhook"
```

Buka bot panel dan kirim `/myid`. Masukkan ID tersebut sebagai `OWNER_TELEGRAM_ID`, lalu redeploy bila sebelumnya belum diisi.

## 9. Tambahkan akun pengirim

Buka:

```text
https://DOMAIN-ANDA/setup-userbot.html
```

1. Masukkan `WEBHOOK_SETUP_KEY`.
2. Tekan **Muat akun**.
3. Isi nama akun dan nomor dalam format internasional, misalnya `+628123456789`.
4. Tekan **Kirim kode Telegram**.
5. Masukkan kode Telegram dan password 2FA bila diminta.
6. Tekan **Verifikasi dan simpan akun**.
7. Tekan **Cek login** pada akun yang baru disimpan.

Session tidak akan ditampilkan. Browser hanya menerima metadata akun seperti label, username, status, dan nomor yang sudah disamarkan.

Ulangi langkah ini untuk setiap akun tambahan.

## 10. Siapkan akun dan target

Sebelum menambah target:

- join setiap akun aktif ke grup/channel;
- pastikan grup mengizinkan promosi;
- berikan hak posting bila target adalah channel;
- perhatikan slow mode dan aturan lokal grup.

Target dapat ditambahkan sebagai:

```text
@username
username
https://t.me/username
```

ID numerik dapat dipakai bila dialog sudah dikenal oleh akun. Link invite private tidak diproses sebagai target langsung.

## 11. Atur promosi dari bot

Buka `/start` atau `/promo`:

1. **Menu Promo**: tambah dan aktifkan materi.
2. **Grup/Channel**: tambah target.
3. **Akun Pengirim**: cek status akun.
4. **Rotasi Akun**:
   - **Per Target** membagi target A/B/C ke akun A/B/C secara bergiliran;
   - **Per Putaran** memakai satu akun per run, lalu berpindah pada run berikutnya.
5. **Interval**: pilih jeda global.
6. Tekan **Start**.
7. Gunakan **Kirim Sekarang** untuk memicu run yang sudah disiapkan.

Supabase Cron berjalan setiap menit, tetapi worker hanya mengirim ketika jadwal sudah jatuh tempo.

## 12. Perilaku saat ada error Telegram

- `CHAT_WRITE_FORBIDDEN`: target gagal; cek izin akun pada target.
- `CHANNEL_PRIVATE`: akun belum join atau target tidak dapat diakses.
- `SLOWMODE_WAIT`: tunggu sesuai slow mode dan naikkan interval/jeda.
- `FLOOD_WAIT`: run berhenti, akun masuk cooldown, jadwal ditunda.
- `PEER_FLOOD`: akun dinonaktifkan dan otomatisasi berhenti untuk melindungi akun.
- session revoke/expired: akun dinonaktifkan; login ulang melalui halaman setup.

Worker tidak mengulang pengiriman gagal memakai akun lain untuk menghindari limit.

## 13. Endpoint diagnosis

Dengan header `X-Setup-Key`:

```text
GET /api/setup?action=config
GET /api/setup?action=db
GET /api/setup?action=runtime
GET /api/setup?action=sender
GET /api/sender-check?id=ID_AKUN
GET /api/worker-status
```

Hanya `/api/promo-worker` yang menjalankan pengiriman. Endpoint setup, sender check, dan worker status tidak mengirim promosi.

## 14. Pengujian lokal

```bash
npm install
npm run check
npm test
```

Jangan commit file `.env`, token, API Hash, setup key, Supabase secret, encryption key, atau session Telegram.
