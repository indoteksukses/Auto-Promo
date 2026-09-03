import test from "node:test";
import assert from "node:assert/strict";
import {
  buildSenderAssignments,
  normalizeSenderRotationMode,
  rotationCursorIndex
} from "../lib/sender-rotation.js";

const targets = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }];
const senders = [{ id: "A" }, { id: "B" }, { id: "C" }];

test("per-target rotation alternates senders and shifts on the next run", () => {
  const first = buildSenderAssignments(targets, senders, 0, "per_target");
  const second = buildSenderAssignments(targets, senders, 1, "per_target");
  assert.deepEqual(first.map(item => item.sender.id), ["A", "B", "C", "A"]);
  assert.deepEqual(second.map(item => item.sender.id), ["B", "C", "A", "B"]);
});

test("per-run rotation selects one sender for every target", () => {
  const assignments = buildSenderAssignments(targets, senders, 2, "per_run");
  assert.deepEqual(assignments.map(item => item.sender.id), ["C", "C", "C", "C"]);
});

test("rotation supports large database cursors", () => {
  const assignments = buildSenderAssignments(targets.slice(0, 2), senders, "9223372036854775806", "per_target");
  assert.deepEqual(assignments.map(item => item.sender.id), ["A", "B"]);
  assert.equal(rotationCursorIndex("9223372036854775806", 4), 2);
});

test("rotation cursor handles negative and invalid values safely", () => {
  assert.equal(rotationCursorIndex(-1, 3), 2);
  assert.equal(rotationCursorIndex("not-a-number", 3), 0);
  assert.equal(rotationCursorIndex(3, 0), 0);
});

test("rotation rejects an empty sender pool and normalizes unknown modes", () => {
  assert.throws(() => buildSenderAssignments(targets, [], 0), /tidak ada akun/i);
  assert.equal(normalizeSenderRotationMode("per_run"), "per_run");
  assert.equal(normalizeSenderRotationMode("unknown"), "per_target");
});
