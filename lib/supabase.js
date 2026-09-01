import { createClient } from "@supabase/supabase-js";
import { classifySupabaseKey, supabaseConfigStatus } from "./supabase-config.js";

let client;
let clientFingerprint;

export function getSupabaseConfigStatus() {
  return supabaseConfigStatus(process.env);
}

export function getSupabase() {
  const url = String(process.env.SUPABASE_URL || "").trim().replace(/\/+$/, "");
  const preferred = String(process.env.SUPABASE_SECRET_KEY || "").trim();
  const legacy = String(process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  const key = preferred || legacy;

  if (!url || !key) {
    throw new Error("SUPABASE_URL dan SUPABASE_SECRET_KEY/SUPABASE_SERVICE_ROLE_KEY belum diisi.");
  }

  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error("SUPABASE_URL bukan URL yang valid.");
  }
  if (parsed.protocol !== "https:") {
    throw new Error("SUPABASE_URL harus menggunakan https://");
  }

  const keyType = classifySupabaseKey(key, preferred ? "secret" : "legacy");
  if (["publishable", "legacy_anon"].includes(keyType)) {
    throw new Error("Supabase key yang dipakai adalah Publishable/anon key. Backend Promo Bot harus memakai Secret key (sb_secret_...) atau legacy service_role key.");
  }

  const fingerprint = `${url}|${key.slice(0, 12)}|${key.length}`;
  if (!client || clientFingerprint !== fingerprint) {
    client = createClient(url, key, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false
      }
    });
    clientFingerprint = fingerprint;
  }

  return client;
}
