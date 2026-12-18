import {
  addPromoMessage,
  addOrUpdatePromoTarget,
  clearPromoUiState,
  deletePromoMessage,
  deletePromoTarget,
  formatActiveHours,
  formatPromoInterval,
  getPromoMessage,
  getPromoStatus,
  getPromoTarget,
  getPromoUiState,
  getPublicBaseUrl,
  listPromoMessages,
  listPromoTargets,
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
  PROMO_SEND_MODES,
  setPromoActiveHours,
  setPromoAutoJoinDailyLimit,
  setPromoAutoJoinInterval,
  setPromoEnabled,
  setPromoInterval,
  setPromoJitterPercent,
  setPromoMessageEnabled,
  setPromoSendMode,
  setPromoTargetsPerRun,
  setPromoTargetActive,
  setPromoUiState,
  setSenderRotationMode,
  triggerPromoWorkerNow,
  updatePromoMessage,
  updatePromoTargetReference,
  updatePromoTargetTitle
} from "./promo.js";
import {
  checkPromoSender,
  deletePromoSender,
  getPromoSender,
  getPromoSenderStats,
  importLegacyPromoSender,
  listPromoSenders,
  renamePromoSender,
  senderCooldownSeconds,
  senderDisplayName,
  senderIntervalSeconds,
  senderIsReady,
  setPromoSenderActive,
  setPromoSenderInterval,
  setPromoSenderTargetsPerRun,
  syncPromoSenderJoinedTargets
} from "./senders.js";
import { botApi, editMessage, sendMessage } from "./telegram-bot.js";

const PAGE_SIZE = 8;
const GROUP_PAGE_SIZE = 12;

function esc(value = "") {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function preview(value, max = 30) {
  const oneLine = String(value || "").replace(/\s+/g, " ").trim();
  return oneLine.length > max ? `${oneLine.slice(0, max - 1)}…` : oneLine;
}

function clampPage(page, itemCount, pageSize = PAGE_SIZE) {
  const pages = Math.max(1, Math.ceil(itemCount / pageSize));
  const current = Math.max(0, Math.min(Number(page) || 0, pages - 1));
  return { current, pages };
}

function formatJakartaTime(value) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    dateStyle: "medium",
    timeStyle: "short"
  }).format(date) + " WIB";
}

function formatRotationMode(value) {
  return String(value || "") === "per_run" ? "per putaran" : "per target";
}

function setupPageUrl() {
  const base = getPublicBaseUrl();
  return base ? `${base}/setup-userbot.html` : null;
}

function senderStatusIcon(sender) {
  if (sender?.legacy) return "\u{1F9E9}";
  if (!sender?.active) return "\u23F8";
  if (senderCooldownSeconds(sender) > 0) return "\u23F3";
  if (["invalid", "blocked"].includes(String(sender?.status || "").toLowerCase())) return "\u274C";
  return senderIsReady(sender) ? "\u2705" : "\u26A0\uFE0F";
}

async function render(chatId, messageId, html, inlineKeyboard) {
  const extra = { reply_markup: { inline_keyboard: inlineKeyboard } };
  if (messageId) {
    try {
      return await editMessage(chatId, messageId, html, extra);
    } catch (error) {
      if (String(error?.message || "").toLowerCase().includes("message is not modified")) {
        return null;
      }
    }
  }
  return sendMessage(chatId, html, extra);
}

function pageButtons(prefix, page, pages) {
  if (pages <= 1) return [];
  return [{
    text: page > 0 ? "⬅️" : "·",
    callback_data: page > 0 ? `${prefix}:${page - 1}` : `${prefix}:${page}`
  }, {
    text: `${page + 1}/${pages}`,
    callback_data: `${prefix}:${page}`
  }, {
    text: page + 1 < pages ? "➡️" : "·",
    callback_data: page + 1 < pages ? `${prefix}:${page + 1}` : `${prefix}:${page}`
  }];
}

export async function openPromoMenu(chatId, messageId = null) {
  const [status, promos, targets] = await Promise.all([
    getPromoStatus(),
    listPromoMessages(),
    listPromoTargets()
  ]);
  const s = status.settings;
  const senderSummary = status.senderSummary || {};
  const enabledPromos = promos.filter(item => item.enabled).length;
  const enabledTargets = targets.filter(item => item.active).length;

  const jitterPct = normalizeJitterPercent(s.jitter_percent);
  const autoJoinInterval = normalizeAutoJoinIntervalSeconds(s.auto_join_interval_seconds);
  const autoJoinLimit = normalizeAutoJoinDailyLimit(s.auto_join_daily_limit);
  const autoJoinLabel = autoJoinInterval > 0
    ? `1 grup / ${formatPromoInterval(autoJoinInterval)}`
    : autoJoinLimit > 0
      ? `${autoJoinLimit} grup/hari/akun`
      : "Off";
  const schedulerBadge = status.schedulerHealthy
    ? "\u{1F7E2} Aktif"
    : status.schedulerInstalled
      ? "\u{1F7E1} Menunggu"
      : "\u{1F534} Belum terpasang";
  const lastLogText = status.lastLog
    ? `<b>${Number(status.lastLog.sent_count || 0)}</b> berhasil • <b>${Number(status.lastLog.failed_count || 0)}</b> gagal`
    : "<b>-</b>";

  const html = [
    "\u{1F4E3} <b>PROMO MANAGER</b>",
    `Status: ${s.enabled ? "\u{1F7E2} <b>BERJALAN</b>" : "\u{1F534} <b>STOP</b>"}`,
    "────────────────────",
    "<b>\u2699\uFE0F Pengaturan Jadwal</b>",
    `• Interval: <b>${esc(formatPromoInterval(s.interval_seconds))}</b>`,
    `• Jam Aktif: <b>${esc(formatActiveHours(s.active_start_minute, s.active_end_minute))}</b>`,
    `• Jitter: <b>${jitterPct > 0 ? `±${jitterPct}%` : "Off (0%)"}</b>`,
    `• Auto-Join: <b>${esc(autoJoinLabel)}</b>`,
    "",
    "<b>\u{1F4E6} Aset &amp; Akun</b>",
    `• Promo: <b>${enabledPromos}/${promos.length}</b> aktif`,
    `• Grup/Channel: <b>${enabledTargets}/${targets.length}</b> aktif`,
    `• Akun Pengirim: <b>${Number(senderSummary.readyCount || 0)}/${Number(senderSummary.activeCount || 0)}</b> siap (<b>${Number(senderSummary.totalCount || 0)}</b> total)`,
    `• Rotasi Akun: <b>${esc(formatRotationMode(s.sender_rotation_mode))}</b>`,
    `• Mode Kirim: <b>${normalizeTargetsPerRun(s.targets_per_run, s.send_mode) > 0 ? `${normalizeTargetsPerRun(s.targets_per_run, s.send_mode)} grup / jeda` : "Semua Grup (Batch)"}</b>`,
    "",
    "<b>\u{1F4E1} Status Worker</b>",
    `• Jadwal Berikut: <b>${esc(formatJakartaTime(s.next_run_at))}</b>`,
    `• Worker: ${status.workerRunning ? "\u{1F7E1} <b>Sedang mengirim</b>" : "\u26AA <b>Idle</b>"}`,
    `• Scheduler: ${schedulerBadge}${status.workerLastSeenAt ? ` (${esc(formatJakartaTime(status.workerLastSeenAt))})` : ""}`,
    `• Kirim Terakhir: ${lastLogText}`,
    senderSummary.legacyFallback ? "\n\u{1F9E9} <i>Akun lama TELEGRAM_USER_SESSION masih dipakai. Impor lewat menu Akun Pengirim.</i>" : "",
    "────────────────────",
    "<i>Gunakan hanya pada grup yang mengizinkan promosi. Batas Telegram (FLOOD_WAIT/PEER_FLOOD) tetap dihormati.</i>"
  ].filter(Boolean).join("\n");

  const toggleButton = s.enabled
    ? { text: "\u23F9 Stop", callback_data: "pm:stop" }
    : { text: "\u25B6\uFE0F Start", callback_data: "pm:start" };

  return render(chatId, messageId, html, [
    [
      { text: "\u{1F4DD} Menu Promo", callback_data: "pm:promos:0" },
      { text: "\u{1F3AF} Grup/Channel", callback_data: "pm:targets:0" }
    ],
    [
      { text: "\u{1F464} Akun Pengirim", callback_data: "pm:senders:0" },
      { text: "\u{1F501} Rotasi Akun", callback_data: "pm:rotation" }
    ],
    [
      { text: "\u23F1 Interval", callback_data: "pm:interval" },
      { text: "\u{1F91D} Auto-Join", callback_data: "pm:autojoin" }
    ],
    [
      { text: "\u{1F552} Jam Aktif", callback_data: "pm:hours" },
      { text: "\u{1F3B2} Jitter", callback_data: "pm:jitter" }
    ],
    [{ text: "\u{1F680} Kirim Sekarang", callback_data: "pm:sendnow" }],
    [toggleButton, { text: "\u{1F504} Refresh", callback_data: "pm:home" }],
    [{ text: "\u274C Tutup", callback_data: "pm:close" }]
  ]);
}

