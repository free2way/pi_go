import { readFile } from "node:fs/promises";
import pg from "pg";
import { deliveryEfficiency, validateCohort } from "./delivery-efficiency-lib.mjs";

// The local manifest assigns comparable tasks and includes all retry Run IDs.
// Neither the manifest nor individual Run documents are printed by this tool.
async function main() {
  const path = process.argv[2], databaseUrl = process.env.PI_DATABASE_URL || process.env.DATABASE_URL;
  if (!path || !databaseUrl) throw new Error("Provide a local cohort JSON path and PI_DATABASE_URL");
  const manifest = validateCohort(JSON.parse(await readFile(path, "utf8")));
  const ids = manifest.flatMap(row => row.runIds);
  const pool = new pg.Pool({ connectionString: databaseUrl, max: 1, connectionTimeoutMillis: 10_000 });
  const runs = [];
  let client;
  try {
    client = await pool.connect();
    await client.query("BEGIN READ ONLY");
    await client.query("SET LOCAL statement_timeout = '15s'");
    for (let offset = 0; offset < ids.length; offset += 500) {
      const { rows } = await client.query("SELECT id, document_json FROM runs WHERE id = ANY($1)", [ids.slice(offset, offset + 500)]);
      runs.push(...rows.map(row => ({ ...JSON.parse(row.document_json), id: row.id })));
    }
    await client.query("COMMIT");
    console.log(JSON.stringify(deliveryEfficiency(manifest, runs), null, 2));
  } finally {
    client?.release();
    await pool.end();
  }
}
main().catch(() => { console.error("Delivery report failed: check local manifest and database access"); process.exitCode = 1; });
