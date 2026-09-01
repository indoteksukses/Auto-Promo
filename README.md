
## v2.5 - Scheduler otomatis

Tidak perlu cron-job.org. Setelah `SUPABASE_REPAIR_v2.5.sql` dijalankan sekali, tombol **Start** otomatis memasang Supabase Cron setiap 1 menit. Tombol **🚀 Kirim Sekarang** dapat dipakai untuk tes kirim langsung.

# Telegram Promo User API v2.3

Project standalone untuk mengirim promosi bergantian ke beberapa grup/channel Telegram menggunakan **akun Telegram biasa melalui MTProto/User API**.

Bot dari BotFather hanya dipakai sebagai **panel kontrol** dengan tombol. Pesan promosi tidak dikirim oleh bot panel, tetapi oleh akun Telegram biasa yang login melalui `TELEGRAM_API_ID`, `TELEGRAM_API_HASH`, dan `TELEGRAM_USER_SESSION`.

## Fitur

- Menu Telegram berbasis inline button.
- List Promo: tambah, lihat, edit, aktif/nonaktif, hapus.
- List Grup/Channel: tambah, edit label, edit target `@username/link`, aktif/nonaktif, hapus.
- Tambah target menggunakan `@username`, `username`, atau `https://t.me/username`.
- Tidak perlu menjadikan bot panel sebagai admin/member target.
- Akun Telegram pengirim harus sudah join target dan memang diizinkan mengirim pesan/promosi.
- Rotasi promo: Promo 1 -> Promo 2 -> Promo 3 -> kembali Promo 1.
- Satu interval global untuk seluruh target aktif.
- Start / Stop dari tombol.
- Log berhasil/gagal per broadcast di Supabase.
- SQL upgrade-safe: otomatis migrasi `promo_targets` v1 (`chat_id`) ke format User API baru.
- Worker lease mencegah dua broadcast berjalan tumpang-tindih.
- `FLOOD_WAIT` menunda jadwal; `PEER_FLOOD` menghentikan otomatisasi agar akun tidak terus dipaksa mengirim.
- Error target terakhir ditampilkan pada detail target.
- Mendukung Telegram 2FA saat membuat session.
- Cocok dengan Vercel + Supabase.

## Arsitektur

1. **BotFather Bot / Bot API**
   - menerima `/start` dan callback tombol;
   - hanya dapat dikelola `OWNER_TELEGRAM_ID`;
   - tidak mengirim promo ke grup target.

2. **Telegram User API / MTProto**
   - login sebagai akun Telegram biasa;
   - session dibuat melalui `/setup-userbot.html`;
   - mengirim promo sebagai akun tersebut.

3. **Supabase**
   - `promo_messages`: materi promosi;
   - `promo_targets`: target grup/channel;
   - `promo_settings`: interval, start/stop, cursor rotasi;
   - `promo_run_logs`: riwayat broadcast;
   - `promo_ui_states`: state input menu;
   - `promo_login_sessions`: state login sementara saat membuat session.

4. **Scheduler**
   - memanggil `/api/promo-worker` berkala;
   - database menentukan apakah interval promo sudah jatuh tempo;
   - scheduler boleh memanggil worker setiap 1 menit meskipun interval promosi diatur 15m/1h/dll.

## Contoh rotasi

Dengan interval 15 menit dan tiga materi aktif:

```text
12:00 -> Promo 1 -> semua target aktif
12:15 -> Promo 2 -> semua target aktif
12:30 -> Promo 3 -> semua target aktif
12:45 -> Promo 1 -> semua target aktif
```

## Target grup orang lain

Contoh grup promosi publik `@salvatorrei` dapat dimasukkan sebagai target apabila:

- akun Telegram yang dipakai sebagai sender sudah join grup tersebut;
- grup memang mengizinkan promosi;
- akun tidak dibatasi/dibanned;
- interval yang digunakan tidak melanggar aturan grup atau slow mode Telegram.

Project tidak mencoba melewati pembatasan Telegram. Error seperti `CHAT_WRITE_FORBIDDEN`, `SLOWMODE_WAIT`, `FLOOD_WAIT`, atau `USER_BANNED_IN_CHANNEL` akan dicatat. `FLOOD_WAIT` menunda jadwal berikutnya sesuai waktu tunggu Telegram, sedangkan `PEER_FLOOD` menghentikan Start otomatis sampai owner menyalakannya lagi setelah masalah akun selesai.

## Instalasi

Baca `INSTALL.md` untuk langkah dari nol.


## Hotfix v2.3.0 - Vercel ESM / Teleproto

Runtime Telegram sekarang mengimpor `StringSession` langsung dari `teleproto/sessions/index.js`. Jangan menggunakan directory import `teleproto/sessions` pada Vercel/Node ESM. Dependensi `teleproto` dipin ke `1.228.5`, sama dengan project referensi yang telah bekerja. Database v2.3 tidak perlu dimigrasikan ulang untuk hotfix ini.


## Endpoint terpisah v2.3

Untuk mencegah kebingungan antara pengecekan akun dan pengiriman:

- `/api/sender-check?key=WEBHOOK_SETUP_KEY` hanya memeriksa akun sender dan **tidak pernah mengirim promo**.
- `/api/worker-status?key=WEBHOOK_SETUP_KEY` hanya membaca heartbeat/status scheduler dan **tidak pernah mengirim promo**.
- `/api/promo-worker?key=PROMO_CRON_SECRET` adalah **satu-satunya endpoint pengiriman** dan harus menjadi URL scheduler/cron.

Setelah upgrade jalankan `SUPABASE_REPAIR_v2.3.sql` sekali agar kolom heartbeat worker tersedia.

## v2.5 - Scheduler mode mudah

Untuk pengguna yang tidak ingin mengatur custom HTTP header di Supabase Cron, worker sekarang dapat memakai `WEBHOOK_SETUP_KEY` langsung di URL.

Tes key tanpa mengirim promo:

```text
https://DOMAIN-ANDA/api/promo-worker?key=WEBHOOK_SETUP_KEY_ANDA&check=1
```

Jika benar, hasilnya memiliki `"mode":"check"` dan `"auth":true`.

URL Supabase Cron yang digunakan setiap 1 menit:

```text
https://DOMAIN-ANDA/api/promo-worker?key=WEBHOOK_SETUP_KEY_ANDA
```

Tidak perlu menambahkan header. `PROMO_CRON_SECRET` tetap didukung untuk pengguna lama, tetapi opsional pada mode mudah.
