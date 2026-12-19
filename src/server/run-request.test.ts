import { describe, expect, it } from "vitest";
import { baseRealRun } from "./real-run.js";
import { runRequestFingerprint, assertSameRunRequest } from "./run-request.js";
import { PostgresRunStore } from "./run-store-pg.js";
import { createTestDb } from "./test-db.js";
import { backfillRunCatalog } from "./run-projection.js";

const input = { title: "Request fixture", task: "Implement an isolated fixture", repository: "fixture", workspaceId: "ws", mode: "real" as const, checks: ["npm test"], idempotencyKey: "fixture-request" };
const event = (id: string) => ({ runId: id, round: 1, source: "system" as const, type: "run.created", message: "fixture", at: new Date().toISOString() });

describe("request intent admission", () => {
  it("distinguishes every execution input and source without reading mutable defaults", () => {
    const fingerprint = runRequestFingerprint(input);
    for (const patch of [{ checks: ["npm run build"] }, { workspaceId: "other" }, { teamId: "team" },
      { task: "Implement another isolated fixture" }, { acceptanceCriteria: "other" },
      { developerModel: { provider: "fixture", model: "other" } }, { reviewerModel: { provider: "fixture", model: "other" } }]) {
      expect(runRequestFingerprint({ ...input, ...patch })).not.toBe(fingerprint);
    }
    expect(runRequestFingerprint(input, { storyId: "story-a" })).not.toBe(fingerprint);
    expect(runRequestFingerprint(input, { storyId: "story-a" })).not.toBe(runRequestFingerprint(input, { storyId: "story-b" }));
    expect(runRequestFingerprint({ ...input, idempotencyKey: "a-new-key" })).toBe(fingerprint);
    expect(() => assertSameRunRequest({ ...baseRealRun(input, "owner"), requestFingerprint: fingerprint }, fingerprint, "story-a")).toThrow();
    expect(() => assertSameRunRequest(baseRealRun(input, "owner"), fingerprint)).toThrow();
  });

  it("commits one Run, event and durable job and replays without new work", async () => {
    const db = await createTestDb();
    const a = new PostgresRunStore(db), b = new PostgresRunStore(db);
    const run = { ...baseRealRun(input, "owner"), requestFingerprint: runRequestFingerprint(input) };
    const first = await a.admitRun(run, event(run.id));
    const retry = { ...run, id: "run_retry" };
    const second = await b.admitRun(retry, event(retry.id));
    expect(first.created).toBe(true);
    expect(second.created).toBe(false);
    expect(second.run.id).toBe(run.id);
    expect((await db.query("SELECT id FROM runs")).rows).toHaveLength(1);
    expect((await db.query("SELECT id FROM jobs")).rows).toHaveLength(1);
    expect((await db.query("SELECT seq FROM run_events")).rows).toHaveLength(1);
    expect((await a.getJob(first.jobId!))?.payload).toEqual({ checks: ["npm test"] });
    await expect(b.admitRun({ ...retry, requestFingerprint: "different" }, event(retry.id))).rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });
    const other = { ...retry, ownerId: "other" };
    expect((await b.admitRun(other, event(other.id))).created).toBe(true);
  });

  it("keeps original zero-character evidence while projecting searchable fields and metrics", async () => {
    const db = await createTestDb();
    const store = new PostgresRunStore(db);
    const run = { ...baseRealRun(input, "owner"), summary: "original\0evidence", usageUnknownCalls: 2 };
    await store.createRun(run, event(run.id));
    const row = (await db.query("SELECT document_json, search_text, request_key, usage_unknown_calls FROM runs WHERE id = $1", [run.id])).rows[0];
    expect(JSON.parse(String(row.document_json)).summary).toBe("original\0evidence");
    expect(row.search_text).toContain("request fixture");
    expect(row.usage_unknown_calls).toBe(2);
    expect((await store.findRunByKey("owner", input.idempotencyKey))?.id).toBe(run.id);
    await db.query("UPDATE runs SET catalog_projection_version = 0, search_text = '' WHERE id = $1", [run.id]);
    await backfillRunCatalog(db);
    expect((await db.query("SELECT search_text FROM runs WHERE id = $1", [run.id])).rows[0].search_text).toContain("request fixture");
  });
});
