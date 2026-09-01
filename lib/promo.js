import { getSupabase } from "./supabase.js";
import { sendPlainMessage } from "./telegram-bot.js";
import { PROMO_INTERVAL_LIMITS } from "./promo-interval.js";
export { parsePromoInterval, formatPromoInterval } from "./promo-interval.js";

const { minSeconds: MIN_INTERVAL_SECONDS, maxSeconds: MAX_INTERVAL_SECONDS } = PROMO_INTERVAL_LIMITS;

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function normalizePromoId(id) {
  const numericId = Number.parseInt(String(id || ""), 10);
  if (!Number.isFinite(numericId) || numericId <= 0) {
    throw new Error("ID promosi tidak valid.");
  }
  return numericId;
}

function normalizeChatId(chatId) {
  const value = String(chatId ?? "").trim();
  if (!/^-?\d+$/.test(value)) throw new Error("Chat ID target tidak valid.");
  return value;
}

export async function addPromoMessage(text) {
  const value = String(text || "").trim();
  if (!value) throw new Error("Isi promosi tidak boleh kosong.");
  if (value.length > 4000) throw new Error("Pesan promosi maksimal 4000 karakter.");

  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("promo_messages")
    .insert({ text: value, enabled: true })
    .select("id, text, enabled, created_at, updated_at")
    .single();
  if (error) throw error;
  return data;
}

export async function listPromoMessages() {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("promo_messages")
    .select("id, text, enabled, created_at, updated_at")
    .order("id", { ascending: true });
  if (error) throw error;
  return data || [];
}

export async function getPromoMessage(id) {
  const numericId = normalizePromoId(id);
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("promo_messages")
    .select("id, text, enabled, created_at, updated_at")
    .eq("id", numericId)
    .maybeSingle();
  if (error) throw error;
  return data || null;
}

export async function updatePromoMessage(id, text) {
  const numericId = normalizePromoId(id);
  const value = String(text || "").trim();
  if (!value) throw new Error("Isi promosi tidak boleh kosong.");
  if (value.length > 4000) throw new Error("Pesan promosi maksimal 4000 karakter.");

  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("promo_messages")
    .update({ text: value, updated_at: new Date().toISOString() })
    .eq("id", numericId)
    .select("id, text, enabled, created_at, updated_at")
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("Promo tidak ditemukan.");
  return data;
}

export async function setPromoMessageEnabled(id, enabled) {
  const numericId = normalizePromoId(id);
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("promo_messages")
    .update({ enabled: Boolean(enabled), updated_at: new Date().toISOString() })
    .eq("id", numericId)
    .select("id, text, enabled, created_at, updated_at")
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("Promo tidak ditemukan.");
  return data;
}

export async function deletePromoMessage(id) {
  const numericId = normalizePromoId(id);
  const supabase = getSupabase();
  const { error, count } = await supabase
    .from("promo_messages")
    .delete({ count: "exact" })
    .eq("id", numericId);
  if (error) throw error;
  return count || 0;
}

export async function upsertPromoTarget(chat) {
  const chatId = chat?.id;
  if (!chatId) throw new Error("Chat ID target tidak ditemukan.");
  const type = String(chat?.type || "");
  if (!["group", "supergroup", "channel"].includes(type)) {
    throw new Error("Target harus berupa grup, supergroup, atau channel.");
  }

  const supabase = getSupabase();
  const title = String(chat?.title || chat?.username || chatId).slice(0, 255);
  const username = chat?.username ? String(chat.username).replace(/^@/, "").slice(0, 255) : null;
  const { data, error } = await supabase
    .from("promo_targets")
    .upsert({
      chat_id: chatId,
      title,
      chat_type: type,
      username,
      active: true,
      updated_at: new Date().toISOString()
    }, { onConflict: "chat_id" })
    .select("chat_id, title, chat_type, username, active, created_at, updated_at")
    .single();
  if (error) throw error;
  return data;
}

export async function getPromoTarget(chatId) {
  const value = normalizeChatId(chatId);
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("promo_targets")
    .select("chat_id, title, chat_type, username, active, created_at, updated_at")
    .eq("chat_id", value)
    .maybeSingle();
  if (error) throw error;
  return data || null;
}

