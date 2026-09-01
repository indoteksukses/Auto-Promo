# Instalasi Telegram Promo User API v2.3 dari Nol / Upgrade

Panduan ini untuk deployment baru menggunakan:

- Telegram Bot dari BotFather sebagai panel kontrol;
- Telegram User API / MTProto sebagai akun pengirim;
- Supabase sebagai database;
- Vercel sebagai hosting serverless;
- scheduler eksternal seperti cron-job.org bila menggunakan Vercel Hobby.

---

## 1. Extract project

Extract ZIP project. Folder utamanya bernama:

```text
telegram-promo-userapi
```

Upload folder tersebut ke repository GitHub baru, atau import langsung sesuai workflow deployment Anda.

Jangan pernah upload `.env` yang berisi token/session asli.

---

## 2. Buat bot panel di BotFather

Buka `@BotFather` di Telegram:

```text
/newbot
```

Ikuti proses sampai mendapatkan token seperti:

```text
123456789:AAxxxxxxxxxxxxxxxxxxxxxxxxxxxx
```

Simpan sebagai:

```text
TELEGRAM_BOT_TOKEN
```

Bot ini hanya untuk panel menu. Bot tidak perlu dimasukkan ke grup promosi target.

---

## 3. Buat Telegram API ID dan API Hash

Login ke:

```text
https://my.telegram.org
```

Pilih:

```text
API development tools
```

Buat aplikasi Telegram Anda sendiri lalu simpan:

```text
api_id
api_hash
```

Masukkan nanti ke Vercel sebagai:

```text
TELEGRAM_API_ID=12345678
TELEGRAM_API_HASH=xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
```

Gunakan API ID/API Hash milik Anda sendiri.

---

## 4. Buat project Supabase

Buat project Supabase baru.

Buka:

```text
SQL Editor -> New query
```

Copy seluruh isi file:

```text
supabase.sql
```

Kemudian klik **Run**.

Setelah sukses, ambil:

```text
Project URL
Secret key
```

Masukkan ke Vercel sebagai:

```text
SUPABASE_URL=https://xxxx.supabase.co
SUPABASE_SECRET_KEY=sb_secret_xxxxxxxxx
```

Jika project Supabase Anda masih memakai key legacy, `SUPABASE_SERVICE_ROLE_KEY` juga didukung sebagai fallback.

### Jika sebelumnya muncul error `promo_targets_id_seq does not exist`

Tidak perlu menghapus database atau tabel lama. Versi v2.3 meng-upgrade `promo_targets` versi v1 yang memakai `chat_id` secara in-place, mempertahankan data lama, dan tidak lagi mengasumsikan nama sequence tertentu.

Caranya:

1. buka **Supabase -> SQL Editor -> New query**;
2. copy **seluruh** isi `supabase.sql` versi v2.3;
3. klik **Run** sekali;
4. bila sukses, cek:

```sql
select id, schema_version, enabled, interval_seconds
from public.promo_settings
where id = 1;
```

Nilai `schema_version` harus:

```text
2.3.0
```

Data promo dan target lama dipertahankan sejauh struktur lama dapat dimigrasikan.

---

## 5. Buat secret sendiri

Buat tiga string acak yang berbeda, misalnya:

```text
TELEGRAM_WEBHOOK_SECRET=promoWebhook_xxxxx
WEBHOOK_SETUP_KEY=promoSetup_xxxxx
PROMO_CRON_SECRET=promoCron_xxxxx
```

Untuk `TELEGRAM_WEBHOOK_SECRET`, gunakan hanya:

```text
A-Z a-z 0-9 _ -
```

Jangan memakai secret yang sama untuk ketiga fungsi.

---

## 6. Deploy pertama ke Vercel

Import repository ke Vercel.

Tambahkan Environment Variables berikut:

```text
TELEGRAM_BOT_TOKEN=
TELEGRAM_WEBHOOK_SECRET=
WEBHOOK_SETUP_KEY=

TELEGRAM_API_ID=
TELEGRAM_API_HASH=

SUPABASE_URL=
SUPABASE_SECRET_KEY=

PROMO_CRON_SECRET=
PROMO_SEND_DELAY_MS=1000
```

Untuk deployment pertama, boleh kosongkan dahulu:

