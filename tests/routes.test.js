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

test("promo worker runs broadcast", () => {
  assert.match(worker, /runPromoOnce/);
  assert.match(worker, /endpoint:\s*"promo-worker"/);
});

test("easy scheduler accepts WEBHOOK_SETUP_KEY and supports non-sending check mode", () => {
  assert.match(worker, /WEBHOOK_SETUP_KEY/);
  assert.match(worker, /req\.query\?\.key/);
  assert.match(worker, /req\.query\?\.check/);
  assert.match(worker, /Mode check tidak mengirim promo/);
});


test("start flow can install Supabase scheduler without external cron service", async () => {
  const promo = await readFile(new URL("../lib/promo.js", import.meta.url), "utf8");
  const menu = await readFile(new URL("../lib/promo-menu.js", import.meta.url), "utf8");
  assert.match(promo, /install_promo_scheduler/);
  assert.match(promo, /await ensurePromoScheduler\(\)/);
  assert.match(menu, /Kirim Sekarang/);
  assert.match(menu, /triggerPromoWorkerNow/);
});
