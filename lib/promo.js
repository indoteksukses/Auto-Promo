import { getSupabase } from "./supabase.js";
import {
  applyDelayJitterMs,
  applyIntervalJitter,
  canSenderAutoJoinNow,
  findDuplicatePromoTarget,
  formatActiveHours,
  isWithinActiveHours,
  jakartaDateKey,
  normalizeAutoJoinDailyLimit,
  normalizeAutoJoinIntervalSeconds,
  normalizeJitterPercent,
  normalizePromoSendDelayMs,
  PROMO_INTERVAL_LIMITS,
  remainingDailyJoins,
  resolvePromoSendDelayMs
} from "./promo-interval.js";
import {
  connectPromoSender,
  getPromoSenderSummary,
  listAvailablePromoSenders,
  markPromoSenderFailure,
  markPromoSenderSuccess,
  senderCooldownSeconds,
  senderDisplayName,
  senderIsDue,
  senderIsReady,
  senderNextWaitSeconds
} from "./senders.js";
import {
  buildPerSenderAwareAssignments,
  normalizePromoSendMode,
  normalizeSenderRotationMode,
  normalizeTargetsPerRun,
  parseTargetsPerRun,
  PROMO_SEND_MODES,
  rotationCursorIndex
} from "./sender-rotation.js";
import {
  describeMtprotoError,
  joinPromoTargetWithClient,
  resolvePromoTargetWithClient,
  sendPromoToTarget,
  telegramRateLimitInfo,
  telegramSessionInvalid
} from "./userbot.js";

export {
  normalizePromoSendMode,
  normalizeTargetsPerRun,
  parseTargetsPerRun,
  PROMO_SEND_MODES
} from "./sender-rotation.js";
export {
  parsePromoInterval,
  formatPromoInterval,
  parseActiveHours,
  formatActiveHours,
  parseJitterPercent,
  normalizeJitterPercent,
  parseAutoJoinDailyLimit,
  normalizeAutoJoinDailyLimit,
  parseAutoJoinInterval,
  normalizeAutoJoinIntervalSeconds
} from "./promo-interval.js";

const { minSeconds: MIN_INTERVAL_SECONDS, maxSeconds: MAX_INTERVAL_SECONDS } = PROMO_INTERVAL_LIMITS;
const TARGET_COLUMNS = "id, target_ref, peer_id, title, chat_type, username, active, last_sent_at, last_error, last_sender_id, last_sender_label, created_at, updated_at";

export function getPublicBaseUrl() {
  const explicit = String(process.env.BASE_URL || "").trim();
  if (explicit) return explicit.replace(/\/+$/, "");
  const production = String(process.env.VERCEL_PROJECT_PRODUCTION_URL || "").trim();
  if (production) return `https://${production.replace(/^https?:\/\//, "").replace(/\/+$/, "")}`;
  const fallback = String(process.env.VERCEL_URL || "").trim();
  if (fallback) return `https://${fallback.replace(/^https?:\/\//, "").replace(/\/+$/, "")}`;
  return "";
}

export async function ensurePromoScheduler() {
  const baseUrl = getPublicBaseUrl();
  const setupKey = String(process.env.WEBHOOK_SETUP_KEY || "").trim();
  if (!baseUrl) throw new Error("BASE_URL/domain Vercel tidak terdeteksi. Isi BASE_URL lalu Redeploy.");
  if (!setupKey) throw new Error("WEBHOOK_SETUP_KEY belum diisi di Vercel.");
  const supabase = getSupabase();
  const { data, error } = await supabase.rpc("install_promo_scheduler", {
    p_worker_url: `${baseUrl}/api/promo-worker`,
    p_scheduler_key: setupKey
  });
  if (error) {
    const msg = String(error.message || "");
    if (/install_promo_scheduler|function .* does not exist|schema cache/i.test(msg)) {
      throw new Error("Scheduler Supabase belum terpasang. Jalankan SUPABASE_REPAIR_v3.0.sql, lalu tekan Start lagi.");
    }
    throw error;
  }
  return data || { ok: true };
}

