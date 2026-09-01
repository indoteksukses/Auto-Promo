import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const sql = await readFile(new URL("../supabase.sql", import.meta.url), "utf8");

test("supabase schema does not hardcode the legacy target sequence", () => {
  assert.doesNotMatch(sql, /grant\s+usage[^;]*promo_targets_id_seq/i);
  assert.match(sql, /pg_get_serial_sequence\(v_table, 'id'\)/i);
});

test("supabase schema migrates v1 promo_targets and includes a run lease", () => {
  assert.match(sql, /column_name = 'chat_id'/i);
  assert.match(sql, /promo_targets_v2_build/i);
  assert.match(sql, /run_lock_until/i);
  assert.match(sql, /drop function if exists public\.claim_promo_run\(\)/i);
  assert.match(sql, /complete_promo_run/i);
});
