# Diagnosis Telegram Promo User API v3.0

Gunakan `WEBHOOK_SETUP_KEY` sebagai header, bukan query URL, agar secret tidak mudah masuk history browser atau access log.

```bash
export DOMAIN="https://domain-anda.vercel.app"
export SETUP_KEY="nilai-setup-key"

curl -H "X-Setup-Key: $SETUP_KEY" "$DOMAIN/api/setup?action=config"
curl -H "X-Setup-Key: $SETUP_KEY" "$DOMAIN/api/setup?action=db"
curl -H "X-Setup-Key: $SETUP_KEY" "$DOMAIN/api/setup?action=runtime"
curl -H "X-Setup-Key: $SETUP_KEY" "$DOMAIN/api/setup?action=sender"
curl -H "X-Setup-Key: $SETUP_KEY" "$DOMAIN/api/worker-status"
```

## Urutan pengecekan

1. `config`: semua variable wajib valid, termasuk `SENDER_SESSION_ENCRYPTION_KEY`.
2. `db`: `schemaVersion` harus `3.0.0` dan tabel `promo_senders` harus tersedia.
3. `runtime`: `TelegramClient`, `Api`, dan `StringSession` harus `true`.
4. `sender`: tampilkan ringkasan akun tanpa membuka session.
5. `sender-check?id=...`: periksa satu akun tanpa mengirim promosi.
6. `worker-status`: lihat heartbeat, scheduler, mode rotasi, dan ringkasan akun.

## Error umum

### Tabel atau kolom tidak ditemukan

Jalankan seluruh isi `SUPABASE_REPAIR_v3.0.sql`, lalu tunggu beberapa detik agar PostgREST reload schema.

### SENDER_SESSION_ENCRYPTION_KEY belum valid

Tambahkan secret minimal 32 karakter ke Vercel Production dan redeploy. Jangan mengganti secret setelah akun ditambahkan.

### Session tidak dapat didekripsi

Encryption key yang aktif berbeda dari key saat akun disimpan. Pulihkan key lama atau hapus akun terkait dan login ulang.

### Tidak ada akun pengirim yang siap

Buka `/setup-userbot.html`, muat daftar akun, lalu cek:

- akun aktif;
- login masih valid;
- cooldown sudah selesai;
- akun tidak berstatus `blocked` atau `invalid`.

### CHANNEL_PRIVATE / CHAT_WRITE_FORBIDDEN

Akun yang mendapatkan giliran belum join atau tidak mempunyai izin pada target. Semua akun aktif harus dapat mengakses setiap target yang mungkin diberikan kepadanya.

### FLOOD_WAIT

Worker menghentikan run dan menunda jadwal. Jangan menambah akun untuk menerobos waktu tunggu. Kurangi target per periode, naikkan interval, dan pastikan pesan memang diizinkan.

### PEER_FLOOD

Telegram membatasi pola pengiriman akun. Akun dinonaktifkan dan otomatisasi dihentikan. Periksa kepatuhan target, hentikan pengiriman massal yang tidak diminta, dan pulihkan akun secara manual sebelum mengaktifkannya lagi.

### Scheduler merah

Tekan Start kembali setelah `SUPABASE_REPAIR_v3.0.sql` terpasang. Cek bahwa Supabase Cron dan `pg_net` tersedia. `workerLastSeenAt` seharusnya berubah setelah scheduler memanggil worker.

## Data yang tidak boleh dibagikan

- `TELEGRAM_USER_SESSION` lama;
- `SENDER_SESSION_ENCRYPTION_KEY`;
- `TELEGRAM_API_HASH`;
- Bot Token;
- Supabase Secret/Service Role Key;
- `WEBHOOK_SETUP_KEY` dan webhook secret.