export async function triggerPromoWorkerNow() {
  const supabase = getSupabase();
  const now = new Date().toISOString();
  const { error: scheduleError } = await supabase.from("promo_settings").update({
    next_run_at: now,
    updated_at: now
  }).eq("id", 1);
  if (scheduleError) throw scheduleError;
  const { data, error } = await supabase.rpc("trigger_promo_worker_now");
  if (error) {
    const msg = String(error.message || "");
    if (/trigger_promo_worker_now|function .* does not exist|schema cache/i.test(msg)) {
      throw new Error("Fitur Kirim Sekarang belum terpasang. Jalankan SUPABASE_REPAIR_v3.0.sql.");
    }
    throw error;
  }
  return data || { ok: true };
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function normalizePositiveId(id, label = "ID") {
  const value = String(id || "").trim();
  if (!/^\d+$/.test(value) || value === "0") throw new Error(`${label} tidak valid.`);
  return value;
}

export async function addPromoMessage(text) {
  const value = String(text || "").trim();
  if (!value) throw new Error("Isi promosi tidak boleh kosong.");
  if (value.length > 4000) throw new Error("Pesan promosi maksimal 4000 karakter.");
  const supabase = getSupabase();
  const { data, error } = await supabase.from("promo_messages").insert({ text: value, enabled: true }).select("id, text, enabled, created_at, updated_at").single();
  if (error) throw error;
  return data;
}

export async function listPromoMessages() {
  const supabase = getSupabase();
  const { data, error } = await supabase.from("promo_messages").select("id, text, enabled, created_at, updated_at").order("id", { ascending: true });
  if (error) throw error;
  return data || [];
}

export async function getPromoMessage(id) {
  const numericId = normalizePositiveId(id, "ID promosi");
  const supabase = getSupabase();
  const { data, error } = await supabase.from("promo_messages").select("id, text, enabled, created_at, updated_at").eq("id", numericId).maybeSingle();
  if (error) throw error;
  return data || null;
}

export async function updatePromoMessage(id, text) {
  const numericId = normalizePositiveId(id, "ID promosi");
  const value = String(text || "").trim();
  if (!value) throw new Error("Isi promosi tidak boleh kosong.");
  if (value.length > 4000) throw new Error("Pesan promosi maksimal 4000 karakter.");
  const supabase = getSupabase();
  const { data, error } = await supabase.from("promo_messages").update({ text: value, updated_at: new Date().toISOString() }).eq("id", numericId).select("id, text, enabled, created_at, updated_at").maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("Promo tidak ditemukan.");
  return data;
}

export async function setPromoMessageEnabled(id, enabled) {
  const numericId = normalizePositiveId(id, "ID promosi");
  const supabase = getSupabase();
  const { data, error } = await supabase.from("promo_messages").update({ enabled: Boolean(enabled), updated_at: new Date().toISOString() }).eq("id", numericId).select("id, text, enabled, created_at, updated_at").maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("Promo tidak ditemukan.");
  return data;
}

export async function deletePromoMessage(id) {
  const numericId = normalizePositiveId(id, "ID promosi");
  const supabase = getSupabase();
  const { error, count } = await supabase.from("promo_messages").delete({ count: "exact" }).eq("id", numericId);
  if (error) throw error;
  return count || 0;
}

async function resolveTargetWithAvailableSender(rawReference) {
  const senders = await listAvailablePromoSenders();
  const ready = senders.filter(sender => senderIsReady(sender));
  if (!ready.length) throw new Error("Tidak ada akun pengirim aktif yang siap untuk memeriksa target.");

  const errors = [];
  for (const sender of ready) {
    let client;
    try {
      const connected = await connectPromoSender(sender);
      client = connected.client;
      const target = await resolvePromoTargetWithClient(client, rawReference);
      return { ...target, resolved_by_sender: senderDisplayName(sender) };
    } catch (error) {
      errors.push(`${senderDisplayName(sender)}: ${describeMtprotoError(error)}`);
    } finally {
      try { if (client) await client.disconnect(); } catch {}
    }
  }
  throw new Error(`Target tidak dapat diakses oleh akun aktif. ${errors.slice(0, 3).join(" | ")}`);
}

export async function addOrUpdatePromoTarget(rawReference) {
  const resolved = await resolveTargetWithAvailableSender(rawReference);
  const existingTargets = await listPromoTargets();
  const duplicate = findDuplicatePromoTarget(existingTargets, resolved);
  if (duplicate) {
    const label = duplicate.title || duplicate.target_ref;
    const statusLabel = duplicate.active ? "aktif" : "nonaktif";
    throw new Error(`Grup/channel "${label}" (${duplicate.target_ref}) sudah terdaftar di bot (ID #${duplicate.id}, status ${statusLabel}) dan tidak ditambahkan lagi.`);
  }

  const supabase = getSupabase();
  const now = new Date().toISOString();
  const { data, error } = await supabase.from("promo_targets").insert({
    target_ref: resolved.target_ref,
    peer_id: resolved.peer_id,
    title: resolved.title,
    chat_type: resolved.chat_type,
    username: resolved.username,
    active: true,
    last_error: null,
    updated_at: now
  }).select(TARGET_COLUMNS).single();
  if (error) throw error;
  return data;
}

export async function getPromoTarget(id) {
  const numericId = normalizePositiveId(id, "ID target");
  const supabase = getSupabase();
  const { data, error } = await supabase.from("promo_targets").select(TARGET_COLUMNS).eq("id", numericId).maybeSingle();
  if (error) throw error;
  return data || null;
}

export async function updatePromoTargetReference(id, rawReference) {
  const numericId = normalizePositiveId(id, "ID target");
  const resolved = await resolveTargetWithAvailableSender(rawReference);
  const existingTargets = await listPromoTargets();
  const duplicate = findDuplicatePromoTarget(existingTargets, resolved, numericId);
  if (duplicate) {
    const label = duplicate.title || duplicate.target_ref;
    throw new Error(`Grup/channel "${label}" (${duplicate.target_ref}) sudah terdaftar di bot (ID #${duplicate.id}).`);
  }
  const supabase = getSupabase();
  const { data, error } = await supabase.from("promo_targets").update({
    target_ref: resolved.target_ref,
    peer_id: resolved.peer_id,
    title: resolved.title,
    chat_type: resolved.chat_type,
    username: resolved.username,
    last_error: null,
    updated_at: new Date().toISOString()
  }).eq("id", numericId).select(TARGET_COLUMNS).maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("Target tidak ditemukan.");
  return data;
}

export async function updatePromoTargetTitle(id, title) {
  const numericId = normalizePositiveId(id, "ID target");
  const cleanTitle = String(title || "").trim();
  if (!cleanTitle) throw new Error("Nama target tidak boleh kosong.");
  if (cleanTitle.length > 255) throw new Error("Nama target maksimal 255 karakter.");
  const supabase = getSupabase();
  const { data, error } = await supabase.from("promo_targets").update({ title: cleanTitle, updated_at: new Date().toISOString() }).eq("id", numericId).select(TARGET_COLUMNS).maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("Target tidak ditemukan.");
  return data;
}

export async function setPromoTargetActive(id, active) {
  const numericId = normalizePositiveId(id, "ID target");
  const supabase = getSupabase();
  const { data, error } = await supabase.from("promo_targets").update({ active: Boolean(active), updated_at: new Date().toISOString() }).eq("id", numericId).select(TARGET_COLUMNS).maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("Target tidak ditemukan.");
  return data;
}

export async function deletePromoTarget(id) {
  const numericId = normalizePositiveId(id, "ID target");
  const supabase = getSupabase();
  const { error, count } = await supabase.from("promo_targets").delete({ count: "exact" }).eq("id", numericId);
  if (error) throw error;
  return count || 0;
}

export async function listPromoTargets() {
  const supabase = getSupabase();
  const { data, error } = await supabase.from("promo_targets").select(TARGET_COLUMNS).order("created_at", { ascending: true });
  if (error) throw error;
  return data || [];
}

export async function setPromoInterval(seconds) {
  const value = Number(seconds);
  if (!Number.isFinite(value) || value < MIN_INTERVAL_SECONDS || value > MAX_INTERVAL_SECONDS) {
    throw new Error("Interval di luar batas 60 detik sampai 7 hari.");
  }
  const supabase = getSupabase();
  const { data, error } = await supabase.from("promo_settings").update({
    interval_seconds: Math.trunc(value),
    next_run_at: new Date(Date.now() + Math.trunc(value) * 1000).toISOString(),
    updated_at: new Date().toISOString()
  }).eq("id", 1).select("*").single();
  if (error) throw error;
  return data;
}

export async function setSenderRotationMode(mode) {
  const normalized = normalizeSenderRotationMode(mode);
  const supabase = getSupabase();
  const { data, error } = await supabase.from("promo_settings").update({
    sender_rotation_mode: normalized,
    updated_at: new Date().toISOString()
  }).eq("id", 1).select("*").single();
  if (error) throw error;
  return data;
}

export async function setPromoSendMode(mode) {
  const normalized = normalizePromoSendMode(mode);
  const targetsPerRun = normalized === PROMO_SEND_MODES.ONE_BY_ONE ? 1 : 0;
  const supabase = getSupabase();
  const { data, error } = await supabase.from("promo_settings").update({
    send_mode: normalized,
    targets_per_run: targetsPerRun,
    updated_at: new Date().toISOString()
  }).eq("id", 1).select("*").single();
  if (error) throw error;
  return data;
}

export async function setPromoTargetsPerRun(count) {
  const normalized = normalizeTargetsPerRun(count, PROMO_SEND_MODES.BATCH);
  const sendMode = normalized > 0 ? PROMO_SEND_MODES.ONE_BY_ONE : PROMO_SEND_MODES.BATCH;
  const supabase = getSupabase();
  const { data, error } = await supabase.from("promo_settings").update({
    send_mode: sendMode,
    targets_per_run: normalized,
    updated_at: new Date().toISOString()
  }).eq("id", 1).select("*").single();
  if (error) throw error;
  return data;
}

export async function setPromoActiveHours(startMinute, endMinute) {
  const clear = startMinute === null || startMinute === undefined || endMinute === null || endMinute === undefined;
  let start = null;
  let end = null;
  if (!clear) {
    start = Math.trunc(Number(startMinute));
    end = Math.trunc(Number(endMinute));
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= 1440 || end < 0 || end >= 1440 || start === end) {
      throw new Error("Jam aktif tidak valid. Contoh: 08:00-22:00 atau off.");
    }
  }
  const supabase = getSupabase();
  const { data, error } = await supabase.from("promo_settings").update({
    active_start_minute: start,
    active_end_minute: end,
    updated_at: new Date().toISOString()
  }).eq("id", 1).select("*").single();
  if (error) throw error;
  return data;
}

