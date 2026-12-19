const ARMS = ["baseline", "multi-agent"];
const finite = value => typeof value === "number" && Number.isFinite(value) && value >= 0;

export function validateCohort(value) {
  if (!Array.isArray(value) || value.length > 10_000) throw new Error("Invalid cohort manifest");
  const runs = new Set(), tasks = new Set();
  for (const row of value) {
    if (!row || !ARMS.includes(row.arm) || typeof row.project !== "string" || !row.project.trim()
      || typeof row.task !== "string" || !row.task.trim() || !Array.isArray(row.runIds) || !row.runIds.length
      || row.runIds.some(id => typeof id !== "string" || !id.trim())
      || row.manualMinutes !== undefined && !finite(row.manualMinutes)) throw new Error("Invalid cohort entry");
    const key = JSON.stringify([row.project, row.task, row.arm]);
    if (tasks.has(key)) throw new Error("Duplicate task in cohort");
    tasks.add(key);
    for (const id of row.runIds) {
      if (runs.has(id)) throw new Error("A Run cannot belong to multiple tasks or arms");
      runs.add(id);
    }
  }
  if (runs.size > 10_000) throw new Error("Cohort exceeds the Run limit");
  return value;
}

function delivered(run) {
  const a = run.acceptance;
  return run.state === "completed" && /^[a-f0-9]{40,64}$/i.test(run.merge?.commit ?? "")
    && Boolean(a?.acceptedAt) && a.checks?.total > 0 && a.checks.failed === 0 && a.checks.passed === a.checks.total
    && Array.isArray(a.findings?.remaining?.items)
    && !a.findings.remaining.items.some(f => ["critical", "high"].includes(f.severity))
    && Array.isArray(run.checks) && run.checks.length > 0 && run.checks.every(c => c.status === "passed");
}

/** Failed and unmerged attempts contribute cost and time to their task. */
export function deliveryEfficiency(manifest, runs) {
  const cohort = validateCohort(manifest);
  const byId = new Map(runs.map(run => [run.id, run]));
  const paired = new Map();
  for (const row of cohort) {
    const key = JSON.stringify([row.project, row.task]);
    const entry = paired.get(key) ?? { project: row.project, arms: new Set() };
    entry.arms.add(row.arm); paired.set(key, entry);
  }
  const pairs = [...paired.values()].filter(p => p.arms.size === 2);
  const arms = Object.fromEntries(ARMS.map(arm => {
    const rows = cohort.filter(row => row.arm === arm);
    let deliveredTasks = 0, knownCostUsd = 0, unknownCostRuns = 0, missingRuns = 0;
    let recordedExecutionMs = 0, unknownDurationRuns = 0, manualMinutes = 0, unknownManualTasks = 0, unfinishedRuns = 0;
    for (const row of rows) {
      const attempts = row.runIds.map(id => byId.get(id));
      const ordered = attempts.filter(Boolean).sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
      const dated = ordered.every(run => Number.isFinite(Date.parse(run.createdAt)));
      // Missing attempts can hide cost or a later reopen: do not credit delivery.
      if (attempts.every(Boolean) && dated && delivered(ordered.at(-1))) deliveredTasks += 1;
      if (row.manualMinutes === undefined) unknownManualTasks += 1;
      else manualMinutes += row.manualMinutes;
      for (const run of attempts) {
        if (!run) { missingRuns += 1; continue; }
        if (run.mode !== "real") throw new Error("Demo Runs cannot measure delivery efficiency");
        if (!["completed", "failed", "cancelled"].includes(run.state)) unfinishedRuns += 1;
        const cost = run.usage?.estimatedCost;
        if (finite(cost)) knownCostUsd += cost;
        if (!finite(cost) || !finite(run.usageUnknownCalls) || run.usageUnknownCalls > 0
          || !Array.isArray(run.usageRoles) || !run.usageRoles.length
          || run.usageRoles.some(role => !finite(role.unpricedCalls) || role.unpricedCalls > 0)) unknownCostRuns += 1;
        if (finite(run.durationMs)) recordedExecutionMs += run.durationMs;
        else unknownDurationRuns += 1;
      }
    }
    return [arm, { tasks: rows.length, attempts: rows.reduce((n, row) => n + row.runIds.length, 0), deliveredTasks,
      deliveryRate: rows.length ? deliveredTasks / rows.length : null,
      knownCostUsd, unknownCostRuns, missingRuns, unfinishedRuns, recordedExecutionMs, unknownDurationRuns,
      manualMinutes, unknownManualTasks,
      costPerDeliveryUsd: deliveredTasks && !unknownCostRuns && !missingRuns && !unfinishedRuns ? knownCostUsd / deliveredTasks : null,
      manualMinutesPerDelivery: deliveredTasks && !unknownManualTasks && !missingRuns ? manualMinutes / deliveredTasks : null,
    }];
  }));
  const sampleThresholdMet = pairs.length >= 20 && new Set(pairs.map(p => p.project)).size >= 2;
  return { schemaVersion: 1, pairedTasks: pairs.length, pairedProjects: new Set(pairs.map(p => p.project)).size,
    sampleThresholdMet,
    comparisonReady: sampleThresholdMet && Object.values(arms).every(a => !a.missingRuns && !a.unfinishedRuns
      && !a.unknownCostRuns && !a.unknownDurationRuns && !a.unknownManualTasks),
    conclusion: "measurement_only", arms };
}
