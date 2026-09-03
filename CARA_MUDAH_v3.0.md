# Cara Mudah Upgrade ke v3.0 Multi-Account

## Untuk instalasi v2.5 yang sudah berjalan

1. Backup database Supabase dan environment variables Vercel.
2. Buat satu secret enkripsi minimal 32 karakter:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

3. Tambahkan hasilnya ke Vercel sebagai:

```text
SENDER_SESSION_ENCRYPTION_KEY=hasil_secret_anda
```

Secret ini harus disimpan permanen. Jika hilang atau berubah, session akun di database tidak dapat dibaca.

4. Jalankan seluruh isi `SUPABASE_REPAIR_v3.0.sql` di Supabase SQL Editor. Script bersifat idempotent dan tidak menghapus materi promo atau target lama.
5. Deploy source v3.0 ke Vercel.
6. Buka:

```text
https://DOMAIN-ANDA/setup-userbot.html
```

7. Masukkan `WEBHOOK_SETUP_KEY`, lalu tekan **Muat akun**.
8. Jika akun lama dari `TELEGRAM_USER_SESSION` muncul sebagai **Legacy environment**, tekan **Impor terenkripsi**.
9. Tekan **Cek login** pada akun hasil impor.
10. Setelah valid, hapus `TELEGRAM_USER_SESSION` dari Vercel dan redeploy.
11. Tambahkan akun lain dari formulir **Tambah akun baru**.
12. Pada bot panel, buka `/start` -> **Rotasi Akun**, pilih `Per Target` atau `Per Putaran`, lalu Start.

## Untuk instalasi baru

1. Jalankan `supabase.sql`.
2. Isi semua variable wajib di `.env.example` pada Vercel.
3. Deploy.
4. Pasang webhook melalui endpoint setup dengan header `X-Setup-Key`.
5. Tambahkan minimal satu akun melalui `/setup-userbot.html`.
6. Tambahkan materi dan target dari bot panel.
7. Tekan Start.

## Aturan target

Semua akun yang aktif dalam rotasi harus:

- sudah join ke target;
- mempunyai izin mengirim pesan/promosi;
- tidak sedang dibatasi atau dibanned;
- mengikuti slow mode dan aturan interval grup.

Jika satu akun mendapatkan `FLOOD_WAIT` atau `PEER_FLOOD`, worker tidak memakai akun berikutnya untuk meneruskan pengiriman yang sama.