export async function setPromoJitterPercent(percent) {
  const normalized = normalizeJitterPercent(percent);
  const supabase = getSupabase();
  const { data, error } = await supabase.from("promo_settings").update({
    jitter_percent: normalized,
    updated_at: new Date().toISOString()
  }).eq("id", 1).select("*").single();
  if (error) throw error;
  return data;
}

export async function setPromoAutoJoinDailyLimit(limit) {
  const normalized = normalizeAutoJoinDailyLimit(limit);
  const supabase = getSupabase();
  const { data, error } = await supabase.from("promo_settings").update({
    auto_join_daily_limit: normalized,
    updated_at: new Date().toISOString()
  }).eq("id", 1).select("*").single();
  if (error) throw error;
  return data;
}

export async function setPromoAutoJoinInterval(seconds) {
  const normalized = normalizeAutoJoinIntervalSeconds(seconds);
  const supabase = getSupabase();
  const { data, error } = await supabase.from("promo_settings").update({
    auto_join_interval_seconds: normalized,
    auto_join_daily_limit: 0,
    updated_at: new Date().toISOString()
  }).eq("id", 1).select("*").single();
  if (error) throw error;
  return data;
}

export async function setPromoEnabled(enabled) {
  const supabase = getSupabase();
  if (enabled) {
    const senders = await listAvailablePromoSenders();
    const readySenders = senders.filter(sender => senderIsReady(sender));
    if (!senders.length) {
      throw new Error("Tambahkan minimal 1 akun Telegram pengirim sebelum Start.");
    }
    if (!readySenders.length) {
      const waits = senders.map(sender => senderCooldownSeconds(sender)).filter(Boolean);
      if (waits.length) throw new Error(`Semua akun sedang cooldown. Coba lagi setelah sekitar ${Math.min(...waits)} detik.`);
      throw new Error("Tidak ada akun pengirim yang siap. Periksa atau aktifkan akun dari menu Akun Pengirim.");
    }

    const [messagesResult, targetsResult] = await Promise.all([
      supabase.from("promo_messages").select("id", { count: "exact", head: true }).eq("enabled", true),
      supabase.from("promo_targets").select("id", { count: "exact", head: true }).eq("active", true)
    ]);
    if (messagesResult.error) throw messagesResult.error;
    if (targetsResult.error) throw targetsResult.error;
    if (!messagesResult.count) throw new Error("Tambahkan minimal 1 promo aktif sebelum Start.");
    if (!targetsResult.count) throw new Error("Tambahkan minimal 1 grup/channel aktif sebelum Start.");
    await ensurePromoScheduler();
  }

  const patch = { enabled: Boolean(enabled), updated_at: new Date().toISOString() };
  if (enabled) patch.next_run_at = new Date().toISOString();
  const { data, error } = await supabase.from("promo_settings").update(patch).eq("id", 1).select("*").single();
  if (error) throw error;
  return data;
}

