import { ensurePromoScheduler, triggerPromoWorkerNow } from "../lib/promo.js";
import { botApi } from "../lib/telegram-bot.js";
import { getSupabase, getSupabaseConfigStatus } from "../lib/supabase.js";
import { connectAuthorizedUser, getTeleprotoRuntime } from "../lib/userbot.js";
import { errorInfo } from "../lib/errors.js";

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

function configurationStatus() {
  const apiIdRaw = String(process.env.TELEGRAM_API_ID || "").trim();
  const apiId = Number.parseInt(apiIdRaw, 10);
  const webhookSecret = String(process.env.TELEGRAM_WEBHOOK_SECRET || "").trim();
  const owner = String(process.env.OWNER_TELEGRAM_ID || "").trim();
  return {
    TELEGRAM_BOT_TOKEN: Boolean(String(process.env.TELEGRAM_BOT_TOKEN || "").trim()),
    TELEGRAM_WEBHOOK_SECRET: Boolean(webhookSecret) && /^[A-Za-z0-9_-]{1,256}$/.test(webhookSecret),
    WEBHOOK_SETUP_KEY: Boolean(String(process.env.WEBHOOK_SETUP_KEY || "").trim()),
    BASE_URL: Boolean(baseUrl()),
    OWNER_TELEGRAM_ID: /^\d+$/.test(owner),
    TELEGRAM_API_ID: Boolean(apiIdRaw) && Number.isFinite(apiId) && apiId > 0,
    TELEGRAM_API_HASH: Boolean(String(process.env.TELEGRAM_API_HASH || "").trim()),
    TELEGRAM_USER_SESSION: Boolean(String(process.env.TELEGRAM_USER_SESSION || "").trim()),
    PROMO_CRON_SECRET_OPTIONAL: Boolean(String(process.env.PROMO_CRON_SECRET || "").trim()),
    SCHEDULER_AUTH_READY: Boolean(String(process.env.WEBHOOK_SETUP_KEY || process.env.PROMO_CRON_SECRET || "").trim()),
    supabase: getSupabaseConfigStatus()
  };
}

async function dbCheck(name, queryFactory) {
  try {
    const result = await queryFactory();
    if (result?.error) {
      return { name, ok: false, error: errorInfo(result.error) };
    }
    return {
      name,
      ok: true,
      count: typeof result?.count === "number" ? result.count : undefined,
      data: result?.data ?? undefined
    };
  } catch (error) {
    return { name, ok: false, error: errorInfo(error) };
  }
}

async function handleDb(res) {
  let supabase;
  try {
    supabase = getSupabase();
  } catch (error) {
    return res.status(500).json({
      ok: false,
      action: "db",
      stage: "supabase_config",
      error: errorInfo(error),
      supabase: getSupabaseConfigStatus()
    });
  }

  const checks = [];
  checks.push(await dbCheck("promo_settings", () =>
    supabase.from("promo_settings")
      .select("id, schema_version, enabled, interval_seconds, cursor, next_run_at, last_run_at, run_token, run_lock_until, worker_last_seen_at, worker_last_result, worker_last_detail, created_at, updated_at")
      .eq("id", 1)
      .maybeSingle()
  ));
  checks.push(await dbCheck("promo_messages", () =>
    supabase.from("promo_messages").select("id", { count: "exact", head: true })
  ));
  checks.push(await dbCheck("promo_targets", () =>
    supabase.from("promo_targets").select("id", { count: "exact", head: true })
  ));
  checks.push(await dbCheck("promo_ui_states", () =>
    supabase.from("promo_ui_states").select("telegram_user_id", { count: "exact", head: true })
  ));
  checks.push(await dbCheck("promo_run_logs", () =>
    supabase.from("promo_run_logs").select("id", { count: "exact", head: true })
  ));
  checks.push(await dbCheck("promo_login_sessions", () =>
    supabase.from("promo_login_sessions").select("id", { count: "exact", head: true })
  ));

  const failed = checks.filter(item => !item.ok);
  const settingsCheck = checks.find(item => item.name === "promo_settings");
  const settings = settingsCheck?.ok ? settingsCheck.data : null;

  if (failed.length) {
    return res.status(500).json({
      ok: false,
      action: "db",
      stage: "schema_check",
      error: {
        message: "Koneksi Supabase terbaca, tetapi satu atau lebih query database gagal. Lihat checks untuk error asli."
      },
      supabase: getSupabaseConfigStatus(),
      checks,
      repair: "Jalankan SUPABASE_REPAIR_v2.3.sql atau supabase.sql v2.3 di SQL Editor, lalu test lagi."
    });
  }

  if (!settings) {
    return res.status(500).json({
      ok: false,
      action: "db",
      stage: "settings_row_missing",
      error: { message: "Tabel tersedia, tetapi row promo_settings id=1 belum ada." },
      checks,
      repair: "Jalankan supabase.sql v2.3 untuk membuat row settings default."
    });
  }

  return res.status(200).json({
    ok: true,
    endpoint: "setup",
    action: "db",
    schemaVersion: settings.schema_version || null,
    settings,
    counts: Object.fromEntries(
      checks
        .filter(item => typeof item.count === "number")
        .map(item => [item.name.replace(/^promo_/, ""), item.count])
    )
  });
}

