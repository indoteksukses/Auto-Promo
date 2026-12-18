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

export function senderEffectiveTargetsPerRun(sender, globalTargetsPerRun = 0) {
  const raw = sender?.targets_per_run;
  if (raw !== null && raw !== undefined && raw !== "") {
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= TARGETS_PER_RUN_LIMITS.min && parsed <= TARGETS_PER_RUN_LIMITS.max) {
      return Math.trunc(parsed);
    }
  }
  return normalizeTargetsPerRun(globalTargetsPerRun);
}

export function buildPerSenderAwareAssignments(targets, senders, {
  globalTargetsPerRun = 0,
  globalTargetCursor = 0,
  senderCursor = 0,
  rotationMode = SENDER_ROTATION_MODES.PER_TARGET
} = {}) {
  const targetList = Array.isArray(targets) ? targets : [];
  const senderList = Array.isArray(senders) ? senders : [];
  if (!senderList.length) throw new Error("Tidak ada akun pengirim yang siap.");
  if (!targetList.length) {
    return { assignments: [], nextGlobalTargetCursor: null, senderCursorUpdates: [] };
  }

  const normalizedMode = normalizeSenderRotationMode(rotationMode);
  const globalLimit = normalizeTargetsPerRun(globalTargetsPerRun);
  const hasCustomPerSender = senderList.some(
    s => s?.targets_per_run !== null && s?.targets_per_run !== undefined && s?.targets_per_run !== ""
  );

  if (!hasCustomPerSender) {
    if (globalLimit > 0) {
      const chunked = buildChunkedAssignments(targetList, senderList, globalTargetCursor, senderCursor, normalizedMode, globalLimit);
      return {
        assignments: chunked.assignments.map(item => ({ ...item, targetsPerRun: globalLimit })),
        nextGlobalTargetCursor: chunked.nextTargetCursor,
        senderCursorUpdates: []
      };
    }
    return {
      assignments: buildSenderAssignments(targetList, senderList, senderCursor, normalizedMode).map(item => ({
        ...item,
        targetsPerRun: 0
      })),
      nextGlobalTargetCursor: null,
      senderCursorUpdates: []
    };
  }

  const senderCursorUpdates = [];
  let nextGlobalTargetCursor = null;

  if (normalizedMode === SENDER_ROTATION_MODES.PER_RUN) {
    const senderIndex = rotationCursorIndex(senderCursor, senderList.length);
    const sender = senderList[senderIndex];
    const hasCustom = sender?.targets_per_run !== null && sender?.targets_per_run !== undefined && sender?.targets_per_run !== "";
    const limit = senderEffectiveTargetsPerRun(sender, globalLimit);
    if (limit > 0) {
      const startCursor = hasCustom ? Number(sender.target_cursor || 0) : Number(globalTargetCursor || 0);
      const startIndex = rotationCursorIndex(startCursor, targetList.length);
      const count = Math.min(limit, targetList.length);
      const assignments = [];
      for (let offset = 0; offset < count; offset += 1) {
        const targetIndex = (startIndex + offset) % targetList.length;
        assignments.push({ target: targetList[targetIndex], sender, senderIndex, targetIndex, targetsPerRun: limit });
      }
      const nextCursor = (Number.isFinite(startCursor) ? Math.trunc(startCursor) : 0) + assignments.length;
      if (hasCustom && sender.id && !sender.legacy) {
        senderCursorUpdates.push({ id: sender.id, target_cursor: nextCursor });
      } else {
        nextGlobalTargetCursor = nextCursor;
      }
      return { assignments, nextGlobalTargetCursor, senderCursorUpdates };
    }
    return {
      assignments: targetList.map((target, targetIndex) => ({
        target,
        sender,
        senderIndex,
        targetIndex,
        targetsPerRun: 0
      })),
      nextGlobalTargetCursor: null,
      senderCursorUpdates: []
    };
  }

  const queues = [];
  const customQueues = new Map();
  const globalSenders = [];

  for (let i = 0; i < senderList.length; i += 1) {
    const sender = senderList[i];
    const hasCustom = sender?.targets_per_run !== null && sender?.targets_per_run !== undefined && sender?.targets_per_run !== "";
    if (!hasCustom) {
      globalSenders.push({ sender, senderIndex: i });
      continue;
    }
    const limit = senderEffectiveTargetsPerRun(sender, globalLimit);
    if (limit > 0) {
      const startCursor = Number(sender.target_cursor || 0);
      const startIndex = rotationCursorIndex(startCursor, targetList.length);
      const count = Math.min(limit, targetList.length);
      const items = [];
      for (let offset = 0; offset < count; offset += 1) {
        const targetIndex = (startIndex + offset) % targetList.length;
        items.push({ target: targetList[targetIndex], sender, senderIndex: i, targetIndex, targetsPerRun: limit });
      }
      customQueues.set(i, items);
      if (sender.id && !sender.legacy) {
        senderCursorUpdates.push({
          id: sender.id,
          target_cursor: (Number.isFinite(startCursor) ? Math.trunc(startCursor) : 0) + items.length
        });
      }
    } else {
      customQueues.set(
        i,
        targetList.map((target, targetIndex) => ({ target, sender, senderIndex: i, targetIndex, targetsPerRun: 0 }))
      );
    }
  }

  if (globalSenders.length) {
    const justSenders = globalSenders.map(g => g.sender);
    let globalItems = [];
    if (globalLimit > 0) {
      const chunked = buildChunkedAssignments(targetList, justSenders, globalTargetCursor, senderCursor, SENDER_ROTATION_MODES.PER_TARGET, globalLimit);
      globalItems = chunked.assignments.map(a => ({
        ...a,
        senderIndex: globalSenders[a.senderIndex].senderIndex,
        targetsPerRun: globalLimit
      }));
      nextGlobalTargetCursor = chunked.nextTargetCursor;
    } else {
      globalItems = buildSenderAssignments(targetList, justSenders, senderCursor, SENDER_ROTATION_MODES.PER_TARGET).map(a => ({
        ...a,
        senderIndex: globalSenders[a.senderIndex].senderIndex,
        targetsPerRun: 0
      }));
    }
    for (const item of globalItems) {
      if (!customQueues.has(item.senderIndex)) customQueues.set(item.senderIndex, []);
      customQueues.get(item.senderIndex).push(item);
    }
  }

  for (let i = 0; i < senderList.length; i += 1) {
    queues.push(customQueues.get(i) || []);
  }

  const assignments = [];
  let added = true;
  let round = 0;
  while (added) {
    added = false;
    for (const queue of queues) {
      if (round < queue.length) {
        assignments.push(queue[round]);
        added = true;
      }
    }
    round += 1;
  }

  return { assignments, nextGlobalTargetCursor, senderCursorUpdates };
}
