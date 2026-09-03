import { errorInfo } from "../lib/errors.js";
import { secureEqual } from "../lib/session-crypto.js";
import { checkPromoSender, listPromoSenders, senderIsReady } from "../lib/senders.js";

function authorized(req) {
  const expected = String(process.env.WEBHOOK_SETUP_KEY || "").trim();
  const actual = String(req.query?.key || req.headers?.["x-setup-key"] || req.body?.setupKey || "").trim();
  return secureEqual(expected, actual);
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("X-Promo-Endpoint", "sender-check");
  if (!["GET", "POST"].includes(req.method)) {
    return res.status(405).json({ ok: false, endpoint: "sender-check", error: { message: "method_not_allowed" } });
  }
  if (!authorized(req)) {
    return res.status(401).json({ ok: false, endpoint: "sender-check", error: { message: "invalid_setup_key" } });
  }

  try {
    let senderId = String(req.query?.id || req.body?.id || "").trim();
    if (!senderId) {
      const senders = await listPromoSenders({ includeLegacyFallback: true });
      const selected = senders.find(sender => senderIsReady(sender)) || senders[0];
      if (!selected) return res.status(404).json({ ok: false, endpoint: "sender-check", error: { message: "no_sender" } });
      senderId = String(selected.id);
    }

    const sender = await checkPromoSender(senderId);
    return res.status(200).json({
      ok: true,
      endpoint: "sender-check",
      sender,
      note: "Endpoint ini hanya memeriksa session dan tidak mengirim promosi."
    });
  } catch (error) {
    return res.status(500).json({ ok: false, endpoint: "sender-check", error: errorInfo(error) });
  }
}
