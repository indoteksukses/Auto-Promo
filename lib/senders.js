import { getSupabase } from "./supabase.js";
import { decryptSecret, encryptSecret } from "./session-crypto.js";
import {
  applyIntervalJitter,
  jakartaDateKey,
  PROMO_INTERVAL_LIMITS,
  senderIntervalSeconds,
  senderIsDue,
  senderNextWaitSeconds
} from "./promo-interval.js";
import {
  senderEffectiveTargetsPerRun,
  TARGETS_PER_RUN_LIMITS
} from "./sender-rotation.js";
export { senderIntervalSeconds, senderIsDue, senderNextWaitSeconds, senderEffectiveTargetsPerRun };
import {
  connectAuthorizedUser,
  describeMtprotoError,
  listJoinedDialogKeys,
  telegramRateLimitInfo,
  telegramSessionInvalid
} from "./userbot.js";

export const LEGACY_SENDER_ID = "legacy";

const PUBLIC_COLUMNS = [
  "id",
  "telegram_user_id",
  "label",
  "username",
  "first_name",
  "phone_masked",
  "active",
  "status",
  "interval_seconds",
  "targets_per_run",
  "target_cursor",
  "next_run_at",
  "cooldown_until",
  "last_used_at",
  "last_success_at",
  "last_error",
  "created_at",
  "updated_at"
].join(", ");

const PRIVATE_COLUMNS = `${PUBLIC_COLUMNS}, session_encrypted`;

function normalizeSenderId(id) {
  const value = String(id || "").trim();
  if (value === LEGACY_SENDER_ID) return value;
  if (!/^\d+$/.test(value) || value === "0") throw new Error("ID akun pengirim tidak valid.");
  return value;
}

function senderTableError(error) {
  const message = String(error?.message || error || "");
  if (/promo_senders|relation .* does not exist|schema cache/i.test(message)) {
    return new Error("Tabel multi-akun belum terpasang. Jalankan SUPABASE_REPAIR_v3.0.sql di Supabase SQL Editor.");
  }
  return error;
}

export function normalizeSenderLabel(value, fallback = "Akun Telegram") {
  const label = String(value || "").replace(/\s+/g, " ").trim();
  const selected = label || String(fallback || "Akun Telegram").trim() || "Akun Telegram";
  if (selected.length > 80) throw new Error("Nama akun maksimal 80 karakter.");
  return selected;
}

export function maskPhone(value) {
  const phone = String(value || "").trim();
  const plus = phone.startsWith("+") ? "+" : "";
  const digits = phone.replace(/\D/g, "");
  if (!digits) return null;
  if (digits.length <= 6) return `${plus}${"*".repeat(Math.max(3, digits.length))}`;
  const headLength = Math.min(3, digits.length - 4);
  const head = digits.slice(0, headLength);
  const tail = digits.slice(-4);
  return `${plus}${head}${"*".repeat(Math.max(4, digits.length - headLength - 4))}${tail}`;
}

export function senderDisplayName(sender) {
  if (!sender) return "Akun tidak dikenal";
  if (sender.label) return String(sender.label);
  if (sender.username) return `@${String(sender.username).replace(/^@/, "")}`;
  if (sender.first_name) return String(sender.first_name);
  if (sender.telegram_user_id) return `Akun ${sender.telegram_user_id}`;
  return "Akun Telegram";
}

export function senderIsReady(sender, nowMs = Date.now()) {
  if (!sender?.active) return false;
  if (["invalid", "blocked"].includes(String(sender.status || "").toLowerCase())) return false;
  if (!sender.cooldown_until) return true;
  const until = new Date(sender.cooldown_until).getTime();
  return !Number.isFinite(until) || until <= nowMs;
}

export function senderCooldownSeconds(sender, nowMs = Date.now()) {
  if (!sender?.cooldown_until) return 0;
  const until = new Date(sender.cooldown_until).getTime();
  if (!Number.isFinite(until) || until <= nowMs) return 0;
  return Math.ceil((until - nowMs) / 1000);
}

function legacySession() {
  return String(process.env.TELEGRAM_USER_SESSION || "").trim();
}

