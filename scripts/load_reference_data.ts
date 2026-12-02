/** Upserts sanctions; loads ports only into an empty table, so re-runs add no duplicates. */
import { readFileSync } from "node:fs";
import { loadEnv } from "../packages/core/src/config.ts";
const env = loadEnv();
const h = { apikey: env.SUPABASE_SERVICE_ROLE_KEY, "content-type": "application/json" };
const url = (p: string) => `${env.SUPABASE_URL}/rest/v1/${p}`;
async function count(t: string): Promise<number> {
  const r = await fetch(url(`${t}?select=*`), { method: "HEAD", headers: { ...h, prefer: "count=exact" } });
  return Number(r.headers.get("content-range")?.split("/")[1]);
}
async function post(path: string, rows: unknown[], prefer: string) {
  for (let i = 0; i < rows.length; i += 500) {
    const r = await fetch(url(path), { method: "POST", headers: { ...h, prefer }, body: JSON.stringify(rows.slice(i, i + 500)) });
    if (!r.ok) throw new Error(`${path}: HTTP ${r.status} ${await r.text()}`);
  }
}
const read = (f: string) => JSON.parse(readFileSync(f, "utf8")) as unknown[];
await post("sanction_listings?on_conflict=list_name,list_ref", read("fixtures/private/sanctions.json"), "resolution=merge-duplicates,return=minimal");
if ((await count("ports")) === 0) await post("ports", read("fixtures/private/ports.json"), "return=minimal");
await post("ingest_state?on_conflict=source", [{ source: "ofac_sdn", last_success_at: new Date().toISOString(), last_error: null, rows_ingested: await count("sanction_listings") }], "resolution=merge-duplicates,return=minimal");
console.log("sanction_listings", await count("sanction_listings"), "ports", await count("ports"));
