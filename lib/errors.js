function safeJson(value) {
  try {
    return JSON.stringify(value);
  } catch {
    return null;
  }
}

function toText(value) {
  if (value == null) return null;
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return safeJson(value) || String(value);
}

export function errorInfo(error) {
  const message =
    toText(error?.errorMessage) ||
    toText(error?.message) ||
    toText(error?.description) ||
    toText(error) ||
    "Unknown error";

  const info = { message };
  const code = toText(error?.code || error?.errorCode || error?.statusCode || error?.status);
  const details = toText(error?.details);
  const hint = toText(error?.hint);
  const name = toText(error?.name);

  if (code) info.code = code;
  if (details && details !== message) info.details = details;
  if (hint) info.hint = hint;
  if (name && name !== "Error") info.name = name;
  return info;
}

export function errorMessage(error) {
  return errorInfo(error).message;
}
