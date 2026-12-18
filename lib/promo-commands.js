import { sendPlainMessage } from "./telegram-bot.js";
import { openPromoActiveHours, openPromoAutoJoin, openPromoInterval, openPromoJitter, openPromoMenu, openPromoMessages, openPromoSenders, openPromoTargets, openPromoTargetUrls, verifyAndUpsertPromoTarget } from "./promo-menu.js";
import { senderDisplayName, setPromoSenderInterval, setPromoSenderTargetsPerRun } from "./senders.js";
import {
  addPromoMessage,
  deletePromoMessage,
  formatActiveHours,
  formatPromoInterval,
  getPromoStatus,
  normalizeAutoJoinDailyLimit,
  normalizeAutoJoinIntervalSeconds,
  normalizeJitterPercent,
  normalizePromoSendMode,
  normalizeTargetsPerRun,
  parseActiveHours,
  parseAutoJoinDailyLimit,
  parseAutoJoinInterval,
  parseJitterPercent,
  parsePromoInterval,
  parseTargetsPerRun,
  PROMO_SEND_MODES,
  setPromoActiveHours,
  setPromoAutoJoinDailyLimit,
  setPromoAutoJoinInterval,
  setPromoEnabled,
  setPromoInterval,
  setPromoJitterPercent,
  setPromoSendMode,
  setPromoTargetsPerRun
} from "./promo.js";

