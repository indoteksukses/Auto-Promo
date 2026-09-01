import test from "node:test";
import assert from "node:assert/strict";
import { describeMtprotoError, normalizeTargetReference } from "../lib/userbot.js";

test("normalizeTargetReference accepts usernames and t.me links", () => {
  assert.equal(normalizeTargetReference("@salvatorrei"), "@salvatorrei");
  assert.equal(normalizeTargetReference("salvatorrei"), "@salvatorrei");
  assert.equal(normalizeTargetReference("https://t.me/salvatorrei"), "@salvatorrei");
});

test("normalizeTargetReference rejects unsupported invite formats", () => {
  assert.throws(() => normalizeTargetReference("https://t.me/+abcdef"), /Format target/i);
});

test("describeMtprotoError makes common Telegram errors readable", () => {
  assert.match(describeMtprotoError(new Error("CHAT_WRITE_FORBIDDEN")), /tidak diizinkan/i);
  assert.match(describeMtprotoError(new Error("FLOOD_WAIT_25")), /jeda/i);
});
