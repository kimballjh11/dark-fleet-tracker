/**
 * Downloads Global Fishing Watch identity records and events (AIS gaps, loitering, port visits) for every tanker IMO we hold.
 * Output goes to fixtures/private/gfw (git-ignored). Owner fields are never requested or stored.
 * Usage: tsx scripts/fetch_gfw.ts [--since YYYY-MM-DD] [--resume]
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { GFW_BASE, GFW_DATASETS, loadEnv, parseEvents, parseIdentity, type GfwEvent, type GfwIdentity } from "../packages/core/src/index.js";

const env = loadEnv();
if (!env.GFW_TOKEN) throw new Error("GFW_TOKEN is required");
const arg = (k: string): string | undefined => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
const DIR = "fixtures/private/gfw", RESUME = process.argv.includes("--resume");
const SINCE = arg("--since") ?? new Date(Date.now() - 30 * 30.44 * 864e5).toISOString().slice(0, 10), UNTIL = new Date().toISOString().slice(0, 10);
const H = { authorization: `Bearer ${env.GFW_TOKEN}`, "content-type": "application/json" };
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
mkdirSync(DIR, { recursive: true });

class RateLimited extends Error {}
let failed = 0, requests = 0;
async function call(url: string, init: RequestInit = {}): Promise<unknown> {
  for (let a = 0; a < 5; a++) {
    try {
      requests++;
      const r = await fetch(url, { ...init, headers: H, signal: AbortSignal.timeout(60_000) });
      if (r.status === 429) throw new RateLimited("GFW returned 429: daily or monthly quota reached");
      if (r.ok) return await r.json();
      if (r.status < 500) { console.warn("gfw", r.status, (await r.text()).slice(0, 200)); break; }
    } catch (e) { if (e instanceof RateLimited) throw e; }
    await wait(2000 * (a + 1));
  }
  failed++;
  return null;
}
/** Runs jobs with a fixed number of workers. */
async function pool<T>(items: readonly T[], workers: number, job: (x: T, i: number) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(Array.from({ length: workers }, async () => { while (next < items.length) { const i = next++; await job(items[i] as T, i); } }));
}

const B = `${env.SUPABASE_URL}/rest/v1/`, sh = { apikey: env.SUPABASE_SERVICE_ROLE_KEY };
const imos: string[] = [];
for (let i = 0; ; i += 1000) {
  const r = await fetch(`${B}vessels?select=imo&imo=not.is.null&order=id&limit=1000&offset=${i}`, { headers: sh });
  if (!r.ok) throw new Error(`vessels: HTTP ${r.status}`);
  const d = (await r.json()) as { imo: string }[];
  imos.push(...d.map((x) => x.imo));
  if (d.length < 1000) break;
}

const idFile = `${DIR}/identity.json`;
const ids: Record<string, GfwIdentity> = RESUME && existsSync(idFile) ? (JSON.parse(readFileSync(idFile, "utf8")) as Record<string, GfwIdentity>) : {};
const todo = imos.filter((i) => !ids[i]);
console.log("identity: vessels", imos.length, "to fetch", todo.length);
await pool(todo, 4, async (imo, n) => {
  const d = await call(`${GFW_BASE}/vessels/search?query=${imo}&datasets[0]=${GFW_DATASETS.identity}&limit=20`);
  if (d) ids[imo] = parseIdentity(d, imo);
  if ((n + 1) % 250 === 0) { writeFileSync(idFile, JSON.stringify(ids)); console.log("identity", n + 1, "/", todo.length); }
});
writeFileSync(idFile, JSON.stringify(ids));

// Events for every AIS identity that was active inside the window.
const owner = new Map<string, string>();
for (const [imo, g] of Object.entries(ids)) for (const s of g.segments) if (s.to >= SINCE) owner.set(s.id, imo);
const vesselIds = [...owner.keys()], batches: string[][] = [];
for (let i = 0; i < vesselIds.length; i += 50) batches.push(vesselIds.slice(i, i + 50));
const events: (GfwEvent & { imo: string })[] = [];
let rejected = 0;
for (const ds of [GFW_DATASETS.gaps, GFW_DATASETS.loitering, GFW_DATASETS.ports]) {
  const before = events.length;
  await pool(batches, 4, async (vessels) => {
    for (let off = 0; ; off += 200) {
      const d = await call(`${GFW_BASE}/events?limit=200&offset=${off}`, { method: "POST", body: JSON.stringify({ datasets: [ds], startDate: SINCE, endDate: UNTIL, vessels }) });
      if (!d) return;
      const p = parseEvents(d);
      rejected += p.rejected;
      for (const e of p.events) { const imo = owner.get(e.vesselId); if (imo) events.push({ ...e, imo }); }
      if ((d as { entries: unknown[] }).entries.length < 200) return;
    }
  });
  console.log(ds, events.length - before);
}
writeFileSync(`${DIR}/events.json`, JSON.stringify({ since: SINCE, until: UNTIL, fetched_at: new Date().toISOString(), events }));
console.log("done: identities", Object.keys(ids).length, "vessel ids", vesselIds.length, "events", events.length, "rejected", rejected, "requests", requests, "failed", failed);
// A partial download would silently erase evidence, so stop before anything is scored.
if (failed > 0) process.exit(1);
