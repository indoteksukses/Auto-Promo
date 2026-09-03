import { recordWorkerHeartbeat, runPromoOnce } from "../lib/promo.js";
import { errorInfo } from "../lib/errors.js";
import { secureEqual } from "../lib/session-crypto.js";

function clean(value) {
  return String(value || "").trim();
}

function authResult(req) {
  const promoSecret = clean(process.env.PROMO_CRON_SECRET || process.env.CRON_SECRET);
  const setupKey = clean(process.env.WEBHOOK_SETUP_KEY);

  const authorization = clean(req.headers?.authorization);
  const bearer = authorization.startsWith("Bearer ") ? clean(authorization.slice(7)) : "";
  const headerPromoSecret = clean(req.headers?.["x-promo-secret"]);
  const headerSetupKey = clean(req.headers?.["x-setup-key"]);
  const queryKey = clean(req.query?.key);

  const provided = [queryKey, bearer, headerPromoSecret, headerSetupKey].filter(Boolean);
  if (!provided.length) {
    return { ok: false, reason: "missing_key" };
  }

  if (setupKey && provided.some(value => secureEqual(setupKey, value))) {
    return { ok: true, method: "setup_key" };
  }
  if (promoSecret && provided.some(value => secureEqual(promoSecret, value))) {
    return { ok: true, method: "promo_secret" };
  }

  return { ok: false, reason: "wrong_key" };
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("X-Promo-Endpoint", "promo-worker");

  if (!["GET", "POST"].includes(req.method)) {
    return res.status(405).json({
      ok: false,
      endpoint: "promo-worker",
      error: "method_not_allowed"
    });
  }

  const auth = authResult(req);
  if (!auth.ok) {
    return res.status(401).json({
      ok: false,
      endpoint: "promo-worker",
      error: auth.reason === "missing_key" ? "scheduler_key_missing" : "scheduler_key_wrong",
      cara_mudah: "Gunakan header X-Setup-Key. Hindari menaruh secret di URL atau log."
    });
  }

  // Mode cek hanya memverifikasi key. Tidak menjalankan broadcast.
  if (String(req.query?.check || "") === "1") {
    return res.status(200).json({
      ok: true,
      endpoint: "promo-worker",
      mode: "check",
      auth: true,
      authMethod: auth.method,
      note: "Key scheduler benar. Mode check tidak mengirim promo."
    });
  }

  try {
    const result = await runPromoOnce();
    try {
      await recordWorkerHeartbeat(result);
    } catch (heartbeatError) {
      console.error("worker heartbeat failed:", heartbeatError);
    }
    return res.status(result.ok === false ? 207 : 200).json({
      endpoint: "promo-worker",
      authMethod: auth.method,
      ...result
    });
  } catch (error) {
    console.error("promo-worker failed:", error);
    try {
      await recordWorkerHeartbeat({ ok: false, due: null, reason: "worker_exception" });
    } catch {}
    return res.status(500).json({
      ok: false,
      endpoint: "promo-worker",
      error: errorInfo(error)
    });
  }
}
