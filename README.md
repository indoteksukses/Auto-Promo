# Telegram Promo Bot v1.0

Standalone Telegram bot untuk mengirim beberapa materi promosi secara bergantian ke beberapa grup/channel dengan satu interval global.

## Fitur

- Menu tombol Telegram / inline keyboard.
- Daftar `Promo 1`, `Promo 2`, dan seterusnya.
- Tambah, edit, hapus, aktif/nonaktif promo.
- Daftar grup/channel target.
- Tambah, edit label, hapus, aktif/nonaktif target.
- Interval preset dan custom: 60 detik sampai 7 hari.
- Start / Stop.
- Rotasi global: Promo 1 -> Promo 2 -> Promo 3 -> Promo 1.
- Atomic worker claim untuk mencegah broadcast ganda jika scheduler terpanggil bersamaan.
- Log hasil broadcast di Supabase.
- Owner-only management melalui `OWNER_TELEGRAM_ID`.
- Verifikasi bot dan owner sebagai admin target.

## Quick start

Baca **INSTALL.md** untuk pemasangan lengkap dari nol.

Alur setelah terpasang:

```text
/start
  -> Menu Promo -> Tambah Promo 1, 2, 3...
  -> Grup/Channel -> Tambah target
  -> Interval -> pilih waktu
  -> Start
```

Worker:

```text
GET /api/promo-worker
Authorization: Bearer <PROMO_CRON_SECRET>
```

Webhook:

```text
POST /api/telegram
```

Setup webhook:

```text
GET /api/setup?action=webhook&key=<WEBHOOK_SETUP_KEY>
```

## Environment variables

Lihat `.env.example`.

## Database

Jalankan `supabase.sql` pada Supabase SQL Editor.

## Test

```bash
npm test
```

Gunakan hanya pada grup/channel yang Anda kelola atau yang memberikan izin untuk promosi otomatis.
