// GFW identity and gap events for every IMO seen. Output is git-ignored. Owner fields are never read.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
const B = process.env.SUPABASE_URL + "/rest/v1/", h = { apikey: process.env.SUPABASE_SERVICE_ROLE_KEY }, H = { authorization: `Bearer ${process.env.GFW_TOKEN}`, "content-type": "application/json" };
const G = "https://gateway.api.globalfishingwatch.org/v3", out = "fixtures/private/gfw_identity.json", wait = (ms) => new Promise((r) => setTimeout(r, ms));
const V = []; for (let i = 0; ; i += 1000) { const r = await (await fetch(`${B}vessels?select=imo&order=id&limit=1000&offset=${i}`, { headers: h })).json(); V.push(...r); if (r.length < 1000) break; }
const db = existsSync(out) ? JSON.parse(readFileSync(out, "utf8")) : {}; let fail = 0;
const ymd = (t) => new Date(t).toISOString().slice(0, 10);
const call = async (u, o) => { for (let a = 0; a < 4; a++) { try { const r = await fetch(u, { headers: H, signal: AbortSignal.timeout(40000), ...o }); if (r.ok) return await r.json(); if (r.status === 429) throw Object.assign(new Error("429"), { stop: true }); } catch (e) { if (e.stop) throw e; } await wait(1500 * (a + 1)); } fail++; return null; };
let n = 0;
for (const { imo } of V) {
  if (db[imo]) continue;
  const d = await call(`${G}/vessels/search?query=${imo}&datasets[0]=public-global-vessel-identity:latest&limit=20`);
  if (d) db[imo] = (d.entries ?? []).flatMap((e) => (e.selfReportedInfo ?? []).filter((s) => s.imo === imo).map((s) => ({ id: s.id, mmsi: s.ssvid, flag: s.flag, name: s.shipname, from: s.transmissionDateFrom, to: s.transmissionDateTo })));
  if (++n % 100 === 0) { writeFileSync(out, JSON.stringify(db)); console.log("identity", n); }
  await wait(250);
}
writeFileSync(out, JSON.stringify(db));
const ids = Object.entries(db).flatMap(([imo, s]) => s.filter((x) => x.to > ymd(Date.now() - 184 * 864e5)).map((x) => [x.id, imo])), imoOf = new Map(ids), gaps = [];
for (let i = 0; i < ids.length; i += 50) for (let off = 0; ; off += 200) {
  const d = await call(`${G}/events?limit=200&offset=${off}`, { method: "POST", body: JSON.stringify({ datasets: ["public-global-gaps-events:latest"], startDate: ymd(Date.now() - 184 * 864e5), endDate: ymd(Date.now()), vessels: ids.slice(i, i + 50).map((x) => x[0]) }) });
  for (const e of d?.entries ?? []) gaps.push({ imo: imoOf.get(e.vessel?.id), id: e.id, start: e.start, end: e.end, pos: e.position, gap: e.gap });
  await wait(250); if (!d || (d.entries ?? []).length < 200) break;
}
writeFileSync("fixtures/private/gfw_gaps.json", JSON.stringify(gaps));
console.log("done", Object.keys(db).length, "segments", Object.values(db).flat().length, "gaps", gaps.length, "failed", fail);
// A partial download would erase identity points, so stop before anything is scored.
if (fail > 0) process.exit(1);