function legacySenderRecord(includeSession = false) {
  const session = legacySession();
  if (!session) return null;
  return {
    id: LEGACY_SENDER_ID,
    telegram_user_id: null,
    label: "Akun lama dari Environment Variable",
    username: null,
    first_name: null,
    phone_masked: null,
    active: true,
    status: "legacy",
    interval_seconds: null,
    targets_per_run: null,
    target_cursor: 0,
    next_run_at: null,
    cooldown_until: null,
    last_used_at: null,
    last_success_at: null,
    last_error: null,
    created_at: null,
    updated_at: null,
    legacy: true,
    storage: "environment",
    ...(includeSession ? { session_plaintext: session } : {})
  };
}

function publicSender(row) {
  if (!row) return null;
  const copy = { ...row };
  delete copy.session_encrypted;
  delete copy.session_plaintext;
  return copy;
}

async function listDatabaseSenders({ activeOnly = false, includeSession = false } = {}) {
  const supabase = getSupabase();
  let query = supabase
    .from("promo_senders")
    .select(includeSession ? PRIVATE_COLUMNS : PUBLIC_COLUMNS)
    .order("created_at", { ascending: true });
  if (activeOnly) query = query.eq("active", true);
  const { data, error } = await query;
  if (error) throw senderTableError(error);
  return (data || []).map(row => ({ ...row, legacy: false, storage: "database" }));
}

export async function listPromoSenders(options = {}) {
  const rows = await listDatabaseSenders({
    activeOnly: Boolean(options.activeOnly),
    includeSession: Boolean(options.includeSession)
  });
  if (!rows.length && options.includeLegacyFallback !== false) {
    const legacy = legacySenderRecord(Boolean(options.includeSession));
    if (legacy) rows.push(legacy);
  }
  return options.includeSession ? rows : rows.map(publicSender);
}

export async function listAvailablePromoSenders() {
  const allDatabaseRows = await listDatabaseSenders({ activeOnly: false, includeSession: true });
  if (allDatabaseRows.length) return allDatabaseRows.filter(row => row.active);
  const legacy = legacySenderRecord(true);
  return legacy ? [legacy] : [];
}

export async function getPromoSender(id, options = {}) {
  const normalized = normalizeSenderId(id);
  if (normalized === LEGACY_SENDER_ID) {
    const legacy = legacySenderRecord(Boolean(options.includeSession));
    return options.includeSession ? legacy : publicSender(legacy);
  }

  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("promo_senders")
    .select(options.includeSession ? PRIVATE_COLUMNS : PUBLIC_COLUMNS)
    .eq("id", normalized)
    .maybeSingle();
  if (error) throw senderTableError(error);
  if (!data) return null;
  const row = { ...data, legacy: false, storage: "database" };
  return options.includeSession ? row : publicSender(row);
}

export async function upsertPromoSender({ sessionString, telegramUser, phone, label }) {
  const session = String(sessionString || "").trim();
  if (!session) throw new Error("Session akun kosong.");
  const telegramUserId = String(telegramUser?.id || "").trim();
  if (!/^\d+$/.test(telegramUserId)) throw new Error("Telegram User ID akun tidak valid.");
  if (telegramUser?.bot) throw new Error("Akun pengirim harus akun Telegram biasa, bukan bot.");

  const username = telegramUser?.username
    ? String(telegramUser.username).replace(/^@/, "").toLowerCase().slice(0, 64)
    : null;
  const firstName = telegramUser?.firstName
    ? String(telegramUser.firstName).slice(0, 128)
    : null;
  const fallback = username ? `@${username}` : firstName || `Akun ${telegramUserId}`;
  const now = new Date().toISOString();
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("promo_senders")
    .upsert({
      telegram_user_id: telegramUserId,
      label: normalizeSenderLabel(label, fallback),
      username,
      first_name: firstName,
      phone_masked: maskPhone(phone),
      session_encrypted: encryptSecret(session),
      active: true,
      status: "ready",
      cooldown_until: null,
      last_error: null,
      updated_at: now
    }, { onConflict: "telegram_user_id" })
    .select(PUBLIC_COLUMNS)
    .single();
  if (error) throw senderTableError(error);
  return publicSender({ ...data, legacy: false, storage: "database" });
}