export async function openPromoMessages(chatId, messageId = null, requestedPage = 0) {
  const items = await listPromoMessages();
  const { current, pages } = clampPage(requestedPage, items.length);
  const start = current * PAGE_SIZE;
  const shown = items.slice(start, start + PAGE_SIZE);
  const keyboard = [];

  for (let i = 0; i < shown.length; i += 1) {
    const item = shown[i];
    const number = start + i + 1;
    keyboard.push([{
      text: `${item.enabled ? "✅" : "⏸"} Promo ${number} · ${preview(item.text, 24)}`,
      callback_data: `pm:promo:${item.id}`
    }]);
  }

  const nav = pageButtons("pm:promos", current, pages);
  if (nav.length) keyboard.push(nav);
  keyboard.push([{ text: "➕ Tambah Promo", callback_data: "pm:promo:add" }]);
  keyboard.push([{ text: "⬅️ Menu Utama", callback_data: "pm:home" }]);

  const html = [
    "📝 <b>DAFTAR PROMO</b>",
    "",
    items.length
      ? `Ada <b>${items.length}</b> materi. Tekan Promo 1, Promo 2, dst. untuk edit, aktif/nonaktif, atau hapus.`
      : "Belum ada materi promosi. Tekan <b>Tambah Promo</b> untuk membuat yang pertama."
  ].join("\n");

  return render(chatId, messageId, html, keyboard);
}

async function openPromoDetail(chatId, messageId, promoId) {
  const [item, allItems] = await Promise.all([
    getPromoMessage(promoId),
    listPromoMessages()
  ]);
  if (!item) return openPromoMessages(chatId, messageId, 0);
  const index = Math.max(0, allItems.findIndex(row => String(row.id) === String(item.id)));
  const number = index + 1;
  const text = item.text.length > 3000 ? `${item.text.slice(0, 3000)}…` : item.text;
  const copyButton = item.text.length > 0 && item.text.length <= 256
    ? { text: "📋 Salin Teks", copy_text: { text: item.text } }
    : { text: "📋 Salin Teks", callback_data: `pm:promo:copy:${item.id}` };

  return render(chatId, messageId, [
    `📝 <b>Promo ${number}</b>`,
    `Status: ${item.enabled ? "✅ Aktif" : "⏸ Nonaktif"}`,
    "",
    `<pre>${esc(text)}</pre>`,
    "",
    "<i>Ketuk blok teks di atas atau tekan 📋 Salin Teks untuk menyalin.</i>"
  ].join("\n"), [
    [
      {
        text: item.enabled ? "⏸ Nonaktifkan" : "✅ Aktifkan",
        callback_data: `pm:promo:toggle:${item.id}`
      },
      copyButton
    ],
    [
      { text: "✏️ Edit Isi", callback_data: `pm:promo:edit:${item.id}` },
      { text: "🗑 Hapus", callback_data: `pm:promo:delete:${item.id}` }
    ],
    [{ text: "⬅️ Daftar Promo", callback_data: `pm:promos:${Math.floor(index / PAGE_SIZE)}` }]
  ]);
}

export async function openPromoTargets(chatId, messageId = null, requestedPage = 0) {
  const items = await listPromoTargets();
  const { current, pages } = clampPage(requestedPage, items.length, GROUP_PAGE_SIZE);
  const start = current * GROUP_PAGE_SIZE;
  const shown = items.slice(start, start + GROUP_PAGE_SIZE);
  const keyboard = [];

  for (let i = 0; i < shown.length; i += 1) {
    const item = shown[i];
    const number = start + i + 1;
    const kind = item.chat_type === "channel" ? "📢" : "👥";
    keyboard.push([{
      text: `${item.active ? "✅" : "⏸"} ${kind} ${number}. ${preview(item.title || item.target_ref, 28)}`,
      callback_data: `pm:target:${item.id}`
    }]);
  }

  const nav = pageButtons("pm:targets", current, pages);
  if (nav.length) keyboard.push(nav);
  keyboard.push([
    { text: "➕ Tambah Grup/Channel", callback_data: "pm:target:add" },
    { text: "🔗 Daftar URL Grup", callback_data: "pm:targets:urls:0" }
  ]);
  keyboard.push([{ text: "⬅️ Menu Utama", callback_data: "pm:home" }]);

  const html = [
    "🎯 <b>DAFTAR GRUP / CHANNEL</b>",
    "",
    items.length
      ? `Ada <b>${items.length}</b> target. Tekan salah satu target untuk aktif/nonaktif, edit nama, atau hapus.`
      : "Belum ada target. Login akun Telegram pengirim, join grup promosi dengan akun tersebut, lalu tambahkan @username/link target."
  ].join("\n");

  return render(chatId, messageId, html, keyboard);
}

function formatTargetUrl(target) {
  const username = String(target?.username || "").trim().replace(/^@/, "");
  if (username) return `https://t.me/${username}`;
  const ref = String(target?.target_ref || "").trim();
  if (ref.startsWith("@")) return `https://t.me/${ref.slice(1)}`;
  return ref || "-";
}

export async function openPromoTargetUrls(chatId, messageId = null, requestedPage = 0) {
  const URL_PAGE_SIZE = 25;
  const items = await listPromoTargets();
  const pages = Math.max(1, Math.ceil(items.length / URL_PAGE_SIZE));
  const current = Math.max(0, Math.min(Number(requestedPage) || 0, pages - 1));
  const start = current * URL_PAGE_SIZE;
  const slice = items.slice(start, start + URL_PAGE_SIZE);

  const lines = slice.length
    ? slice.map(item => esc(formatTargetUrl(item))).join("\n")
    : "Belum ada grup/channel target.";

  const html = [
    `\u{1F517} <b>DAFTAR URL GRUP (${items.length})</b>`,
    "",
    lines
  ].join("\n");

  const keyboard = [];
  const nav = pageButtons("pm:targets:urls", current, pages);
  if (nav.length) keyboard.push(nav);
  keyboard.push([{ text: "\u{1F504} Refresh", callback_data: `pm:targets:urls:${current}` }]);
  keyboard.push([{ text: "\u2B05\uFE0F Daftar Grup", callback_data: "pm:targets:0" }]);

  return render(chatId, messageId, html, keyboard);
}

