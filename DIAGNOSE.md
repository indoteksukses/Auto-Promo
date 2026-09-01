# Diagnosis v2.3

Endpoint diagnosis memakai `WEBHOOK_SETUP_KEY` dan tidak pernah menampilkan nilai secret.

Ganti `DOMAIN` dan `KEY`:

```text
https://DOMAIN/api/setup?action=config&key=KEY
https://DOMAIN/api/setup?action=db&key=KEY
https://DOMAIN/api/setup?action=runtime&key=KEY
https://DOMAIN/api/setup?action=sender&key=KEY
```

Urutan pengecekan:

1. `action=config` harus `ok: true`. Jika false, lihat `missingOrInvalid`.
2. `action=db` memeriksa enam tabel satu per satu. Jika gagal, lihat `checks[].error.message`, `code`, `details`, dan `hint`.
3. `action=runtime` memastikan `teleproto`, `TelegramClient`, `Api`, dan `StringSession` bisa di-import di Vercel.
4. `action=sender` menguji `TELEGRAM_API_ID`, `TELEGRAM_API_HASH`, dan `TELEGRAM_USER_SESSION` tanpa bergantung pada Bot API.

## Jika database gagal

Jalankan seluruh isi `SUPABASE_REPAIR_v2.3.sql` di Supabase SQL Editor. Script ini idempotent dan tidak menghapus data promo/target yang sudah ada.

Setelah SQL sukses, tunggu beberapa detik agar PostgREST reload schema, kemudian buka ulang `action=db`.

## Error yang umum

- `Invalid API key` / 401: isi `SUPABASE_SECRET_KEY` dengan `sb_secret_...` atau gunakan `SUPABASE_SERVICE_ROLE_KEY` legacy. Jangan gunakan publishable/anon key.
- `PGRST205` / table not found: SQL belum selesai dijalankan atau project URL menunjuk Supabase project yang berbeda.
- `42703` / column does not exist: schema lama/parsial; jalankan `SUPABASE_REPAIR_v2.3.sql`.
- `TELEGRAM_USER_SESSION belum diisi`: variable belum ada pada Production atau deployment belum di-redeploy setelah perubahan.
- `TELEGRAM_USER_SESSION tidak valid`: session sudah logout/revoke atau tidak kompatibel; login ulang melalui `/setup-userbot.html`.
- `Gagal memuat teleproto`: cek `action=runtime`. v2.3 memiliki fallback import untuk layout `teleproto/sessions` dan `teleproto/sessions/index.js`.

Jangan kirim nilai `TELEGRAM_USER_SESSION`, API Hash, Bot Token, Supabase Secret Key, atau setup key ke siapa pun.


## Hotfix v2.3.0 - Vercel ESM / Teleproto

Runtime Telegram sekarang mengimpor `StringSession` langsung dari `teleproto/sessions/index.js`. Jangan menggunakan directory import `teleproto/sessions` pada Vercel/Node ESM. Dependensi `teleproto` dipin ke `1.228.5`, sama dengan project referensi yang telah bekerja. Database v2.3 tidak perlu dimigrasikan ulang untuk hotfix ini.


## Endpoint terpisah v2.3

Untuk mencegah kebingungan antara pengecekan akun dan pengiriman:

- `/api/sender-check?key=WEBHOOK_SETUP_KEY` hanya memeriksa akun sender dan **tidak pernah mengirim promo**.
- `/api/worker-status?key=WEBHOOK_SETUP_KEY` hanya membaca heartbeat/status scheduler dan **tidak pernah mengirim promo**.
- `/api/promo-worker?key=PROMO_CRON_SECRET` adalah **satu-satunya endpoint pengiriman** dan harus menjadi URL scheduler/cron.

Setelah upgrade jalankan `SUPABASE_REPAIR_v2.3.sql` sekali agar kolom heartbeat worker tersedia.

## v2.4: jika scheduler masih merah

Gunakan mode mudah dan jangan pakai header.

Pertama buka:

```text
/api/promo-worker?key=WEBHOOK_SETUP_KEY_ANDA&check=1
```

- `auth:true` = key benar.
- `scheduler_key_missing` = parameter `?key=` belum ada.
- `scheduler_key_wrong` = nilai key berbeda dengan `WEBHOOK_SETUP_KEY` Production di Vercel.

Setelah `auth:true`, cron-job.org harus memakai URL yang sama tetapi tanpa `&check=1`.
