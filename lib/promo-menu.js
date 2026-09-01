import {
  addPromoMessage,
  clearPromoUiState,
  deletePromoMessage,
  deletePromoTarget,
  formatPromoInterval,
  getPromoMessage,
  getPromoStatus,
  getPromoTarget,
  getPromoUiState,
  listPromoMessages,
  listPromoTargets,
  parsePromoInterval,
  setPromoEnabled,
  setPromoInterval,
  setPromoMessageEnabled,
  setPromoTargetActive,
  setPromoUiState,
  triggerPromoWorkerNow,
  updatePromoMessage,
  updatePromoTargetReference,
  updatePromoTargetTitle,
  addOrUpdatePromoTarget
} from "./promo.js";
import { botApi, editMessage, sendMessage } from "./telegram-bot.js";

const PAGE_SIZE = 8;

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

function clampPage(page, itemCount) {
  const pages = Math.max(1, Math.ceil(itemCount / PAGE_SIZE));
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
  const enabledPromos = promos.filter(item => item.enabled).length;
  const enabledTargets = targets.filter(item => item.active).length;

  const html = [
    "📣 <b>PROMO MANAGER</b>",
    "",
    `Status: ${s.enabled ? "🟢 <b>BERJALAN</b>" : "🔴 <b>STOP</b>"}`,
    `Interval: <b>${esc(formatPromoInterval(s.interval_seconds))}</b>`,
    `Promo: <b>${enabledPromos}/${promos.length}</b> aktif`,
    `Grup/Channel: <b>${enabledTargets}/${targets.length}</b> aktif`,
    `Jadwal berikut: <b>${esc(formatJakartaTime(s.next_run_at))}</b>`,
    `Worker: ${status.workerRunning ? "🟡 sedang mengirim" : "⚪ idle"}`,
    `Scheduler: ${status.schedulerHealthy ? "🟢 otomatis aktif" : status.schedulerInstalled ? "🟡 terpasang, menunggu" : "🔴 belum terpasang"}${status.workerLastSeenAt ? ` · ${esc(formatJakartaTime(status.workerLastSeenAt))}` : ""}`,
    status.lastLog ? `Pengiriman terakhir: <b>${Number(status.lastLog.sent_count || 0)} berhasil</b> · <b>${Number(status.lastLog.failed_count || 0)} gagal</b>` : "Pengiriman terakhir: <b>-</b>",
    "",
    `Akun pengirim: ${status.userSessionConfigured ? "✅ session siap" : "⚠️ belum login"}`,
    "",
    "Pilih menu di bawah. Promo aktif diputar bergantian; pengiriman dilakukan oleh akun Telegram biasa melalui User API."
  ].join("\n");

  const toggleButton = s.enabled
    ? { text: "⏹ Stop", callback_data: "pm:stop" }
    : { text: "▶️ Start", callback_data: "pm:start" };

  return render(chatId, messageId, html, [
    [
      { text: "📝 Menu Promo", callback_data: "pm:promos:0" },
      { text: "🎯 Grup/Channel", callback_data: "pm:targets:0" }
    ],
    [{ text: "⏱ Interval", callback_data: "pm:interval" }],
    [{ text: "🚀 Kirim Sekarang", callback_data: "pm:sendnow" }],
    [toggleButton, { text: "🔄 Refresh", callback_data: "pm:home" }],
    [{ text: "❌ Tutup", callback_data: "pm:close" }]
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

  return render(chatId, messageId, [
    `📝 <b>Promo ${number}</b>`,
    `Status: ${item.enabled ? "✅ Aktif" : "⏸ Nonaktif"}`,
    "",
    `<blockquote>${esc(text)}</blockquote>`
  ].join("\n"), [
    [{
      text: item.enabled ? "⏸ Nonaktifkan" : "✅ Aktifkan",
      callback_data: `pm:promo:toggle:${item.id}`
    }],
    [
      { text: "✏️ Edit Isi", callback_data: `pm:promo:edit:${item.id}` },
      { text: "🗑 Hapus", callback_data: `pm:promo:delete:${item.id}` }
    ],
    [{ text: "⬅️ Daftar Promo", callback_data: `pm:promos:${Math.floor(index / PAGE_SIZE)}` }]
  ]);
}

export async function openPromoTargets(chatId, messageId = null, requestedPage = 0) {
  const items = await listPromoTargets();
  const { current, pages } = clampPage(requestedPage, items.length);
  const start = current * PAGE_SIZE;
  const shown = items.slice(start, start + PAGE_SIZE);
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
  keyboard.push([{ text: "➕ Tambah Grup/Channel", callback_data: "pm:target:add" }]);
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

export async function openPromoInterval(chatId, messageId = null) {
  const status = await getPromoStatus();
  const current = formatPromoInterval(status.settings.interval_seconds);
  return render(chatId, messageId, [
    "⏱ <b>INTERVAL PROMO</b>",
    "",
    `Interval saat ini: <b>${esc(current)}</b>`,
    "Pilih interval global. Setiap interval, akun Telegram pengirim mengirim satu promo berikutnya dalam rotasi ke semua target aktif."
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

    if (state.action === "interval_custom") {
      const seconds = parsePromoInterval(rawText);
      await setPromoInterval(seconds);
      await clearPromoUiState(message.from.id, message.chat.id);
      await openPromoInterval(message.chat.id, state.message_id || null);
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
  if (data === "pm:cancel") {
    await clearPromoUiState(callbackQuery.from.id, chatId);
    await openPromoMenu(chatId, messageId);
    return true;
  }

  let match = data.match(/^pm:promos:(\d+)$/);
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
        "Akun Telegram pengirim harus sudah join dan grup harus mengizinkan akun tersebut mengirim promosi. Bot panel tidak perlu masuk ke grup target.",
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
      "🔗 <b>EDIT TARGET</b>\n\nKirim @username, username, atau link t.me pengganti. Akun sender harus sudah join target baru.\n\nKetik /cancel untuk batal."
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

  await openPromoMenu(chatId, messageId);
  return true;
}