async function openTargetDetail(chatId, messageId, targetId) {
  const [item, allItems] = await Promise.all([
    getPromoTarget(targetId),
    listPromoTargets()
  ]);
  if (!item) return openPromoTargets(chatId, messageId, 0);
  const index = Math.max(0, allItems.findIndex(row => String(row.id) === String(item.id)));
  const kindLabel = item.chat_type === "channel" ? "Channel" : "Grup";
  const username = item.username ? `@${item.username}` : "-";

  return render(chatId, messageId, [
    `🎯 <b>${esc(item.title || kindLabel)}</b>`,
    `Jenis: <b>${esc(kindLabel)}</b>`,
    `Status: ${item.active ? "✅ Aktif" : "⏸ Nonaktif"}`,
    `Username: <code>${esc(username)}</code>`,
    `Target: <code>${esc(item.target_ref)}</code>`,
    `Peer ID: <code>${esc(item.peer_id || "-")}</code>`,
    item.last_sent_at ? `Terakhir berhasil: <b>${esc(formatJakartaTime(item.last_sent_at))}</b>` : "Terakhir berhasil: <b>-</b>",
    `Akun terakhir: <b>${esc(item.last_sender_label || "-")}</b>`,
    item.last_error ? `Error terakhir: <code>${esc(item.last_error)}</code>` : "Error terakhir: <b>-</b>"
  ].join("\n"), [
    [{
      text: item.active ? "⏸ Nonaktifkan" : "✅ Aktifkan",
      callback_data: `pm:target:toggle:${item.id}`
    }],
    [
      { text: "✏️ Edit Nama", callback_data: `pm:target:edit:${item.id}` },
      { text: "🔗 Edit Target", callback_data: `pm:target:ref:${item.id}` }
    ],
    [{ text: "🗑 Hapus", callback_data: `pm:target:delete:${item.id}` }],
    [{ text: "⬅️ Daftar Target", callback_data: `pm:targets:${Math.floor(index / PAGE_SIZE)}` }]
  ]);
}

export async function openPromoSenders(chatId, messageId = null, requestedPage = 0) {
  const items = await listPromoSenders({ includeLegacyFallback: true });
  const { current, pages } = clampPage(requestedPage, items.length);
  const start = current * PAGE_SIZE;
  const shown = items.slice(start, start + PAGE_SIZE);
  const keyboard = [];

  for (let i = 0; i < shown.length; i += 1) {
    const item = shown[i];
    const number = start + i + 1;
    keyboard.push([{
      text: `${senderStatusIcon(item)} ${number}. ${preview(senderDisplayName(item), 28)}`,
      callback_data: `pm:sender:${item.id}`
    }]);
  }

  const nav = pageButtons("pm:senders", current, pages);
  if (nav.length) keyboard.push(nav);
  const setupUrl = setupPageUrl();
  keyboard.push([setupUrl
    ? { text: "\u2795 Tambah Akun Telegram", url: setupUrl }
    : { text: "\u2795 Tambah Akun Telegram", callback_data: "pm:sender:addhelp" }
  ]);
  if (items.some(item => item.legacy)) {
    keyboard.push([{ text: "\u{1F9E9} Impor Akun Lama", callback_data: "pm:sender:import" }]);
  }
  keyboard.push([{ text: "\u2B05\uFE0F Menu Utama", callback_data: "pm:home" }]);

  const ready = items.filter(item => senderIsReady(item)).length;
  const active = items.filter(item => item.active).length;
  const html = [
    "\u{1F464} <b>AKUN PENGIRIM</b>",
    "",
    `Akun siap: <b>${ready}/${active}</b> aktif, <b>${items.length}</b> total.`,
    "Setiap akun aktif harus sudah join ke grup target dan memiliki izin mengirim promosi.",
    "",
    items.length
      ? "Tekan akun untuk cek login, ubah nama, aktif/nonaktif, atau hapus."
      : "Belum ada akun. Tekan Tambah Akun Telegram dan selesaikan login melalui halaman setup.",
    "",
    "Rotasi digunakan untuk pembagian pengiriman yang sah, bukan untuk melewati pembatasan Telegram."
  ].join("\n");

  return render(chatId, messageId, html, keyboard);
}

async function openSenderDetail(chatId, messageId, senderId) {
  const [item, allItems, status] = await Promise.all([
    getPromoSender(senderId),
    listPromoSenders({ includeLegacyFallback: true }),
    getPromoStatus()
  ]);
  if (!item) return openPromoSenders(chatId, messageId, 0);
  const stats = !item.legacy && item.id ? await getPromoSenderStats(item.id) : null;
  const index = Math.max(0, allItems.findIndex(row => String(row.id) === String(item.id)));
  const cooldown = senderCooldownSeconds(item);
  const customInterval = senderIntervalSeconds(item, null);
  const globalInterval = Number(status?.settings?.interval_seconds || 900);
  const autoJoinLimit = normalizeAutoJoinDailyLimit(status?.settings?.auto_join_daily_limit);
  const intervalText = customInterval
    ? `${formatPromoInterval(customInterval)} (khusus)`
    : `Ikut global (${formatPromoInterval(globalInterval)})`;
  const statusText = item.legacy
    ? "Legacy Environment"
    : !item.active
      ? "Nonaktif"
      : cooldown
        ? `Cooldown ${cooldown} detik`
        : String(item.status || "ready");

  const statsLines = stats
    ? [
        "",
        "<b>\u{1F4CA} Statistik Grup</b>",
        `• Sudah Join: <b>${stats.joinedCount}/${stats.totalTargets}</b> grup${autoJoinLimit > 0 ? ` (hari ini <b>${stats.joinedTodayCount}/${autoJoinLimit}</b>)` : ""}`,
        `• Berhasil Promo: <b>${stats.promoSentCount}/${stats.totalTargets}</b> grup`,
        stats.pendingApprovalCount ? `• Menunggu Approval: <b>${stats.pendingApprovalCount}</b> grup` : "",
        stats.failedJoinCount ? `• Gagal Join: <b>${stats.failedJoinCount}</b> grup` : ""
      ].filter(Boolean)
    : [];

  const nextRunText = customInterval
    ? formatJakartaTime(item.next_run_at)
    : `${formatJakartaTime(status?.settings?.next_run_at)} (ikut global)`;
  const globalTargetsPerRun = normalizeTargetsPerRun(status?.settings?.targets_per_run, status?.settings?.send_mode);
  const hasCustomMode = item.targets_per_run !== null && item.targets_per_run !== undefined && item.targets_per_run !== "";
  const customModeValue = hasCustomMode ? normalizeTargetsPerRun(item.targets_per_run) : null;
  const globalModeLabel = globalTargetsPerRun > 0 ? `${globalTargetsPerRun} grup / jeda` : "Semua Grup";
  const modeText = hasCustomMode
    ? (customModeValue > 0 ? `${customModeValue} grup / jeda (khusus)` : "Semua Grup (khusus)")
    : `Ikut global (${globalModeLabel})`;

  const html = [
    `\u{1F464} <b>${esc(senderDisplayName(item))}</b>`,
    `Status: <b>${esc(statusText)}</b>`,
    "────────────────────",
    `• Interval: <b>${esc(intervalText)}</b>`,
    `• Mode Kirim: <b>${esc(modeText)}</b>`,
    `• Jadwal Berikut: <b>${esc(nextRunText)}</b>`,
    `• Username: <code>${esc(item.username ? `@${item.username}` : "-")}</code>`,
    `• Telegram ID: <code>${esc(item.telegram_user_id || "-")}</code>`,
    `• Nomor: <code>${esc(item.phone_masked || "-")}</code>`,
    ...statsLines,
    "",
    `• Terakhir dipakai: <b>${esc(formatJakartaTime(item.last_used_at))}</b>`,
    `• Terakhir berhasil: <b>${esc(formatJakartaTime(item.last_success_at))}</b>`,
    item.last_error ? `• Error terakhir: <code>${esc(item.last_error)}</code>` : "• Error terakhir: <b>-</b>"
  ].filter(Boolean).join("\n");

  if (item.legacy) {
    const rows = [
      [{ text: "\u{1F9E9} Impor ke Database Terenkripsi", callback_data: "pm:sender:import" }]
    ];
    const setupUrl = setupPageUrl();
    if (setupUrl) rows.push([{ text: "\u2795 Buka Setup Akun", url: setupUrl }]);
    rows.push([{ text: "\u2B05\uFE0F Daftar Akun", callback_data: `pm:senders:${Math.floor(index / PAGE_SIZE)}` }]);
    return render(chatId, messageId, html, rows);
  }

  return render(chatId, messageId, html, [
    [{ text: "\u{1F4CA} Detail Join & Promo Grup", callback_data: `pm:sender:joins:${item.id}:0` }],
    [
      {
        text: item.active ? "\u23F8 Nonaktifkan" : "\u2705 Aktifkan",
        callback_data: `pm:sender:toggle:${item.id}`
      },
      { text: "\u23F1 Atur Interval", callback_data: `pm:sender:interval:${item.id}` }
    ],
    [
      { text: "\u{1F4E4} Mode Kirim", callback_data: `pm:sender:mode:${item.id}` },
      { text: "\u{1F9EA} Cek Login", callback_data: `pm:sender:check:${item.id}` }
    ],
    [
      { text: "\u270F\uFE0F Ubah Nama", callback_data: `pm:sender:rename:${item.id}` },
      { text: "\u{1F5D1} Hapus", callback_data: `pm:sender:delete:${item.id}` }
    ],
    [{ text: "\u2B05\uFE0F Daftar Akun", callback_data: `pm:senders:${Math.floor(index / PAGE_SIZE)}` }]
  ]);
}

