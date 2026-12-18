const MIN_INTERVAL_SECONDS = 60;
const MAX_INTERVAL_SECONDS = 7 * 24 * 60 * 60;
const DEFAULT_SEND_DELAY_MS = 3000;
const CHUNKED_SEND_DELAY_MS = 10000;
const MIN_SEND_DELAY_MS = 1000;
const MAX_SEND_DELAY_MS = 15000;
const MIN_JITTER_PERCENT = 0;
const MAX_JITTER_PERCENT = 50;
const DEFAULT_ACTIVE_TIMEZONE = "Asia/Jakarta";

export function parsePromoInterval(value) {
  const raw = String(value || "").trim().toLowerCase();
  const match = raw.match(/^(\d+)\s*(s|m|h|d)?$/);
  if (!match) {
    throw new Error("Format interval tidak valid. Contoh: 15m, 2h, 1d.");
  }

  const amount = Number.parseInt(match[1], 10);
  const unit = match[2] || "m";
  const multiplier = { s: 1, m: 60, h: 3600, d: 86400 }[unit];
  const seconds = amount * multiplier;

  if (!Number.isFinite(seconds) || seconds < MIN_INTERVAL_SECONDS) {
    throw new Error("Interval minimum adalah 60 detik.");
  }
  if (seconds > MAX_INTERVAL_SECONDS) {
    throw new Error("Interval maksimum adalah 7 hari.");
  }
  return seconds;
}

export function formatPromoInterval(seconds) {
  const value = Number(seconds || 0);
  if (value % 86400 === 0) return `${value / 86400}d`;
  if (value % 3600 === 0) return `${value / 3600}h`;
  if (value % 60 === 0) return `${value / 60}m`;
  return `${value}s`;
}

export function normalizePromoSendDelayMs(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return DEFAULT_SEND_DELAY_MS;
  return Math.max(MIN_SEND_DELAY_MS, Math.min(MAX_SEND_DELAY_MS, Math.trunc(parsed)));
}

export const PROMO_INTERVAL_LIMITS = Object.freeze({
  minSeconds: MIN_INTERVAL_SECONDS,
  maxSeconds: MAX_INTERVAL_SECONDS
});

export const PROMO_SEND_DELAY_LIMITS = Object.freeze({
  defaultMs: DEFAULT_SEND_DELAY_MS,
  chunkedMs: CHUNKED_SEND_DELAY_MS,
  minMs: MIN_SEND_DELAY_MS,
  maxMs: MAX_SEND_DELAY_MS
});

export function senderIntervalSeconds(sender, fallbackSeconds = null) {
  const raw = sender?.interval_seconds;
  if (raw !== null && raw !== undefined && raw !== "") {
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= MIN_INTERVAL_SECONDS) {
      return Math.trunc(parsed);
    }
  }
  const fallback = Number(fallbackSeconds);
  return Number.isFinite(fallback) && fallback > 0 ? Math.trunc(fallback) : null;
}

export function senderIsDue(sender, nowMs = Date.now(), globalDue = true) {
  if (!sender?.active) return false;
  if (["invalid", "blocked"].includes(String(sender.status || "").toLowerCase())) return false;
  if (sender.cooldown_until) {
    const until = new Date(sender.cooldown_until).getTime();
    if (Number.isFinite(until) && until > nowMs) return false;
  }
  const customInterval = senderIntervalSeconds(sender, null);
  if (!customInterval) return Boolean(globalDue);
  if (!sender.next_run_at) return true;
  const nextMs = new Date(sender.next_run_at).getTime();
  return !Number.isFinite(nextMs) || nextMs <= nowMs;
}

export function senderNextWaitSeconds(sender, nowMs = Date.now()) {
  const customInterval = senderIntervalSeconds(sender, null);
  if (!customInterval || !sender?.next_run_at) return 0;
  const nextMs = new Date(sender.next_run_at).getTime();
  if (!Number.isFinite(nextMs) || nextMs <= nowMs) return 0;
  return Math.ceil((nextMs - nowMs) / 1000);
}

export const PROMO_JITTER_LIMITS = Object.freeze({
  minPercent: MIN_JITTER_PERCENT,
  maxPercent: MAX_JITTER_PERCENT
});

export function normalizeJitterPercent(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return 0;
  return Math.max(MIN_JITTER_PERCENT, Math.min(MAX_JITTER_PERCENT, Math.trunc(parsed)));
}

export function parseJitterPercent(value) {
  const raw = String(value ?? "").trim().toLowerCase();
  if (!raw || ["off", "none", "nonaktif", "reset", "0", "0%"].includes(raw)) {
    return 0;
  }
  const match = raw.match(/^(\d+)\s*%?$/);
  if (!match) {
    throw new Error("Format jitter tidak valid. Contoh: 0, 10, 15, 25, atau off.");
  }
  const parsed = Number.parseInt(match[1], 10);
  if (!Number.isFinite(parsed) || parsed < MIN_JITTER_PERCENT || parsed > MAX_JITTER_PERCENT) {
    throw new Error(`Jitter harus antara ${MIN_JITTER_PERCENT}% sampai ${MAX_JITTER_PERCENT}%.`);
  }
  return parsed;
}

