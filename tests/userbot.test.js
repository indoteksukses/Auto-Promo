import test from "node:test";
import assert from "node:assert/strict";
import {
  apiCredentials,
  describeMtprotoError,
  normalizeTargetReference,
  telegramRateLimitInfo,
  telegramSessionInvalid
} from "../lib/userbot.js";

test("apiCredentials rejects partially numeric API IDs", () => {
  const previousId = process.env.TELEGRAM_API_ID;
  const previousHash = process.env.TELEGRAM_API_HASH;
  try {
    process.env.TELEGRAM_API_ID = "123abc";
    process.env.TELEGRAM_API_HASH = "0123456789abcdef0123456789abcdef";
    assert.throws(() => apiCredentials(), /tidak valid/i);

    process.env.TELEGRAM_API_ID = "123456";
    assert.deepEqual(apiCredentials(), {
      apiId: 123456,
      apiHash: "0123456789abcdef0123456789abcdef"
    });
  } finally {
    if (previousId === undefined) delete process.env.TELEGRAM_API_ID;
    else process.env.TELEGRAM_API_ID = previousId;
    if (previousHash === undefined) delete process.env.TELEGRAM_API_HASH;
    else process.env.TELEGRAM_API_HASH = previousHash;
  }
});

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


test("telegramSessionInvalid recognizes revoked sessions", () => {
  assert.equal(telegramSessionInvalid(new Error("SESSION_REVOKED")), true);
  assert.equal(telegramSessionInvalid(new Error("AUTH_KEY_UNREGISTERED")), true);
  assert.equal(telegramSessionInvalid(new Error("CHAT_WRITE_FORBIDDEN")), false);
});


test("userbot runtime uses an explicit sessions entrypoint for Vercel ESM", async () => {
  const { readFile } = await import("node:fs/promises");
  const source = await readFile(new URL("../lib/userbot.js", import.meta.url), "utf8");
  assert.match(source, /import\(\"teleproto\/sessions\/index\.js\"\)/);
  assert.doesNotMatch(source, /import\(\"teleproto\/sessions\"\)/);
});
