import test from "node:test";
import assert from "node:assert/strict";
import { supabaseConfigStatus } from "../lib/supabase-config.js";

test("supabase config distinguishes secret from publishable keys", () => {
  let status = supabaseConfigStatus({
    SUPABASE_URL: "https://abc.supabase.co",
    SUPABASE_SECRET_KEY: "sb_secret_test"
  });
  assert.equal(status.keyType, "secret");
  assert.equal(status.elevatedKey, true);

  status = supabaseConfigStatus({
    SUPABASE_URL: "https://abc.supabase.co",
    SUPABASE_SECRET_KEY: "sb_publishable_test"
  });
  assert.equal(status.keyType, "publishable");
  assert.equal(status.elevatedKey, false);
});