export async function importLegacyPromoSender(label = "Akun lama") {
  const session = legacySession();
  if (!session) throw new Error("TELEGRAM_USER_SESSION lama tidak ditemukan.");
  let client;
  try {
    const connected = await connectAuthorizedUser(session);
    client = connected.client;
    return await upsertPromoSender({
      sessionString: session,
      telegramUser: connected.me,
      phone: null,
      label
    });
  } finally {
    try { if (client) await client.disconnect(); } catch {}
  }
}

export async function importLegacySenderWhenDatabaseEmpty() {
  if (!legacySession()) return null;
  const rows = await listDatabaseSenders({ activeOnly: false, includeSession: false });
  if (rows.length) return null;
  return importLegacyPromoSender("Akun lama");
}

export async function setPromoSenderActive(id, active) {
  const normalized = normalizeSenderId(id);
  if (normalized === LEGACY_SENDER_ID) {
    throw new Error("Akun legacy tidak dapat dinonaktifkan dari database. Impor akun ini terlebih dahulu.");
  }
  const now = new Date().toISOString();
  const patch = {
    active: Boolean(active),
    updated_at: now
  };
  if (active) {
    patch.status = "ready";
    patch.cooldown_until = null;
    patch.last_error = null;
  }
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("promo_senders")
    .update(patch)
    .eq("id", normalized)
    .select(PUBLIC_COLUMNS)
    .maybeSingle();
  if (error) throw senderTableError(error);
  if (!data) throw new Error("Akun pengirim tidak ditemukan.");
  return publicSender({ ...data, legacy: false, storage: "database" });
}

export async function renamePromoSender(id, label) {
  const normalized = normalizeSenderId(id);
  if (normalized === LEGACY_SENDER_ID) {
    throw new Error("Akun legacy harus diimpor sebelum dapat diberi nama.");
  }
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("promo_senders")
    .update({
      label: normalizeSenderLabel(label),
      updated_at: new Date().toISOString()
    })
    .eq("id", normalized)
    .select(PUBLIC_COLUMNS)
    .maybeSingle();
  if (error) throw senderTableError(error);
  if (!data) throw new Error("Akun pengirim tidak ditemukan.");
  return publicSender({ ...data, legacy: false, storage: "database" });
}

export async function setPromoSenderInterval(id, seconds) {
  const normalized = normalizeSenderId(id);
  if (normalized === LEGACY_SENDER_ID) {
    throw new Error("Akun legacy harus diimpor ke database sebelum dapat diatur interval khususnya.");
  }
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  let intervalValue = null;
  let nextRunAt = null;
  if (seconds !== null && seconds !== undefined && seconds !== "") {
    const parsed = Number(seconds);
    if (
      !Number.isFinite(parsed) ||
      parsed < PROMO_INTERVAL_LIMITS.minSeconds ||
      parsed > PROMO_INTERVAL_LIMITS.maxSeconds
    ) {
      throw new Error("Interval akun di luar batas 60 detik sampai 7 hari.");
    }
    intervalValue = Math.trunc(parsed);
    nextRunAt = new Date(nowMs + intervalValue * 1000).toISOString();
  }
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("promo_senders")
    .update({
      interval_seconds: intervalValue,
      next_run_at: nextRunAt,
      updated_at: nowIso
    })
    .eq("id", normalized)
    .select(PUBLIC_COLUMNS)
    .maybeSingle();
  if (error) throw senderTableError(error);
  if (!data) throw new Error("Akun pengirim tidak ditemukan.");
  return publicSender({ ...data, legacy: false, storage: "database" });
}

