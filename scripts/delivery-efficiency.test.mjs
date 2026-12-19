import { test } from "node:test";
import assert from "node:assert/strict";
import { deliveryEfficiency, validateCohort } from "./delivery-efficiency-lib.mjs";
const row = { project: "fixture", task: "one", arm: "baseline", runIds: ["a", "b"], manualMinutes: 12 };
const run = id => ({ id, createdAt: id === "a" ? "2026-01-01T00:00:00Z" : "2026-01-02T00:00:00Z", mode: "real", state: "completed", merge: { commit: "a".repeat(40) }, checks: [{ status: "passed" }],
  acceptance: { acceptedAt: "fixture", checks: { total: 1, passed: 1, failed: 0 }, findings: { remaining: { items: [] } } },
  usage: { estimatedCost: 2 }, usageUnknownCalls: 0, usageRoles: [{ unpricedCalls: 0 }], durationMs: 100 });
test("includes failed attempts in cost per merged delivery", () => {
  const report = deliveryEfficiency([row], [{ ...run("a"), state: "failed" }, run("b")]);
  assert.equal(report.arms.baseline.costPerDeliveryUsd, 4);
  assert.equal(report.arms.baseline.recordedExecutionMs, 200);
  assert.equal(report.sampleThresholdMet, false);
});
test("does not credit stale acceptance, failed gates or later reopened attempts", () => {
  for (const patch of [{ state: "reviewing" }, { merge: undefined }, { checks: [{ status: "failed" }] }]) {
    assert.equal(deliveryEfficiency([row], [run("a"), { ...run("b"), ...patch }]).arms.baseline.deliveredTasks, 0);
  }
});
test("missing and unpriced evidence never produces a zero cost claim", () => {
  const report = deliveryEfficiency([{ ...row, manualMinutes: undefined }], [{ ...run("b"), usageRoles: [{ unpricedCalls: 1 }] }]);
  assert.equal(report.arms.baseline.deliveredTasks, 0);
  assert.equal(report.arms.baseline.missingRuns, 1);
  assert.equal(report.arms.baseline.unknownCostRuns, 1);
  assert.equal(report.arms.baseline.costPerDeliveryUsd, null);
  assert.equal(report.arms.baseline.manualMinutesPerDelivery, null);
});
test("requires comparable pairs across two projects and rejects duplicated attempts", () => {
  const manifest = Array.from({ length: 20 }, (_, i) => ["baseline", "multi-agent"].map(arm => ({ project: `fixture-${i % 2}`, task: String(i), arm, runIds: [`${i}-${arm}`] }))).flat();
  assert.equal(deliveryEfficiency(manifest, []).sampleThresholdMet, true);
  assert.equal(deliveryEfficiency(manifest, []).comparisonReady, false);
  assert.throws(() => validateCohort([row, { ...row, arm: "multi-agent" }]));
  assert.throws(() => deliveryEfficiency([row], [{ ...run("a"), mode: "demo" }, run("b")]));
});
