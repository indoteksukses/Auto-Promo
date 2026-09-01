import test from "node:test";
import assert from "node:assert/strict";
import { describeMtprotoError, normalizeTargetReference, telegramRateLimitInfo } from "../lib/userbot.js";

test("normalizeTargetReference accepts usernames and t.me links", () => {
  assert.equal(normalizeTargetReference("@salvatorrei"), "@salvatorrei");
  assert.equal(normalizeTargetReference("salvatorrei"), "@salvatorrei");
  assert.equal(normalizeTargetReference("https://t.me/salvatorrei"), "@salvatorrei");
  assert.equal(normalizeTargetReference("https://t.me/s/salvatorrei/123"), "@salvatorrei");
  assert.equal(normalizeTargetReference("@SalvatorRei"), "@salvatorrei");
});

test("normalizeTargetReference rejects unsupported invite formats", () => {
  assert.throws(() => normalizeTargetReference("https://t.me/+abcdef"), /Format target/i);
  assert.throws(() => normalizeTargetReference("https://t.me/c/123456/10"), /Format target/i);
  assert.throws(() => normalizeTargetReference("https://t.me/joinchat/abcdef"), /Format target/i);
});

test("describeMtprotoError makes common Telegram errors readable", () => {
  assert.match(describeMtprotoError(new Error("CHAT_WRITE_FORBIDDEN")), /tidak diizinkan/i);
  assert.match(describeMtprotoError(new Error("FLOOD_WAIT_25")), /jeda/i);
});


test("telegramRateLimitInfo detects account-wide limits", () => {
  assert.deepEqual(telegramRateLimitInfo(new Error("FLOOD_WAIT_125")), {
    global: true,
    code: "FLOOD_WAIT",
    waitSeconds: 125,
    stopAutomation: false
  });
  assert.equal(telegramRateLimitInfo(new Error("SLOWMODE_WAIT_10")), null);
  assert.equal(telegramRateLimitInfo(new Error("PEER_FLOOD")).stopAutomation, true);
});


test("userbot runtime uses an explicit sessions entrypoint for Vercel ESM", async () => {
  const { readFile } = await import("node:fs/promises");
  const source = await readFile(new URL("../lib/userbot.js", import.meta.url), "utf8");
  assert.match(source, /import\(\"teleproto\/sessions\/index\.js\"\)/);
  assert.doesNotMatch(source, /import\(\"teleproto\/sessions\"\)/);
});