export async function setPromoSenderTargetsPerRun(id, count) {
  const normalized = normalizeSenderId(id);
  if (normalized === LEGACY_SENDER_ID) {
    throw new Error("Akun legacy harus diimpor ke database sebelum dapat diatur mode kirim khususnya.");
  }
  let targetsValue = null;
  if (count !== null && count !== undefined && count !== "") {
    const parsed = Number(count);
    if (!Number.isFinite(parsed) || parsed < TARGETS_PER_RUN_LIMITS.min || parsed > TARGETS_PER_RUN_LIMITS.max) {
      throw new Error(`Mode kirim akun harus antara ${TARGETS_PER_RUN_LIMITS.min} (semua) sampai ${TARGETS_PER_RUN_LIMITS.max} grup/jeda.`);
    }
    targetsValue = Math.trunc(parsed);
  }
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("promo_senders")
    .update({
      targets_per_run: targetsValue,
      updated_at: new Date().toISOString()
    })
    .eq("id", normalized)
    .select(PUBLIC_COLUMNS)
    .maybeSingle();
  if (error) throw senderTableError(error);
  if (!data) throw new Error("Akun pengirim tidak ditemukan.");
  return publicSender({ ...data, legacy: false, storage: "database" });
}

export async function deletePromoSender(id) {
  const normalized = normalizeSenderId(id);
  if (normalized === LEGACY_SENDER_ID) {
    throw new Error("Akun legacy berasal dari Vercel Environment Variable dan tidak dapat dihapus dari database.");
  }
  const supabase = getSupabase();
  const { error, count } = await supabase
    .from("promo_senders")
    .delete({ count: "exact" })
    .eq("id", normalized);
  if (error) throw senderTableError(error);
  return count || 0;
}

async function senderSessionString(sender) {
  if (sender?.legacy) {
    const session = String(sender.session_plaintext || legacySession()).trim();
    if (!session) throw new Error("Session akun legacy tidak tersedia.");
    return session;
  }

  let record = sender;
  if (!record?.session_encrypted) {
    record = await getPromoSender(sender?.id, { includeSession: true });
  }
  if (!record?.session_encrypted) throw new Error("Session terenkripsi akun tidak ditemukan.");
  return decryptSecret(record.session_encrypted);
}

export async function connectPromoSender(sender) {
  const session = await senderSessionString(sender);
  const connected = await connectAuthorizedUser(session);
  const expectedId = String(sender?.telegram_user_id || "").trim();
  const actualId = String(connected.me?.id || "").trim();
  if (expectedId && actualId && expectedId !== actualId) {
    try { await connected.client.disconnect(); } catch {}
    throw new Error("Session akun tidak cocok dengan Telegram User ID yang tersimpan.");
  }
  return { ...connected, sessionString: session };
}

export async function markPromoSenderSuccess(sender, telegramUser = null, refreshedSessionString = null, jitterPercent = 0) {
  if (!sender || sender.legacy) return publicSender(sender);
  const nowMs = Date.now();
  const now = new Date(nowMs).toISOString();
  const customInterval = senderIntervalSeconds(sender, null);
  const patch = {
    status: "ready",
    cooldown_until: null,
    last_used_at: now,
    last_success_at: now,
    last_error: null,
    updated_at: now
  };
  if (customInterval) {
    const nextSeconds = applyIntervalJitter(customInterval, jitterPercent);
    patch.next_run_at = new Date(nowMs + nextSeconds * 1000).toISOString();
  }
  if (telegramUser?.username !== undefined) {
    patch.username = telegramUser.username
      ? String(telegramUser.username).replace(/^@/, "").toLowerCase().slice(0, 64)
      : null;
  }
  if (telegramUser?.firstName !== undefined) {
    patch.first_name = telegramUser.firstName
      ? String(telegramUser.firstName).slice(0, 128)
      : null;
  }
  const refreshedSession = String(refreshedSessionString || "").trim();
  if (refreshedSession) {
    patch.session_encrypted = encryptSecret(refreshedSession);
  }
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("promo_senders")
    .update(patch)
    .eq("id", normalizeSenderId(sender.id))
    .select(PUBLIC_COLUMNS)
    .maybeSingle();
  if (error) throw senderTableError(error);
  return data ? publicSender({ ...data, legacy: false, storage: "database" }) : null;
}

