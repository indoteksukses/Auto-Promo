import { errorMessage } from "./errors.js";

let runtimePromise;

function pickExport(mod, name) {
  return mod?.[name] ?? mod?.default?.[name] ?? null;
}

export async function getTeleprotoRuntime() {
  if (!runtimePromise) {
    runtimePromise = (async () => {
      try {
        const [root, sessions] = await Promise.all([
          import("teleproto"),
          import("teleproto/sessions/index.js")
        ]);
        const TelegramClient = pickExport(root, "TelegramClient");
        const Api = pickExport(root, "Api");
        const StringSession = pickExport(sessions, "StringSession");
        if (!TelegramClient || !Api || !StringSession) {
          throw new Error("Runtime Telegram MTProto tidak lengkap.");
        }
        return { TelegramClient, Api, StringSession };
      } catch (error) {
        runtimePromise = null;
        throw new Error(`Gagal memuat teleproto: ${errorMessage(error)}`);
      }
    })();
  }
  return runtimePromise;
}

export function apiCredentials() {
  const apiIdRaw = String(process.env.TELEGRAM_API_ID || "").trim();
  const apiHash = String(process.env.TELEGRAM_API_HASH || "").trim();
  const apiId = /^\d+$/.test(apiIdRaw) ? Number(apiIdRaw) : Number.NaN;
  if (!Number.isSafeInteger(apiId) || apiId <= 0) {
    throw new Error("TELEGRAM_API_ID belum diisi atau tidak valid.");
  }
  if (!apiHash) throw new Error("TELEGRAM_API_HASH belum diisi.");
  return { apiId, apiHash };
}

export async function makeUserClient(sessionString = "") {
  const { apiId, apiHash } = apiCredentials();
  const { TelegramClient, StringSession } = await getTeleprotoRuntime();
  return new TelegramClient(
    new StringSession(String(sessionString || "")),
    apiId,
    apiHash,
    {
      connectionRetries: 5,
      // Surface every FLOOD_WAIT to the worker so it can persist the cooldown,
      // stop the run, and avoid hiding a rate-limit sleep inside one request.
      floodSleepThreshold: 0
    }
  );
}

export async function connectAuthorizedUser(sessionString = process.env.TELEGRAM_USER_SESSION || "") {
  const session = String(sessionString || "").trim();
  if (!session) {
    throw new Error("Session akun Telegram pengirim belum tersedia.");
  }
  const client = await makeUserClient(session);
  await client.connect();
  const authorized = await client.checkAuthorization();
  if (!authorized) {
    await client.disconnect();
    throw new Error("Session akun Telegram tidak valid atau sudah logout.");
  }
  const me = await client.getMe();
  if (me?.bot) {
    await client.disconnect();
    throw new Error("Session pengirim harus berasal dari akun Telegram biasa, bukan bot.");
  }
  return { client, me };
}

export function normalizeTargetReference(raw) {
  const input = String(raw || "").trim();
  if (!input) throw new Error("Masukkan @username atau link t.me grup/channel.");

  if (/^@[a-zA-Z0-9_]{5,}$/.test(input)) return `@${input.slice(1).toLowerCase()}`;
  if (/^[a-zA-Z0-9_]{5,}$/.test(input)) return `@${input.toLowerCase()}`;

  try {
    const url = new URL(input);
    if (/^(?:www\.)?t\.me$/i.test(url.hostname)) {
      const parts = url.pathname.split("/").filter(Boolean);
      if (parts[0]?.toLowerCase() === "s") parts.shift();
      const candidate = parts[0] || "";
      const reserved = new Set(["c", "joinchat", "share", "addstickers", "proxy", "socks", "login", "iv"]);
      if (/^[a-zA-Z0-9_]{5,}$/.test(candidate) && !reserved.has(candidate.toLowerCase())) {
        return `@${candidate.toLowerCase()}`;
      }
    }
  } catch {}

  if (/^-?\d+$/.test(input)) return input;
  throw new Error("Format target tidak dikenali. Gunakan @username, https://t.me/username, atau ID dialog yang sudah dikenal akun.");
}

function entityLikeFromReference(reference) {
  const value = String(reference || "").trim();
  if (/^-?\d+$/.test(value)) {
    const numeric = Number(value);
    if (Number.isSafeInteger(numeric)) return numeric;
  }
  return value;
}

function entityKind(entity) {
  const className = String(entity?.className || entity?.constructor?.name || "").toLowerCase();
  if (className.includes("user")) return "user";
  if (entity?.broadcast) return "channel";
  if (entity?.megagroup) return "supergroup";
  if (className.includes("channel")) return entity?.megagroup ? "supergroup" : "channel";
  if (className.includes("chat")) return "group";
  return "unknown";
}

export async function resolvePromoTargetWithClient(client, rawReference) {
  if (!client) throw new Error("Client Telegram belum tersedia.");
  const reference = normalizeTargetReference(rawReference);
  const entityLike = entityLikeFromReference(reference);

  let entity;
  try {
    entity = await client.getEntity(entityLike);
  } catch (firstError) {
    if (/^-?\d+$/.test(reference)) {
      await client.getDialogs({ limit: 500 });
      entity = await client.getEntity(entityLike);
    } else {
      throw firstError;
    }
  }

  const kind = entityKind(entity);
  if (!["group", "supergroup", "channel"].includes(kind)) {
    throw new Error("Target harus berupa grup, supergroup, atau channel Telegram.");
  }

  const username = entity?.username
    ? String(entity.username).replace(/^@/, "").toLowerCase()
    : null;
  const canonicalRef = username ? `@${username}` : reference;
  return {
    target_ref: canonicalRef,
    peer_id: entity?.id == null ? null : String(entity.id),
    title: String(entity?.title || username || canonicalRef).slice(0, 255),
    chat_type: kind,
    username
  };
}

