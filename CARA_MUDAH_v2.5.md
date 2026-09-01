# CARA MUDAH - v2.5

Versi ini **tidak memakai cron-job.org**.

## Cukup lakukan 3 hal

1. Jalankan `SUPABASE_REPAIR_v2.5.sql` **sekali** di Supabase SQL Editor.
2. Upload/deploy source v2.5 ke Vercel.
3. Buka bot Telegram -> `/start` -> tekan **Start**.

Saat Start ditekan, bot otomatis membuat Supabase Cron yang memanggil worker setiap 1 menit.
Interval sebenarnya tetap mengikuti menu Interval di bot (1m, 5m, 15m, dst.).

## Tes cepat

- Tekan **Start**.
- Tekan **🚀 Kirim Sekarang**.
- Tunggu beberapa detik.
- Cek grup tujuan.

Jika pesan terkirim, sistem sudah benar. Setelah itu Supabase Cron akan menjalankan worker otomatis tanpa Anda membuka URL apa pun.

## Jika Start error

Jika muncul pesan bahwa scheduler belum terpasang, berarti `SUPABASE_REPAIR_v2.5.sql` belum dijalankan atau extension Supabase Cron/pg_net belum tersedia.

Di Supabase Dashboard, pastikan fitur **Cron** dan extension **pg_net** tersedia/aktif, lalu jalankan SQL lagi.
