# Instalasi Telegram Promo Bot dari Nol

Project ini **khusus Telegram Promo Bot** dan hanya berisi fitur yang diperlukan untuk sistem promosi.

Arsitektur:

- Telegram Bot API = menerima tombol/perintah dan mengirim promo.
- Vercel = menjalankan webhook dan worker.
- Supabase = menyimpan daftar promo, target, interval, status, dan log.
- cron-job.org = memanggil worker setiap 1 menit jika Anda memakai Vercel Hobby.

> Gunakan bot hanya pada grup/channel yang Anda kelola atau yang memang mengizinkan bot promosi otomatis.

## 1. Buat bot Telegram

1. Buka `@BotFather` di Telegram.
2. Jalankan `/newbot`.
3. Tentukan nama dan username bot.
4. Simpan token yang diberikan BotFather.

Contoh bentuk token:

```text
1234567890:AAxxxxxxxxxxxxxxxxxxxxxxxxxxxx
```

Token tersebut nanti menjadi `TELEGRAM_BOT_TOKEN`.

## 2. Siapkan project Supabase

1. Buat project baru di Supabase.
2. Buka **SQL Editor**.
3. Buat query baru.
4. Copy seluruh isi file `supabase.sql` dari project ini.
5. Klik **Run**.
6. Buka **Settings > API Keys**.
7. Simpan:
   - Project URL -> `SUPABASE_URL`
   - Secret key `sb_secret_...` -> `SUPABASE_SECRET_KEY`

Jangan pernah menaruh Secret key Supabase di HTML/browser/public repository.

## 3. Upload source ke GitHub

1. Extract ZIP `Telegram_Promo_Bot_v1.0.zip`.
2. Buat repository GitHub baru, misalnya `telegram-promo-bot`.
3. Upload seluruh isi folder project.
4. Jangan upload file `.env` jika Anda membuatnya sendiri.

Project yang benar berisi kira-kira:

```text
telegram-promo-bot/
├─ api/
│  ├─ telegram.js
│  ├─ promo-worker.js
│  └─ setup.js
├─ lib/
├─ tests/
├─ supabase.sql
├─ INSTALL.md
├─ README.md
├─ package.json
└─ vercel.json
```

## 4. Deploy ke Vercel

1. Login ke Vercel.
2. Pilih **Add New > Project**.
3. Import repository GitHub `telegram-promo-bot`.
4. Di **Environment Variables**, isi:

```text
TELEGRAM_BOT_TOKEN=TOKEN_DARI_BOTFATHER
TELEGRAM_WEBHOOK_SECRET=secret_webhook_acak_123
WEBHOOK_SETUP_KEY=setup_key_acak_yang_berbeda
OWNER_TELEGRAM_ID=

SUPABASE_URL=https://xxxx.supabase.co
SUPABASE_SECRET_KEY=sb_secret_xxxxxxxxx

PROMO_CRON_SECRET=cron_secret_panjang_acak
PROMO_SEND_DELAY_MS=500
```

`BASE_URL` boleh dikosongkan di Vercel karena project otomatis membaca production URL Vercel. Jika memakai custom domain, Anda boleh menambahkan:

```text
BASE_URL=https://domain-anda.com
```

Untuk `TELEGRAM_WEBHOOK_SECRET`, gunakan hanya huruf, angka, `_`, dan `-`.

5. Klik **Deploy**.
6. Setelah selesai, copy URL production, contoh:

```text
https://telegram-promo-bot.vercel.app
```

## 5. Pasang webhook Telegram

Buka URL berikut di browser:

```text
https://DOMAIN-ANDA/api/setup?action=webhook&key=WEBHOOK_SETUP_KEY_ANDA
```

Contoh:

```text
https://telegram-promo-bot.vercel.app/api/setup?action=webhook&key=setup_key_acak_yang_berbeda
```

Jika berhasil, respons JSON akan berisi:

```text
"ok": true
```

Endpoint setup juga memasang daftar command bot.

Untuk mengecek status webhook:

```text
https://DOMAIN-ANDA/api/setup?action=info&key=WEBHOOK_SETUP_KEY_ANDA
```

## 6. Tentukan OWNER_TELEGRAM_ID

Jika Anda belum tahu Telegram User ID Anda:

1. Buka chat private dengan bot yang baru dibuat.
2. Kirim:

```text
/myid
```

Bot akan membalas angka seperti:

```text
123456789
```

3. Masuk ke **Vercel > Project > Settings > Environment Variables**.
4. Isi:

```text
OWNER_TELEGRAM_ID=123456789
```

5. Redeploy project dari Vercel.

Setelah ini hanya akun Telegram tersebut yang dapat mengelola Promo Manager.

## 7. Pasang scheduler setiap 1 menit

Worker promo tidak berjalan sendiri pada serverless. Worker harus dipanggil berkala.

### Rekomendasi untuk Vercel Hobby: cron-job.org

1. Buat akun di `cron-job.org`.
2. Buat cronjob baru.
3. URL:

```text
https://DOMAIN-ANDA/api/promo-worker
```

4. Method: `GET`.
5. Schedule: **Every 1 minute**.
6. Tambahkan Custom Header:

```text
Authorization: Bearer PROMO_CRON_SECRET_ANDA
```

Contoh:

```text
Authorization: Bearer cron_secret_panjang_acak
```

7. Simpan dan jalankan **Test run**.

Jika bot masih Stop atau belum jatuh tempo, hasil normal dapat berupa:

