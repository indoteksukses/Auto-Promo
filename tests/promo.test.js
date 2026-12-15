import test from "node:test";
import assert from "node:assert/strict";
import {
  formatPromoInterval,
  normalizePromoSendDelayMs,
  parsePromoInterval,
  senderIntervalSeconds,
  senderIsDue,
  senderNextWaitSeconds
} from "../lib/promo-interval.js";

test("parsePromoInterval parses supported units", () => {
  assert.equal(parsePromoInterval("15m"), 900);
  assert.equal(parsePromoInterval("2h"), 7200);
  assert.equal(parsePromoInterval("1d"), 86400);
  assert.equal(parsePromoInterval("60s"), 60);
});

test("parsePromoInterval treats unitless values as minutes", () => {
  assert.equal(parsePromoInterval("10"), 600);
});

test("parsePromoInterval rejects too-short interval", () => {
  assert.throws(() => parsePromoInterval("30s"), /minimum/i);
});

test("formatPromoInterval uses compact units", () => {
  assert.equal(formatPromoInterval(900), "15m");
  assert.equal(formatPromoInterval(7200), "2h");
});

test("promo send delay has a safe default and hard bounds", () => {
  assert.equal(normalizePromoSendDelayMs(undefined), 3000);
  assert.equal(normalizePromoSendDelayMs("not-a-number"), 3000);
  assert.equal(normalizePromoSendDelayMs(10), 1000);
  assert.equal(normalizePromoSendDelayMs(9000.9), 9000);
  assert.equal(normalizePromoSendDelayMs(90000), 15000);
});

test("per-account interval helpers respect custom schedule and fallback to global", () => {
  const nowMs = Date.parse("2026-12-15T12:00:00.000Z");
  const globalSender = { active: true, status: "ready", interval_seconds: null, next_run_at: null };
  const dueCustomSender = {
    active: true,
    status: "ready",
    interval_seconds: 300,
    next_run_at: "2026-12-15T11:59:00.000Z"
  };
  const futureCustomSender = {
    active: true,
    status: "ready",
    interval_seconds: 600,
    next_run_at: "2026-12-15T12:05:00.000Z"
  };

  assert.equal(senderIntervalSeconds(globalSender, 900), 900);
  assert.equal(senderIntervalSeconds(dueCustomSender, 900), 300);

  assert.equal(senderIsDue(globalSender, nowMs, true), true);
  assert.equal(senderIsDue(globalSender, nowMs, false), false);
  assert.equal(senderIsDue(dueCustomSender, nowMs, false), true);
  assert.equal(senderIsDue(futureCustomSender, nowMs, true), false);

  assert.equal(senderNextWaitSeconds(futureCustomSender, nowMs), 300);
  assert.equal(senderNextWaitSeconds(dueCustomSender, nowMs), 0);
  assert.equal(senderNextWaitSeconds(globalSender, nowMs), 0);
});