export async function getPromoStatus() {
  const supabase = getSupabase();
  const [settingsResult, messagesResult, targetsResult, logResult, schedulerResult, senderSummary] = await Promise.all([
    supabase.from("promo_settings").select("*").eq("id", 1).single(),
    supabase.from("promo_messages").select("id", { count: "exact", head: true }).eq("enabled", true),
    supabase.from("promo_targets").select("id", { count: "exact", head: true }).eq("active", true),
    supabase.from("promo_run_logs").select("*").order("created_at", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("promo_scheduler_config").select("id, enabled, worker_url, installed_at, updated_at").eq("id", 1).maybeSingle(),
    getPromoSenderSummary()
  ]);
  if (settingsResult.error) throw settingsResult.error;
  if (messagesResult.error) throw messagesResult.error;
  if (targetsResult.error) throw targetsResult.error;
  if (logResult.error) throw logResult.error;
  const schedulerConfig = schedulerResult.error ? null : schedulerResult.data;
  const settings = settingsResult.data;
  const lockUntil = settings?.run_lock_until ? new Date(settings.run_lock_until).getTime() : 0;
  return {
    settings,
    messageCount: messagesResult.count || 0,
    targetCount: targetsResult.count || 0,
    lastLog: logResult.data || null,
    senderSummary,
    userSessionConfigured: senderSummary.readyCount > 0,
    workerRunning: Boolean(settings?.run_token && Number.isFinite(lockUntil) && lockUntil > Date.now()),
    workerLastSeenAt: settings?.worker_last_seen_at || null,
    workerLastResult: settings?.worker_last_result || null,
    workerLastDetail: settings?.worker_last_detail || null,
    schedulerInstalled: Boolean(schedulerConfig?.enabled && schedulerConfig?.worker_url),
    schedulerConfig,
    schedulerHealthy: Boolean(settings?.worker_last_seen_at && (Date.now() - new Date(settings.worker_last_seen_at).getTime()) < 3 * 60 * 1000)
  };
}

export async function recordWorkerHeartbeat(result = {}) {
  const supabase = getSupabase();
  const now = new Date().toISOString();
  const detail = {
    due: result?.due ?? null,
    ok: result?.ok ?? null,
    sentCount: Number(result?.sentCount || 0),
    failedCount: Number(result?.failedCount || 0),
    targetCount: Number(result?.targetCount || 0),
    senderCount: Number(result?.senderCount || 0),
    rotationMode: result?.rotationMode || null,
    reason: result?.reason || null,
    stopReason: result?.stopReason || null
  };
  const workerResult = result?.ok === false
    ? "error"
    : result?.due === true
      ? "sent"
      : "idle";
  const { error } = await supabase.from("promo_settings").update({
    worker_last_seen_at: now,
    worker_last_result: workerResult,
    worker_last_detail: detail,
    updated_at: now
  }).eq("id", 1);
  if (error) throw error;
  return { worker_last_seen_at: now, worker_last_result: workerResult, worker_last_detail: detail };
}

export async function setPromoUiState(userId, chatId, action, entityId = null, messageId = null) {
  if (!userId || !chatId || !action) throw new Error("State menu promo tidak valid.");
  const supabase = getSupabase();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 15 * 60 * 1000).toISOString();
  const { data, error } = await supabase.from("promo_ui_states").upsert({
    telegram_user_id: userId,
    chat_id: chatId,
    action: String(action),
    entity_id: entityId == null ? null : String(entityId),
    message_id: messageId == null ? null : messageId,
    expires_at: expiresAt,
    updated_at: now.toISOString()
  }, { onConflict: "telegram_user_id,chat_id" }).select("telegram_user_id, chat_id, action, entity_id, message_id, expires_at").single();
  if (error) throw error;
  return data;
}