export async function resolvePromoTarget(rawReference, sessionString = process.env.TELEGRAM_USER_SESSION || "") {
  const { client } = await connectAuthorizedUser(sessionString);
  try {
    return await resolvePromoTargetWithClient(client, rawReference);
  } finally {
    try { await client.disconnect(); } catch {}
  }
}

export async function sendPromoToTarget(client, target, text) {
  const reference = String(target?.target_ref || target?.username || target?.peer_id || "").trim();
  if (!reference) throw new Error("Target reference kosong.");

  let entityLike = entityLikeFromReference(reference);
  if (/^-?\d+$/.test(reference)) {
    await client.getDialogs({ limit: 500 });
    entityLike = await client.getInputEntity(entityLike);
  }

  return client.sendMessage(entityLike, { message: String(text ?? "") });
}

export async function joinPromoTargetWithClient(client, target) {
  if (!client) throw new Error("Client Telegram belum tersedia.");
  const username = target?.username
    ? `@${String(target.username).replace(/^@/, "").toLowerCase()}`
    : null;
  const rawRef = String(username || target?.target_ref || "").trim();
  if (!rawRef || /^-?\d+$/.test(rawRef)) {
    return { status: "skipped", reason: "no_public_username" };
  }

  const { Api } = await getTeleprotoRuntime();
  const inputEntity = await client.getInputEntity(rawRef);
  try {
    await client.invoke(new Api.channels.JoinChannel({ channel: inputEntity }));
    return { status: "joined" };
  } catch (error) {
    const raw = rawMtprotoError(error);
    if (/USER_ALREADY_PARTICIPANT/i.test(raw)) {
      return { status: "already_member" };
    }
    if (/INVITE_REQUEST_SENT/i.test(raw)) {
      return { status: "pending_approval" };
    }
    throw error;
  }
}

export async function listJoinedDialogKeys(client, limit = 500) {
  if (!client) throw new Error("Client Telegram belum tersedia.");
  const dialogs = await client.getDialogs({ limit });
  const peerIds = new Set();
  const usernames = new Set();

  for (const dialog of dialogs || []) {
    const entity = dialog?.entity;
    if (!entity) continue;
    const kind = entityKind(entity);
    if (!["group", "supergroup", "channel"].includes(kind)) continue;
    if (entity.left) continue;

    if (entity.id != null) {
      const idStr = String(entity.id).trim();
      if (idStr) {
        peerIds.add(idStr);
        peerIds.add(idStr.replace(/^-100/, ""));
      }
    }
    if (entity.username) {
      const handle = String(entity.username).trim().replace(/^@/, "").toLowerCase();
      if (handle) usernames.add(handle);
    }
  }

  return { peerIds, usernames };
}

function rawMtprotoError(error) {
  return errorMessage(error);
}

export function telegramRateLimitInfo(error) {
  const raw = rawMtprotoError(error);
  const flood = raw.match(/(?:FLOOD_WAIT|FLOOD_PREMIUM_WAIT)_(\d+)/i);
  if (flood) {
    return {
      global: true,
      code: "FLOOD_WAIT",
      waitSeconds: Math.max(1, Number.parseInt(flood[1], 10) || 1),
      stopAutomation: false
    };
  }
  if (/PEER_FLOOD/i.test(raw)) {
    return {
      global: true,
      code: "PEER_FLOOD",
      waitSeconds: null,
      stopAutomation: true
    };
  }
  return null;
}

export function telegramSessionInvalid(error) {
  const raw = rawMtprotoError(error);
  return /AUTH_KEY_UNREGISTERED|AUTH_KEY_DUPLICATED|SESSION_REVOKED|SESSION_EXPIRED|USER_DEACTIVATED|USER_DEACTIVATED_BAN/i.test(raw);
}

export function describeMtprotoError(error) {
  const raw = rawMtprotoError(error);
  if (/CHANNEL_PRIVATE/i.test(raw)) return "Akun pengirim belum join atau target bersifat private.";
  if (/CHAT_WRITE_FORBIDDEN|CHAT_SEND_PLAIN_FORBIDDEN/i.test(raw)) return "Akun pengirim tidak diizinkan mengirim pesan di target.";
  if (/USER_BANNED_IN_CHANNEL|CHAT_RESTRICTED|USER_RESTRICTED/i.test(raw)) return "Akun pengirim dibatasi atau dibanned di target.";
  if (/CHAT_ADMIN_REQUIRED/i.test(raw)) return "Target memerlukan hak admin atau izin posting.";
  if (/SLOWMODE_WAIT/i.test(raw)) return `Slow mode target aktif: ${raw}`;
  if (/(?:FLOOD_WAIT|FLOOD_PREMIUM_WAIT)/i.test(raw)) return `Telegram meminta jeda pengiriman: ${raw}`;
  if (/PEER_FLOOD/i.test(raw)) return "Telegram membatasi akun karena pola pengiriman. Otomatisasi dihentikan untuk melindungi akun.";
  if (/AUTH_KEY_UNREGISTERED|AUTH_KEY_DUPLICATED|SESSION_REVOKED|SESSION_EXPIRED/i.test(raw)) return "Session akun tidak valid, kedaluwarsa, atau telah dicabut. Login ulang akun tersebut.";
  if (/USER_DEACTIVATED/i.test(raw)) return "Akun Telegram tidak aktif atau dinonaktifkan.";
  if (/USERNAME_NOT_OCCUPIED|USERNAME_INVALID/i.test(raw)) return "Username target tidak ditemukan atau tidak valid.";
  if (/MESSAGE_TOO_LONG/i.test(raw)) return "Pesan terlalu panjang untuk dikirim Telegram.";
  return raw;
}