export function applyIntervalJitter(baseSeconds, jitterPercent = 0, rng = Math.random) {
  const base = Math.max(MIN_INTERVAL_SECONDS, Math.min(MAX_INTERVAL_SECONDS, Math.trunc(Number(baseSeconds) || MIN_INTERVAL_SECONDS)));
  const pct = normalizeJitterPercent(jitterPercent);
  if (pct <= 0) return base;
  const roll = Number(rng());
  const clampedRoll = Number.isFinite(roll) ? Math.max(0, Math.min(1, roll)) : 0.5;
  const factor = 1 + ((clampedRoll * 2 - 1) * (pct / 100));
  const jittered = Math.round(base * factor);
  return Math.max(MIN_INTERVAL_SECONDS, Math.min(MAX_INTERVAL_SECONDS, jittered));
}

export function applyDelayJitterMs(baseMs, jitterPercent = 0, rng = Math.random) {
  const base = normalizePromoSendDelayMs(baseMs);
  const pct = normalizeJitterPercent(jitterPercent);
  if (pct <= 0) return base;
  const roll = Number(rng());
  const clampedRoll = Number.isFinite(roll) ? Math.max(0, Math.min(1, roll)) : 0.5;
  const factor = 1 + ((clampedRoll * 2 - 1) * (pct / 100));
  const jittered = Math.round(base * factor);
  return Math.max(MIN_SEND_DELAY_MS, Math.min(MAX_SEND_DELAY_MS, jittered));
}

export function resolvePromoSendDelayMs({ defaultDelayMs, isChunked = false, jitterPercent = 0, rng = Math.random } = {}) {
  const normalized = normalizePromoSendDelayMs(defaultDelayMs);
  const base = isChunked ? Math.max(normalized, CHUNKED_SEND_DELAY_MS) : normalized;
  return applyDelayJitterMs(base, jitterPercent, rng);
}

function parseClockMinute(token) {
  const match = String(token || "").trim().match(/^(\d{1,2})(?::(\d{2}))?$/);
  if (!match) return null;
  const hour = Number.parseInt(match[1], 10);
  const minute = match[2] !== undefined ? Number.parseInt(match[2], 10) : 0;
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return hour * 60 + minute;
}

export function parseActiveHours(value) {
  const raw = String(value ?? "").trim().toLowerCase();
  if (!raw || ["off", "none", "nonaktif", "reset", "24h", "24jam", "all"].includes(raw)) {
    return { startMinute: null, endMinute: null };
  }
  const parts = raw.split(/\s*(?:-|sampai|to)\s*/);
  if (parts.length !== 2) {
    throw new Error("Format jam aktif tidak valid. Contoh: 08:00-22:00, 8-22, atau off.");
  }
  const startMinute = parseClockMinute(parts[0]);
  const endMinute = parseClockMinute(parts[1]);
  if (startMinute === null || endMinute === null) {
    throw new Error("Jam aktif harus antara 00:00 sampai 23:59. Contoh: 08:00-22:00.");
  }
  if (startMinute === endMinute) {
    throw new Error("Jam mulai dan jam selesai tidak boleh sama. Gunakan off untuk 24 jam.");
  }
  return { startMinute, endMinute };
}

export function formatMinuteOfDay(minute) {
  const value = Number(minute);
  if (!Number.isFinite(value) || value < 0 || value >= 1440) return "--:--";
  const h = Math.floor(value / 60);
  const m = Math.trunc(value % 60);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function formatActiveHours(startMinute, endMinute) {
  if (startMinute === null || startMinute === undefined || endMinute === null || endMinute === undefined) {
    return "24 jam (nonaktif)";
  }
  const start = Number(startMinute);
  const end = Number(endMinute);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return "24 jam (nonaktif)";
  return `${formatMinuteOfDay(start)} - ${formatMinuteOfDay(end)} WIB`;
}

export function getMinutesInTimeZone(nowMs = Date.now(), timeZone = DEFAULT_ACTIVE_TIMEZONE) {
  const date = new Date(nowMs);
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  }).formatToParts(date);
  const hourPart = parts.find(p => p.type === "hour")?.value ?? "0";
  const minutePart = parts.find(p => p.type === "minute")?.value ?? "0";
  const hour = Number.parseInt(hourPart, 10) % 24;
  const minute = Number.parseInt(minutePart, 10);
  return hour * 60 + minute;
}

export function isWithinActiveHours(nowMs, startMinute, endMinute, timeZone = DEFAULT_ACTIVE_TIMEZONE) {
  if (startMinute === null || startMinute === undefined || endMinute === null || endMinute === undefined) {
    return true;
  }
  const start = Number(startMinute);
  const end = Number(endMinute);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start === end) return true;
  const current = getMinutesInTimeZone(nowMs, timeZone);
  if (start < end) {
    return current >= start && current < end;
  }
  return current >= start || current < end;
}

