export const SENDER_ROTATION_MODES = Object.freeze({
  PER_TARGET: "per_target",
  PER_RUN: "per_run"
});

export function normalizeSenderRotationMode(value) {
  const mode = String(value || "").trim().toLowerCase();
  return mode === SENDER_ROTATION_MODES.PER_RUN
    ? SENDER_ROTATION_MODES.PER_RUN
    : SENDER_ROTATION_MODES.PER_TARGET;
}

export function rotationCursorIndex(cursor, length) {
  if (!Number.isInteger(length) || length <= 0) return 0;
  try {
    const normalized = BigInt(String(cursor || 0));
    const mod = normalized % BigInt(length);
    return Number(mod >= 0n ? mod : mod + BigInt(length));
  } catch {
    const numeric = Number(cursor || 0);
    if (!Number.isFinite(numeric)) return 0;
    return ((Math.trunc(numeric) % length) + length) % length;
  }
}

export function buildSenderAssignments(targets, senders, cursor = 0, mode = SENDER_ROTATION_MODES.PER_TARGET) {
  const targetList = Array.isArray(targets) ? targets : [];
  const senderList = Array.isArray(senders) ? senders : [];
  if (!senderList.length) throw new Error("Tidak ada akun pengirim yang siap.");

  const normalizedMode = normalizeSenderRotationMode(mode);
  const base = rotationCursorIndex(cursor, senderList.length);

  return targetList.map((target, targetIndex) => {
    const senderIndex = normalizedMode === SENDER_ROTATION_MODES.PER_RUN
      ? base
      : (base + targetIndex) % senderList.length;
    return {
      target,
      sender: senderList[senderIndex],
      senderIndex,
      targetIndex
    };
  });
}
