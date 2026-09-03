import { botApi, sendMessage } from "../lib/telegram-bot.js";
import { errorMessage } from "../lib/errors.js";
import { secureEqual } from "../lib/session-crypto.js";
import { handlePromoCommand } from "../lib/promo-commands.js";
import {
  handlePromoCallback,
  handlePromoPendingInput,
  openPromoMenu
} from "../lib/promo-menu.js";

function esc(value = "") {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function configuredOwnerId() {
  return String(process.env.OWNER_TELEGRAM_ID || "").trim();
}

function ownerAllowed(from) {
  const ownerId = configuredOwnerId();
  return Boolean(ownerId) && String(from?.id || "") === ownerId;
}

async function showOwnerNotConfigured(chatId, from) {
  await sendMessage(chatId, [
    "⚙️ <b>Promo Bot belum selesai disetup.</b>",
    "",
    `Telegram User ID Anda: <code>${esc(from?.id || "-")}</code>`,
    "",
    "Masukkan ID tersebut ke environment variable <code>OWNER_TELEGRAM_ID</code> di Vercel, lalu Redeploy."
  ].join("\n"));
}

async function handleMessage(message) {
  const chatId = message?.chat?.id;
  const from = message?.from;
  if (!chatId || !from?.id) return;

  const rawText = typeof message.text === "string" ? message.text.trim() : "";

  if (/^\/myid(?:@\w+)?$/i.test(rawText)) {
    await sendMessage(chatId, `🆔 Telegram User ID Anda: <code>${esc(from.id)}</code>`);
    return;
  }

  if (!configuredOwnerId()) {
    await showOwnerNotConfigured(chatId, from);
    return;
  }

  const isOwner = ownerAllowed(from);
  if (!isOwner) {
    if (rawText) {
      await sendMessage(chatId, "🔒 Bot ini bersifat private dan hanya dapat dikelola oleh owner.");
    }
    return;
  }

  if (await handlePromoPendingInput(message, true)) return;

  if (/^\/start(?:@\w+)?$/i.test(rawText)) {
    await openPromoMenu(chatId);
    return;
  }

  if (/^\/help(?:@\w+)?$/i.test(rawText)) {
    await sendMessage(chatId, [
      "📣 <b>TELEGRAM PROMO BOT</b>",
      "",
      "Gunakan tombol pada Promo Manager untuk mengelola materi promo, akun pengirim, rotasi akun, grup/channel, interval, dan Start/Stop.",
      "",
      "Perintah utama:",
      "• /start — buka menu",
      "• /promo — buka menu",
      "• /promoaccounts — kelola akun pengirim",
      "• /promotarget @username — tambah target lewat User API",
      "• /promostatus — lihat status",
      "• /myid — lihat Telegram User ID"
    ].join("\n"));
    return;
  }

  if (await handlePromoCommand(message, rawText, true)) return;

  if (rawText) {
    await sendMessage(chatId, "Gunakan /start atau /promo untuk membuka Promo Manager.", {
      reply_markup: {
        inline_keyboard: [[{ text: "📣 Buka Promo Manager", callback_data: "pm:home" }]]
      }
    });
  }
}

async function handleCallbackQuery(callbackQuery) {
  const chatId = callbackQuery?.message?.chat?.id;
  if (!chatId) return;

  try {
    await botApi("answerCallbackQuery", {
      callback_query_id: callbackQuery.id
    });
  } catch {}

  if (!configuredOwnerId()) {
    await showOwnerNotConfigured(chatId, callbackQuery.from);
    return;
  }

  await handlePromoCallback(callbackQuery, ownerAllowed(callbackQuery.from));
}

async function processUpdate(update) {
  if (update?.message) await handleMessage(update.message);
  if (update?.callback_query) await handleCallbackQuery(update.callback_query);
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(200).json({
      ok: true,
      service: "telegram-promo-userapi",
      ownerConfigured: Boolean(configuredOwnerId())
    });
  }

  const expectedSecret = String(process.env.TELEGRAM_WEBHOOK_SECRET || "").trim();
  if (!expectedSecret) {
    return res.status(500).json({ ok: false, error: "TELEGRAM_WEBHOOK_SECRET_not_configured" });
  }

  const actualSecret = String(req.headers["x-telegram-bot-api-secret-token"] || "");
  if (!secureEqual(expectedSecret, actualSecret)) {
    return res.status(401).json({ ok: false, error: "invalid_webhook_secret" });
  }

  try {
    await processUpdate(req.body || {});
    return res.status(200).json({ ok: true });
  } catch (error) {
    console.error("telegram webhook failed:", error);
    try {
      const chatId = req.body?.message?.chat?.id || req.body?.callback_query?.message?.chat?.id;
      if (chatId) {
        await sendMessage(chatId, `💔 Terjadi error: <code>${esc(errorMessage(error))}</code>`);
      }
    } catch {}
    return res.status(200).json({ ok: true, handledWithError: true });
  }
}