async function openSenderJoinDetail(chatId, messageId, senderId, requestedPage = 0) {
  const [item, stats, status] = await Promise.all([
    getPromoSender(senderId),
    getPromoSenderStats(senderId),
    getPromoStatus()
  ]);
  if (!item) return openPromoSenders(chatId, messageId, 0);

  const autoJoinLimit = normalizeAutoJoinDailyLimit(status?.settings?.auto_join_daily_limit);
  const allItems = Array.isArray(stats?.items) ? stats.items : [];
  const { current, pages } = clampPage(requestedPage, allItems.length, GROUP_PAGE_SIZE);
  const slice = allItems.slice(current * GROUP_PAGE_SIZE, (current + 1) * GROUP_PAGE_SIZE);

  const rowsText = slice.length
    ? slice.map((row, idx) => {
        const num = current * GROUP_PAGE_SIZE + idx + 1;
        const statusIcon = row.promoFailed || row.joinStatus === "failed"
          ? "\u274C"
          : row.joinStatus === "pending_approval"
            ? "\u23F3"
            : row.joinStatus === "not_joined"
              ? "\u2B1C"
              : "\u2705";
        const promoBadge = row.promoSent ? " \u{1F4E4}" : "";
        return `${num}. ${statusIcon}${promoBadge} <b>${esc(preview(row.title, 34))}</b>`;
      }).join("\n")
    : "Belum ada grup/channel target aktif.";

  const html = [
    `\u{1F4CA} <b>DETAIL GRUP — ${esc(senderDisplayName(item))}</b>`,
    "────────────────────",
    `• Sudah Join: <b>${stats.joinedCount}/${stats.totalTargets}</b> grup${autoJoinLimit > 0 ? ` (hari ini <b>${stats.joinedTodayCount}/${autoJoinLimit}</b>)` : ""}`,
    `• Belum Join: <b>${stats.notJoinedCount}</b> grup`,
    `• Berhasil Promo: <b>${stats.promoSentCount}/${stats.totalTargets}</b> grup`,
    stats.promoFailedCount ? `• Gagal Kirim: <b>${stats.promoFailedCount}</b> grup` : "",
    stats.pendingApprovalCount ? `• Menunggu Approval: <b>${stats.pendingApprovalCount}</b> grup` : "",
    stats.failedJoinCount ? `• Gagal Join: <b>${stats.failedJoinCount}</b> grup` : "",
    "────────────────────",
    rowsText,
    "",
    "<i>Keterangan: \u2705 Join • \u{1F4E4} Berhasil promo • \u274C Gagal • \u2B1C Belum join • \u23F3 Approval</i>"
  ].filter(Boolean).join("\n");

  const keyboard = [];
  const nav = pageButtons(`pm:sender:joins:${item.id}`, current, pages);
  if (nav.length) keyboard.push(nav);
  keyboard.push([
    { text: "\u{1F50D} Sync Status Join", callback_data: `pm:sender:syncjoins:${item.id}` },
    { text: "\u{1F504} Refresh", callback_data: `pm:sender:joins:${item.id}:${current}` }
  ]);
  keyboard.push([{ text: "\u2B05\uFE0F Detail Akun", callback_data: `pm:sender:${item.id}` }]);

  return render(chatId, messageId, html, keyboard);
}

async function openSenderInterval(chatId, messageId, senderId) {
  const [item, status] = await Promise.all([
    getPromoSender(senderId),
    getPromoStatus()
  ]);
  if (!item || item.legacy) return openPromoSenders(chatId, messageId, 0);
  const customInterval = senderIntervalSeconds(item, null);
  const globalInterval = Number(status?.settings?.interval_seconds || 900);
  const currentText = customInterval
    ? `${formatPromoInterval(customInterval)} (khusus)`
    : `Ikut global (${formatPromoInterval(globalInterval)})`;

  return render(chatId, messageId, [
    `\u23F1 <b>INTERVAL AKUN: ${esc(senderDisplayName(item))}</b>`,
    "",
    `Interval saat ini: <b>${esc(currentText)}</b>`,
    "Pilih interval khusus untuk akun ini, atau kembalikan agar mengikuti interval global."
  ].join("\n"), [
    [
      { text: "1 menit", callback_data: `pm:sender:int:${item.id}:60` },
      { text: "5 menit", callback_data: `pm:sender:int:${item.id}:300` },
      { text: "10 menit", callback_data: `pm:sender:int:${item.id}:600` }
    ],
    [
      { text: "15 menit", callback_data: `pm:sender:int:${item.id}:900` },
      { text: "30 menit", callback_data: `pm:sender:int:${item.id}:1800` }
    ],
    [
      { text: "1 jam", callback_data: `pm:sender:int:${item.id}:3600` },
      { text: "2 jam", callback_data: `pm:sender:int:${item.id}:7200` }
    ],
    [
      { text: "6 jam", callback_data: `pm:sender:int:${item.id}:21600` },
      { text: "12 jam", callback_data: `pm:sender:int:${item.id}:43200` }
    ],
    [
      { text: "1 hari", callback_data: `pm:sender:int:${item.id}:86400` },
      { text: "\u270F\uFE0F Custom", callback_data: `pm:sender:intcustom:${item.id}` }
    ],
    [{ text: "\u{1F504} Ikut Global", callback_data: `pm:sender:intreset:${item.id}` }],
    [{ text: "\u2B05\uFE0F Detail Akun", callback_data: `pm:sender:${item.id}` }]
  ]);
}

async function openSenderSendMode(chatId, messageId, senderId) {
  const [item, status] = await Promise.all([
    getPromoSender(senderId),
    getPromoStatus()
  ]);
  if (!item || item.legacy) return openPromoSenders(chatId, messageId, 0);

  const globalTargetsPerRun = normalizeTargetsPerRun(status?.settings?.targets_per_run, status?.settings?.send_mode);
  const globalLabel = globalTargetsPerRun > 0 ? `${globalTargetsPerRun} grup / jeda` : "Semua Grup";
  const hasCustom = item.targets_per_run !== null && item.targets_per_run !== undefined && item.targets_per_run !== "";
  const current = hasCustom ? normalizeTargetsPerRun(item.targets_per_run) : null;
  const currentText = hasCustom
    ? (current > 0 ? `${current} grup / jeda (khusus)` : "Semua Grup (khusus)")
    : `Ikut global (${globalLabel})`;

  return render(chatId, messageId, [
    `\u{1F4E4} <b>MODE KIRIM AKUN: ${esc(senderDisplayName(item))}</b>`,
    "",
    `Mode saat ini: <b>${esc(currentText)}</b>`,
    "",
    "Jika memilih <b>1–5 grup / jeda</b>, jeda antar kirim otomatis minimal <b>10 detik</b> agar lebih aman.",
    "Atau kembalikan ke <b>Ikut Global</b>."
  ].join("\n"), [
    [
      { text: `${current === 1 ? "\u2705 " : ""}1/jeda`, callback_data: `pm:sender:modeset:${item.id}:1` },
      { text: `${current === 2 ? "\u2705 " : ""}2/jeda`, callback_data: `pm:sender:modeset:${item.id}:2` },
      { text: `${current === 3 ? "\u2705 " : ""}3/jeda`, callback_data: `pm:sender:modeset:${item.id}:3` }
    ],
    [
      { text: `${current === 4 ? "\u2705 " : ""}4/jeda`, callback_data: `pm:sender:modeset:${item.id}:4` },
      { text: `${current === 5 ? "\u2705 " : ""}5/jeda`, callback_data: `pm:sender:modeset:${item.id}:5` },
      { text: `${current === 0 ? "\u2705 " : ""}Semua`, callback_data: `pm:sender:modeset:${item.id}:0` }
    ],
    [{ text: `${!hasCustom ? "\u2705 " : ""}\u{1F504} Ikut Global`, callback_data: `pm:sender:modereset:${item.id}` }],
    [{ text: "\u2B05\uFE0F Detail Akun", callback_data: `pm:sender:${item.id}` }]
  ]);
}

