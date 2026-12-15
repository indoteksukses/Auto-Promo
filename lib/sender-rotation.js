export const SENDER_ROTATION_MODES = Object.freeze({
  PER_TARGET: "per_target",
  PER_RUN: "per_run"
});

export const PROMO_SEND_MODES = Object.freeze({
  BATCH: "batch",
  ONE_BY_ONE: "one_by_one"
});

export function normalizeSenderRotationMode(value) {
  const mode = String(value || "").trim().toLowerCase();
  return mode === SENDER_ROTATION_MODES.PER_RUN
    ? SENDER_ROTATION_MODES.PER_RUN
    : SENDER_ROTATION_MODES.PER_TARGET;
}

export function normalizePromoSendMode(value) {
  const mode = String(value || "").trim().toLowerCase();
  if (["one_by_one", "one-by-one", "single", "satu", "satupersatu", "1"].includes(mode)) {
    return PROMO_SEND_MODES.ONE_BY_ONE;
  }
  return PROMO_SEND_MODES.BATCH;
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

export function buildOneByOneAssignments(targets, senders, targetCursor = 0, senderCursor = 0, rotationMode = SENDER_ROTATION_MODES.PER_TARGET) {
  const targetList = Array.isArray(targets) ? targets : [];
  const senderList = Array.isArray(senders) ? senders : [];
  if (!senderList.length) throw new Error("Tidak ada akun pengirim yang siap.");
  if (!targetList.length) return { assignments: [], nextTargetCursor: Number(targetCursor || 0) };

  const normalizedMode = normalizeSenderRotationMode(rotationMode);
  const startTargetIndex = rotationCursorIndex(targetCursor, targetList.length);
  const baseSenderIndex = rotationCursorIndex(senderCursor, senderList.length);

  if (normalizedMode === SENDER_ROTATION_MODES.PER_RUN) {
    return {
      assignments: [{
        target: targetList[startTargetIndex],
        sender: senderList[baseSenderIndex],
        senderIndex: baseSenderIndex,
        targetIndex: startTargetIndex
      }],
      nextTargetCursor: (Number(targetCursor || 0) || 0) + 1
    };
  }

  const count = Math.min(senderList.length, targetList.length);
  const assignments = [];
  for (let offset = 0; offset < count; offset += 1) {
    const targetIndex = (startTargetIndex + offset) % targetList.length;
    const senderIndex = (baseSenderIndex + offset) % senderList.length;
    assignments.push({
      target: targetList[targetIndex],
      sender: senderList[senderIndex],
      senderIndex,
      targetIndex
    });
  }

  return {
    assignments,
    nextTargetCursor: (Number(targetCursor || 0) || 0) + assignments.length
  };
}
