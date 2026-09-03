# Security Notes

- Session Telegram disimpan sebagai envelope `enc:v1` menggunakan AES-256-GCM dengan IV acak per penyimpanan.
- Kunci berasal dari `SENDER_SESSION_ENCRYPTION_KEY` dan tidak disimpan di database.
- API akun hanya mengembalikan metadata; kolom `session_encrypted` tidak masuk response publik.
- Tabel Supabase mengaktifkan RLS dan mencabut akses `anon` serta `authenticated`; backend memakai secret/service-role key.
- Setup, daftar akun, diagnosis, dan worker dilindungi secret. Gunakan header `X-Setup-Key` untuk operasi manual.
- Temporary login session juga dienkripsi dan kedaluwarsa setelah 15 menit.
- Jangan log request body login, code Telegram, password 2FA, atau nilai environment secret.
- Jangan mengganti encryption key tanpa proses re-enkripsi seluruh session. Versi ini tidak menyediakan rotasi key otomatis.