async function openSenderRotation(chatId, messageId = null) {
  const status = await getPromoStatus();
  const current = String(status.settings?.sender_rotation_mode || "per_target");
  const targetsPerRun = normalizeTargetsPerRun(status.settings?.targets_per_run, status.settings?.send_mode);
  const modeLabel = targetsPerRun > 0 ? `${targetsPerRun} grup / jeda` : "Semua Grup (Batch)";
  return render(chatId, messageId, [
    "\u{1F501} <b>ROTASI AKUN &amp; MODE KIRIM</b>",
    "",
    `Rotasi akun: <b>${esc(formatRotationMode(current))}</b>`,
    `Mode kirim: <b>${esc(modeLabel)}</b>`,
    "",
    "<b>Rotasi Per Target</b>: tiap akun mendapat target berbeda secara bergiliran.",
    "<b>Rotasi Per Putaran</b>: satu akun mengirim pada satu jadwal; jadwal berikutnya akun berikutnya.",
    "",
    "<b>1–5 grup / jeda</b>: tiap jadwal interval hanya mengirim ke <b>1, 2, 3, 4, atau 5 grup berikutnya</b> (jeda antar kirim min. 10 detik agar aman), lalu lanjut di jadwal berikutnya.",
    "<b>Semua Grup</b>: mengirim ke seluruh grup aktif dalam 1 putaran."
  ].join("\n"), [
    [
      { text: `${current === "per_target" ? "\u2705 " : ""}Rotasi Per Target`, callback_data: "pm:rotation:per_target" },
      { text: `${current === "per_run" ? "\u2705 " : ""}Rotasi Per Putaran`, callback_data: "pm:rotation:per_run" }
    ],
    [
      { text: `${targetsPerRun === 1 ? "\u2705 " : ""}1/jeda`, callback_data: "pm:sendbatch:1" },
      { text: `${targetsPerRun === 2 ? "\u2705 " : ""}2/jeda`, callback_data: "pm:sendbatch:2" },
      { text: `${targetsPerRun === 3 ? "\u2705 " : ""}3/jeda`, callback_data: "pm:sendbatch:3" }
    ],
    [
      { text: `${targetsPerRun === 4 ? "\u2705 " : ""}4/jeda`, callback_data: "pm:sendbatch:4" },
      { text: `${targetsPerRun === 5 ? "\u2705 " : ""}5/jeda`, callback_data: "pm:sendbatch:5" },
      { text: `${targetsPerRun === 0 ? "\u2705 " : ""}Semua`, callback_data: "pm:sendbatch:0" }
    ],
    [{ text: "\u2B05\uFE0F Menu Utama", callback_data: "pm:home" }]
  ]);
}

export async function openPromoActiveHours(chatId, messageId = null) {
  const status = await getPromoStatus();
  const s = status.settings;
  const current = formatActiveHours(s.active_start_minute, s.active_end_minute);
  return render(chatId, messageId, [
    "\u{1F552} <b>JAM AKTIF (WIB)</b>",
    "",
    `Pengaturan saat ini: <b>${esc(current)}</b>`,
    "",
    "Di luar jam aktif, bot otomatis menunda pengiriman tanpa mematikan status Start."
  ].join("\n"), [
    [
      { text: "08:00 - 22:00", callback_data: "pm:hours:set:480:1320" },
      { text: "09:00 - 21:00", callback_data: "pm:hours:set:540:1260" }
    ],
    [
      { text: "07:00 - 23:00", callback_data: "pm:hours:set:420:1380" },
      { text: "10:00 - 22:00", callback_data: "pm:hours:set:600:1320" }
    ],
    [
      { text: "24 Jam (Off)", callback_data: "pm:hours:off" },
      { text: "\u270F\uFE0F Custom", callback_data: "pm:hours:custom" }
    ],
    [{ text: "\u2B05\uFE0F Menu Utama", callback_data: "pm:home" }]
  ]);
}

export async function openPromoJitter(chatId, messageId = null) {
  const status = await getPromoStatus();
  const current = normalizeJitterPercent(status.settings?.jitter_percent);
  return render(chatId, messageId, [
    "\u{1F3B2} <b>RANDOM JITTER</b>",
    "",
    `Pengaturan saat ini: <b>${current > 0 ? `±${current}%` : "nonaktif (0%)"}</b>`,
    "",
    "Mengacak sedikit jeda antar target dan jadwal interval agar waktu kirim lebih natural (maksimal 50%)."
  ].join("\n"), [
    [
      { text: `${current === 0 ? "\u2705 " : ""}Off (0%)`, callback_data: "pm:jitter:set:0" },
      { text: `${current === 10 ? "\u2705 " : ""}±10%`, callback_data: "pm:jitter:set:10" },
      { text: `${current === 15 ? "\u2705 " : ""}±15%`, callback_data: "pm:jitter:set:15" }
    ],
    [
      { text: `${current === 25 ? "\u2705 " : ""}±25%`, callback_data: "pm:jitter:set:25" },
      { text: `${current === 35 ? "\u2705 " : ""}±35%`, callback_data: "pm:jitter:set:35" },
      { text: "\u270F\uFE0F Custom", callback_data: "pm:jitter:custom" }
    ],
    [{ text: "\u2B05\uFE0F Menu Utama", callback_data: "pm:home" }]
  ]);
}

export async function openPromoAutoJoin(chatId, messageId = null) {
  const status = await getPromoStatus();
  const currentSec = normalizeAutoJoinIntervalSeconds(status.settings?.auto_join_interval_seconds);
  const currentDaily = normalizeAutoJoinDailyLimit(status.settings?.auto_join_daily_limit);
  const currentText = currentSec > 0
    ? `1 grup / ${formatPromoInterval(currentSec)} per akun`
    : currentDaily > 0
      ? `${currentDaily} grup/hari per akun`
      : "nonaktif";
  return render(chatId, messageId, [
    "\u{1F91D} <b>AUTO-JOIN TERJADWAL</b>",
    "",
    `Pengaturan saat ini: <b>${esc(currentText)}</b>`,
    "",
    "Setiap akun pengirim akan otomatis join ke <b>1 grup target publik (@username)</b> yang belum diikuti sesuai jadwal interval yang dipilih (misal per 1 jam atau 2 jam)."
  ].join("\n"), [
    [
      { text: `${currentSec === 0 && currentDaily === 0 ? "\u2705 " : ""}Off`, callback_data: "pm:autojoin:int:0" },
      { text: `${currentSec === 1800 ? "\u2705 " : ""}30 menit`, callback_data: "pm:autojoin:int:1800" },
      { text: `${currentSec === 3600 ? "\u2705 " : ""}1 jam`, callback_data: "pm:autojoin:int:3600" }
    ],
    [
      { text: `${currentSec === 7200 ? "\u2705 " : ""}2 jam`, callback_data: "pm:autojoin:int:7200" },
      { text: `${currentSec === 10800 ? "\u2705 " : ""}3 jam`, callback_data: "pm:autojoin:int:10800" },
      { text: `${currentSec === 21600 ? "\u2705 " : ""}6 jam`, callback_data: "pm:autojoin:int:21600" }
    ],
    [{ text: "\u2B05\uFE0F Menu Utama", callback_data: "pm:home" }]
  ]);
}

