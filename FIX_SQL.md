# Perbaikan error Supabase `promo_targets_id_seq does not exist`

Error ini terjadi bila database pernah memakai schema Promo Bot v1, karena tabel `promo_targets` lama memakai `chat_id` sebagai primary key dan tidak mempunyai sequence `promo_targets_id_seq`. SQL v2.0 kemudian mencoba memberi GRANT ke sequence yang tidak ada.

## Yang harus dilakukan

1. Gunakan project **Telegram Promo User API v2.1**.
2. Buka **Supabase -> SQL Editor -> New query**.
3. Copy seluruh isi file `supabase.sql` dari v2.1.
4. Klik **Run**. Jangan jalankan hanya sebagian.
5. Tidak perlu drop tabel lama. SQL akan memigrasikan `promo_targets` v1 secara otomatis.

## Verifikasi

Jalankan:

```sql
select id, schema_version, enabled, interval_seconds
from public.promo_settings
where id = 1;
```

Harus menunjukkan `schema_version = 2.1.0`.

Setelah project dideploy dan environment Supabase sudah terisi, Anda juga bisa membuka:

```text
https://DOMAIN-ANDA/api/setup?action=db&key=WEBHOOK_SETUP_KEY_ANDA
```

## Perbaikan tambahan di v2.1

- Tidak lagi hard-code nama sequence.
- Migrasi target v1 (`chat_id`) ke format User API (`id`, `target_ref`, `peer_id`).
- Worker lease mencegah broadcast overlap.
- `FLOOD_WAIT` menunda jadwal sesuai batas Telegram.
- `PEER_FLOOD` menghentikan otomatisasi.
- Login session sementara yang kedaluwarsa dibersihkan.
- Import `StringSession` mengikuti subpath resmi `teleproto/sessions`.