export async function getPromoUiState(userId, chatId) {
  if (!userId || !chatId) return null;
  const supabase = getSupabase();
  const now = new Date().toISOString();
  const { data, error } = await supabase.from("promo_ui_states").select("telegram_user_id, chat_id, action, entity_id, message_id, expires_at").eq("telegram_user_id", userId).eq("chat_id", chatId).gt("expires_at", now).maybeSingle();
  if (error) throw error;
  return data || null;
}

export async function clearPromoUiState(userId, chatId) {
  if (!userId || !chatId) return 0;
  const supabase = getSupabase();
  const { error, count } = await supabase.from("promo_ui_states").delete({ count: "exact" }).eq("telegram_user_id", userId).eq("chat_id", chatId);
  if (error) throw error;
  return count || 0;
}

async function claimPromoRun() {
  const supabase = getSupabase();
  const { data, error } = await supabase.rpc("claim_promo_run");
  if (error) throw error;
  return Array.isArray(data) && data.length ? data[0] : null;
}

async function completePromoRun(runToken) {
  if (!runToken) return false;
  const supabase = getSupabase();
  const { data, error } = await supabase.rpc("complete_promo_run", { p_run_token: runToken });
  if (error) throw error;
  return Boolean(data);
}

async function deferPromoRun(seconds) {
  const waitSeconds = Math.max(60, Math.min(7 * 24 * 60 * 60, Math.ceil(Number(seconds) || 60)));
  const supabase = getSupabase();
  const { error } = await supabase.from("promo_settings").update({
    next_run_at: new Date(Date.now() + waitSeconds * 1000).toISOString(),
    updated_at: new Date().toISOString()
  }).eq("id", 1);
  if (error) throw error;
  return waitSeconds;
}

async function writeRunLog(payload) {
  const supabase = getSupabase();
  const { error } = await supabase.from("promo_run_logs").insert(payload);
  if (error) console.error("promo_run_logs insert failed:", error);
}

function senderLogSnapshot(sender, telegramUser = null) {
  return {
    id: sender?.legacy ? null : sender?.id || null,
    legacy: Boolean(sender?.legacy),
    label: senderDisplayName(sender),
    telegram_user_id: String(telegramUser?.id || sender?.telegram_user_id || "") || null,
    username: telegramUser?.username || sender?.username || null
  };
}

async function markTargetSuccess(id, sender) {
  const supabase = getSupabase();
  const { error } = await supabase.from("promo_targets").update({
    last_sent_at: new Date().toISOString(),
    last_error: null,
    last_sender_id: sender?.legacy ? null : sender?.id || null,
    last_sender_label: senderDisplayName(sender).slice(0, 80),
    updated_at: new Date().toISOString()
  }).eq("id", id);
  if (error) throw error;
}

async function markTargetFailure(id, message, sender) {
  const supabase = getSupabase();
  const { error } = await supabase.from("promo_targets").update({
    last_error: `[${senderDisplayName(sender)}] ${String(message || "")}`.slice(0, 500),
    last_sender_id: sender?.legacy ? null : sender?.id || null,
    last_sender_label: senderDisplayName(sender).slice(0, 80),
    updated_at: new Date().toISOString()
  }).eq("id", id);
  if (error) throw error;
}

async function stopForMissingSenders(claim, activeTargets, reason, detail = {}) {
  await setPromoEnabled(false);
  await writeRunLog({
    scheduled_at: claim.run_scheduled_at,
    promo_message_id: null,
    target_count: activeTargets.length,
    sent_count: 0,
    failed_count: 0,
    details: { skipped: true, reason, automation_stopped: true, ...detail }
  });
  return { ok: false, due: true, skipped: true, reason, targetCount: activeTargets.length, sentCount: 0, failedCount: 0 };
}

