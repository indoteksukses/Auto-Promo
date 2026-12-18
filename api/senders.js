import { errorInfo } from "../lib/errors.js";
import { parsePromoInterval } from "../lib/promo-interval.js";
import { parseTargetsPerRun } from "../lib/sender-rotation.js";
import { secureEqual, sessionEncryptionStatus } from "../lib/session-crypto.js";
import {
  checkPromoSender,
  deletePromoSender,
  getPromoSender,
  getPromoSenderSummary,
  importLegacyPromoSender,
  listPromoSenders,
  renamePromoSender,
  setPromoSenderActive,
  setPromoSenderInterval,
  setPromoSenderTargetsPerRun
} from "../lib/senders.js";

function authorized(req) {
  const expected = String(process.env.WEBHOOK_SETUP_KEY || "").trim();
  const actual = String(
    req.body?.setupKey ||
    req.query?.key ||
    req.headers?.["x-setup-key"] ||
    ""
  ).trim();
  return secureEqual(expected, actual);
}

async function listResponse(res) {
  const [senders, summary] = await Promise.all([
    listPromoSenders({ includeLegacyFallback: true }),
    getPromoSenderSummary()
  ]);
  return res.status(200).json({
    ok: true,
    endpoint: "senders",
    senders,
    summary,
    encryption: sessionEncryptionStatus(),
    note: "Session Telegram tidak pernah dikembalikan oleh endpoint ini."
  });
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("X-Promo-Endpoint", "senders");
  if (!["GET", "POST"].includes(req.method)) {
    return res.status(405).json({ ok: false, endpoint: "senders", error: { message: "method_not_allowed" } });
  }
  if (!authorized(req)) {
    return res.status(401).json({ ok: false, endpoint: "senders", error: { message: "invalid_setup_key" } });
  }

  try {
    const action = String(req.body?.action || req.query?.action || "list").toLowerCase();
    if (action === "list") return listResponse(res);

    if (req.method !== "POST") {
      return res.status(405).json({ ok: false, endpoint: "senders", error: { message: "POST_required_for_changes" } });
    }

    if (action === "toggle") {
      const current = await getPromoSender(req.body?.id);
      if (!current) return res.status(404).json({ ok: false, error: { message: "sender_not_found" } });
      const active = typeof req.body?.active === "boolean" ? req.body.active : !current.active;
      const sender = await setPromoSenderActive(current.id, active);
      return res.status(200).json({ ok: true, action, sender });
    }

    if (action === "rename") {
      const sender = await renamePromoSender(req.body?.id, req.body?.label);
      return res.status(200).json({ ok: true, action, sender });
    }

    if (action === "interval") {
      const raw = req.body?.interval ?? req.body?.interval_seconds ?? null;
      const trimmed = raw === null || raw === undefined ? "" : String(raw).trim().toLowerCase();
      let seconds = null;
      if (trimmed && !["global", "default", "reset", "null"].includes(trimmed)) {
        seconds = /^\d+$/.test(trimmed) && req.body?.interval_seconds !== undefined
          ? Number(trimmed)
          : parsePromoInterval(trimmed);
      }
      const sender = await setPromoSenderInterval(req.body?.id, seconds);
      return res.status(200).json({ ok: true, action, sender });
    }

    if (action === "mode") {
      const raw = req.body?.mode ?? req.body?.targets_per_run ?? null;
      const trimmed = raw === null || raw === undefined ? "" : String(raw).trim().toLowerCase();
      const count = (!trimmed || ["global", "default", "reset", "null"].includes(trimmed))
        ? null
        : parseTargetsPerRun(trimmed);
      const sender = await setPromoSenderTargetsPerRun(req.body?.id, count);
      return res.status(200).json({ ok: true, action, sender });
    }

    if (action === "delete") {
      const count = await deletePromoSender(req.body?.id);
      return res.status(count ? 200 : 404).json({ ok: Boolean(count), action, deleted: count });
    }

    if (action === "check") {
      const sender = await checkPromoSender(req.body?.id);
      return res.status(200).json({ ok: true, action, sender });
    }

    if (action === "import-legacy") {
      const sender = await importLegacyPromoSender(req.body?.label || "Akun lama");
      return res.status(200).json({ ok: true, action, sender });
    }

    return res.status(404).json({ ok: false, endpoint: "senders", error: { message: "unknown_action" } });
  } catch (error) {
    return res.status(400).json({ ok: false, endpoint: "senders", error: errorInfo(error) });
  }
}
