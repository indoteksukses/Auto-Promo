import test from "node:test";
import assert from "node:assert/strict";
import {
  formatPromoInterval,
  normalizePromoSendDelayMs,
  parsePromoInterval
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
