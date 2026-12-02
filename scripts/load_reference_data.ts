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
const fresh = read("fixtures/private/sanctions.json") as { list_name: string; list_ref: string }[];
const stored: { id: number; list_name: string; list_ref: string }[] = [];
for (let i = 0; ; i += 1000) {
  const r = await fetch(url(`sanction_listings?select=id,list_name,list_ref&order=id&limit=1000&offset=${i}`), { headers: h });
  if (!r.ok) throw new Error(`sanction_listings: HTTP ${r.status}`);
  const d = (await r.json()) as typeof stored;
  stored.push(...d);
  if (d.length < 1000) break;
}
// A truncated download looks like mass delisting. Refuse any list that shrinks by more than 10 percent.
for (const name of new Set(stored.map((s) => s.list_name))) {
  const was = stored.filter((s) => s.list_name === name).length, now = fresh.filter((s) => s.list_name === name).length;
  if (now < was * 0.9) throw new Error(`${name} shrank from ${was} to ${now}`);
}
const have = new Set(fresh.map((s) => `${s.list_name}:${s.list_ref}`));
await post("sanction_listings?on_conflict=list_name,list_ref", fresh, "resolution=merge-duplicates,return=minimal");
if ((await count("ports")) === 0) await post("ports", read("fixtures/private/ports.json"), "return=minimal");
// Delisted ships must not keep showing as listed. Runs after the shrink guard and the upsert.
const stale = stored.filter((s) => !have.has(`${s.list_name}:${s.list_ref}`));
console.log("stored listings no longer published:", stale.length);
if (process.argv.includes("--prune")) {
  for (let i = 0; i < stale.length; i += 100) {
    const r = await fetch(url(`sanction_listings?id=in.(${stale.slice(i, i + 100).map((s) => s.id).join(",")})`), { method: "DELETE", headers: h });
    if (!r.ok) throw new Error(`sanction_listings prune: HTTP ${r.status}`);
  }
}
await post("ingest_state?on_conflict=source", [{ source: "ofac_sdn", last_success_at: new Date().toISOString(), last_error: null, rows_ingested: await count("sanction_listings") }], "resolution=merge-duplicates,return=minimal");
console.log("sanction_listings", await count("sanction_listings"), "ports", await count("ports"));
