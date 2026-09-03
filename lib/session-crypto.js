import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  timingSafeEqual
} from "node:crypto";

const ENVELOPE_PREFIX = "enc:v1";
const MIN_KEY_LENGTH = 32;

function configuredSecret(env = process.env) {
  return String(
    env.SENDER_SESSION_ENCRYPTION_KEY ||
    env.TELEGRAM_SESSION_ENCRYPTION_KEY ||
    ""
  ).trim();
}

export function sessionEncryptionStatus(env = process.env) {
  const secret = configuredSecret(env);
  return {
    configured: Boolean(secret),
    strongEnough: secret.length >= MIN_KEY_LENGTH && Buffer.byteLength(secret, "utf8") >= MIN_KEY_LENGTH,
    minimumCharacters: MIN_KEY_LENGTH
  };
}

function encryptionKey() {
  const secret = configuredSecret();
  if (!secret) {
    throw new Error("SENDER_SESSION_ENCRYPTION_KEY belum diisi.");
  }
  if (secret.length < MIN_KEY_LENGTH || Buffer.byteLength(secret, "utf8") < MIN_KEY_LENGTH) {
    throw new Error(`SENDER_SESSION_ENCRYPTION_KEY minimal ${MIN_KEY_LENGTH} karakter.`);
  }
  return createHash("sha256").update(secret, "utf8").digest();
}

export function encryptSecret(value) {
  const plaintext = String(value || "");
  if (!plaintext) throw new Error("Nilai rahasia yang akan dienkripsi kosong.");

  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ciphertext = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final()
  ]);
  const tag = cipher.getAuthTag();

  return [
    ENVELOPE_PREFIX,
    iv.toString("base64url"),
    tag.toString("base64url"),
    ciphertext.toString("base64url")
  ].join(":");
}

export function decryptSecret(value, options = {}) {
  const encoded = String(value || "").trim();
  if (!encoded) throw new Error("Nilai rahasia terenkripsi kosong.");

  if (!encoded.startsWith(`${ENVELOPE_PREFIX}:`)) {
    if (options.allowPlaintext === true) return encoded;
    throw new Error("Format session terenkripsi tidak dikenali.");
  }

  const parts = encoded.split(":");
  if (parts.length !== 5 || `${parts[0]}:${parts[1]}` !== ENVELOPE_PREFIX) {
    throw new Error("Format session terenkripsi rusak.");
  }

  try {
    const iv = Buffer.from(parts[2], "base64url");
    const tag = Buffer.from(parts[3], "base64url");
    const ciphertext = Buffer.from(parts[4], "base64url");
    const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([
      decipher.update(ciphertext),
      decipher.final()
    ]).toString("utf8");
  } catch {
    throw new Error("Session tidak dapat didekripsi. Pastikan encryption key tidak berubah.");
  }
}

export function secureEqual(left, right) {
  const a = Buffer.from(String(left || ""), "utf8");
  const b = Buffer.from(String(right || ""), "utf8");
  if (a.length !== b.length || a.length === 0) return false;
  return timingSafeEqual(a, b);
}