```json
{"ok":true,"due":false}
```

Jangan membuat scheduler lebih lambat dari interval terkecil yang ingin Anda gunakan. Agar pilihan interval 1 menit bekerja, worker juga sebaiknya dipanggil setiap 1 menit.

### Alternatif untuk Vercel Pro

Vercel Pro mendukung Cron Job per menit. Anda dapat menambahkan ini ke `vercel.json`:

```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "functions": {
    "api/telegram.js": { "maxDuration": 30 },
    "api/promo-worker.js": { "maxDuration": 60 },
    "api/setup.js": { "maxDuration": 30 }
  },
  "crons": [
    {
      "path": "/api/promo-worker",
      "schedule": "* * * * *"
    }
  ]
}
```

Lalu tambahkan `CRON_SECRET` di Vercel. Worker mendukung `CRON_SECRET` maupun `PROMO_CRON_SECRET`.

## 8. Buka Promo Manager

Di private chat owner dengan bot, kirim:

```text
/start
```

Menu utama:

```text
📣 PROMO MANAGER

[ 📝 Menu Promo ] [ 🎯 Grup/Channel ]
[             ⏱ Interval             ]
[ ▶️ Start / ⏹ Stop ] [ 🔄 Refresh ]
[              ❌ Tutup              ]
```

## 9. Tambahkan materi promo

1. Tekan **📝 Menu Promo**.
2. Tekan **➕ Tambah Promo**.
3. Kirim teks promosi.
4. Ulangi untuk Promo 2, Promo 3, dan seterusnya.

Setiap promo memiliki tombol:

- Aktif / Nonaktif
- Edit isi
- Hapus

Contoh rotasi:

```text
Promo 1 -> Promo 2 -> Promo 3 -> Promo 1 -> ...
```

## 10. Tambahkan grup/channel

Sebelum menambahkan target:

1. Tambahkan bot ke grup/channel tersebut.
2. Jadikan bot **admin**.
3. Untuk channel, bot harus mempunyai izin **Post Messages**.
4. Akun yang menjadi `OWNER_TELEGRAM_ID` juga harus admin/creator target.

Dari private chat:

1. Buka **🎯 Grup/Channel**.
2. Tekan **➕ Tambah Grup/Channel**.
3. Kirim salah satu:

```text
@usernamegrup
https://t.me/usernamegrup
-1001234567890
```

Untuk grup private yang tidak memiliki username, cara termudah:

1. Tambahkan bot sebagai admin ke grup.
2. Dari grup itu, owner kirim:

```text
/promohere
```

Target akan masuk ke daftar Promo Manager.

Setiap target dapat:

- Aktif / Nonaktif
- Edit nama/label
- Hapus

## 11. Atur interval

Buka **⏱ Interval** lalu pilih:

```text
1 menit
5 menit
10 menit
15 menit
30 menit
1 jam
2 jam
6 jam
12 jam
1 hari
Custom
```

Custom menerima format seperti:

```text
90s
20m
3h
2d
```

Minimum 60 detik, maksimum 7 hari.

## 12. Start

Pastikan sudah ada:

- minimal 1 promo aktif
- minimal 1 grup/channel aktif
- scheduler sudah aktif

Lalu tekan:

```text
▶️ Start
```

Saat Start, promo pertama akan dikirim ketika worker berikutnya berjalan. Setelah itu rotasi mengikuti interval.

Contoh 3 promo, interval 15 menit:

```text
12:00 -> Promo 1 -> semua target aktif
12:15 -> Promo 2 -> semua target aktif
12:30 -> Promo 3 -> semua target aktif
12:45 -> Promo 1 -> semua target aktif
```

Semua target menerima promo yang sama pada satu putaran.

## 13. Stop

Tekan:

```text
⏹ Stop
```

Scheduler boleh tetap berjalan; worker akan melihat status Stop dan tidak mengirim pesan.

## Troubleshooting

### Bot tidak merespons /start

Cek:

```text
https://DOMAIN-ANDA/api/setup?action=info&key=WEBHOOK_SETUP_KEY_ANDA
```

Pastikan webhook URL mengarah ke:

```text
https://DOMAIN-ANDA/api/telegram
```

### Worker 401

`PROMO_CRON_SECRET` di Vercel tidak sama dengan header scheduler.

Header yang benar:

```text
Authorization: Bearer SECRET_ANDA
```

### Tidak bisa menambahkan grup/channel

Pastikan:

- bot berada di target
- bot admin
- owner admin/creator
- untuk channel: bot boleh Post Messages

### Bot Start tetapi tidak mengirim

Periksa:

1. scheduler berjalan setiap 1 menit
2. minimal 1 promo berstatus aktif
3. minimal 1 target berstatus aktif
4. bot masih menjadi admin target
5. Vercel Function Logs untuk `/api/promo-worker`
6. tabel `promo_run_logs` di Supabase

### Salah memasukkan input saat Add/Edit

Kirim:

```text
/cancel
```

State input otomatis kedaluwarsa setelah sekitar 15 menit.

## Keamanan

- Jangan commit `.env`.
- Jangan membagikan `TELEGRAM_BOT_TOKEN`.
- Jangan membagikan `SUPABASE_SECRET_KEY`.
- Gunakan secret berbeda untuk webhook, setup, dan scheduler.
- Bot memverifikasi owner dan admin target sebelum target disimpan.
- Gunakan hanya pada grup/channel yang Anda kelola atau memiliki izin promosi otomatis.