export async function runPromoOnce() {
  const claim = await claimPromoRun();
  if (!claim) return { ok: true, due: false };

  const runToken = claim.run_token || null;
  const supabase = getSupabase();
  const connections = new Map();
  let promo = null;
  let activeTargets = [];
  let availableSenders = [];
  let sent = 0;
  const failures = [];
  const metadataWarnings = [];
  const sentBySender = new Map();
  let stoppedEarly = false;
  let stopReason = null;
  let deferredSeconds = null;
  let rotationMode = normalizeSenderRotationMode(claim.run_sender_rotation_mode);

  function addMetadataWarning(stage, target, sender, error) {
    const warning = {
      stage,
      target_id: target?.id || null,
      sender_id: sender?.legacy ? null : sender?.id || null,
      error: String(error?.message || error || "metadata update failed").slice(0, 500)
    };
    metadataWarnings.push(warning);
    console.error(`promo metadata warning (${stage}):`, error);
  }

  async function connectionFor(sender) {
    const key = String(sender?.id || sender?.telegram_user_id || senderDisplayName(sender));
    if (connections.has(key)) {
      const cached = connections.get(key);
      if (cached.error) throw cached.error;
      return cached;
    }
    try {
      const connected = await connectPromoSender(sender);
      const entry = { ...connected, sender };
      connections.set(key, entry);
      return entry;
    } catch (error) {
      connections.set(key, { error, sender });
      throw error;
    }
  }

  try {
    const [
      { data: messages, error: messageError },
      { data: targets, error: targetError },
      { data: scheduleSettings, error: scheduleSettingsError }
    ] = await Promise.all([
      supabase.from("promo_messages").select("id, text").eq("enabled", true).order("id", { ascending: true }),
      supabase.from("promo_targets").select("id, target_ref, peer_id, title, username").eq("active", true).order("created_at", { ascending: true }),
      supabase.from("promo_settings").select("active_start_minute, active_end_minute, jitter_percent, auto_join_daily_limit, auto_join_interval_seconds, send_mode, targets_per_run, target_cursor").eq("id", 1).maybeSingle()
    ]);
    if (messageError) throw messageError;
    if (targetError) throw targetError;
    const activeStartMinute = scheduleSettingsError ? null : scheduleSettings?.active_start_minute ?? null;
    const activeEndMinute = scheduleSettingsError ? null : scheduleSettings?.active_end_minute ?? null;
    const jitterPercent = scheduleSettingsError ? 0 : normalizeJitterPercent(scheduleSettings?.jitter_percent);
    const autoJoinDailyLimit = scheduleSettingsError ? 0 : normalizeAutoJoinDailyLimit(scheduleSettings?.auto_join_daily_limit);
    const autoJoinIntervalSeconds = scheduleSettingsError ? 0 : normalizeAutoJoinIntervalSeconds(scheduleSettings?.auto_join_interval_seconds);
    const sendMode = scheduleSettingsError ? PROMO_SEND_MODES.BATCH : normalizePromoSendMode(scheduleSettings?.send_mode);
    const targetsPerRun = scheduleSettingsError ? 0 : normalizeTargetsPerRun(scheduleSettings?.targets_per_run, sendMode);
    const targetCursor = scheduleSettingsError ? 0 : Number(scheduleSettings?.target_cursor || 0);

    const activeMessages = messages || [];
    activeTargets = targets || [];
    const messageCursor = claim.run_cursor || 0;
    const senderCursor = claim.run_sender_cursor ?? messageCursor;

    const nowMs = Date.now();
    if (!isWithinActiveHours(nowMs, activeStartMinute, activeEndMinute)) {
      const activeHoursLabel = formatActiveHours(activeStartMinute, activeEndMinute);
      await writeRunLog({
        scheduled_at: claim.run_scheduled_at,
        promo_message_id: null,
        target_count: activeTargets.length,
        sent_count: 0,
        failed_count: 0,
        details: { skipped: true, reason: "outside_active_hours", active_hours: activeHoursLabel }
      });
      return {
        ok: true,
        due: false,
        skipped: true,
        reason: "outside_active_hours",
        activeHours: activeHoursLabel,
        targetCount: activeTargets.length,
        sentCount: 0,
        failedCount: 0
      };
    }

    if (!activeMessages.length || !activeTargets.length) {
      await writeRunLog({
        scheduled_at: claim.run_scheduled_at,
        promo_message_id: null,
        target_count: activeTargets.length,
        sent_count: 0,
        failed_count: 0,
        details: { skipped: true, reason: !activeMessages.length ? "no_messages" : "no_targets" }
      });
      return { ok: true, due: true, skipped: true, reason: !activeMessages.length ? "no_messages" : "no_targets" };
    }

    availableSenders = await listAvailablePromoSenders();
    if (!availableSenders.length) {
      return await stopForMissingSenders(claim, activeTargets, "no_senders");
    }

    const readySenders = availableSenders.filter(sender => senderIsReady(sender, nowMs));
    if (!readySenders.length) {
      const waits = availableSenders.map(sender => senderCooldownSeconds(sender, nowMs)).filter(Boolean);
      if (waits.length) {
        deferredSeconds = await deferPromoRun(Math.min(...waits));
        await writeRunLog({
          scheduled_at: claim.run_scheduled_at,
          promo_message_id: null,
          target_count: activeTargets.length,
          sent_count: 0,
          failed_count: 0,
          details: { skipped: true, reason: "all_senders_cooling_down", deferred_seconds: deferredSeconds }
        });
        return {
          ok: false,
          due: true,
          skipped: true,
          reason: "all_senders_cooling_down",
          deferredSeconds,
          senderCount: availableSenders.length,
          targetCount: activeTargets.length,
          sentCount: 0,
          failedCount: 0
        };
      }
      return await stopForMissingSenders(claim, activeTargets, "no_ready_senders");
    }

    const scheduledMs = claim.run_scheduled_at ? new Date(claim.run_scheduled_at).getTime() : NaN;
    const globalDue = !Number.isFinite(scheduledMs) || scheduledMs <= nowMs;
    const dueSenders = readySenders.filter(sender => senderIsDue(sender, nowMs, globalDue));
    if (!dueSenders.length) {
      const nextWaits = readySenders.map(sender => senderNextWaitSeconds(sender, nowMs)).filter(Boolean);
      await writeRunLog({
        scheduled_at: claim.run_scheduled_at,
        promo_message_id: null,
        target_count: activeTargets.length,
        sent_count: 0,
        failed_count: 0,
        details: {
          skipped: true,
          reason: "no_due_senders",
          next_wait_seconds: nextWaits.length ? Math.min(...nextWaits) : null
        }
      });
      return {
        ok: true,
        due: false,
        skipped: true,
        reason: "no_due_senders",
        senderCount: readySenders.length,
        targetCount: activeTargets.length,
        sentCount: 0,
        failedCount: 0
      };
    }

    promo = activeMessages[rotationCursorIndex(messageCursor, activeMessages.length)];
    rotationMode = normalizeSenderRotationMode(claim.run_sender_rotation_mode);
    const plan = buildPerSenderAwareAssignments(activeTargets, dueSenders, {
      globalTargetsPerRun: targetsPerRun,
      globalTargetCursor: targetCursor,
      senderCursor,
      rotationMode
    });
    const assignments = plan.assignments;
    const nextTargetCursor = plan.nextGlobalTargetCursor;
    const senderCursorUpdates = plan.senderCursorUpdates || [];
    const delayMs = normalizePromoSendDelayMs(process.env.PROMO_SEND_DELAY_MS);
    const autoJoinResults = [];

    if ((autoJoinIntervalSeconds > 0 || autoJoinDailyLimit > 0) && activeTargets.length) {
      const dbSenders = readySenders.filter(sender => !sender.legacy && sender.id);
      if (dbSenders.length) {
        const todayKey = jakartaDateKey(nowMs);
        const senderIds = dbSenders.map(sender => sender.id);
        const { data: existingJoins, error: joinsError } = await supabase
          .from("promo_sender_joins")
          .select("sender_id, target_id, status, join_date, updated_at")
          .in("sender_id", senderIds);

        if (!joinsError) {
          const joinsBySender = new Map();
          for (const row of existingJoins || []) {
            const key = String(row.sender_id);
            if (!joinsBySender.has(key)) joinsBySender.set(key, []);
            joinsBySender.get(key).push(row);
          }

          for (const sender of dbSenders) {
            const rows = joinsBySender.get(String(sender.id)) || [];
            if (autoJoinIntervalSeconds > 0) {
              const lastJoinedMs = rows
                .filter(r => r.status === "joined" && r.updated_at)
                .map(r => new Date(r.updated_at).getTime())
                .filter(Number.isFinite)
                .reduce((max, t) => Math.max(max, t), 0);
              if (!canSenderAutoJoinNow(lastJoinedMs || null, autoJoinIntervalSeconds, nowMs)) {
                continue;
              }
            } else {
              const joinsToday = rows.filter(r => r.join_date === todayKey && r.status === "joined").length;
              if (remainingDailyJoins(autoJoinDailyLimit, joinsToday) <= 0) continue;
            }

            const doneTargets = new Set(
              rows
                .filter(r => ["joined", "already_member", "pending_approval"].includes(String(r.status || "")))
                .map(r => String(r.target_id))
            );
            const candidate = activeTargets.find(t => {
              if (doneTargets.has(String(t.id))) return false;
              const ref = String(t.username || t.target_ref || "").trim();
              return Boolean(ref && !/^-?\d+$/.test(ref));
            });
            if (!candidate) continue;

            try {
              const connected = await connectionFor(sender);
              const joinRes = await joinPromoTargetWithClient(connected.client, candidate);
              if (joinRes.status !== "skipped") {
                await supabase.from("promo_sender_joins").upsert({
                  sender_id: sender.id,
                  target_id: candidate.id,
                  status: joinRes.status,
                  join_date: todayKey,
                  error: null,
                  updated_at: new Date().toISOString()
                }, { onConflict: "sender_id,target_id" });
                autoJoinResults.push({
                  sender_id: sender.id,
                  target_id: candidate.id,
                  target_ref: candidate.target_ref,
                  status: joinRes.status
                });
              }
              await sleep(applyDelayJitterMs(delayMs, jitterPercent));
            } catch (joinError) {
              const friendly = describeMtprotoError(joinError);
              const rateLimit = telegramRateLimitInfo(joinError);
              await supabase.from("promo_sender_joins").upsert({
                sender_id: sender.id,
                target_id: candidate.id,
                status: "failed",
                join_date: todayKey,
                error: friendly.slice(0, 500),
                updated_at: new Date().toISOString()
              }, { onConflict: "sender_id,target_id" });
              autoJoinResults.push({
                sender_id: sender.id,
                target_id: candidate.id,
                target_ref: candidate.target_ref,
                status: "failed",
                error: friendly.slice(0, 200)
              });
              if (rateLimit?.waitSeconds) {
                try {
                  await markPromoSenderFailure(sender, friendly, {
                    cooldownSeconds: rateLimit.waitSeconds
                  });
                } catch {}
              }
            }
          }
        }
      }
    }

    for (let index = 0; index < assignments.length; index += 1) {
      const { target, sender } = assignments[index];
      let connected = null;
      let delivered = false;
      try {
        connected = await connectionFor(sender);
        await sendPromoToTarget(connected.client, target, promo.text);
        delivered = true;
      } catch (error) {
        const friendly = describeMtprotoError(error);
        const rateLimit = telegramRateLimitInfo(error);
        const invalidSession = telegramSessionInvalid(error);
        failures.push({
          id: target.id,
          target_ref: target.target_ref,
          title: target.title,
          sender: senderLogSnapshot(sender, connected?.me),
          error: friendly.slice(0, 500)
        });
        try {
          await markTargetFailure(target.id, friendly, sender);
        } catch (metadataError) {
          addMetadataWarning("target_failure", target, sender, metadataError);
        }
        if (rateLimit || invalidSession) {
          try {
            await markPromoSenderFailure(sender, friendly, {
              cooldownSeconds: rateLimit?.waitSeconds || 0,
              disable: Boolean(rateLimit?.stopAutomation || invalidSession),
              status: invalidSession ? "invalid" : rateLimit?.stopAutomation ? "blocked" : undefined
            });
          } catch (healthError) {
            addMetadataWarning("sender_failure", target, sender, healthError);
          }
        }

        if (rateLimit?.global) {
          stoppedEarly = true;
          stopReason = rateLimit.code;
          if (rateLimit.waitSeconds) {
            deferredSeconds = await deferPromoRun(rateLimit.waitSeconds);
          }
          if (rateLimit.stopAutomation) {
            await setPromoEnabled(false);
          }
          break;
        }
      }

      if (delivered) {
        sent += 1;
        const senderKey = String(sender?.id || senderDisplayName(sender));
        sentBySender.set(senderKey, {
          sender: senderLogSnapshot(sender, connected?.me),
          sent_count: Number(sentBySender.get(senderKey)?.sent_count || 0) + 1
        });
        try {
          await markTargetSuccess(target.id, sender);
        } catch (metadataError) {
          addMetadataWarning("target_success", target, sender, metadataError);
        }
        try {
          const refreshedSession = String(connected?.client?.session?.save?.() || "").trim();
          const changedSession = refreshedSession && refreshedSession !== connected?.sessionString
            ? refreshedSession
            : null;
          await markPromoSenderSuccess(sender, connected?.me, changedSession, jitterPercent);
          if (changedSession) connected.sessionString = refreshedSession;
        } catch (healthError) {
          addMetadataWarning("sender_success", target, sender, healthError);
        }
      }

      if (index + 1 < assignments.length) {
        const currentPerRun = Number(assignments[index]?.targetsPerRun || 0);
        const nextPerRun = Number(assignments[index + 1]?.targetsPerRun || 0);
        const isChunked = currentPerRun > 0 || nextPerRun > 0 || targetsPerRun > 0;
        await sleep(resolvePromoSendDelayMs({ defaultDelayMs: delayMs, isChunked, jitterPercent }));
      }
    }

    if (nextTargetCursor !== null) {
      try {
        await supabase.from("promo_settings").update({
          target_cursor: nextTargetCursor,
          updated_at: new Date().toISOString()
        }).eq("id", 1);
      } catch (cursorError) {
        addMetadataWarning("target_cursor", null, null, cursorError);
      }
    }

    for (const upd of senderCursorUpdates) {
      try {
        await supabase.from("promo_senders").update({
          target_cursor: upd.target_cursor,
          updated_at: new Date().toISOString()
        }).eq("id", upd.id);
      } catch (senderCursorError) {
        addMetadataWarning("sender_target_cursor", null, { id: upd.id }, senderCursorError);
      }
    }

    if (globalDue && jitterPercent > 0 && !deferredSeconds && !stoppedEarly) {
      const jitteredSeconds = applyIntervalJitter(claim.run_interval_seconds, jitterPercent);
      try {
        await supabase.from("promo_settings").update({
          next_run_at: new Date(Date.now() + jitteredSeconds * 1000).toISOString(),
          updated_at: new Date().toISOString()
        }).eq("id", 1);
      } catch (jitterError) {
        addMetadataWarning("global_jitter", null, null, jitterError);
      }
    }

    const sendersUsed = Array.from(sentBySender.values());
    await writeRunLog({
      scheduled_at: claim.run_scheduled_at,
      promo_message_id: promo.id,
      target_count: activeTargets.length,
      sent_count: sent,
      failed_count: failures.length,
      details: {
        rotation_mode: rotationMode,
        send_mode: sendMode,
        sender_count: readySenders.length,
        senders_used: sendersUsed,
        auto_joins: autoJoinResults,
        failures,
        metadata_warnings: metadataWarnings,
        stopped_early: stoppedEarly,
        stop_reason: stopReason,
        deferred_seconds: deferredSeconds,
        skipped_after_stop: stoppedEarly ? Math.max(0, activeTargets.length - sent - failures.length) : 0,
        safety_note: "Global rate limits stop the run; the worker does not retry the same send with another account."
      }
    });

    return {
      ok: failures.length === 0 && !stoppedEarly,
      due: true,
      promoMessageId: promo.id,
      rotationMode,
      senderCount: readySenders.length,
      sendersUsed,
      targetCount: activeTargets.length,
      sentCount: sent,
      failedCount: failures.length,
      warningCount: metadataWarnings.length,
      stoppedEarly,
      stopReason,
      deferredSeconds,
      failures
    };
  } catch (error) {
    const friendly = describeMtprotoError(error);
    await writeRunLog({
      scheduled_at: claim.run_scheduled_at,
      promo_message_id: promo?.id || null,
      target_count: activeTargets.length,
      sent_count: sent,
      failed_count: failures.length,
      details: {
        rotation_mode: rotationMode,
        sender_count: availableSenders.length,
        senders_used: Array.from(sentBySender.values()),
        failures,
        metadata_warnings: metadataWarnings,
        global_error: friendly.slice(0, 1000)
      }
    });
    throw error;
  } finally {
    for (const entry of connections.values()) {
      try { if (entry?.client) await entry.client.disconnect(); } catch {}
    }
    try { await completePromoRun(runToken); } catch (error) {
      console.error("complete_promo_run failed:", error);
    }
  }
}
