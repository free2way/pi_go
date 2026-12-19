import { createHash } from "node:crypto";
import type { Run } from "../shared/types.js";
import type { RealRunExtra } from "./routes/create-run-schema.js";
import type { CreateRunInput } from "../shared/types.js";

export class RunRequestConflict extends Error {
  readonly code = "IDEMPOTENCY_CONFLICT";
  constructor() { super("This request key belongs to a different or unverifiable request. Use a new key."); }
}

/** Hash user intent, not mutable workspace HEAD, credentials or catalog defaults. */
export function runRequestFingerprint(input: CreateRunInput, extra: RealRunExtra = {}) {
  const selection = (value: CreateRunInput["developerModel"]) => value ? [value.provider, value.model] : null;
  return createHash("sha256").update(JSON.stringify([
    "run-request-v1", extra.storyId ? "story" : "standalone", extra.storyId ?? null,
    input.mode, input.workspaceId ?? null, input.mode === "demo" ? input.repository : null,
    input.title, input.task, input.acceptanceCriteria ?? "", input.checks ?? [], input.teamId ?? null,
    selection(input.developerModel), selection(input.reviewerModel),
    extra.budget ? [extra.budget.maxModelCalls, extra.budget.maxTokens, extra.budget.maxCostUsd, extra.budget.maxDurationSeconds] : null,
    extra.maxParallel ?? null,
  ])).digest("hex");
}

export function assertSameRunRequest(run: Run, fingerprint: string, storyId?: string) {
  if (run.requestFingerprint !== fingerprint || (run.storyId ?? undefined) !== storyId) throw new RunRequestConflict();
}
