import { sendPlainMessage } from "./telegram-bot.js";
import { openPromoInterval, openPromoMenu, openPromoMessages, openPromoTargets, verifyAndUpsertPromoTarget } from "./promo-menu.js";
import {
  addPromoMessage,
  deletePromoMessage,
  formatPromoInterval,
  getPromoStatus,
  parsePromoInterval,
  removePromoTarget,
  setPromoEnabled,
  setPromoInterval
} from "./promo.js";

const PROMO_COMMANDS = new Set([
  "/promo",
  "/promohelp",
  "/promostatus",
  "/promostart",
  "/promostop",
  "/promointerval",
  "/promoadd",
  "/promolist",
  "/promodel",
  "/promohere",
  "/promoremovehere",
  "/promogroups"
]);

function splitCommand(rawText) {
  const trimmed = String(rawText || "").trim();
  const match = trimmed.match(/^(\S+)(?:\s+([\s\S]*))?$/);
  if (!match) return { command: "", args: "" };
  const command = match[1].replace(/@\w+$/i, "").toLowerCase();
  return { command, args: match[2] || "" };
}

function preview(text, max = 96) {
  const oneLine = String(text || "").replace(/\s+/g, " ").trim();
  return oneLine.length > max ? `${oneLine.slice(0, max - 1)}…` : oneLine;
}

function formatJakartaTime(value) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    dateStyle: "medium",
    timeStyle: "medium"
  }).format(date) + " WIB";
}

function promoHelpText() {
  return [
    "📣 PROMO MANAGER",
    "",
    "Rotasi contoh: Promo A → Promo B → Promo C → Promo A.",
    "Satu interval global dipakai untuk seluruh target aktif.",
    "",
    "/promostatus — lihat status",
    "/promointerval 15m — atur interval (min. 60 detik)",
    "/promoadd <teks> — tambah materi promosi",
    "/promolist — daftar materi",
    "/promodel <id> — hapus materi",
    "/promohere — daftarkan grup saat ini",
    "/promoremovehere — hapus grup saat ini",
    "/promogroups — daftar grup target",
    "/promostart — aktifkan pengiriman",
    "/promostop — hentikan pengiriman",
    "",
    "Catatan: gunakan hanya di grup yang mengizinkan promosi/bot dan tempat bot memiliki izin kirim."
  ].join("\n");
}

export async function handlePromoCommand(message, rawText, isOwner) {
  const { command, args } = splitCommand(rawText);
  if (!PROMO_COMMANDS.has(command)) return false;

  const chatId = message.chat?.id;
  if (!chatId) return true;

  if (!isOwner) {
    await sendPlainMessage(chatId, "🔒 Promo Manager hanya dapat diatur oleh OWNER_TELEGRAM_ID.");
    return true;
  }

  if (command === "/promo" || command === "/promohelp") {
    await openPromoMenu(chatId);
    return true;
  }

  if (command === "/promoadd") {
    if (!args.trim()) {
      await sendPlainMessage(chatId, "Format: /promoadd <teks promosi>");
      return true;
    }
    const promo = await addPromoMessage(args);
    await sendPlainMessage(chatId, `✅ Promo #${promo.id} ditambahkan.\n\n${preview(promo.text, 240)}`);
    return true;
  }

  if (command === "/promolist") {
    await openPromoMessages(chatId);
    return true;
  }

  if (command === "/promodel") {
    if (!args.trim()) {
      await sendPlainMessage(chatId, "Format: /promodel <id>. Lihat ID dengan /promolist.");
      return true;
    }
    const count = await deletePromoMessage(args.trim());
    await sendPlainMessage(chatId, count ? `✅ Promo #${args.trim()} dihapus.` : "Promo dengan ID tersebut tidak ditemukan.");
    return true;
  }

  if (command === "/promointerval") {
    if (!args.trim()) {
      await openPromoInterval(chatId);
      return true;
    }
    const seconds = parsePromoInterval(args.trim());
    await setPromoInterval(seconds);
    await sendPlainMessage(chatId, `✅ Interval promosi diubah menjadi ${formatPromoInterval(seconds)}. Jadwal berikutnya di-reset dari sekarang.`);
    return true;
  }

  if (command === "/promostart") {
    await setPromoEnabled(true);
    await sendPlainMessage(chatId, "▶️ Promosi otomatis diaktifkan. Worker akan mengirim promo berikutnya saat scheduler memanggil endpoint.");
    return true;
  }

  if (command === "/promostop") {
    await setPromoEnabled(false);
    await sendPlainMessage(chatId, "⏹️ Promosi otomatis dihentikan.");
    return true;
  }

  if (command === "/promohere") {
    if (!["group", "supergroup"].includes(String(message.chat?.type || ""))) {
      await sendPlainMessage(chatId, "/promohere harus dijalankan dari grup target.");
      return true;
    }
    const target = await verifyAndUpsertPromoTarget(message.chat.id, message.from?.id);
    await sendPlainMessage(chatId, `✅ Grup ini masuk target promosi:\n${target.title}\n${target.chat_id}`);
    return true;
  }

  if (command === "/promoremovehere") {
    if (!['group', 'supergroup'].includes(String(message.chat?.type || ""))) {
      await sendPlainMessage(chatId, "/promoremovehere harus dijalankan dari grup target.");
      return true;
    }
    const count = await removePromoTarget(message.chat.id);
    await sendPlainMessage(chatId, count ? "✅ Grup ini dihapus dari target promosi." : "Grup ini belum terdaftar sebagai target.");
    return true;
  }

  if (command === "/promogroups") {
    await openPromoTargets(chatId);
    return true;
  }

  if (command === "/promostatus") {
    const status = await getPromoStatus();
    const s = status.settings;
    const log = status.lastLog;
    const lines = [
      "📊 STATUS PROMO",
      "",
      `Status: ${s.enabled ? "AKTIF ▶️" : "STOP ⏹️"}`,
      `Interval: ${formatPromoInterval(s.interval_seconds)}`,
      `Materi aktif: ${status.messageCount}`,
      `Grup aktif: ${status.targetCount}`,
      `Cursor rotasi: ${s.cursor}`,
      `Jadwal berikut: ${formatJakartaTime(s.next_run_at)}`,
      `Terakhir jalan: ${formatJakartaTime(s.last_run_at)}`
    ];
    if (log) {
      lines.push("", `Run terakhir: ${log.sent_count}/${log.target_count} terkirim, ${log.failed_count} gagal.`);
    }
    await sendPlainMessage(chatId, lines.join("\n"));
    return true;
  }

  return true;
}