export async function updatePromoTargetTitle(chatId, title) {
  const value = normalizeChatId(chatId);
  const cleanTitle = String(title || "").trim();
  if (!cleanTitle) throw new Error("Nama target tidak boleh kosong.");
  if (cleanTitle.length > 255) throw new Error("Nama target maksimal 255 karakter.");

  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("promo_targets")
    .update({ title: cleanTitle, updated_at: new Date().toISOString() })
    .eq("chat_id", value)
    .select("chat_id, title, chat_type, username, active, created_at, updated_at")
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("Target tidak ditemukan.");
  return data;
}

export async function setPromoTargetActive(chatId, active) {
  const value = normalizeChatId(chatId);
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("promo_targets")
    .update({ active: Boolean(active), updated_at: new Date().toISOString() })
    .eq("chat_id", value)
    .select("chat_id, title, chat_type, username, active, created_at, updated_at")
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("Target tidak ditemukan.");
  return data;
}

export async function deletePromoTarget(chatId) {
  const value = normalizeChatId(chatId);
  const supabase = getSupabase();
  const { error, count } = await supabase
    .from("promo_targets")
    .delete({ count: "exact" })
    .eq("chat_id", value);
  if (error) throw error;
  return count || 0;
}

export async function removePromoTarget(chatId) {
  return deletePromoTarget(chatId);
}

export async function listPromoTargets() {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("promo_targets")
    .select("chat_id, title, chat_type, username, active, created_at, updated_at")
    .order("created_at", { ascending: true });
  if (error) throw error;
  return data || [];
}

export async function setPromoInterval(seconds) {
  const value = Number(seconds);
  if (!Number.isFinite(value) || value < MIN_INTERVAL_SECONDS || value > MAX_INTERVAL_SECONDS) {
    throw new Error("Interval di luar batas 60 detik sampai 7 hari.");
  }
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("promo_settings")
    .update({
      interval_seconds: Math.trunc(value),
      next_run_at: new Date(Date.now() + Math.trunc(value) * 1000).toISOString(),
      updated_at: new Date().toISOString()
    })
    .eq("id", 1)
    .select("*")
    .single();
  if (error) throw error;
  return data;
}

export async function setPromoEnabled(enabled) {
  const supabase = getSupabase();

  if (enabled) {
    const [messagesResult, targetsResult] = await Promise.all([
      supabase.from("promo_messages").select("id", { count: "exact", head: true }).eq("enabled", true),
      supabase.from("promo_targets").select("chat_id", { count: "exact", head: true }).eq("active", true)
    ]);
    if (messagesResult.error) throw messagesResult.error;
    if (targetsResult.error) throw targetsResult.error;
    if (!messagesResult.count) throw new Error("Tambahkan minimal 1 promo aktif sebelum Start.");
    if (!targetsResult.count) throw new Error("Tambahkan minimal 1 grup/channel aktif sebelum Start.");
  }

  const patch = {
    enabled: Boolean(enabled),
    updated_at: new Date().toISOString()
  };
  if (enabled) patch.next_run_at = new Date().toISOString();

  const { data, error } = await supabase
    .from("promo_settings")
    .update(patch)
    .eq("id", 1)
    .select("*")
    .single();
  if (error) throw error;
  return data;
}

export async function getPromoStatus() {
  const supabase = getSupabase();
  const [settingsResult, messagesResult, targetsResult, logResult] = await Promise.all([
    supabase.from("promo_settings").select("*").eq("id", 1).single(),
    supabase.from("promo_messages").select("id", { count: "exact", head: true }).eq("enabled", true),
    supabase.from("promo_targets").select("chat_id", { count: "exact", head: true }).eq("active", true),
    supabase.from("promo_run_logs").select("*").order("created_at", { ascending: false }).limit(1).maybeSingle()
  ]);

  if (settingsResult.error) throw settingsResult.error;
  if (messagesResult.error) throw messagesResult.error;
  if (targetsResult.error) throw targetsResult.error;
  if (logResult.error) throw logResult.error;

  return {
    settings: settingsResult.data,
    messageCount: messagesResult.count || 0,
    targetCount: targetsResult.count || 0,
    lastLog: logResult.data || null
  };
}

