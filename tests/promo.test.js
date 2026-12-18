import test from "node:test";
import assert from "node:assert/strict";
import {
  applyDelayJitterMs,
  applyIntervalJitter,
  canSenderAutoJoinNow,
  findDuplicatePromoTarget,
  formatActiveHours,
  formatPromoInterval,
  isWithinActiveHours,
  jakartaDateKey,
  normalizeAutoJoinDailyLimit,
  normalizeAutoJoinIntervalSeconds,
  normalizeJitterPercent,
  normalizePromoSendDelayMs,
  parseActiveHours,
  parseAutoJoinDailyLimit,
  parseAutoJoinInterval,
  parseJitterPercent,
  parsePromoInterval,
  remainingDailyJoins,
  resolvePromoSendDelayMs,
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

test("active hours parser and WIB window checks work for normal and overnight ranges", () => {
  assert.deepEqual(parseActiveHours("08:00-22:00"), { startMinute: 480, endMinute: 1320 });
  assert.deepEqual(parseActiveHours("8-22"), { startMinute: 480, endMinute: 1320 });
  assert.deepEqual(parseActiveHours("off"), { startMinute: null, endMinute: null });
  assert.throws(() => parseActiveHours("08:00-08:00"), /tidak boleh sama/i);
  assert.throws(() => parseActiveHours("25:00-22:00"), /00:00 sampai 23:59/i);

  assert.equal(formatActiveHours(480, 1320), "08:00 - 22:00 WIB");
  assert.equal(formatActiveHours(null, null), "24 jam (nonaktif)");

  // 2026-12-15T03:00:00Z = 10:00 WIB (inside 08:00-22:00)
  const tenAmWib = Date.parse("2026-12-15T03:00:00.000Z");
  // 2026-12-15T16:00:00Z = 23:00 WIB (outside 08:00-22:00, inside 20:00-06:00)
  const elevenPmWib = Date.parse("2026-12-15T16:00:00.000Z");

  assert.equal(isWithinActiveHours(tenAmWib, 480, 1320), true);
  assert.equal(isWithinActiveHours(elevenPmWib, 480, 1320), false);
  assert.equal(isWithinActiveHours(elevenPmWib, 1200, 360), true);
  assert.equal(isWithinActiveHours(tenAmWib, 1200, 360), false);
  assert.equal(isWithinActiveHours(elevenPmWib, null, null), true);
});

test("random jitter helpers parse, clamp, and apply symmetric jitter", () => {
  assert.equal(parseJitterPercent("off"), 0);
  assert.equal(parseJitterPercent("15%"), 15);
  assert.equal(parseJitterPercent("25"), 25);
  assert.throws(() => parseJitterPercent("60"), /0% sampai 50%/i);
  assert.equal(normalizeJitterPercent(99), 50);
  assert.equal(normalizeJitterPercent(-5), 0);

  assert.equal(applyIntervalJitter(1000, 0, () => 1), 1000);
  assert.equal(applyIntervalJitter(1000, 20, () => 0), 800);
  assert.equal(applyIntervalJitter(1000, 20, () => 1), 1200);
  assert.equal(applyIntervalJitter(60, 50, () => 0), 60);

  assert.equal(applyDelayJitterMs(3000, 0, () => 1), 3000);
  assert.equal(applyDelayJitterMs(3000, 20, () => 0), 2400);
  assert.equal(applyDelayJitterMs(3000, 20, () => 1), 3600);
  assert.equal(applyDelayJitterMs(1000, 50, () => 0), 1000);
});

test("auto-join daily quota helpers parse, clamp, and compute WIB day keys", () => {
  assert.equal(parseAutoJoinDailyLimit("off"), 0);
  assert.equal(parseAutoJoinDailyLimit("3"), 3);
  assert.throws(() => parseAutoJoinDailyLimit("10"), /0 sampai 5/i);
  assert.equal(normalizeAutoJoinDailyLimit(9), 5);
  assert.equal(normalizeAutoJoinDailyLimit(-1), 0);

  assert.equal(remainingDailyJoins(3, 0), 3);
  assert.equal(remainingDailyJoins(3, 2), 1);
  assert.equal(remainingDailyJoins(3, 3), 0);
  assert.equal(remainingDailyJoins(0, 0), 0);

  // 2026-12-15T17:30:00Z = 2026-12-16 00:30 WIB
  assert.equal(jakartaDateKey(Date.parse("2026-12-15T17:30:00.000Z")), "2026-12-16");
  // 2026-12-15T16:30:00Z = 2026-12-15 23:30 WIB
  assert.equal(jakartaDateKey(Date.parse("2026-12-15T16:30:00.000Z")), "2026-12-15");
});

test("chunked send mode supports 1 to 5 targets per run and advances cursor", async () => {
  const {
    buildChunkedAssignments,
    normalizePromoSendMode,
    parseTargetsPerRun,
    PROMO_SEND_MODES
  } = await import("../lib/sender-rotation.js");
  assert.equal(normalizePromoSendMode("satu"), PROMO_SEND_MODES.ONE_BY_ONE);
  assert.equal(normalizePromoSendMode("3"), PROMO_SEND_MODES.ONE_BY_ONE);
  assert.equal(normalizePromoSendMode("batch"), PROMO_SEND_MODES.BATCH);
  assert.equal(parseTargetsPerRun("semua"), 0);
  assert.equal(parseTargetsPerRun("satu"), 1);
  assert.equal(parseTargetsPerRun("3"), 3);
  assert.equal(parseTargetsPerRun("5"), 5);
  assert.throws(() => parseTargetsPerRun("6"), /1, 2, 3, 4, 5/i);

  const targets = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }, { id: 5 }, { id: 6 }];
  const senders = [{ id: "A" }, { id: "B" }];

  const r1 = buildChunkedAssignments(targets, senders, 0, 0, "per_target", 3);
  assert.equal(r1.assignments.length, 3);
  assert.deepEqual(r1.assignments.map(a => [a.target.id, a.sender.id]), [[1, "A"], [2, "B"], [3, "A"]]);
  assert.equal(r1.nextTargetCursor, 3);

  const r2 = buildChunkedAssignments(targets, senders, r1.nextTargetCursor, 1, "per_target", 3);
  assert.deepEqual(r2.assignments.map(a => [a.target.id, a.sender.id]), [[4, "B"], [5, "A"], [6, "B"]]);
  assert.equal(r2.nextTargetCursor, 6);

  const r3 = buildChunkedAssignments(targets, senders, 0, 1, "per_run", 2);
  assert.deepEqual(r3.assignments.map(a => [a.target.id, a.sender.id]), [[1, "B"], [2, "B"]]);
  assert.equal(r3.nextTargetCursor, 2);
});

