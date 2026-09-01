import test from "node:test";
import assert from "node:assert/strict";
import { errorInfo, errorMessage } from "../lib/errors.js";

test("error formatter preserves structured errors instead of object Object", () => {
  const err = { message: { reason: "bad key" }, code: "PGRST301", details: { table: "promo_settings" } };
  const info = errorInfo(err);
  assert.notEqual(info.message, "[object Object]");
  assert.match(info.message, /bad key/i);
  assert.equal(info.code, "PGRST301");
  assert.match(info.details, /promo_settings/i);
  assert.match(errorMessage(err), /bad key/i);
});
