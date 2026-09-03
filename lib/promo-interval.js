const MIN_INTERVAL_SECONDS = 60;
const MAX_INTERVAL_SECONDS = 7 * 24 * 60 * 60;
const DEFAULT_SEND_DELAY_MS = 3000;
const MIN_SEND_DELAY_MS = 1000;
const MAX_SEND_DELAY_MS = 15000;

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
  minMs: MIN_SEND_DELAY_MS,
  maxMs: MAX_SEND_DELAY_MS
});
