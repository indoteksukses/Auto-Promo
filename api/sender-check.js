import { connectAuthorizedUser } from "../lib/userbot.js";
import { errorInfo } from "../lib/errors.js";

function authorized(req) {
  const expected = String(process.env.WEBHOOK_SETUP_KEY || "").trim();
  const actual = String(req.query?.key || req.headers?.["x-setup-key"] || "");
  return Boolean(expected) && actual === expected;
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

  let client;
  try {
    const connected = await connectAuthorizedUser();
    client = connected.client;
    const sender = connected.me;
    return res.status(200).json({
      ok: true,
      endpoint: "sender-check",
      sender: {
        id: String(sender?.id || ""),
        username: sender?.username || null,
        firstName: sender?.firstName || null
      },
      note: "Endpoint ini hanya memeriksa session. Endpoint ini tidak dapat mengirim promo."
    });
  } catch (error) {
    return res.status(500).json({ ok: false, endpoint: "sender-check", error: errorInfo(error) });
  } finally {
    try { if (client) await client.disconnect(); } catch {}
  }
}
