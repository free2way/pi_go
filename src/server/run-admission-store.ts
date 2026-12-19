import type { Run, RunEvent } from "../shared/types.js";
import type { Db } from "./db.js";
import { RunRequestConflict } from "./run-request.js";
import { PostgresRunExecutionStore } from "./run-execution-store-pg.js";

export type RunAdmissionResult = { run: Run; created: boolean; jobId?: string };

/** One transaction owns the intent, initial Run/event and durable outbox job. */
export async function admitPgRun(db: Db, run: Run, event: Omit<RunEvent, "seq">,
  create: (tx: Db) => Promise<Run>): Promise<RunAdmissionResult> {
  return db.withTransaction(async tx => {
    if (run.idempotencyKey) {
      await tx.query(`INSERT INTO run_requests (owner_id, request_key, fingerprint, run_id)
        VALUES ($1, $2, $3, $4) ON CONFLICT (owner_id, request_key) DO NOTHING`,
      [run.ownerId, run.idempotencyKey, run.requestFingerprint, run.id]);
      const existing = (await tx.query(`SELECT fingerprint, run_id FROM run_requests
          WHERE owner_id = $1 AND request_key = $2`, [run.ownerId, run.idempotencyKey])).rows[0];
      if (!existing || existing.fingerprint !== run.requestFingerprint) throw new RunRequestConflict();
      if (existing.run_id !== run.id) {
        const row = (await tx.query("SELECT document_json FROM runs WHERE id = $1 AND owner_id = $2", [existing.run_id, run.ownerId])).rows[0];
        if (!row) throw new RunRequestConflict();
        return { run: JSON.parse(String(row.document_json)) as Run, created: false };
      }
    }
    if (run.idempotencyKey) {
      const legacy = await tx.query("SELECT id FROM runs WHERE owner_id = $1 AND request_key = $2", [run.ownerId, run.idempotencyKey]);
      if (legacy.rows.length) throw new RunRequestConflict();
    }
    const saved = await create(tx);
    if (run.mode === "demo") return { run: saved, created: true };
    const jobId = `job_${run.id}_initial`;
    await new PostgresRunExecutionStore(tx).createJob({ id: jobId, runId: run.id, kind: "run", payload: { checks: run.checks.map(c => c.command) } });
    return { run: saved, created: true, jobId };
  });
}
