import { getSupabase } from "./supabase.js";
import { PROMO_INTERVAL_LIMITS } from "./promo-interval.js";
import { connectAuthorizedUser, describeMtprotoError, resolvePromoTarget, sendPromoToTarget, telegramRateLimitInfo } from "./userbot.js";
export { parsePromoInterval, formatPromoInterval } from "./promo-interval.js";

const { minSeconds: MIN_INTERVAL_SECONDS, maxSeconds: MAX_INTERVAL_SECONDS } = PROMO_INTERVAL_LIMITS;

function publicBaseUrl() {
  const explicit = String(process.env.BASE_URL || "").trim();
  if (explicit) return explicit.replace(/\/+$/, "");
  const production = String(process.env.VERCEL_PROJECT_PRODUCTION_URL || "").trim();
  if (production) return `https://${production.replace(/^https?:\/\//, "").replace(/\/+$/, "")}`;
  const fallback = String(process.env.VERCEL_URL || "").trim();
  if (fallback) return `https://${fallback.replace(/^https?:\/\//, "").replace(/\/+$/, "")}`;
  return "";
}

export async function ensurePromoScheduler() {
  const baseUrl = publicBaseUrl();
  const setupKey = String(process.env.WEBHOOK_SETUP_KEY || "").trim();
  if (!baseUrl) throw new Error("BASE_URL/domain Vercel tidak terdeteksi. Isi BASE_URL dengan https://domain-anda.vercel.app lalu Redeploy.");
  if (!setupKey) throw new Error("WEBHOOK_SETUP_KEY belum diisi di Vercel.");
  const supabase = getSupabase();
  const { data, error } = await supabase.rpc("install_promo_scheduler", {
    p_worker_url: `${baseUrl}/api/promo-worker`,
    p_scheduler_key: setupKey
  });
  if (error) {
    const msg = String(error.message || "");
    if (/install_promo_scheduler|function .* does not exist|schema cache/i.test(msg)) {
      throw new Error("Scheduler Supabase belum terpasang. Jalankan SUPABASE_REPAIR_v2.5.sql sekali di Supabase SQL Editor, lalu tekan Start lagi.");
    }
    throw error;
  }
  return data || { ok: true };
}