export const AUTO_JOIN_LIMITS = Object.freeze({
  minPerDay: 0,
  maxPerDay: 5,
  defaultPerDay: 3
});

export const AUTO_JOIN_INTERVAL_LIMITS = Object.freeze({
  minSeconds: 1800,
  maxSeconds: 86400
});

export function normalizeAutoJoinIntervalSeconds(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return 0;
  return Math.max(AUTO_JOIN_INTERVAL_LIMITS.minSeconds, Math.min(AUTO_JOIN_INTERVAL_LIMITS.maxSeconds, Math.trunc(parsed)));
}

export function parseAutoJoinInterval(value) {
  const raw = String(value ?? "").trim().toLowerCase();
  if (!raw || ["off", "none", "nonaktif", "reset", "0"].includes(raw)) {
    return 0;
  }
  const seconds = parsePromoInterval(raw);
  if (seconds < AUTO_JOIN_INTERVAL_LIMITS.minSeconds) {
    throw new Error("Jadwal auto-join minimum adalah 30 menit (30m).");
  }
  if (seconds > AUTO_JOIN_INTERVAL_LIMITS.maxSeconds) {
    throw new Error("Jadwal auto-join maksimum adalah 24 jam (24h).");
  }
  return seconds;
}

export function canSenderAutoJoinNow(lastJoinAt, intervalSeconds, nowMs = Date.now()) {
  const interval = normalizeAutoJoinIntervalSeconds(intervalSeconds);
  if (interval <= 0) return false;
  if (!lastJoinAt) return true;
  const lastMs = typeof lastJoinAt === "number" ? lastJoinAt : new Date(lastJoinAt).getTime();
  if (!Number.isFinite(lastMs)) return true;
  return (nowMs - lastMs) >= interval * 1000;
}

export function normalizeAutoJoinDailyLimit(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return 0;
  return Math.max(AUTO_JOIN_LIMITS.minPerDay, Math.min(AUTO_JOIN_LIMITS.maxPerDay, Math.trunc(parsed)));
}

export function parseAutoJoinDailyLimit(value) {
  const raw = String(value ?? "").trim().toLowerCase();
  if (!raw || ["off", "none", "nonaktif", "reset", "0"].includes(raw)) {
    return 0;
  }
  const match = raw.match(/^(\d+)$/);
  if (!match) {
    throw new Error("Format batas auto-join tidak valid. Contoh: 3, 2, 1, atau off.");
  }
  const parsed = Number.parseInt(match[1], 10);
  if (!Number.isFinite(parsed) || parsed < AUTO_JOIN_LIMITS.minPerDay || parsed > AUTO_JOIN_LIMITS.maxPerDay) {
    throw new Error(`Batas auto-join harus antara ${AUTO_JOIN_LIMITS.minPerDay} sampai ${AUTO_JOIN_LIMITS.maxPerDay} grup per hari.`);
  }
  return parsed;
}

export function jakartaDateKey(nowMs = Date.now(), timeZone = DEFAULT_ACTIVE_TIMEZONE) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(new Date(nowMs));
  const year = parts.find(p => p.type === "year")?.value ?? "1970";
  const month = parts.find(p => p.type === "month")?.value ?? "01";
  const day = parts.find(p => p.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
}

export function remainingDailyJoins(dailyLimit, joinsTodayCount = 0) {
  const limit = normalizeAutoJoinDailyLimit(dailyLimit);
  if (limit <= 0) return 0;
  const used = Math.max(0, Math.trunc(Number(joinsTodayCount) || 0));
  return Math.max(0, limit - used);
}

function normalizeHandle(value) {
  return String(value || "").trim().replace(/^@/, "").toLowerCase();
}

export function findDuplicatePromoTarget(existingTargets, candidate, excludeId = null) {
  const list = Array.isArray(existingTargets) ? existingTargets : [];
  if (!candidate) return null;

  const candPeerId = candidate.peer_id != null && String(candidate.peer_id).trim() !== ""
    ? String(candidate.peer_id).trim()
    : null;
  const candRef = String(candidate.target_ref || "").trim().toLowerCase() || null;
  const candUsername = normalizeHandle(candidate.username) || (candRef?.startsWith("@") ? normalizeHandle(candRef) : null);

  for (const item of list) {
    if (!item) continue;
    if (excludeId !== null && excludeId !== undefined && String(item.id) === String(excludeId)) {
      continue;
    }
    const itemPeerId = item.peer_id != null && String(item.peer_id).trim() !== ""
      ? String(item.peer_id).trim()
      : null;
    const itemRef = String(item.target_ref || "").trim().toLowerCase() || null;
    const itemUsername = normalizeHandle(item.username) || (itemRef?.startsWith("@") ? normalizeHandle(itemRef) : null);

    if (candPeerId && itemPeerId && candPeerId === itemPeerId) return item;
    if (candRef && itemRef && candRef === itemRef) return item;
    if (candUsername && itemUsername && candUsername === itemUsername) return item;
  }

  return null;
}
