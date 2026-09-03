# Changelog

## 3.0.0

- Multi-account sender storage and management.
- AES-256-GCM session encryption.
- Per-target and per-run sender rotation.
- Independent sender cursor in atomic run claim.
- Account health, cooldown, last error, and last success tracking.
- Safe handling for FLOOD_WAIT, PEER_FLOOD, and invalid sessions.
- Web account manager and Telegram inline account menu.
- Upgrade-safe Supabase schema and v3.0 repair script.
- Expanded tests for encryption, rotation, routes, and SQL migration.
- Refresh session terenkripsi bila MTProto memperbarui data session/DC.
- Pisahkan keberhasilan kirim dari kegagalan metadata agar tidak memicu status gagal atau duplikasi palsu.
- Tambahkan CSP, anti-frame, no-store, dan header keamanan pada halaman login akun.