export async function triggerPromoWorkerNow() {
  const supabase = getSupabase();
  // Paksa jadwal menjadi sekarang agar tombol benar-benar mengirim, bukan sekadar mengecek.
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
      throw new Error("Fitur Kirim Sekarang belum terpasang. Jalankan SUPABASE_REPAIR_v2.5.sql sekali di Supabase SQL Editor.");
    }
    throw error;
  }
  return data || { ok: true };
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function normalizePositiveId(id, label = "ID") {
  const numericId = Number.parseInt(String(id || ""), 10);
  if (!Number.isFinite(numericId) || numericId <= 0) throw new Error(`${label} tidak valid.`);
  return numericId;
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

export async function addOrUpdatePromoTarget(rawReference) {
  const resolved = await resolvePromoTarget(rawReference);
  const supabase = getSupabase();
  const now = new Date().toISOString();
  const { data, error } = await supabase.from("promo_targets").upsert({
    target_ref: resolved.target_ref,
    peer_id: resolved.peer_id,
    title: resolved.title,
    chat_type: resolved.chat_type,
    username: resolved.username,
    active: true,
    last_error: null,
    updated_at: now
  }, { onConflict: "target_ref" }).select("id, target_ref, peer_id, title, chat_type, username, active, last_sent_at, last_error, created_at, updated_at").single();
  if (error) throw error;
  return data;
}

export async function getPromoTarget(id) {
  const numericId = normalizePositiveId(id, "ID target");
  const supabase = getSupabase();
  const { data, error } = await supabase.from("promo_targets").select("id, target_ref, peer_id, title, chat_type, username, active, last_sent_at, last_error, created_at, updated_at").eq("id", numericId).maybeSingle();
  if (error) throw error;
  return data || null;
}

export async function updatePromoTargetReference(id, rawReference) {
  const numericId = normalizePositiveId(id, "ID target");
  const resolved = await resolvePromoTarget(rawReference);
  const supabase = getSupabase();
  const { data, error } = await supabase.from("promo_targets").update({
    target_ref: resolved.target_ref,
    peer_id: resolved.peer_id,
    title: resolved.title,
    chat_type: resolved.chat_type,
    username: resolved.username,
    last_error: null,
    updated_at: new Date().toISOString()
  }).eq("id", numericId).select("id, target_ref, peer_id, title, chat_type, username, active, last_sent_at, last_error, created_at, updated_at").maybeSingle();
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
  const { data, error } = await supabase.from("promo_targets").update({ title: cleanTitle, updated_at: new Date().toISOString() }).eq("id", numericId).select("id, target_ref, peer_id, title, chat_type, username, active, last_sent_at, last_error, created_at, updated_at").maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("Target tidak ditemukan.");
  return data;
}

export async function setPromoTargetActive(id, active) {
  const numericId = normalizePositiveId(id, "ID target");
  const supabase = getSupabase();
  const { data, error } = await supabase.from("promo_targets").update({ active: Boolean(active), updated_at: new Date().toISOString() }).eq("id", numericId).select("id, target_ref, peer_id, title, chat_type, username, active, last_sent_at, last_error, created_at, updated_at").maybeSingle();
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
  const { data, error } = await supabase.from("promo_targets").select("id, target_ref, peer_id, title, chat_type, username, active, last_sent_at, last_error, created_at, updated_at").order("created_at", { ascending: true });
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

export async function setPromoEnabled(enabled) {
  const supabase = getSupabase();
  if (enabled) {
    if (!String(process.env.TELEGRAM_USER_SESSION || "").trim()) throw new Error("Login akun Telegram pengirim dulu: TELEGRAM_USER_SESSION belum diisi.");
    const [messagesResult, targetsResult] = await Promise.all([
      supabase.from("promo_messages").select("id", { count: "exact", head: true }).eq("enabled", true),
      supabase.from("promo_targets").select("id", { count: "exact", head: true }).eq("active", true)
    ]);
    if (messagesResult.error) throw messagesResult.error;
    if (targetsResult.error) throw targetsResult.error;
    if (!messagesResult.count) throw new Error("Tambahkan minimal 1 promo aktif sebelum Start.");
    if (!targetsResult.count) throw new Error("Tambahkan minimal 1 grup/channel aktif sebelum Start.");
    // V2.5: saat Start, scheduler Supabase dipasang/di-refresh otomatis.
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
  const [settingsResult, messagesResult, targetsResult, logResult, schedulerResult] = await Promise.all([
    supabase.from("promo_settings").select("*").eq("id", 1).single(),
    supabase.from("promo_messages").select("id", { count: "exact", head: true }).eq("enabled", true),
    supabase.from("promo_targets").select("id", { count: "exact", head: true }).eq("active", true),
    supabase.from("promo_run_logs").select("*").order("created_at", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("promo_scheduler_config").select("id, enabled, worker_url, installed_at, updated_at").eq("id", 1).maybeSingle()
  ]);
  if (settingsResult.error) throw settingsResult.error;
  if (messagesResult.error) throw messagesResult.error;
  if (targetsResult.error) throw targetsResult.error;
  if (logResult.error) throw logResult.error;
  // Bila migration v2.5 belum dijalankan, status scheduler dianggap belum terpasang.
  const schedulerConfig = schedulerResult.error ? null : schedulerResult.data;
  const settings = settingsResult.data;
  const lockUntil = settings?.run_lock_until ? new Date(settings.run_lock_until).getTime() : 0;
  return {
    settings,
    messageCount: messagesResult.count || 0,
    targetCount: targetsResult.count || 0,
    lastLog: logResult.data || null,
    userSessionConfigured: Boolean(String(process.env.TELEGRAM_USER_SESSION || "").trim()),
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

async function markTargetSuccess(id) {
  const supabase = getSupabase();
  await supabase.from("promo_targets").update({
    last_sent_at: new Date().toISOString(),
    last_error: null,
    updated_at: new Date().toISOString()
  }).eq("id", id);
}

async function markTargetFailure(id, message) {
  const supabase = getSupabase();
  await supabase.from("promo_targets").update({
    last_error: String(message || "").slice(0, 500),
    updated_at: new Date().toISOString()
  }).eq("id", id);
}

export async function runPromoOnce() {
  const claim = await claimPromoRun();
  if (!claim) return { ok: true, due: false };

  const runToken = claim.run_token || null;
  const supabase = getSupabase();
  let client;
  let me;
  let promo = null;
  let activeTargets = [];
  let sent = 0;
  const failures = [];
  let stoppedEarly = false;
  let stopReason = null;
  let deferredSeconds = null;

  try {
    const [{ data: messages, error: messageError }, { data: targets, error: targetError }] = await Promise.all([
      supabase.from("promo_messages").select("id, text").eq("enabled", true).order("id", { ascending: true }),
      supabase.from("promo_targets").select("id, target_ref, peer_id, title, username").eq("active", true).order("created_at", { ascending: true })
    ]);
    if (messageError) throw messageError;
    if (targetError) throw targetError;

    const activeMessages = messages || [];
    activeTargets = targets || [];
    const cursor = Number(claim.run_cursor || 0);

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

    promo = activeMessages[((cursor % activeMessages.length) + activeMessages.length) % activeMessages.length];
    const delayMs = Math.max(250, Math.min(5000, Number(process.env.PROMO_SEND_DELAY_MS || 1000)));

    const connected = await connectAuthorizedUser();
    client = connected.client;
    me = connected.me;

    for (const target of activeTargets) {
      try {
        await sendPromoToTarget(client, target, promo.text);
        sent += 1;
        await markTargetSuccess(target.id);
      } catch (error) {
        const friendly = describeMtprotoError(error);
        const rateLimit = telegramRateLimitInfo(error);
        failures.push({
          id: target.id,
          target_ref: target.target_ref,
          title: target.title,
          error: friendly.slice(0, 500)
        });
        await markTargetFailure(target.id, friendly);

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

      if (activeTargets.length > 1) await sleep(delayMs);
    }

    await writeRunLog({
      scheduled_at: claim.run_scheduled_at,
      promo_message_id: promo.id,
      target_count: activeTargets.length,
      sent_count: sent,
      failed_count: failures.length,
      details: {
        sender: me ? { id: String(me.id || ""), username: me.username || null } : null,
        failures,
        stopped_early: stoppedEarly,
        stop_reason: stopReason,
        deferred_seconds: deferredSeconds,
        skipped_after_stop: stoppedEarly ? Math.max(0, activeTargets.length - sent - failures.length) : 0
      }
    });

    return {
      ok: failures.length === 0,
      due: true,
      promoMessageId: promo.id,
      sender: me ? { id: String(me.id || ""), username: me.username || null } : null,
      targetCount: activeTargets.length,
      sentCount: sent,
      failedCount: failures.length,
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
        sender: me ? { id: String(me.id || ""), username: me.username || null } : null,
        failures,
        global_error: friendly.slice(0, 1000)
      }
    });
    throw error;
  } finally {
    try { if (client) await client.disconnect(); } catch {}
    try { await completePromoRun(runToken); } catch (error) {
      console.error("complete_promo_run failed:", error);
    }
  }
}