export async function setPromoUiState(userId, chatId, action, entityId = null, messageId = null) {
  if (!userId || !chatId || !action) throw new Error("State menu promo tidak valid.");
  const supabase = getSupabase();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 15 * 60 * 1000).toISOString();
  const { data, error } = await supabase
    .from("promo_ui_states")
    .upsert({
      telegram_user_id: userId,
      chat_id: chatId,
      action: String(action),
      entity_id: entityId == null ? null : String(entityId),
      message_id: messageId == null ? null : messageId,
      expires_at: expiresAt,
      updated_at: now.toISOString()
    }, { onConflict: "telegram_user_id,chat_id" })
    .select("telegram_user_id, chat_id, action, entity_id, message_id, expires_at")
    .single();
  if (error) throw error;
  return data;
}

export async function getPromoUiState(userId, chatId) {
  if (!userId || !chatId) return null;
  const supabase = getSupabase();
  const now = new Date().toISOString();
  const { data, error } = await supabase
    .from("promo_ui_states")
    .select("telegram_user_id, chat_id, action, entity_id, message_id, expires_at")
    .eq("telegram_user_id", userId)
    .eq("chat_id", chatId)
    .gt("expires_at", now)
    .maybeSingle();
  if (error) throw error;
  return data || null;
}

export async function clearPromoUiState(userId, chatId) {
  if (!userId || !chatId) return 0;
  const supabase = getSupabase();
  const { error, count } = await supabase
    .from("promo_ui_states")
    .delete({ count: "exact" })
    .eq("telegram_user_id", userId)
    .eq("chat_id", chatId);
  if (error) throw error;
  return count || 0;
}

async function claimPromoRun() {
  const supabase = getSupabase();
  const { data, error } = await supabase.rpc("claim_promo_run");
  if (error) throw error;
  return Array.isArray(data) && data.length ? data[0] : null;
}

async function writeRunLog(payload) {
  const supabase = getSupabase();
  const { error } = await supabase.from("promo_run_logs").insert(payload);
  if (error) console.error("promo_run_logs insert failed:", error);
}

export async function runPromoOnce() {
  const claim = await claimPromoRun();
  if (!claim) {
    return { ok: true, due: false };
  }

  const supabase = getSupabase();
  const [{ data: messages, error: messageError }, { data: targets, error: targetError }] = await Promise.all([
    supabase.from("promo_messages").select("id, text").eq("enabled", true).order("id", { ascending: true }),
    supabase.from("promo_targets").select("chat_id, title").eq("active", true).order("created_at", { ascending: true })
  ]);
  if (messageError) throw messageError;
  if (targetError) throw targetError;

  const activeMessages = messages || [];
  const activeTargets = targets || [];
  const cursor = Number(claim.run_cursor || 0);

  if (!activeMessages.length || !activeTargets.length) {
    await writeRunLog({
      scheduled_at: claim.run_scheduled_at,
      promo_message_id: null,
      target_count: activeTargets.length,
      sent_count: 0,
      failed_count: 0,
      details: {
        skipped: true,
        reason: !activeMessages.length ? "no_messages" : "no_targets"
      }
    });
    return {
      ok: true,
      due: true,
      skipped: true,
      reason: !activeMessages.length ? "no_messages" : "no_targets"
    };
  }

  const promo = activeMessages[((cursor % activeMessages.length) + activeMessages.length) % activeMessages.length];
  const delayMs = Math.max(250, Math.min(2000, Number(process.env.PROMO_SEND_DELAY_MS || 500)));
  const failures = [];
  let sent = 0;

  for (const target of activeTargets) {
    try {
      await sendPlainMessage(target.chat_id, promo.text);
      sent += 1;
    } catch (error) {
      failures.push({
        chat_id: target.chat_id,
        title: target.title,
        error: String(error?.message || error).slice(0, 500)
      });
    }
    if (activeTargets.length > 1) await sleep(delayMs);
  }

  await writeRunLog({
    scheduled_at: claim.run_scheduled_at,
    promo_message_id: promo.id,
    target_count: activeTargets.length,
    sent_count: sent,
    failed_count: failures.length,
    details: { failures }
  });

  return {
    ok: failures.length === 0,
    due: true,
    promoMessageId: promo.id,
    targetCount: activeTargets.length,
    sentCount: sent,
    failedCount: failures.length,
    failures
  };
}