async function handleRuntime(res) {
  try {
    const runtime = await getTeleprotoRuntime();
    return res.status(200).json({
      ok: true,
      endpoint: "setup",
      action: "runtime",
      teleproto: {
        TelegramClient: Boolean(runtime.TelegramClient),
        Api: Boolean(runtime.Api),
        StringSession: Boolean(runtime.StringSession)
      }
    });
  } catch (error) {
    return res.status(500).json({ ok: false, action: "runtime", stage: "teleproto_import", error: errorInfo(error) });
  }
}

async function handleSender(res) {
  let client;
  try {
    const connected = await connectAuthorizedUser();
    client = connected.client;
    const sender = connected.me;
    return res.status(200).json({
      ok: true,
      endpoint: "setup",
      action: "sender",
      sender: {
        id: String(sender?.id || ""),
        username: sender?.username || null,
        firstName: sender?.firstName || null
      }
    });
  } catch (error) {
    return res.status(500).json({
      ok: false,
      action: "sender",
      stage: "user_session",
      error: errorInfo(error),
      config: {
        TELEGRAM_API_ID: configurationStatus().TELEGRAM_API_ID,
        TELEGRAM_API_HASH: configurationStatus().TELEGRAM_API_HASH,
        TELEGRAM_USER_SESSION: configurationStatus().TELEGRAM_USER_SESSION
      },
      note: "Nilai API hash/session tidak pernah ditampilkan oleh endpoint ini."
    });
  } finally {
    try { if (client) await client.disconnect(); } catch {}
  }
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("X-Promo-Endpoint", "setup");
  if (req.method !== "GET" && req.method !== "POST") {
    return res.status(405).json({ ok: false, endpoint: "setup", error: { message: "method_not_allowed" } });
  }
  if (!authorized(req)) {
    return res.status(401).json({ ok: false, endpoint: "setup", error: { message: "invalid_setup_key" } });
  }

  const action = String(req.query?.action || "info").toLowerCase();

  if (action === "config") {
    const config = configurationStatus();
    const optionalBooleanKeys = new Set(["PROMO_CRON_SECRET_OPTIONAL"]);
    const flatChecks = Object.entries(config).filter(([key, value]) => typeof value === "boolean" && !optionalBooleanKeys.has(key));
    const missingOrInvalid = flatChecks.filter(([, value]) => !value).map(([key]) => key);
    const supabaseOk = config.supabase.urlConfigured && config.supabase.urlValid && config.supabase.keyConfigured && config.supabase.elevatedKey;
    if (!supabaseOk) missingOrInvalid.push("SUPABASE");
    return res.status(missingOrInvalid.length ? 500 : 200).json({
      ok: missingOrInvalid.length === 0,
      action,
      config,
      missingOrInvalid,
      note: "Hanya status konfigurasi yang ditampilkan; nilai secret tidak ditampilkan."
    });
  }

  if (action === "db") return handleDb(res);
  if (action === "runtime") return handleRuntime(res);
  if (action === "sender") return handleSender(res);
  if (action === "scheduler") {
    try {
      const scheduler = await ensurePromoScheduler();
      return res.status(200).json({ ok: true, action: "scheduler", scheduler, note: "Scheduler Supabase otomatis sudah terpasang." });
    } catch (error) {
      return res.status(500).json({ ok: false, action: "scheduler", error: errorInfo(error) });
    }
  }
  if (action === "send-now") {
    try {
      const result = await triggerPromoWorkerNow();
      return res.status(200).json({ ok: true, action: "send-now", result, note: "Worker dipicu secara asynchronous oleh Supabase." });
    } catch (error) {
      return res.status(500).json({ ok: false, action: "send-now", error: errorInfo(error) });
    }
  }

  try {
    if (action === "webhook") {
      const me = await botApi("getMe");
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
      return res.status(200).json({ ok: true, action, bot: { id: me.id, username: me.username }, webhook });
    }

    if (action === "delete-webhook") {
      const me = await botApi("getMe");
      await botApi("deleteWebhook", {});
      return res.status(200).json({ ok: true, action, bot: { id: me.id, username: me.username } });
    }

    const me = await botApi("getMe");
    const webhook = await botApi("getWebhookInfo");
    return res.status(200).json({
      ok: true,
      service: "telegram-promo-userapi",
      endpoint: "setup",
      version: "2.5.0",
      bot: { id: me.id, username: me.username },
      config: configurationStatus(),
      baseUrl: baseUrl() || null,
      webhook
    });
  } catch (error) {
    console.error("setup failed:", error);
    return res.status(500).json({ ok: false, action, error: errorInfo(error) });
  }
}
