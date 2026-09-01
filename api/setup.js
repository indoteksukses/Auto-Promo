import { botApi } from "../lib/telegram-bot.js";
import { getSupabase } from "../lib/supabase.js";
import { connectAuthorizedUser } from "../lib/userbot.js";

function authorized(req) {
  const expected = String(process.env.WEBHOOK_SETUP_KEY || "").trim();
  const actual = String(req.query?.key || req.headers?.["x-setup-key"] || "");
  return Boolean(expected) && actual === expected;
}

function baseUrl() {
  const explicit = String(process.env.BASE_URL || "").trim();
  if (explicit) return explicit.replace(/\/+$/, "");
  const vercelProduction = String(process.env.VERCEL_PROJECT_PRODUCTION_URL || "").trim();
  if (vercelProduction) return `https://${vercelProduction.replace(/^https?:\/\//, "").replace(/\/+$/, "")}`;
  return "";
}

export default async function handler(req, res) {
  if (req.method !== "GET" && req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "method_not_allowed" });
  }
  if (!authorized(req)) {
    return res.status(401).json({ ok: false, error: "invalid_setup_key" });
  }

  try {
    const action = String(req.query?.action || "info").toLowerCase();

    if (action === "db") {
      const supabase = getSupabase();
      const [settingsResult, messagesResult, targetsResult, logsResult] = await Promise.all([
        supabase.from("promo_settings").select("id, schema_version, enabled, interval_seconds, next_run_at, run_lock_until").eq("id", 1).single(),
        supabase.from("promo_messages").select("id", { count: "exact", head: true }),
        supabase.from("promo_targets").select("id", { count: "exact", head: true }),
        supabase.from("promo_run_logs").select("id", { count: "exact", head: true })
      ]);
      for (const result of [settingsResult, messagesResult, targetsResult, logsResult]) {
        if (result.error) throw result.error;
      }
      return res.status(200).json({
        ok: true,
        action,
        schemaVersion: settingsResult.data?.schema_version || null,
        settings: settingsResult.data,
        counts: {
          messages: messagesResult.count || 0,
          targets: targetsResult.count || 0,
          runLogs: logsResult.count || 0
        }
      });
    }

    const me = await botApi("getMe");

    if (action === "webhook") {
      const url = baseUrl();
      const secret = String(process.env.TELEGRAM_WEBHOOK_SECRET || "").trim();
      if (!url) throw new Error("BASE_URL belum diisi.");
      if (!secret) throw new Error("TELEGRAM_WEBHOOK_SECRET belum diisi.");
      if (!/^[A-Za-z0-9_-]{1,256}$/.test(secret)) {
        throw new Error("TELEGRAM_WEBHOOK_SECRET hanya boleh berisi huruf, angka, _ dan -.");
      }

      await botApi("setWebhook", {
        url: `${url}/api/telegram`,
        secret_token: secret,
        allowed_updates: ["message", "callback_query"]
      });

      await botApi("setMyCommands", {
        commands: [
          { command: "start", description: "Buka Promo Manager" },
          { command: "promo", description: "Buka menu promosi" },
          { command: "promostatus", description: "Lihat status promosi" },
          { command: "promotarget", description: "Tambah grup/channel target" },
          { command: "myid", description: "Lihat Telegram User ID" },
          { command: "help", description: "Bantuan" }
        ]
      });

      const webhook = await botApi("getWebhookInfo");
      return res.status(200).json({
        ok: true,
        action,
        bot: { id: me.id, username: me.username },
        webhook
      });
    }

    if (action === "delete-webhook") {
      await botApi("deleteWebhook", {});
      return res.status(200).json({ ok: true, action, bot: { id: me.id, username: me.username } });
    }

    if (action === "sender") {
      let client;
      try {
        const connected = await connectAuthorizedUser();
        client = connected.client;
        const sender = connected.me;
        return res.status(200).json({
          ok: true,
          action,
          sender: {
            id: String(sender?.id || ""),
            username: sender?.username || null,
            firstName: sender?.firstName || null
          }
        });
      } finally {
        try { if (client) await client.disconnect(); } catch {}
      }
    }

    const webhook = await botApi("getWebhookInfo");
    return res.status(200).json({
      ok: true,
      service: "telegram-promo-userapi",
      bot: { id: me.id, username: me.username },
      ownerConfigured: Boolean(String(process.env.OWNER_TELEGRAM_ID || "").trim()),
      baseUrl: baseUrl() || null,
      webhook
    });
  } catch (error) {
    console.error("setup failed:", error);
    return res.status(500).json({ ok: false, error: error?.message || String(error) });
  }
}
