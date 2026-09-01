# Cara Mudah Scheduler v2.4

Versi ini dibuat supaya cron-job.org tidak memerlukan custom header.

## 1. Deploy v2.4
Upload project ke Vercel lalu Redeploy Production.

Tidak perlu mengubah database dari v2.3.
Tidak perlu membuat PROMO_CRON_SECRET baru.

Pastikan Vercel sudah memiliki:

```text
WEBHOOK_SETUP_KEY=key_milik_anda
```

## 2. Tes key tanpa mengirim promo

Buka browser:

```text
https://auto-promo-one.vercel.app/api/promo-worker?key=WEBHOOK_SETUP_KEY_ANDA&check=1
```

Ganti `WEBHOOK_SETUP_KEY_ANDA` dengan NILAI key asli, bukan nama variabelnya.

Contoh jika Vercel berisi:

```text
WEBHOOK_SETUP_KEY=abc123xyz
```

maka URL menjadi:

```text
https://auto-promo-one.vercel.app/api/promo-worker?key=abc123xyz&check=1
```

Hasil benar:

```json
{
  "ok": true,
  "endpoint": "promo-worker",
  "mode": "check",
  "auth": true,
  "authMethod": "setup_key"
}
```

Mode check TIDAK mengirim promo.

## 3. Buat cron-job.org

Buat cron dengan:

```text
URL:
https://auto-promo-one.vercel.app/api/promo-worker?key=WEBHOOK_SETUP_KEY_ANDA

Method:
GET

Interval:
Every 1 minute
```

Ganti `WEBHOOK_SETUP_KEY_ANDA` dengan nilai key asli.

JANGAN tambahkan header apa pun.

Tidak perlu:

```text
Authorization
X-Promo-Secret
PROMO_CRON_SECRET
```

## 4. Test Run

Tekan Test Run / Execute now pada cron-job.org.

Jika hasil:

```json
{"ok":true,"due":false}
```

berarti cron berhasil. `due:false` hanya berarti belum waktunya mengirim.

Jika `due:true`, promo yang sudah jatuh tempo akan dikirim.

## 5. Cek scheduler

Buka:

```text
https://auto-promo-one.vercel.app/api/worker-status?key=WEBHOOK_SETUP_KEY_ANDA
```

Setelah cron berhasil dipanggil, harus berubah menjadi:

```json
"schedulerHealthy": true
```

serta:

```json
"workerLastSeenAt": "..."
```

bukan lagi `null`.

## Jika masih gagal

### scheduler_key_missing
URL tidak memiliki `?key=`.

### scheduler_key_wrong
Nilai setelah `?key=` tidak sama dengan nilai `WEBHOOK_SETUP_KEY` di Vercel Production.

Setelah mengubah Environment Variable di Vercel, selalu lakukan Redeploy Production.
