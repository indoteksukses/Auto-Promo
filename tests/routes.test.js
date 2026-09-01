import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const setup = await readFile(new URL("../api/setup.js", import.meta.url), "utf8");
const sender = await readFile(new URL("../api/sender-check.js", import.meta.url), "utf8");
const worker = await readFile(new URL("../api/promo-worker.js", import.meta.url), "utf8");

test("sender/setup diagnostics cannot invoke promo broadcasting", () => {
  assert.doesNotMatch(setup, /runPromoOnce/);
  assert.doesNotMatch(sender, /runPromoOnce|sendPromoToTarget/);
  assert.match(sender, /endpoint:\s*"sender-check"/);
});

test("promo worker is the only endpoint in this group that runs broadcast", () => {
  assert.match(worker, /runPromoOnce/);
  assert.match(worker, /endpoint:\s*"promo-worker"/);
});