```text
OWNER_TELEGRAM_ID=
TELEGRAM_USER_SESSION=
```

`BASE_URL` juga boleh dikosongkan karena project dapat membaca production URL Vercel. Jika ingin eksplisit:

```text
BASE_URL=https://nama-project-anda.vercel.app
```

Deploy project.

---

## 7. Pasang webhook bot panel

Setelah mendapatkan domain Vercel, buka browser:

```text
https://DOMAIN-ANDA/api/setup?action=webhook&key=WEBHOOK_SETUP_KEY_ANDA
```

Contoh:

```text
https://promo-userapi.vercel.app/api/setup?action=webhook&key=promoSetup_xxxxx
```

Jika sukses, response JSON berisi:

```json
{
  "ok": true
}
```

---

## 8. Cari OWNER_TELEGRAM_ID

Buka bot panel Anda lalu kirim:

```text
/myid
```

Bot akan menampilkan Telegram User ID, contoh:

```text
123456789
```

Masukkan ke Vercel:

```text
OWNER_TELEGRAM_ID=123456789
```

Kemudian **Redeploy**.

Setelah ini hanya akun owner tersebut yang bisa menggunakan menu pengaturan.

---

## 9. Login akun Telegram biasa sebagai sender

Pastikan `TELEGRAM_API_ID`, `TELEGRAM_API_HASH`, `WEBHOOK_SETUP_KEY`, Supabase, dan deployment sudah aktif.

Buka:

```text
https://DOMAIN-ANDA/setup-userbot.html
```

Isi:

1. `WEBHOOK_SETUP_KEY`;
2. nomor Telegram akun pengirim dalam format internasional, contoh `+628123456789`;
3. klik **Kirim kode Telegram**;
4. masukkan kode login yang diterima;
5. bila akun memakai Two-Step Verification, masukkan password 2FA;
6. klik **Login & Buat Session**.

Jika berhasil akan muncul:

```text
TELEGRAM_USER_SESSION
```

Copy session tersebut ke Vercel:

```text
TELEGRAM_USER_SESSION=xxxxxxxxxxxxxxxxxxxxxxxx
```

Kemudian **Redeploy**.

Untuk mengecek session sender setelah redeploy, buka:

```text
https://DOMAIN-ANDA/api/setup?action=sender&key=WEBHOOK_SETUP_KEY_ANDA
```

Jika session valid, response akan menampilkan akun sender yang terhubung.

Untuk mengecek database setelah deploy:

```text
https://DOMAIN-ANDA/api/setup?action=db&key=WEBHOOK_SETUP_KEY_ANDA
```

Response yang sehat akan berisi:

```json
{
  "ok": true,
  "schemaVersion": "2.3.0"
}
```

### Sangat penting

`TELEGRAM_USER_SESSION` adalah kredensial login akun Telegram Anda. Siapa pun yang mendapatkannya berpotensi mengakses session tersebut.

Jangan:

- memasukkannya ke GitHub;
- mengirimkannya ke grup/chat;
- memasukkannya ke screenshot publik;
- menyimpannya di frontend/browser code.

Simpan hanya sebagai secret Environment Variable Vercel.

---

## 10. Join grup promosi dengan akun sender

Gunakan akun Telegram biasa yang tadi dibuat session-nya.

Join grup-grup promosi secara normal lewat aplikasi Telegram.

Contoh target publik:

```text
@salvatorrei
```

Jika grup mengizinkan promosi untuk member biasa, akun sender tidak perlu menjadi admin.

Bot panel juga tidak perlu masuk ke grup tersebut.

Untuk channel broadcast biasa, member umum biasanya tidak dapat posting. Target channel hanya akan berhasil bila akun sender memang memiliki izin posting pada channel tersebut.

---

## 11. Tambahkan target dari menu bot

Buka bot panel lalu:

```text
/start
```

Pilih:

```text
🎯 Grup/Channel
-> ➕ Tambah Grup/Channel
```

Kirim salah satu:

```text
@salvatorrei
```

atau:

```text
salvatorrei
```

atau:

```text
https://t.me/salvatorrei
```

Project akan memakai User API untuk resolve target dan menyimpannya ke Supabase.

Setelah target tersimpan, halaman detail target menyediakan **Edit Nama**, **Edit Target**, **Aktif/Nonaktif**, dan **Hapus**. `Edit Target` dapat dipakai untuk mengganti `@username/link` tanpa menghapus item dari daftar.

