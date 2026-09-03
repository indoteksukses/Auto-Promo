import test from "node:test";
import assert from "node:assert/strict";
import {
  decryptSecret,
  encryptSecret,
  secureEqual,
  sessionEncryptionStatus
} from "../lib/session-crypto.js";

const previousKey = process.env.SENDER_SESSION_ENCRYPTION_KEY;
process.env.SENDER_SESSION_ENCRYPTION_KEY = "test-key-that-is-at-least-thirty-two-characters-long";

test.after(() => {
  if (previousKey === undefined) delete process.env.SENDER_SESSION_ENCRYPTION_KEY;
  else process.env.SENDER_SESSION_ENCRYPTION_KEY = previousKey;
});

test("session encryption round-trips without exposing plaintext", () => {
  const plaintext = "telegram-session-secret-value";
  const encrypted = encryptSecret(plaintext);
  assert.match(encrypted, /^enc:v1:/);
  assert.doesNotMatch(encrypted, /telegram-session-secret-value/);
  assert.equal(decryptSecret(encrypted), plaintext);
});

test("session encryption uses a random IV", () => {
  const first = encryptSecret("same-value");
  const second = encryptSecret("same-value");
  assert.notEqual(first, second);
  assert.equal(decryptSecret(first), "same-value");
  assert.equal(decryptSecret(second), "same-value");
});

test("tampered ciphertext is rejected", () => {
  const encrypted = encryptSecret("secret");
  const tampered = `${encrypted.slice(0, -1)}${encrypted.endsWith("A") ? "B" : "A"}`;
  assert.throws(() => decryptSecret(tampered), /tidak dapat didekripsi/i);
});

test("encryption status and secure comparison are strict", () => {
  assert.equal(sessionEncryptionStatus().strongEnough, true);
  assert.equal(secureEqual("setup-key", "setup-key"), true);
  assert.equal(secureEqual("setup-key", "wrong-key"), false);
  assert.equal(secureEqual("", ""), false);
});
