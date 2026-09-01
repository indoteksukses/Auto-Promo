function jwtRole(key) {
  try {
    const parts = String(key || "").split(".");
    if (parts.length !== 3) return null;
    const payload = JSON.parse(Buffer.from(parts[1].replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"));
    return typeof payload?.role === "string" ? payload.role : null;
  } catch {
    return null;
  }
}

export function classifySupabaseKey(key, source = "secret") {
  const value = String(key || "").trim();
  if (!value) return "missing";
  if (value.startsWith("sb_secret_")) return "secret";
  if (value.startsWith("sb_publishable_")) return "publishable";
  const role = jwtRole(value);
  if (role === "service_role") return "legacy_service_role";
  if (role === "anon") return "legacy_anon";
  return source === "legacy" ? "legacy_unknown" : "unknown";
}

export function supabaseConfigStatus(env = process.env) {
  const url = String(env.SUPABASE_URL || "").trim();
  const preferred = String(env.SUPABASE_SECRET_KEY || "").trim();
  const legacy = String(env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  const key = preferred || legacy;
  const source = preferred ? "secret" : "legacy";

  let urlValid = false;
  let host = null;
  try {
    const parsed = new URL(url);
    urlValid = parsed.protocol === "https:";
    host = parsed.hostname || null;
  } catch {}

  const keyType = classifySupabaseKey(key, source);
  const elevatedKey = ["secret", "legacy_service_role"].includes(keyType);
  return {
    urlConfigured: Boolean(url),
    urlValid,
    host,
    secretKeyConfigured: Boolean(preferred),
    serviceRoleKeyConfigured: Boolean(legacy),
    keyConfigured: Boolean(key),
    keyType,
    elevatedKey
  };
}
