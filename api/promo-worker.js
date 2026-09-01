import { runPromoOnce } from "../lib/promo.js";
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
  if (!["GET", "POST"].includes(req.method)) {
    return res.status(405).json({ ok: false, error: "method_not_allowed" });
  }
  if (!authorized(req)) {
    return res.status(401).json({ ok: false, error: "invalid_promo_secret" });
  }

  try {
    const result = await runPromoOnce();
    return res.status(result.ok === false ? 207 : 200).json(result);
  } catch (error) {
    console.error("promo-worker failed:", error);
    return res.status(500).json({
      ok: false,
      error: errorInfo(error)
    });
  }
}
