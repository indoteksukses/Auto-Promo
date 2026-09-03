import { getPromoStatus } from "../lib/promo.js";
import { errorInfo } from "../lib/errors.js";
import { secureEqual } from "../lib/session-crypto.js";

function authorized(req) {
  const expected = String(process.env.WEBHOOK_SETUP_KEY || "").trim();
  const actual = String(req.query?.key || req.headers?.["x-setup-key"] || "");
  return secureEqual(expected, actual);
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("X-Promo-Endpoint", "worker-status");
  if (req.method !== "GET") return res.status(405).json({ ok: false, endpoint: "worker-status", error: { message: "method_not_allowed" } });
  if (!authorized(req)) return res.status(401).json({ ok: false, endpoint: "worker-status", error: { message: "invalid_setup_key" } });
  try {
    const status = await getPromoStatus();
    const s = status.settings || {};
    return res.status(200).json({
      ok: true,
      endpoint: "worker-status",
      automationEnabled: Boolean(s.enabled),
      schedulerInstalled: status.schedulerInstalled,
      schedulerHealthy: status.schedulerHealthy,
      workerRunning: status.workerRunning,
      workerLastSeenAt: status.workerLastSeenAt,
      workerLastResult: status.workerLastResult,
      workerLastDetail: status.workerLastDetail,
      senderSummary: status.senderSummary,
      senderRotationMode: s.sender_rotation_mode || "per_target",
      nextRunAt: s.next_run_at || null,
      lastRunAt: s.last_run_at || null,
      lastDelivery: status.lastLog ? {
        createdAt: status.lastLog.created_at || null,
        targetCount: status.lastLog.target_count || 0,
        sentCount: status.lastLog.sent_count || 0,
        failedCount: status.lastLog.failed_count || 0
      } : null,
      note: "Endpoint ini read-only dan tidak mengirim promo."
    });
  } catch (error) {
    return res.status(500).json({ ok: false, endpoint: "worker-status", error: errorInfo(error) });
  }
}