export async function markPromoSenderFailure(sender, message, options = {}) {
  if (!sender || sender.legacy) return publicSender(sender);
  const now = new Date();
  const cooldownSeconds = Math.max(0, Math.ceil(Number(options.cooldownSeconds || 0)));
  const disable = Boolean(options.disable);
  const patch = {
    last_used_at: now.toISOString(),
    last_error: String(message || "Error akun pengirim").slice(0, 1000),
    updated_at: now.toISOString(),
    status: disable ? String(options.status || "blocked") : cooldownSeconds ? "cooldown" : String(options.status || "error")
  };
  if (cooldownSeconds) {
    patch.cooldown_until = new Date(now.getTime() + cooldownSeconds * 1000).toISOString();
  }
  if (disable) patch.active = false;

  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("promo_senders")
    .update(patch)
    .eq("id", normalizeSenderId(sender.id))
    .select(PUBLIC_COLUMNS)
    .maybeSingle();
  if (error) throw senderTableError(error);
  return data ? publicSender({ ...data, legacy: false, storage: "database" }) : null;
}

export async function checkPromoSender(id) {
  const sender = await getPromoSender(id, { includeSession: true });
  if (!sender) throw new Error("Akun pengirim tidak ditemukan.");
  let client;
  try {
    const connected = await connectPromoSender(sender);
    client = connected.client;
    if (!sender.legacy) {
      await markPromoSenderSuccess(sender, connected.me, connected.client.session.save());
    }
    return {
      ...publicSender(sender),
      telegram_user_id: String(connected.me?.id || sender.telegram_user_id || ""),
      username: connected.me?.username || sender.username || null,
      first_name: connected.me?.firstName || sender.first_name || null,
      status: "ready",
      checked_at: new Date().toISOString()
    };
  } catch (error) {
    const friendly = describeMtprotoError(error);
    const rateLimit = telegramRateLimitInfo(error);
    if (!sender.legacy) {
      await markPromoSenderFailure(sender, friendly, {
        cooldownSeconds: rateLimit?.waitSeconds || 0,
        disable: Boolean(rateLimit?.stopAutomation || telegramSessionInvalid(error)),
        status: telegramSessionInvalid(error) ? "invalid" : rateLimit?.stopAutomation ? "blocked" : undefined
      });
    }
    throw new Error(friendly);
  } finally {
    try { if (client) await client.disconnect(); } catch {}
  }
}

export async function getPromoSenderSummary() {
  const rows = await listDatabaseSenders({ activeOnly: false, includeSession: false });
  if (!rows.length) {
    const legacy = legacySenderRecord(false);
    return {
      totalCount: legacy ? 1 : 0,
      activeCount: legacy ? 1 : 0,
      readyCount: legacy ? 1 : 0,
      coolingCount: 0,
      disabledCount: 0,
      legacyFallback: Boolean(legacy),
      databaseCount: 0
    };
  }

  const now = Date.now();
  const active = rows.filter(row => row.active);
  return {
    totalCount: rows.length,
    activeCount: active.length,
    readyCount: active.filter(row => senderIsReady(row, now)).length,
    coolingCount: active.filter(row => senderCooldownSeconds(row, now) > 0).length,
    disabledCount: rows.filter(row => !row.active).length,
    legacyFallback: false,
    databaseCount: rows.length
  };
}

