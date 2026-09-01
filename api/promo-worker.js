import { recordWorkerHeartbeat, runPromoOnce } from "../lib/promo.js";
import { errorInfo } from "../lib/errors.js";

function authorized(req) {
  const expected = String(process.env.PROMO_CRON_SECRET || process.env.CRON_SECRET || "").trim();
  if (!expected) return false;

  const authorization = String(req.headers?.authorization || "");
  const bearer = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  const headerSecret = String(req.headers?.["x-promo-secret"] || "");
  const querySecret = String(req.query?.key || "");
  return [bearer, headerSecret, querySecret].some(value => value && value === expected);
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("X-Promo-Endpoint", "promo-worker");
  if (!["GET", "POST"].includes(req.method)) {
    return res.status(405).json({ ok: false, endpoint: "promo-worker", error: "method_not_allowed" });
  }
  if (!authorized(req)) {
    return res.status(401).json({ ok: false, endpoint: "promo-worker", error: "invalid_promo_secret" });
  }

  try {
    const result = await runPromoOnce();
    try { await recordWorkerHeartbeat(result); } catch (heartbeatError) {
      console.error("worker heartbeat failed:", heartbeatError);
    }
    return res.status(result.ok === false ? 207 : 200).json({ endpoint: "promo-worker", ...result });
  } catch (error) {
    console.error("promo-worker failed:", error);
    try { await recordWorkerHeartbeat({ ok: false, due: null, reason: "worker_exception" }); } catch {}
    return res.status(500).json({
      ok: false,
      endpoint: "promo-worker",
      error: errorInfo(error)
    });
  }
}