Jika target tidak ditemukan atau session sender belum benar, bot akan menampilkan error.

---

## 12. Tambahkan beberapa promo

Dari menu utama:

```text
📝 Menu Promo
-> ➕ Tambah Promo
```

Tambahkan misalnya:

```text
Promo 1
Promo 2
Promo 3
```

Setiap promo dapat:

- diedit;
- dihapus;
- diaktifkan;
- dinonaktifkan.

Hanya promo aktif yang ikut rotasi.

---

## 13. Atur interval

Pilih:

```text
⏱ Interval
```

Preset tersedia:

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

Custom mendukung contoh:

```text
90s
20m
3h
2d
```

Minimum project adalah 60 detik. Namun gunakan interval yang sesuai aturan masing-masing grup. Telegram dapat menerapkan `SLOWMODE_WAIT` atau `FLOOD_WAIT`.

---

## 14. Pasang scheduler

Endpoint worker:

```text
https://DOMAIN-ANDA/api/promo-worker
```

Worker sebaiknya dipanggil setiap 1 menit. Database sendiri yang memutuskan apakah interval promo sudah jatuh tempo.

### Vercel Hobby

Vercel Hobby membatasi cron bawaan menjadi satu kali per hari, sehingga untuk interval menit/jam gunakan scheduler eksternal seperti cron-job.org.

Buat job:

```text
URL:
https://DOMAIN-ANDA/api/promo-worker

Method:
GET

Interval:
Every 1 minute
```

Tambahkan custom header:

```text
Authorization: Bearer PROMO_CRON_SECRET_ANDA
```

Contoh:

```text
Authorization: Bearer promoCron_xxxxx
```

Response ketika belum waktunya mengirim:

```json
{
  "ok": true,
  "due": false
}
```

Itu normal.

---

## 15. Start promosi

Pastikan sudah ada:

```text
minimal 1 promo aktif
minimal 1 target aktif
TELEGRAM_USER_SESSION sudah terisi
scheduler aktif
```

Buka:

```text
/start
```

Tekan:

```text
▶️ Start
```

Jika interval 15 menit dengan tiga promo:

```text
12:00 -> Promo 1 -> seluruh target aktif
12:15 -> Promo 2 -> seluruh target aktif
12:30 -> Promo 3 -> seluruh target aktif
12:45 -> Promo 1 -> seluruh target aktif
```

Tekan:

```text
⏹ Stop
```

untuk menghentikan pengiriman otomatis tanpa menghapus data promo/target.

---

## 16. Melihat error target

Masuk:

```text
🎯 Grup/Channel
-> pilih target
```

Detail target menampilkan:

```text
Terakhir berhasil
Error terakhir
```

Beberapa error Telegram yang umum:

```text
CHANNEL_PRIVATE
CHAT_WRITE_FORBIDDEN
CHAT_SEND_PLAIN_FORBIDDEN
USER_BANNED_IN_CHANNEL
SLOWMODE_WAIT_x
FLOOD_WAIT_x
```

Artinya antara lain akun belum join, tidak boleh menulis, terkena pembatasan, slow mode, atau Telegram meminta jeda.

Project tidak mencoba mengakali pembatasan tersebut. Jika Telegram mengembalikan `FLOOD_WAIT_x`, jadwal global ditunda minimal selama waktu tunggu tersebut. Jika Telegram mengembalikan `PEER_FLOOD`, promosi otomatis dihentikan agar akun tidak terus dipaksa mengirim.

---

## Environment Variables lengkap

```text
TELEGRAM_BOT_TOKEN=
TELEGRAM_WEBHOOK_SECRET=
WEBHOOK_SETUP_KEY=
BASE_URL=
OWNER_TELEGRAM_ID=

TELEGRAM_API_ID=
TELEGRAM_API_HASH=
TELEGRAM_USER_SESSION=

SUPABASE_URL=
SUPABASE_SECRET_KEY=
SUPABASE_SERVICE_ROLE_KEY=

PROMO_CRON_SECRET=
PROMO_SEND_DELAY_MS=1000
```

---

## Checklist akhir