export async function getPromoSenderStats(senderId, nowMs = Date.now()) {
  const numericId = normalizeSenderId(senderId);
  const supabase = getSupabase();
  const todayKey = jakartaDateKey(nowMs);

  const [targetsResult, joinsResult] = await Promise.all([
    supabase
      .from("promo_targets")
      .select("id, target_ref, title, username, active, last_sender_id, last_sent_at, last_error")
      .eq("active", true)
      .order("created_at", { ascending: true }),
    supabase
      .from("promo_sender_joins")
      .select("target_id, status, join_date, error, updated_at")
      .eq("sender_id", numericId)
  ]);

  if (targetsResult.error) throw targetsResult.error;
  const activeTargets = targetsResult.data || [];
  const joinRows = joinsResult.error ? [] : (joinsResult.data || []);
  const joinByTarget = new Map(joinRows.map(row => [String(row.target_id), row]));

  let joinedCount = 0;
  let joinedTodayCount = 0;
  let notJoinedCount = 0;
  let pendingApprovalCount = 0;
  let failedJoinCount = 0;
  let promoSentCount = 0;
  let promoFailedCount = 0;

  const items = activeTargets.map(target => {
    const join = joinByTarget.get(String(target.id)) || null;
    const isLastSender = String(target.last_sender_id || "") === String(numericId);
    const promoSent = isLastSender && Boolean(target.last_sent_at) && !target.last_error;
    const promoFailed = isLastSender && Boolean(target.last_error);
    const rawStatus = String(join?.status || "");
    const effectiveJoinStatus = rawStatus || (promoSent ? "already_member" : "not_joined");

    if (effectiveJoinStatus === "joined" || effectiveJoinStatus === "already_member") joinedCount += 1;
    if (effectiveJoinStatus === "not_joined") notJoinedCount += 1;
    if (join?.status === "joined" && join?.join_date === todayKey) joinedTodayCount += 1;
    if (effectiveJoinStatus === "pending_approval") pendingApprovalCount += 1;
    if (effectiveJoinStatus === "failed") failedJoinCount += 1;
    if (promoSent) promoSentCount += 1;
    if (promoFailed) promoFailedCount += 1;

    return {
      id: target.id,
      title: target.title || target.target_ref,
      target_ref: target.target_ref,
      joinStatus: effectiveJoinStatus,
      joinDate: join?.join_date || null,
      joinError: join?.error || null,
      promoSent,
      promoFailed,
      lastError: promoFailed ? target.last_error : null,
      lastSentAt: promoSent ? target.last_sent_at : null
    };
  });

  return {
    totalTargets: activeTargets.length,
    joinedCount,
    joinedTodayCount,
    notJoinedCount,
    pendingApprovalCount,
    failedJoinCount,
    promoSentCount,
    promoFailedCount,
    items
  };
}

export async function syncPromoSenderJoinedTargets(senderId) {
  const numericId = normalizeSenderId(senderId);
  const sender = await getPromoSender(numericId, { includeSession: true });
  if (!sender || sender.legacy) throw new Error("Akun pengirim database tidak ditemukan.");

  const supabase = getSupabase();
  const [targetsResult, existingJoinsResult] = await Promise.all([
    supabase
      .from("promo_targets")
      .select("id, target_ref, peer_id, username")
      .eq("active", true),
    supabase
      .from("promo_sender_joins")
      .select("target_id, status, join_date")
      .eq("sender_id", numericId)
  ]);
  if (targetsResult.error) throw targetsResult.error;
  const activeTargets = targetsResult.data || [];
  const existingByTarget = new Map(
    (existingJoinsResult.error ? [] : (existingJoinsResult.data || []))
      .map(row => [String(row.target_id), row])
  );

  let client;
  try {
    const connected = await connectPromoSender(sender);
    client = connected.client;
    const { peerIds, usernames } = await listJoinedDialogKeys(client, 500);
    const todayKey = jakartaDateKey(Date.now());
    const now = new Date().toISOString();

    let joinedCount = 0;
    const toUpsert = [];

    for (const target of activeTargets) {
      const peerId = target.peer_id != null ? String(target.peer_id).trim() : "";
      const peerIdClean = peerId.replace(/^-100/, "");
      const refStr = String(target.target_ref || "").trim();
      const handle = String(target.username || (refStr.startsWith("@") ? refStr.slice(1) : "")).trim().replace(/^@/, "").toLowerCase();

      const isJoined = Boolean(
        (peerId && (peerIds.has(peerId) || peerIds.has(peerIdClean))) ||
        (handle && usernames.has(handle))
      );

      if (isJoined) {
        joinedCount += 1;
        const prev = existingByTarget.get(String(target.id));
        if (!prev || !["joined", "already_member"].includes(String(prev.status || ""))) {
          toUpsert.push({
            sender_id: numericId,
            target_id: target.id,
            status: "already_member",
            join_date: prev?.join_date || todayKey,
            error: null,
            updated_at: now
          });
        }
      }
    }

    if (toUpsert.length) {
      const { error: upsertError } = await supabase
        .from("promo_sender_joins")
        .upsert(toUpsert, { onConflict: "sender_id,target_id" });
      if (upsertError) throw upsertError;
    }

    return {
      totalTargets: activeTargets.length,
      joinedCount,
      newlyDetectedCount: toUpsert.length
    };
  } finally {
    try { if (client) await client.disconnect(); } catch {}
  }
}