test("findDuplicatePromoTarget detects duplicates by peer_id, target_ref, or username", () => {
  const existing = [
    { id: 10, target_ref: "@promogrup", peer_id: "100123456", username: "promogrup", title: "Promo Grup" },
    { id: 11, target_ref: "-100999888", peer_id: "999888", username: null, title: "Private Grup" }
  ];

  assert.equal(findDuplicatePromoTarget(existing, { target_ref: "@PromoGrup", peer_id: "999999", username: "promogrup" })?.id, 10);
  assert.equal(findDuplicatePromoTarget(existing, { target_ref: "@newname", peer_id: "100123456", username: "newname" })?.id, 10);
  assert.equal(findDuplicatePromoTarget(existing, { target_ref: "@other", peer_id: "999888", username: "other" })?.id, 11);
  assert.equal(findDuplicatePromoTarget(existing, { target_ref: "@promogrup", peer_id: "100123456", username: "promogrup" }, 10), null);
  assert.equal(findDuplicatePromoTarget(existing, { target_ref: "@grupbaru", peer_id: "777777", username: "grupbaru" }), null);
});

test("auto-join interval scheduler parses bounds and checks elapsed time", () => {
  assert.equal(parseAutoJoinInterval("off"), 0);
  assert.equal(parseAutoJoinInterval("1h"), 3600);
  assert.equal(parseAutoJoinInterval("2h"), 7200);
  assert.equal(parseAutoJoinInterval("30m"), 1800);
  assert.throws(() => parseAutoJoinInterval("10m"), /30 menit/i);
  assert.equal(normalizeAutoJoinIntervalSeconds(0), 0);
  assert.equal(normalizeAutoJoinIntervalSeconds(7200), 7200);

  const nowMs = Date.parse("2026-12-16T10:00:00.000Z");
  assert.equal(canSenderAutoJoinNow(null, 3600, nowMs), true);
  assert.equal(canSenderAutoJoinNow("2026-12-16T09:30:00.000Z", 3600, nowMs), false);
  assert.equal(canSenderAutoJoinNow("2026-12-16T08:59:00.000Z", 3600, nowMs), true);
  assert.equal(canSenderAutoJoinNow("2026-12-16T08:00:00.000Z", 0, nowMs), false);
});

test("resolvePromoSendDelayMs enforces 10s minimum delay for chunked 1-5 modes", () => {
  assert.equal(resolvePromoSendDelayMs({ defaultDelayMs: 3000, isChunked: false, jitterPercent: 0 }), 3000);
  assert.equal(resolvePromoSendDelayMs({ defaultDelayMs: 3000, isChunked: true, jitterPercent: 0 }), 10000);
  assert.equal(resolvePromoSendDelayMs({ defaultDelayMs: 12000, isChunked: true, jitterPercent: 0 }), 12000);
  assert.equal(resolvePromoSendDelayMs({ defaultDelayMs: 3000, isChunked: true, jitterPercent: 10, rng: () => 0 }), 9000);
  assert.equal(resolvePromoSendDelayMs({ defaultDelayMs: 3000, isChunked: true, jitterPercent: 10, rng: () => 1 }), 11000);
});

test("buildPerSenderAwareAssignments supports per-account send modes and cursors", async () => {
  const { buildPerSenderAwareAssignments, senderEffectiveTargetsPerRun } = await import("../lib/sender-rotation.js");
  const targets = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }, { id: 5 }];
  const senderA = { id: 10, targets_per_run: 2, target_cursor: 0 };
  const senderB = { id: 20, targets_per_run: null, target_cursor: 0 };

  assert.equal(senderEffectiveTargetsPerRun(senderA, 0), 2);
  assert.equal(senderEffectiveTargetsPerRun(senderB, 3), 3);

  const plan = buildPerSenderAwareAssignments(targets, [senderA, senderB], {
    globalTargetsPerRun: 1,
    globalTargetCursor: 1,
    senderCursor: 0,
    rotationMode: "per_target"
  });

  // Sender A gets 2 targets (id 1, 2) with cursor advancing to 2; Sender B falls back to global (1 target: id 2) with global cursor advancing to 2
  assert.deepEqual(plan.assignments.map(a => [a.sender.id, a.target.id, a.targetsPerRun]), [
    [10, 1, 2],
    [20, 2, 1],
    [10, 2, 2]
  ]);
  assert.equal(plan.nextGlobalTargetCursor, 2);
  assert.deepEqual(plan.senderCursorUpdates, [{ id: 10, target_cursor: 2 }]);
});