const PROMO_COMMANDS = new Set([
  "/promo",
  "/promohelp",
  "/promostatus",
  "/promostart",
  "/promostop",
  "/promointerval",
  "/promohours",
  "/promojam",
  "/promojitter",
  "/promoautojoin",
  "/promomode",
  "/promoadd",
  "/promolist",
  "/promodel",
  "/promotarget",
  "/promogroups",
  "/promourls",
  "/promolinks",
  "/promoaccounts",
  "/promoakun"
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
    "\u{1F4E3} PROMO MANAGER MULTI-AKUN",
    "",
    "Materi promo dan akun pengirim diputar bergantian sesuai mode rotasi.",
    "Satu interval global dipakai untuk seluruh target aktif.",
    "",
    "/promostatus - lihat status lengkap",
    "/promoaccounts - kelola akun pengirim",
    "/promointerval 15m - atur interval global (min. 60 detik)",
    "/promointerval <id_akun> 30m|global - atur interval khusus per akun",
    "/promohours 08:00-22:00|off - atur jam aktif bot (WIB)",
    "/promojitter 15|off - atur acak jeda & interval (0-50%)",
    "/promoautojoin 1h|2h|off - atur jadwal auto-join per akun",
    "/promomode 1..5|semua - atur kirim 1-5 grup per jeda atau semua grup",
    "/promomode <id_akun> 1..5|semua|global - atur mode kirim per akun",
    "/promoadd <teks> - tambah materi promosi",
    "/promolist - daftar materi",
    "/promodel <id> - hapus materi",
    "/promotarget @username - tambah grup/channel target",
    "/promogroups - daftar grup target",
    "/promourls - daftar URL grup target saja",
    "/promostart - aktifkan pengiriman",
    "/promostop - hentikan pengiriman",
    "",
    "Tambahkan akun dari Menu Akun Pengirim. Semua akun aktif harus sudah join dan memiliki izin promosi pada target yang akan dipakai.",
    "Pembatasan Telegram tetap dihormati; bot tidak berpindah akun untuk menerobos FLOOD_WAIT atau PEER_FLOOD."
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

  if (command === "/promoaccounts" || command === "/promoakun") {
    await openPromoSenders(chatId);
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
    const trimmedArgs = args.trim();
    if (!trimmedArgs) {
      await openPromoInterval(chatId);
      return true;
    }
    const parts = trimmedArgs.split(/\s+/);
    if (parts.length >= 2 && /^\d+$/.test(parts[0])) {
      const senderId = parts[0];
      const rawInterval = parts[1].toLowerCase();
      if (["global", "default", "reset"].includes(rawInterval)) {
        const sender = await setPromoSenderInterval(senderId, null);
        await sendPlainMessage(chatId, `✅ Interval akun ${senderDisplayName(sender)} (#${sender.id}) dikembalikan mengikuti interval global.`);
        return true;
      }
      const seconds = parsePromoInterval(rawInterval);
      const sender = await setPromoSenderInterval(senderId, seconds);
      await sendPlainMessage(chatId, `✅ Interval akun ${senderDisplayName(sender)} (#${sender.id}) diubah menjadi ${formatPromoInterval(seconds)}.`);
      return true;
    }
    const seconds = parsePromoInterval(trimmedArgs);
    await setPromoInterval(seconds);
    await sendPlainMessage(chatId, `✅ Interval promosi global diubah menjadi ${formatPromoInterval(seconds)}. Jadwal berikutnya di-reset dari sekarang.`);
    return true;
  }

  if (command === "/promostart") {
    await setPromoEnabled(true);
    await sendPlainMessage(chatId, "▶️ Promosi otomatis diaktifkan. Scheduler Supabase dipasang otomatis; tidak perlu cron-job.org.");
    return true;
  }

  if (command === "/promostop") {
    await setPromoEnabled(false);
    await sendPlainMessage(chatId, "⏹️ Promosi otomatis dihentikan.");
    return true;
  }

  if (command === "/promotarget") {
    if (!args.trim()) {
      await sendPlainMessage(chatId, "Format: /promotarget @username atau https://t.me/username");
      return true;
    }
    const target = await verifyAndUpsertPromoTarget(args.trim());
    await sendPlainMessage(chatId, `✅ Target ditambahkan:
${target.title}
${target.target_ref}`);
    return true;
  }

  if (command === "/promohours" || command === "/promojam") {
    if (!args.trim()) {
      await openPromoActiveHours(chatId);
      return true;
    }
    try {
      const { startMinute, endMinute } = parseActiveHours(args);
      await setPromoActiveHours(startMinute, endMinute);
      await sendPlainMessage(chatId, `✅ Jam aktif diatur ke: ${formatActiveHours(startMinute, endMinute)}.`);
    } catch (error) {
      await sendPlainMessage(chatId, `❌ ${error?.message || error}`);
    }
    return true;
  }

  if (command === "/promojitter") {
    if (!args.trim()) {
      await openPromoJitter(chatId);
      return true;
    }
    try {
      const percent = parseJitterPercent(args);
      await setPromoJitterPercent(percent);
      await sendPlainMessage(chatId, percent > 0 ? `✅ Random jitter diatur ke ±${percent}%.` : "✅ Random jitter dinonaktifkan (0%).");
    } catch (error) {
      await sendPlainMessage(chatId, `❌ ${error?.message || error}`);
    }
    return true;
  }

  if (command === "/promoautojoin") {
    if (!args.trim()) {
      await openPromoAutoJoin(chatId);
      return true;
    }
    try {
      const seconds = parseAutoJoinInterval(args);
      await setPromoAutoJoinInterval(seconds);
      await sendPlainMessage(
        chatId,
        seconds > 0
          ? `✅ Auto-join terjadwal diatur ke: 1 grup setiap ${formatPromoInterval(seconds)} per akun.`
          : "✅ Auto-join dinonaktifkan."
      );
    } catch (error) {
      await sendPlainMessage(chatId, `❌ ${error?.message || error}`);
    }
    return true;
  }

  if (command === "/promomode") {
    const raw = args.trim().toLowerCase();
    if (!raw) {
      await sendPlainMessage(chatId, "Gunakan: /promomode 1..5|semua atau /promomode <id_akun> 1..5|semua|global.");
      return true;
    }
    try {
      const parts = raw.split(/\s+/);
      if (parts.length >= 2 && /^\d+$/.test(parts[0])) {
        const senderId = parts[0];
        const arg = parts[1];
        if (["global", "default", "reset"].includes(arg)) {
          const sender = await setPromoSenderTargetsPerRun(senderId, null);
          await sendPlainMessage(chatId, `✅ Mode kirim akun ${senderDisplayName(sender)} (#${sender.id}) dikembalikan mengikuti mode global.`);
          return true;
        }
        const count = parseTargetsPerRun(arg);
        const sender = await setPromoSenderTargetsPerRun(senderId, count);
        await sendPlainMessage(
          chatId,
          count > 0
            ? `✅ Mode kirim akun ${senderDisplayName(sender)} (#${sender.id}) diatur ke: ${count} grup / jeda (jeda antar kirim min. 10 detik).`
            : `✅ Mode kirim akun ${senderDisplayName(sender)} (#${sender.id}) diatur ke: Semua Grup.`
        );
        return true;
      }

      const count = parseTargetsPerRun(raw);
      await setPromoTargetsPerRun(count);
      await sendPlainMessage(
        chatId,
        count > 0
          ? `✅ Mode kirim global diatur ke: ${count} grup per jeda interval (jeda antar kirim min. 10 detik).`
          : "✅ Mode kirim global diatur ke: Semua Grup (Batch)."
      );
    } catch (error) {
      await sendPlainMessage(chatId, `❌ ${error?.message || error}`);
    }
    return true;
  }

  if (command === "/promogroups") {
    await openPromoTargets(chatId);
    return true;
  }

  if (command === "/promourls" || command === "/promolinks") {
    await openPromoTargetUrls(chatId);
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
      `Jam aktif: ${formatActiveHours(s.active_start_minute, s.active_end_minute)}`,
      `Jitter: ${normalizeJitterPercent(s.jitter_percent) > 0 ? `±${normalizeJitterPercent(s.jitter_percent)}%` : "nonaktif (0%)"}`,
      `Auto-join: ${normalizeAutoJoinIntervalSeconds(s.auto_join_interval_seconds) > 0 ? `1 grup / ${formatPromoInterval(s.auto_join_interval_seconds)}` : normalizeAutoJoinDailyLimit(s.auto_join_daily_limit) > 0 ? `${normalizeAutoJoinDailyLimit(s.auto_join_daily_limit)} grup/hari/akun` : "nonaktif"}`,
      `Materi aktif: ${status.messageCount}`,
      `Grup/Channel aktif: ${status.targetCount}`,
      `Akun pengirim: ${Number(status.senderSummary?.readyCount || 0)}/${Number(status.senderSummary?.activeCount || 0)} siap (${Number(status.senderSummary?.totalCount || 0)} total)`,
      `Rotasi akun: ${String(s.sender_rotation_mode || "per_target") === "per_run" ? "per putaran" : "per target"}`,
      `Mode kirim: ${normalizeTargetsPerRun(s.targets_per_run, s.send_mode) > 0 ? `${normalizeTargetsPerRun(s.targets_per_run, s.send_mode)} grup / jeda` : "semua grup (batch)"}`,
      `Worker: ${status.workerRunning ? "SEDANG MENGIRIM 🟡" : "IDLE ⚪"}`,
      `Cursor materi: ${s.cursor}`,
      `Cursor akun: ${s.sender_cursor ?? 0}`,
      `Jadwal berikut: ${formatJakartaTime(s.next_run_at)}`,
      `Terakhir jalan: ${formatJakartaTime(s.last_run_at)}`
    ];
    if (status.senderSummary?.legacyFallback) {
      lines.push("Penyimpanan akun: fallback TELEGRAM_USER_SESSION (impor ke database disarankan)");
    }
    if (log) {
      lines.push("", `Run terakhir: ${log.sent_count}/${log.target_count} terkirim, ${log.failed_count} gagal.`);
    }
    await sendPlainMessage(chatId, lines.join("\n"));
    return true;
  }

  return true;
}
