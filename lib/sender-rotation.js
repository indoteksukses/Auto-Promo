export const SENDER_ROTATION_MODES = Object.freeze({
  PER_TARGET: "per_target",
  PER_RUN: "per_run"
});

export const PROMO_SEND_MODES = Object.freeze({
  BATCH: "batch",
  ONE_BY_ONE: "one_by_one"
});

export const TARGETS_PER_RUN_LIMITS = Object.freeze({
  min: 0,
  max: 5
});

export function normalizeSenderRotationMode(value) {
  const mode = String(value || "").trim().toLowerCase();
  return mode === SENDER_ROTATION_MODES.PER_RUN
    ? SENDER_ROTATION_MODES.PER_RUN
    : SENDER_ROTATION_MODES.PER_TARGET;
}

export function normalizePromoSendMode(value) {
  const mode = String(value || "").trim().toLowerCase();
  if (["one_by_one", "one-by-one", "single", "satu", "satupersatu", "1", "2", "3", "4", "5"].includes(mode)) {
    return PROMO_SEND_MODES.ONE_BY_ONE;
  }
  return PROMO_SEND_MODES.BATCH;
}

export function normalizeTargetsPerRun(value, fallbackSendMode = PROMO_SEND_MODES.BATCH) {
  if (value === null || value === undefined || value === "") {
    return normalizePromoSendMode(fallbackSendMode) === PROMO_SEND_MODES.ONE_BY_ONE ? 1 : 0;
  }
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return normalizePromoSendMode(fallbackSendMode) === PROMO_SEND_MODES.ONE_BY_ONE ? 1 : 0;
  }
  return Math.max(TARGETS_PER_RUN_LIMITS.min, Math.min(TARGETS_PER_RUN_LIMITS.max, Math.trunc(parsed)));
}

export function parseTargetsPerRun(value) {
  const raw = String(value ?? "").trim().toLowerCase();
  if (!raw || ["0", "all", "semua", "batch"].includes(raw)) return 0;
  if (["satu", "satupersatu", "single", "one_by_one", "one-by-one"].includes(raw)) return 1;
  if (/^\d+$/.test(raw)) {
    const num = Number.parseInt(raw, 10);
    if (num >= TARGETS_PER_RUN_LIMITS.min && num <= TARGETS_PER_RUN_LIMITS.max) return num;
  }
  throw new Error("Mode kirim tidak valid. Pilih: 1, 2, 3, 4, 5, atau semua.");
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

export function buildChunkedAssignments(targets, senders, targetCursor = 0, senderCursor = 0, rotationMode = SENDER_ROTATION_MODES.PER_TARGET, targetsPerRun = 1) {
  const targetList = Array.isArray(targets) ? targets : [];
  const senderList = Array.isArray(senders) ? senders : [];
  if (!senderList.length) throw new Error("Tidak ada akun pengirim yang siap.");
  if (!targetList.length) return { assignments: [], nextTargetCursor: Number(targetCursor || 0) };

  const normalizedMode = normalizeSenderRotationMode(rotationMode);
  const startTargetIndex = rotationCursorIndex(targetCursor, targetList.length);
  const baseSenderIndex = rotationCursorIndex(senderCursor, senderList.length);
  const perRun = Math.max(1, normalizeTargetsPerRun(targetsPerRun, PROMO_SEND_MODES.ONE_BY_ONE));
  const count = Math.min(perRun, targetList.length);

  const assignments = [];
  for (let offset = 0; offset < count; offset += 1) {
    const targetIndex = (startTargetIndex + offset) % targetList.length;
    const senderIndex = normalizedMode === SENDER_ROTATION_MODES.PER_RUN
      ? baseSenderIndex
      : (baseSenderIndex + offset) % senderList.length;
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

export function buildOneByOneAssignments(targets, senders, targetCursor = 0, senderCursor = 0, rotationMode = SENDER_ROTATION_MODES.PER_TARGET) {
  return buildChunkedAssignments(targets, senders, targetCursor, senderCursor, rotationMode, 1);
}
