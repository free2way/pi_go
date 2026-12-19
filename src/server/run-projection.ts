import type { Run } from "../shared/types.js";
import type { Db } from "./db.js";
import { humanNotesOf } from "./run-notes.js";

/** Keep original JSON evidence intact; normalize only SQL text projections. */
export async function projectRunCatalog(db: Db, run: Run) {
  const clean = (value: string) => value.replaceAll("\0", "");
  const text = [run.title, run.task, ...humanNotesOf(run.humanNotes).map(n => n.note)]
    .map(value => clean(value ?? "").toLowerCase()).join("\n");
  const unknown = Number(run.usageUnknownCalls ?? 0);
  await db.query(`UPDATE runs SET request_key = $2, search_text = $3, usage_unknown_calls = $4,
    release_status = $5, catalog_projection_version = 1 WHERE id = $1`, [
    run.id, run.idempotencyKey ? clean(run.idempotencyKey) : null, text,
    Number.isSafeInteger(unknown) && unknown >= 0 ? unknown : 0,
    run.release?.status ?? null,
  ]);
}

/** Bounded, additive backfill; malformed records stop migration rather than lose evidence. */
export async function backfillRunCatalog(db: Db) {
  for (;;) {
    const rows = (await db.query("SELECT id, document_json FROM runs WHERE catalog_projection_version = 0 ORDER BY id LIMIT 200")).rows;
    if (!rows.length) return;
    for (const row of rows) await projectRunCatalog(db, { ...JSON.parse(String(row.document_json)), id: row.id } as Run);
  }
}