export async function openPromoInterval(chatId, messageId = null) {
  const status = await getPromoStatus();
  const current = formatPromoInterval(status.settings.interval_seconds);
  return render(chatId, messageId, [
    "⏱ <b>INTERVAL PROMO</b>",
    "",
    `Interval saat ini: <b>${esc(current)}</b>`,
    "Pilih interval global. Setiap interval, materi promo dan akun pengirim dipilih sesuai rotasi untuk target aktif."
  ].join("\n"), [
    [
      { text: "1 menit", callback_data: "pm:int:60" },
      { text: "5 menit", callback_data: "pm:int:300" },
      { text: "10 menit", callback_data: "pm:int:600" }
    ],
    [
      { text: "15 menit", callback_data: "pm:int:900" },
      { text: "30 menit", callback_data: "pm:int:1800" }
    ],
    [
      { text: "1 jam", callback_data: "pm:int:3600" },
      { text: "2 jam", callback_data: "pm:int:7200" }
    ],
    [
      { text: "6 jam", callback_data: "pm:int:21600" },
      { text: "12 jam", callback_data: "pm:int:43200" }
    ],
    [
      { text: "1 hari", callback_data: "pm:int:86400" },
      { text: "✏️ Custom", callback_data: "pm:int:custom" }
    ],
    [{ text: "⬅️ Menu Utama", callback_data: "pm:home" }]
  ]);
}

export async function verifyAndUpsertPromoTarget(rawReference) {
  return addOrUpdatePromoTarget(rawReference);
}

async function beginInput(callbackQuery, action, entityId, promptHtml) {
  const chatId = callbackQuery.message.chat.id;
  const messageId = callbackQuery.message.message_id;
  const userId = callbackQuery.from.id;
  await setPromoUiState(userId, chatId, action, entityId, messageId);
  const rendered = await render(chatId, messageId, promptHtml, [[
    { text: "❌ Batal", callback_data: "pm:cancel" }
  ]]);
  if (rendered?.message_id && String(rendered.message_id) !== String(messageId)) {
    await setPromoUiState(userId, chatId, action, entityId, rendered.message_id);
  }
  return rendered;
}

export async function handlePromoPendingInput(message, isOwner) {
  if (!isOwner || !message?.from?.id || !message?.chat?.id) return false;
  const rawText = typeof message.text === "string" ? message.text.trim() : "";
  if (!rawText) return false;

  const state = await getPromoUiState(message.from.id, message.chat.id);
  if (!state) return false;

  if (rawText.startsWith("/") && !/^\/cancel(?:@\w+)?$/i.test(rawText)) return false;

  if (/^\/cancel(?:@\w+)?$/i.test(rawText)) {
    await clearPromoUiState(message.from.id, message.chat.id);
    await openPromoMenu(message.chat.id, state.message_id || null);
    return true;
  }

  try {
    if (state.action === "promo_add") {
      await addPromoMessage(rawText);
      await clearPromoUiState(message.from.id, message.chat.id);
      await openPromoMessages(message.chat.id, state.message_id || null, 0);
      return true;
    }

    if (state.action === "promo_edit") {
      await updatePromoMessage(state.entity_id, rawText);
      await clearPromoUiState(message.from.id, message.chat.id);
      await openPromoDetail(message.chat.id, state.message_id || null, state.entity_id);
      return true;
    }

    if (state.action === "target_add") {
      await verifyAndUpsertPromoTarget(rawText);
      await clearPromoUiState(message.from.id, message.chat.id);
      await openPromoTargets(message.chat.id, state.message_id || null, 0);
      return true;
    }

    if (state.action === "target_rename") {
      const title = rawText.trim();
      if (!title) throw new Error("Nama target tidak boleh kosong.");
      if (title.length > 255) throw new Error("Nama target maksimal 255 karakter.");
      await updatePromoTargetTitle(state.entity_id, title);
      await clearPromoUiState(message.from.id, message.chat.id);
      await openTargetDetail(message.chat.id, state.message_id || null, state.entity_id);
      return true;
    }

    if (state.action === "target_reference") {
      await updatePromoTargetReference(state.entity_id, rawText);
      await clearPromoUiState(message.from.id, message.chat.id);
      await openTargetDetail(message.chat.id, state.message_id || null, state.entity_id);
      return true;
    }

    if (state.action === "sender_rename") {
      await renamePromoSender(state.entity_id, rawText);
      await clearPromoUiState(message.from.id, message.chat.id);
      await openSenderDetail(message.chat.id, state.message_id || null, state.entity_id);
      return true;
    }

    if (state.action === "sender_interval_custom") {
      const normalized = rawText.trim().toLowerCase();
      if (["global", "default", "reset"].includes(normalized)) {
        await setPromoSenderInterval(state.entity_id, null);
      } else {
        const seconds = parsePromoInterval(rawText);
        await setPromoSenderInterval(state.entity_id, seconds);
      }
      await clearPromoUiState(message.from.id, message.chat.id);
      await openSenderDetail(message.chat.id, state.message_id || null, state.entity_id);
      return true;
    }

    if (state.action === "interval_custom") {
      const seconds = parsePromoInterval(rawText);
      await setPromoInterval(seconds);
      await clearPromoUiState(message.from.id, message.chat.id);
      await openPromoInterval(message.chat.id, state.message_id || null);
      return true;
    }

    if (state.action === "active_hours_custom") {
      const { startMinute, endMinute } = parseActiveHours(rawText);
      await setPromoActiveHours(startMinute, endMinute);
      await clearPromoUiState(message.from.id, message.chat.id);
      await openPromoActiveHours(message.chat.id, state.message_id || null);
      return true;
    }

    if (state.action === "jitter_custom") {
      const percent = parseJitterPercent(rawText);
      await setPromoJitterPercent(percent);
      await clearPromoUiState(message.from.id, message.chat.id);
      await openPromoJitter(message.chat.id, state.message_id || null);
      return true;
    }

    await clearPromoUiState(message.from.id, message.chat.id);
    return false;
  } catch (error) {
    await sendMessage(message.chat.id, [
      `❌ <b>${esc(error?.message || error)}</b>`,
      "",
      "Silakan kirim nilai yang benar, atau ketik /cancel."
    ].join("\n"));
    return true;
  }
}

