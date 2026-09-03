# Validation Report - v3.0.0

Tanggal validasi: 3 September 2026

## Pemeriksaan yang lulus

- `npm run check`: seluruh file JavaScript pada API dan library lolos pemeriksaan sintaks.
- `npm test`: 35 test lulus, 0 gagal.
- `git diff --check`: tidak ada whitespace error pada patch.
- `vercel.json`: JSON valid.
- JavaScript inline pada `public/setup-userbot.html`: lolos `node --check` setelah diekstrak.
- Arsip rilis diekstrak ulang dan akan diuji sekali lagi sebelum diserahkan.

Test mencakup antara lain:

- enkripsi/dekripsi AES-256-GCM dan deteksi ciphertext yang diubah;
- pembandingan secret secara timing-safe;
- rotasi akun per target dan per putaran, termasuk cursor PostgreSQL `bigint`;
- fallback jeda pengiriman yang aman;
- validasi Telegram API ID;
- rute diagnosis yang tidak dapat mengirim promosi;
- proteksi rate limit global;
- migrasi skema multi-akun dan permission Supabase;
- header keamanan halaman login.

## Batas validasi lingkungan ini

- Login Telegram nyata, pengiriman nyata, dan migrasi pada project Supabase milik pengguna tidak dijalankan karena kredensial produksi tidak tersedia.
- `npm install` sempat dicoba, tetapi akses registry dari sandbox mengalami timeout. Versi dependency tetap sama dengan source v2.5 yang diberikan; Vercel akan memasang dependency saat deployment.
- Test dijalankan dengan Node.js v22.16.0 pada sandbox. `package.json` tetap menargetkan Node.js 24.x seperti project awal.

Sebelum mengaktifkan produksi, jalankan endpoint diagnosis dalam `INSTALL.md`, cek setiap akun, dan lakukan satu uji kirim ke grup percobaan yang memang mengizinkan promosi.
