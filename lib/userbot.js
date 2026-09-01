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
        throw new Error(`Gagal memuat teleproto: ${error?.message || String(error)}`);
      }
    })();
  }
  return runtimePromise;
}

export function apiCredentials() {
  const apiIdRaw = String(process.env.TELEGRAM_API_ID || "").trim();
  const apiHash = String(process.env.TELEGRAM_API_HASH || "").trim();
  const apiId = Number.parseInt(apiIdRaw, 10);
  if (!apiIdRaw || !Number.isFinite(apiId) || apiId <= 0) {
    throw new Error("TELEGRAM_API_ID belum diisi atau tidak valid.");
  }
  if (!apiHash) throw new Error("TELEGRAM_API_HASH belum diisi.");
  return { apiId, apiHash };
}

export async function makeUserClient(sessionString = process.env.TELEGRAM_USER_SESSION || "") {
  const { apiId, apiHash } = apiCredentials();
  const { TelegramClient, StringSession } = await getTeleprotoRuntime();
  return new TelegramClient(
    new StringSession(String(sessionString || "")),
    apiId,
    apiHash,
    {
      connectionRetries: 5,
      floodSleepThreshold: 30
    }
  );
}

export async function connectAuthorizedUser() {
  const session = String(process.env.TELEGRAM_USER_SESSION || "").trim();
  if (!session) {
    throw new Error("TELEGRAM_USER_SESSION belum diisi. Buka /setup-userbot.html untuk login akun pengirim.");
  }
  const client = await makeUserClient(session);
  await client.connect();
  const authorized = await client.checkAuthorization();
  if (!authorized) {
    await client.disconnect();
    throw new Error("TELEGRAM_USER_SESSION tidak valid atau sudah logout.");
  }
  const me = await client.getMe();
  if (me?.bot) {
    await client.disconnect();
    throw new Error("TELEGRAM_USER_SESSION harus berasal dari akun Telegram biasa, bukan bot.");
  }
  return { client, me };
}

export function normalizeTargetReference(raw) {
  const input = String(raw || "").trim();
  if (!input) throw new Error("Masukkan @username atau link t.me grup/channel.");
  if (/^@[a-zA-Z0-9_]{5,}$/.test(input)) return input;
  if (/^[a-zA-Z0-9_]{5,}$/.test(input)) return `@${input}`;
  const match = input.match(/^https?:\/\/(?:www\.)?t\.me\/([a-zA-Z0-9_]{5,})(?:\/.*)?$/i);
  if (match) return `@${match[1]}`;
  if (/^-?\d+$/.test(input)) return input;
  throw new Error("Format target tidak dikenali. Gunakan @username, https://t.me/username, atau ID dialog yang sudah dikenal akun.");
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

export async function resolvePromoTarget(rawReference) {
  const reference = normalizeTargetReference(rawReference);
  const { client } = await connectAuthorizedUser();
  try {
    let entity;
    try {
      entity = await client.getEntity(reference);
    } catch (firstError) {
      // Numeric IDs sometimes need the dialog cache to be hydrated first.
      if (/^-?\d+$/.test(reference)) {
        await client.getDialogs({ limit: 500 });
        entity = await client.getEntity(reference);
      } else {
        throw firstError;
      }
    }

    const kind = entityKind(entity);
    if (!['group', 'supergroup', 'channel'].includes(kind)) {
      throw new Error("Target harus berupa grup, supergroup, atau channel Telegram.");
    }

    const username = entity?.username ? String(entity.username) : null;
    const canonicalRef = username ? `@${username}` : reference;
    return {
      target_ref: canonicalRef,
      peer_id: entity?.id == null ? null : String(entity.id),
      title: String(entity?.title || username || canonicalRef).slice(0, 255),
      chat_type: kind,
      username
    };
  } finally {
    try { await client.disconnect(); } catch {}
  }
}

export async function sendPromoToTarget(client, target, text) {
  const reference = String(target?.target_ref || target?.username || target?.peer_id || "").trim();
  if (!reference) throw new Error("Target reference kosong.");
  return client.sendMessage(reference, { message: String(text ?? "") });
}

export function describeMtprotoError(error) {
  const raw = String(error?.errorMessage || error?.message || error || "Unknown Telegram error");
  if (/CHANNEL_PRIVATE/i.test(raw)) return "Akun pengirim belum join / target private.";
  if (/CHAT_WRITE_FORBIDDEN|CHAT_SEND_PLAIN_FORBIDDEN/i.test(raw)) return "Akun pengirim tidak diizinkan mengirim pesan di target.";
  if (/USER_BANNED_IN_CHANNEL|CHAT_RESTRICTED/i.test(raw)) return "Akun pengirim dibatasi atau dibanned di target.";
  if (/SLOWMODE_WAIT/i.test(raw)) return `Slow mode target aktif: ${raw}`;
  if (/FLOOD_WAIT/i.test(raw)) return `Telegram meminta jeda pengiriman: ${raw}`;
  if (/USERNAME_NOT_OCCUPIED|USERNAME_INVALID/i.test(raw)) return "Username target tidak ditemukan / tidak valid.";
  return raw;
}
