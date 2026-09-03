import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const setup = await readFile(new URL("../api/setup.js", import.meta.url), "utf8");
const sender = await readFile(new URL("../api/sender-check.js", import.meta.url), "utf8");
const senders = await readFile(new URL("../api/senders.js", import.meta.url), "utf8");
const auth = await readFile(new URL("../api/userbot-auth.js", import.meta.url), "utf8");
const worker = await readFile(new URL("../api/promo-worker.js", import.meta.url), "utf8");
const promo = await readFile(new URL("../lib/promo.js", import.meta.url), "utf8");
const senderStore = await readFile(new URL("../lib/senders.js", import.meta.url), "utf8");
const menu = await readFile(new URL("../lib/promo-menu.js", import.meta.url), "utf8");
const setupPage = await readFile(new URL("../public/setup-userbot.html", import.meta.url), "utf8");
const vercel = JSON.parse(await readFile(new URL("../vercel.json", import.meta.url), "utf8"));

test("sender and setup diagnostics cannot invoke promo broadcasting", () => {
  assert.doesNotMatch(setup, /runPromoOnce/);
  assert.doesNotMatch(sender, /runPromoOnce|sendPromoToTarget/);
  assert.doesNotMatch(senders, /runPromoOnce|sendPromoToTarget/);
  assert.match(sender, /endpoint:\s*"sender-check"/);
  assert.match(senders, /endpoint:\s*"senders"/);
});

test("multi-account endpoint provides explicit protected account actions", () => {
  for (const action of ["toggle", "rename", "delete", "check", "import-legacy"]) {
    assert.match(senders, new RegExp(`action === "${action}"`));
  }
  assert.match(senders, /secureEqual/);
  assert.match(senders, /Session Telegram tidak pernah dikembalikan/);
});

test("web login stores encrypted sessions without showing a copy field", () => {
  assert.match(auth, /encryptSecret\(client\.session\.save\(\)\)/);
  assert.match(auth, /upsertPromoSender/);
  assert.doesNotMatch(auth, /Copy sessionString|sessionString\s*,\s*message/);
  assert.doesNotMatch(setupPage, /id="session"|copySession|Copy Session/);
  assert.match(setupPage, /AES-256-GCM/);
  assert.match(setupPage, /\/api\/senders/);
  const setupHeaders = vercel.headers?.find(item => item.source === "/setup-userbot.html")?.headers || [];
  const headerMap = Object.fromEntries(setupHeaders.map(item => [item.key.toLowerCase(), item.value]));
  assert.match(headerMap["content-security-policy"] || "", /frame-ancestors 'none'/);
  assert.equal(headerMap["cache-control"], "no-store, max-age=0");
});

test("promo worker runs broadcast and respects global Telegram limits", () => {
  assert.match(worker, /runPromoOnce/);
  assert.match(worker, /endpoint:\s*"promo-worker"/);
  assert.match(promo, /if \(rateLimit\?\.global\)/);
  assert.match(promo, /stoppedEarly = true/);
  assert.match(promo, /does not retry the same send with another account/);
  assert.match(promo, /client\?\.session\?\.save/);
  assert.match(senderStore, /patch\.session_encrypted = encryptSecret\(refreshedSession\)/);
});

test("scheduler accepts private headers and supports non-sending check mode", () => {
  assert.match(worker, /WEBHOOK_SETUP_KEY/);
  assert.match(worker, /x-setup-key/);
  assert.match(worker, /req\.query\?\.check/);
  assert.match(worker, /Mode check tidak mengirim promo/);
});

test("start flow installs Supabase scheduler and menu exposes account rotation", () => {
  assert.match(promo, /install_promo_scheduler/);
  assert.match(promo, /await ensurePromoScheduler\(\)/);
  assert.match(menu, /pm:senders:0/);
  assert.match(menu, /pm:rotation:per_target/);
  assert.match(menu, /pm:rotation:per_run/);
  assert.match(menu, /triggerPromoWorkerNow/);
});