export async function handlePromoCallback(callbackQuery, isOwner) {
  const data = String(callbackQuery?.data || "");
  if (!data.startsWith("pm:")) return false;
  const chatId = callbackQuery.message?.chat?.id;
  const messageId = callbackQuery.message?.message_id;
  if (!chatId || !messageId) return true;

  if (!isOwner) {
    await sendMessage(chatId, "🔒 Promo Manager hanya dapat diatur oleh owner bot.");
    return true;
  }

  if (data === "pm:home") {
    await clearPromoUiState(callbackQuery.from.id, chatId);
    await openPromoMenu(chatId, messageId);
    return true;
  }
  if (data === "pm:close") {
    await clearPromoUiState(callbackQuery.from.id, chatId);
    try {
      await botApi("deleteMessage", { chat_id: chatId, message_id: messageId });
    } catch {
      await render(chatId, messageId, "✅ Promo Manager ditutup. Ketik /promo untuk membukanya lagi.", []);
    }
    return true;
  }
  if (data === "pm:start") {
    await setPromoEnabled(true);
    await openPromoMenu(chatId, messageId);
    return true;
  }
  if (data === "pm:stop") {
    await setPromoEnabled(false);
    await openPromoMenu(chatId, messageId);
    return true;
  }
  if (data === "pm:sendnow") {
    const status = await getPromoStatus();
    if (!status.settings?.enabled) {
      await sendMessage(chatId, "▶️ Tekan Start dulu, lalu tekan 🚀 Kirim Sekarang.");
      return true;
    }
    await triggerPromoWorkerNow();
    await sendMessage(chatId, "🚀 Perintah kirim sudah diberikan ke Supabase. Pesan akan diproses oleh worker beberapa detik lagi.");
    await openPromoMenu(chatId, messageId);
    return true;
  }
  if (data === "pm:interval") {
    await openPromoInterval(chatId, messageId);
    return true;
  }
  if (data === "pm:rotation") {
    await openSenderRotation(chatId, messageId);
    return true;
  }
  let match = data.match(/^pm:rotation:(per_target|per_run)$/);
  if (match) {
    await setSenderRotationMode(match[1]);
    await openSenderRotation(chatId, messageId);
    return true;
  }
  match = data.match(/^pm:sendmode:(batch|one_by_one)$/);
  if (match) {
    await setPromoSendMode(match[1]);
    await openSenderRotation(chatId, messageId);
    return true;
  }
  match = data.match(/^pm:sendbatch:([0-5])$/);
  if (match) {
    await setPromoTargetsPerRun(Number(match[1]));
    await openSenderRotation(chatId, messageId);
    return true;
  }
  if (data === "pm:cancel") {
    await clearPromoUiState(callbackQuery.from.id, chatId);
    await openPromoMenu(chatId, messageId);
    return true;
  }

  match = data.match(/^pm:senders:(\d+)$/);
  if (match) {
    await openPromoSenders(chatId, messageId, Number(match[1]));
    return true;
  }
  match = data.match(/^pm:sender:(legacy|\d+)$/);
  if (match) {
    await openSenderDetail(chatId, messageId, match[1]);
    return true;
  }
  if (data === "pm:sender:addhelp") {
    await render(chatId, messageId, [
      "\u2795 <b>TAMBAH AKUN TELEGRAM</b>",
      "",
      "URL publik aplikasi belum terdeteksi. Atur <code>BASE_URL</code> ke domain Vercel, lalu buka:",
      "<code>https://domain-anda.vercel.app/setup-userbot.html</code>",
      "",
      "Login memakai nomor, kode Telegram, dan password 2FA bila diminta. Session disimpan terenkripsi di Supabase dan tidak ditampilkan di browser."
    ].join("\n"), [[
      { text: "\u2B05\uFE0F Daftar Akun", callback_data: "pm:senders:0" }
    ]]);
    return true;
  }
  if (data === "pm:sender:import") {
    const sender = await importLegacyPromoSender("Akun lama");
    await sendMessage(chatId, `\u2705 Akun lama berhasil diimpor sebagai <b>${esc(senderDisplayName(sender))}</b>. Hapus TELEGRAM_USER_SESSION dari Environment Variables setelah verifikasi.`);
    await openPromoSenders(chatId, messageId, 0);
    return true;
  }
  match = data.match(/^pm:sender:check:(\d+)$/);
  if (match) {
    const sender = await checkPromoSender(match[1]);
    await sendMessage(chatId, `\u2705 Login <b>${esc(senderDisplayName(sender))}</b> valid.`);
    await openSenderDetail(chatId, messageId, match[1]);
    return true;
  }
  match = data.match(/^pm:sender:toggle:(\d+)$/);
  if (match) {
    const item = await getPromoSender(match[1]);
    if (item) await setPromoSenderActive(item.id, !item.active);
    await openSenderDetail(chatId, messageId, match[1]);
    return true;
  }
  match = data.match(/^pm:sender:rename:(\d+)$/);
  if (match) {
    await beginInput(
      callbackQuery,
      "sender_rename",
      match[1],
      "\u270F\uFE0F <b>UBAH NAMA AKUN</b>\n\nKirim nama/label baru untuk akun ini. Maksimal 80 karakter.\n\nKetik /cancel untuk batal."
    );
    return true;
  }
  match = data.match(/^pm:sender:joins:(\d+):(\d+)$/);
  if (match) {
    await openSenderJoinDetail(chatId, messageId, match[1], Number(match[2]));
    return true;
  }
  match = data.match(/^pm:sender:syncjoins:(\d+)$/);
  if (match) {
    const syncRes = await syncPromoSenderJoinedTargets(match[1]);
    await sendMessage(
      chatId,
      `\u{1F50D} <b>Sync Status Join selesai</b>\nTerdeteksi <b>${syncRes.joinedCount}/${syncRes.totalTargets}</b> grup sudah join${syncRes.newlyDetectedCount ? ` (+${syncRes.newlyDetectedCount} baru terdeteksi)` : ""}.`
    );
    await openSenderJoinDetail(chatId, messageId, match[1], 0);
    return true;
  }
  match = data.match(/^pm:sender:interval:(\d+)$/);
  if (match) {
    await openSenderInterval(chatId, messageId, match[1]);
    return true;
  }
  match = data.match(/^pm:sender:int:(\d+):(\d+)$/);
  if (match) {
    await setPromoSenderInterval(match[1], Number(match[2]));
    await openSenderInterval(chatId, messageId, match[1]);
    return true;
  }
  match = data.match(/^pm:sender:intreset:(\d+)$/);
  if (match) {
    await setPromoSenderInterval(match[1], null);
    await openSenderInterval(chatId, messageId, match[1]);
    return true;
  }
  match = data.match(/^pm:sender:intcustom:(\d+)$/);
  if (match) {
    await beginInput(
      callbackQuery,
      "sender_interval_custom",
      match[1],
      "\u270F\uFE0F <b>INTERVAL CUSTOM AKUN</b>\n\nKirim interval, contoh: <code>90s</code>, <code>15m</code>, <code>2h</code>, <code>1d</code>, atau ketik <code>global</code> untuk ikut interval global.\n\nMinimum 60 detik, maksimum 7 hari. Ketik /cancel untuk batal."
    );
    return true;
  }
  match = data.match(/^pm:sender:mode:(\d+)$/);
  if (match) {
    await openSenderSendMode(chatId, messageId, match[1]);
    return true;
  }
  match = data.match(/^pm:sender:modeset:(\d+):([0-5])$/);
  if (match) {
    await setPromoSenderTargetsPerRun(match[1], Number(match[2]));
    await openSenderSendMode(chatId, messageId, match[1]);
    return true;
  }
  match = data.match(/^pm:sender:modereset:(\d+)$/);
  if (match) {
    await setPromoSenderTargetsPerRun(match[1], null);
    await openSenderSendMode(chatId, messageId, match[1]);
    return true;
  }
  match = data.match(/^pm:sender:delete:(\d+)$/);
  if (match) {
    const item = await getPromoSender(match[1]);
    if (!item) return openPromoSenders(chatId, messageId, 0).then(() => true);
    await render(chatId, messageId, [
      "\u26A0\uFE0F <b>HAPUS AKUN PENGIRIM?</b>",
      "",
      `<b>${esc(senderDisplayName(item))}</b>`,
      item.username ? `<code>@${esc(item.username)}</code>` : "",
      "",
      "Session terenkripsi akun ini akan dihapus permanen."
    ].filter(Boolean).join("\n"), [[
      { text: "\u{1F5D1} Ya, Hapus", callback_data: `pm:sender:deleteok:${item.id}` },
      { text: "Batal", callback_data: `pm:sender:${item.id}` }
    ]]);
    return true;
  }
  match = data.match(/^pm:sender:deleteok:(\d+)$/);
  if (match) {
    await deletePromoSender(match[1]);
    await openPromoSenders(chatId, messageId, 0);
    return true;
  }

  match = data.match(/^pm:promos:(\d+)$/);
  if (match) {
    await openPromoMessages(chatId, messageId, Number(match[1]));
    return true;
  }
  match = data.match(/^pm:promo:(\d+)$/);
  if (match) {
    await openPromoDetail(chatId, messageId, match[1]);
    return true;
  }
  if (data === "pm:promo:add") {
    await beginInput(
      callbackQuery,
      "promo_add",
      null,
      "➕ <b>TAMBAH PROMO</b>\n\nKirim isi promosi baru sebagai pesan berikutnya.\n\nMaksimal 4000 karakter. Ketik /cancel untuk batal."
    );
    return true;
  }
  match = data.match(/^pm:promo:edit:(\d+)$/);
  if (match) {
    await beginInput(
      callbackQuery,
      "promo_edit",
      match[1],
      "✏️ <b>EDIT PROMO</b>\n\nKirim isi promo pengganti sebagai pesan berikutnya.\n\nKetik /cancel untuk batal."
    );
    return true;
  }
  match = data.match(/^pm:promo:toggle:(\d+)$/);
  if (match) {
    const item = await getPromoMessage(match[1]);
    if (item) await setPromoMessageEnabled(item.id, !item.enabled);
    await openPromoDetail(chatId, messageId, match[1]);
    return true;
  }
  match = data.match(/^pm:promo:copy:(\d+)$/);
  if (match) {
    const item = await getPromoMessage(match[1]);
    if (!item) {
      await openPromoMessages(chatId, messageId, 0);
      return true;
    }
    await botApi("sendMessage", {
      chat_id: chatId,
      text: String(item.text || ""),
      link_preview_options: { is_disabled: true }
    });
    return true;
  }
  match = data.match(/^pm:promo:delete:(\d+)$/);
  if (match) {
    const item = await getPromoMessage(match[1]);
    if (!item) return openPromoMessages(chatId, messageId, 0).then(() => true);
    await render(chatId, messageId, [
      "⚠️ <b>HAPUS PROMO?</b>",
      "",
      `<blockquote>${esc(preview(item.text, 240))}</blockquote>`,
      "Tindakan ini tidak dapat dibatalkan."
    ].join("\n"), [[
      { text: "🗑 Ya, Hapus", callback_data: `pm:promo:deleteok:${item.id}` },
      { text: "Batal", callback_data: `pm:promo:${item.id}` }
    ]]);
    return true;
  }
  match = data.match(/^pm:promo:deleteok:(\d+)$/);
  if (match) {
    await deletePromoMessage(match[1]);
    await openPromoMessages(chatId, messageId, 0);
    return true;
  }

  match = data.match(/^pm:targets:urls:(\d+)$/);
  if (match) {
    await openPromoTargetUrls(chatId, messageId, Number(match[1]));
    return true;
  }
  match = data.match(/^pm:targets:(\d+)$/);
  if (match) {
    await openPromoTargets(chatId, messageId, Number(match[1]));
    return true;
  }
  match = data.match(/^pm:target:(\d+)$/);
  if (match) {
    await openTargetDetail(chatId, messageId, match[1]);
    return true;
  }
  if (data === "pm:target:add") {
    await beginInput(
      callbackQuery,
      "target_add",
      null,
      [
        "➕ <b>TAMBAH GRUP / CHANNEL</b>",
        "",
        "Kirim salah satu:",
        "• <code>@username</code>",
        "• <code>https://t.me/username</code>",
        "• <code>username</code> (tanpa @ juga boleh)",
        "",
        "Semua akun aktif yang dapat dipilih rotasi harus sudah join dan grup harus mengizinkan akun tersebut mengirim promosi. Bot panel tidak perlu masuk ke grup target.",
        "",
        "Ketik /cancel untuk batal."
      ].join("\n")
    );
    return true;
  }
  match = data.match(/^pm:target:edit:(\d+)$/);
  if (match) {
    await beginInput(
      callbackQuery,
      "target_rename",
      match[1],
      "✏️ <b>EDIT NAMA TARGET</b>\n\nKirim nama/label baru untuk target ini.\n\nKetik /cancel untuk batal."
    );
    return true;
  }
  match = data.match(/^pm:target:ref:(\d+)$/);
  if (match) {
    await beginInput(
      callbackQuery,
      "target_reference",
      match[1],
      "🔗 <b>EDIT TARGET</b>\n\nKirim @username, username, atau link t.me pengganti. Semua akun aktif yang digunakan harus sudah join target baru.\n\nKetik /cancel untuk batal."
    );
    return true;
  }
  match = data.match(/^pm:target:toggle:(\d+)$/);
  if (match) {
    const item = await getPromoTarget(match[1]);
    if (item) await setPromoTargetActive(item.id, !item.active);
    await openTargetDetail(chatId, messageId, match[1]);
    return true;
  }
  match = data.match(/^pm:target:delete:(\d+)$/);
  if (match) {
    const item = await getPromoTarget(match[1]);
    if (!item) return openPromoTargets(chatId, messageId, 0).then(() => true);
    await render(chatId, messageId, [
      "⚠️ <b>HAPUS TARGET?</b>",
      "",
      `<b>${esc(item.title || item.target_ref)}</b>`,
      `<code>${esc(item.target_ref)}</code>`,
      "",
      "Target ini tidak akan menerima promosi lagi."
    ].join("\n"), [[
      { text: "🗑 Ya, Hapus", callback_data: `pm:target:deleteok:${item.id}` },
      { text: "Batal", callback_data: `pm:target:${item.id}` }
    ]]);
    return true;
  }
  match = data.match(/^pm:target:deleteok:(\d+)$/);
  if (match) {
    await deletePromoTarget(match[1]);
    await openPromoTargets(chatId, messageId, 0);
    return true;
  }

  match = data.match(/^pm:int:(\d+)$/);
  if (match) {
    await setPromoInterval(Number(match[1]));
    await openPromoInterval(chatId, messageId);
    return true;
  }
  if (data === "pm:int:custom") {
    await beginInput(
      callbackQuery,
      "interval_custom",
      null,
      "✏️ <b>INTERVAL CUSTOM</b>\n\nKirim interval, contoh: <code>90s</code>, <code>15m</code>, <code>2h</code>, atau <code>1d</code>.\n\nMinimum 60 detik, maksimum 7 hari. Ketik /cancel untuk batal."
    );
    return true;
  }

  if (data === "pm:hours") {
    await openPromoActiveHours(chatId, messageId);
    return true;
  }
  if (data === "pm:hours:off") {
    await setPromoActiveHours(null, null);
    await openPromoActiveHours(chatId, messageId);
    return true;
  }
  match = data.match(/^pm:hours:set:(\d+):(\d+)$/);
  if (match) {
    await setPromoActiveHours(Number(match[1]), Number(match[2]));
    await openPromoActiveHours(chatId, messageId);
    return true;
  }
  if (data === "pm:hours:custom") {
    await beginInput(
      callbackQuery,
      "active_hours_custom",
      null,
      "🕒 <b>JAM AKTIF CUSTOM (WIB)</b>\n\nKirim rentang jam aktif, contoh: <code>08:00-22:00</code>, <code>9-21</code>, <code>20:00-06:00</code>, atau <code>off</code> untuk 24 jam.\n\nKetik /cancel untuk batal."
    );
    return true;
  }

  if (data === "pm:jitter") {
    await openPromoJitter(chatId, messageId);
    return true;
  }
  match = data.match(/^pm:jitter:set:(\d+)$/);
  if (match) {
    await setPromoJitterPercent(Number(match[1]));
    await openPromoJitter(chatId, messageId);
    return true;
  }
  if (data === "pm:jitter:custom") {
    await beginInput(
      callbackQuery,
      "jitter_custom",
      null,
      "🎲 <b>JITTER CUSTOM</b>\n\nKirim persentase acak jeda/interval (<code>0</code> sampai <code>50</code>), contoh: <code>15</code> atau <code>20%</code>, atau <code>off</code>.\n\nKetik /cancel untuk batal."
    );
    return true;
  }

  if (data === "pm:autojoin") {
    await openPromoAutoJoin(chatId, messageId);
    return true;
  }
  match = data.match(/^pm:autojoin:int:(\d+)$/);
  if (match) {
    await setPromoAutoJoinInterval(Number(match[1]));
    await openPromoAutoJoin(chatId, messageId);
    return true;
  }
  match = data.match(/^pm:autojoin:set:(\d+)$/);
  if (match) {
    await setPromoAutoJoinDailyLimit(Number(match[1]));
    await openPromoAutoJoin(chatId, messageId);
    return true;
  }

  await openPromoMenu(chatId, messageId);
  return true;
}