```text
[ ] supabase.sql v2.3 sudah dijalankan
[ ] promo_settings.schema_version = 2.3.0
[ ] TELEGRAM_BOT_TOKEN sudah benar
[ ] TELEGRAM_API_ID sudah benar
[ ] TELEGRAM_API_HASH sudah benar
[ ] webhook bot panel sudah dipasang
[ ] OWNER_TELEGRAM_ID sudah diisi
[ ] akun sender berhasil login
[ ] TELEGRAM_USER_SESSION sudah diisi
[ ] akun sender sudah join grup promosi
[ ] target sudah ditambahkan melalui menu
[ ] promo sudah ditambahkan
[ ] scheduler berjalan tiap 1 menit
[ ] PROMO_CRON_SECRET pada scheduler benar
[ ] tombol Start sudah ditekan
```

---

## Diagnosis v2.3

Setelah deploy, jalankan berurutan:

```text
https://DOMAIN/api/setup?action=config&key=WEBHOOK_SETUP_KEY
https://DOMAIN/api/setup?action=db&key=WEBHOOK_SETUP_KEY
https://DOMAIN/api/setup?action=runtime&key=WEBHOOK_SETUP_KEY
https://DOMAIN/api/setup?action=sender&key=WEBHOOK_SETUP_KEY
```

Mulai v2.3, error Supabase/MTProto dikembalikan sebagai object terstruktur (`message`, `code`, `details`, `hint`) dan tidak lagi berubah menjadi `[object Object]`. Lihat `DIAGNOSE.md` untuk arti hasilnya.


## Hotfix v2.3.0 - Vercel ESM / Teleproto

Runtime Telegram sekarang mengimpor `StringSession` langsung dari `teleproto/sessions/index.js`. Jangan menggunakan directory import `teleproto/sessions` pada Vercel/Node ESM. Dependensi `teleproto` dipin ke `1.228.5`, sama dengan project referensi yang telah bekerja. Database v2.3 tidak perlu dimigrasikan ulang untuk hotfix ini.


## Endpoint terpisah v2.3

Untuk mencegah kebingungan antara pengecekan akun dan pengiriman:

- `/api/sender-check?key=WEBHOOK_SETUP_KEY` hanya memeriksa akun sender dan **tidak pernah mengirim promo**.
- `/api/worker-status?key=WEBHOOK_SETUP_KEY` hanya membaca heartbeat/status scheduler dan **tidak pernah mengirim promo**.
- `/api/promo-worker?key=PROMO_CRON_SECRET` adalah **satu-satunya endpoint pengiriman** dan harus menjadi URL scheduler/cron.

Setelah upgrade jalankan `SUPABASE_REPAIR_v2.3.sql` sekali agar kolom heartbeat worker tersedia.

# CARA PALING MUDAH MEMASANG SCHEDULER (v2.4)

Jika konfigurasi header membingungkan, gunakan cara ini. Anda tidak perlu mengisi `PROMO_CRON_SECRET`.

1. Pastikan `WEBHOOK_SETUP_KEY` sudah ada di Vercel. Ini key yang sama yang Anda gunakan untuk `/api/setup?...&key=...`.
2. Redeploy Production setelah memasang v2.4.
3. Tes key TANPA mengirim pesan dengan membuka:

```text
https://DOMAIN-ANDA/api/promo-worker?key=WEBHOOK_SETUP_KEY_ANDA&check=1
```

Hasil benar:

```json
{"ok":true,"endpoint":"promo-worker","mode":"check","auth":true,"authMethod":"setup_key"}
```

4. Di cron-job.org buat satu cron setiap 1 menit dengan Method GET dan URL:

```text
https://DOMAIN-ANDA/api/promo-worker?key=WEBHOOK_SETUP_KEY_ANDA
```

5. Jangan menambahkan header Authorization atau X-Promo-Secret. URL di atas sudah cukup.
6. Jalankan Test Run di cron-job.org. Jika `due:false`, itu berarti worker berhasil tetapi belum waktunya mengirim. Jika `due:true`, worker akan mengirim promo yang jatuh tempo.
7. Cek:

```text
https://DOMAIN-ANDA/api/worker-status?key=WEBHOOK_SETUP_KEY_ANDA
```

Jika cron sudah berjalan, `schedulerHealthy` akan menjadi `true` dan `workerLastSeenAt` tidak lagi `null`.
