/** Runs detectors over past tracks and GFW data, scores vessels, calibrates, and (with --write) stores events and scores. */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { detectGaps, detectSpoof, detectSts, identityChanges, loadEnv, score, type Identity, type Pos, type Track } from "../packages/core/src/index.js";
const env = loadEnv(), WRITE = process.argv.includes("--write"), P = "fixtures/private", now = Date.now();
const h = { apikey: env.SUPABASE_SERVICE_ROLE_KEY, "content-type": "application/json" };
const B = `${env.SUPABASE_URL}/rest/v1/`;
async function all<R>(q: string): Promise<R[]> { const o: R[] = []; for (let i = 0; ; i += 1000) { const r = await fetch(`${B}${q}&limit=1000&offset=${i}`, { headers: h }); if (!r.ok) throw new Error(`${q}: ${r.status}`); const d = (await r.json()) as R[]; o.push(...d); if (d.length < 1000) return o; } }
async function post(path: string, rows: unknown[], prefer: string): Promise<void> { for (let i = 0; i < rows.length; i += 500) { const r = await fetch(B + path, { method: "POST", headers: { ...h, prefer: `${prefer},return=minimal` }, body: JSON.stringify(rows.slice(i, i + 500)) }); if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`); } }
const json = (f: string): unknown => JSON.parse(readFileSync(`${P}/${f}`, "utf8"));
interface V { id: number; imo: string; mmsi: number; name: string | null }
interface TrackFile { geometry: { type: string; coordinates: number[][] | number[] } | null; properties: { times?: string[]; sog?: (number | null)[] } }

const vessels = await all<V>("vessels?select=id,imo,mmsi,name&imo=not.is.null&order=id");
const listings = await all<{ imo: string; list_name: string; listed_on: string }>("sanction_listings?select=imo,list_name,listed_on&order=id");
const listed = new Set(listings.map((l) => l.imo)), byMmsi = new Map(vessels.map((v) => [v.mmsi, v])), byImo = new Map(vessels.map((v) => [v.imo, v]));
// Oil terminals missing from Natural Earth. Approximate positions, used only to suppress close-meeting events.
const TERMINALS = [["Primorsk", 60.36, 28.62], ["Ust-Luga", 59.68, 28.4], ["Vysotsk", 60.62, 28.57], ["Kozmino", 42.73, 132.9]] as const;
const ports = (json("ports.json") as { geog: string }[]).map((p) => { const m = /POINT\((\S+) (\S+)\)/.exec(p.geog); return { lon: Number(m?.[1]), lat: Number(m?.[2]) }; }).concat(TERMINALS.map(([, lat, lon]) => ({ lat, lon })));

function points(t: TrackFile | null): Pos[] {
  if (!t?.geometry) return [];
  const c = (t.geometry.type === "Point" ? [t.geometry.coordinates] : t.geometry.coordinates) as [number, number][];
  return c.map(([lon, lat], i) => ({ lon, lat, ts: Date.parse(t.properties.times?.[i] ?? ""), sog: t.properties.sog?.[i] ?? null })).filter((p) => Number.isFinite(p.ts));
}
const tracks: Track[] = [], fine: Track[] = [], longPts = new Map<number, Pos[]>();
for (const f of readdirSync(`${P}/tracks`).filter((x) => x.endsWith(".json"))) {
  const d = json(`tracks/${f}`) as { imo: string; mmsi: number; long: TrackFile | null; fine: TrackFile | null };
  const a = points(d.long), b = points(d.fine), cut = b[0]?.ts ?? Infinity, pts = [...a.filter((p) => p.ts < cut), ...b].sort((x, y) => x.ts - y.ts);
  tracks.push({ mmsi: d.mmsi, imo: d.imo, pts }); fine.push({ mmsi: d.mmsi, imo: d.imo, pts: b }); longPts.set(d.mmsi, pts);
}
const ids = (existsSync(`${P}/gfw_identity.json`) ? json("gfw_identity.json") : {}) as Record<string, (Identity & { id: string })[]>;
const gfwGaps = (existsSync(`${P}/gfw_gaps.json`) ? json("gfw_gaps.json") : []) as { imo?: string; id: string; start: string; end: string; gap?: { offPosition?: { lat: number; lon: number } | null } }[];

const gaps = detectGaps(tracks), sts = detectSts(fine, ports), spoof = detectSpoof(fine);
const ev: Record<string, unknown>[] = [], iso = (t: number): string => new Date(t).toISOString(), geo = (p: { lat: number; lon: number }): string => `SRID=4326;POINT(${p.lon} ${p.lat})`;
const push = (v: V | undefined, o: Record<string, unknown>): void => { if (v) ev.push({ counterparty_vessel_id: null, end_ts: null, geog: null, ...o, vessel_id: v.id }); };
// GFW's event position is the midpoint of the off and on points, which can fall on land. Plot where the ship was last heard.
for (const g of gfwGaps) if (g.imo) { const hrs = (Date.parse(g.end) - Date.parse(g.start)) / 36e5; push(byImo.get(g.imo), { type: "gap", start_ts: g.start, end_ts: g.end, geog: g.gap?.offPosition ? geo(g.gap.offPosition) : null, details: { hours: +hrs.toFixed(1) }, confidence: 0.7, source: "gfw", dedupe_key: `gfwgap:${g.id}` }); }
for (const s of sts) for (const [x, y] of [[s.a, s.b], [s.b, s.a]] as const) push(byMmsi.get(x), { type: "sts", counterparty_vessel_id: byMmsi.get(y)?.id ?? null, start_ts: iso(s.start), end_ts: iso(s.end), geog: geo(s), details: { min_nm: +s.minNm.toFixed(2), hours: +((s.end - s.start) / 36e5).toFixed(1) }, confidence: 0.4, source: "openwaters_track", dedupe_key: `sts:${x}:${y}:${s.start}` });

const n = (type: string, id: number, src?: string): Record<string, unknown>[] => ev.filter((e) => e["type"] === type && e["vessel_id"] === id && (!src || e["source"] === src) && Date.parse(String(e["start_ts"])) > now - 90 * 864e5);
const hrs = (e: Record<string, unknown>): number => (e["details"] as { hours: number }).hours;
const scored = vessels.map((v) => {
  const c = identityChanges(ids[v.imo] ?? [], now), gg = n("gap", v.id, "gfw");
  if (c.flags + c.names > 0) push(v, { type: "identity_change", start_ts: iso(now - 365 * 864e5), end_ts: iso(now), details: { ...c, window_months: 12 }, confidence: 0.5, source: "gfw", dedupe_key: `identity:${v.imo}` });
  return { v, ...score({ listed: listed.has(v.imo), gfwGaps: gg.length, gfwGapHours: gg.reduce((a, e) => a + hrs(e), 0), sts: n("sts", v.id).length, ...c }) };
});
for (const l of listings) { const v = byImo.get(l.imo); if (v) push(v, { type: "sanction_match", start_ts: l.listed_on, details: { list: l.list_name, listed_on: l.listed_on }, confidence: 1, source: l.list_name, dedupe_key: `sanction:${l.list_name}:${l.imo}` }); }

// Calibration uses behavior only. Including the sanctions floor would make separation true by construction.
const pos = scored.filter((s) => s.band === "listed"), neg = scored.filter((s) => s.band !== "listed");
const auc = (f: (s: (typeof scored)[number]) => number): number => { let w = 0; for (const a of pos) for (const b of neg) w += f(a) > f(b) ? 1 : f(a) === f(b) ? 0.5 : 0; return w / Math.max(1, pos.length * neg.length); };
const mean = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length), rate = (s: typeof scored, t: number): string => `${s.filter((x) => x.behavior >= t).length}/${s.length}`;
const comps = ["gfw_gaps", "sts", "identity"];
const report = { run_at: iso(now), vessels: vessels.length, tracks: tracks.length, listed: pos.length, unlisted: neg.length, gaps_kept: gaps.kept.length, gaps_dropped_as_coverage: gaps.dropped, gfw_gaps: gfwGaps.length, gfw_identities: Object.keys(ids).length, sts_pairs: sts.length, spoof_kept: spoof.kept.length, spoof_dropped_as_jamming: spoof.jammed, auc_behavior: +auc((s) => s.behavior).toFixed(3), auc_by_component: Object.fromEntries(comps.map((c) => [c, +auc((s) => s.components[c] ?? 0).toFixed(3)])), mean_behavior: { listed: +mean(pos.map((s) => s.behavior)).toFixed(1), unlisted: +mean(neg.map((s) => s.behavior)).toFixed(1) }, at_or_above_30: { listed: rate(pos, 30), unlisted: rate(neg, 30) }, at_or_above_60: { listed: rate(pos, 60), unlisted: rate(neg, 60) }, bands: Object.fromEntries(["listed", "elevated", "watch", "normal"].map((b) => [b, scored.filter((s) => s.band === b).length])) };
console.log(JSON.stringify(report, null, 1));
if (process.argv.includes("--diagnose")) {
  const zoneOf = new Map<number, string>();
  for (const z of await all<{ mmsi: number; zone: string }>("positions?select=mmsi,zone&zone=neq.history&order=mmsi,ts")) zoneOf.set(z.mmsi, z.zone);
  const tally = (xs: string[]): string => JSON.stringify(Object.fromEntries([...xs.reduce((m, x) => m.set(x, (m.get(x) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1]).slice(0, 10)));
  console.log("spoof by zone", tally(spoof.kept.map((s) => zoneOf.get(s.mmsi) ?? "?")), "by day", tally(spoof.kept.map((s) => iso(s.from.ts).slice(0, 10))), "ships", new Set(spoof.kept.map((s) => s.mmsi)).size);
  console.log("spoof start cell", tally(spoof.kept.map((s) => `${Math.floor(s.from.lat)},${Math.floor(s.from.lon)}`)));
  console.log("live gaps by zone", tally(gaps.kept.map((s) => zoneOf.get(s.mmsi) ?? "?")), "sts", JSON.stringify(sts.map((s) => [+s.lat.toFixed(1), +s.lon.toFixed(1), +((s.end - s.start) / 36e5).toFixed(1)])));
  for (const z of [...new Set(zoneOf.values())]) {
    const a = scored.filter((s) => zoneOf.get(s.v.mmsi) === z), L = a.filter((s) => s.band === "listed"), U = a.filter((s) => s.band !== "listed");
    const f = (drop: string[]) => { let w = 0; const g = (s: (typeof a)[number]): number => s.behavior - drop.reduce((t, k) => t + (s.components[k] ?? 0), 0); for (const x of L) for (const y of U) w += g(x) > g(y) ? 1 : g(x) === g(y) ? 0.5 : 0; return (w / Math.max(1, L.length * U.length)).toFixed(3); };
    console.log("zone", z, "listed", L.length, "unlisted", U.length, "auc all", f([]), "no spoof", f(["spoof"]), "identity only", f(["spoof", "gfw_gaps", "live_gaps", "sts"]));
  }
  console.log("auc no spoof", auc((s) => s.behavior - (s.components["spoof"] ?? 0)).toFixed(3), "no spoof/live gaps", auc((s) => s.behavior - (s.components["spoof"] ?? 0) - (s.components["live_gaps"] ?? 0)).toFixed(3));
  console.log("identity nonzero", scored.filter((s) => s.band === "listed" && (s.components["identity"] ?? 0) > 0).length, "/", pos.length, scored.filter((s) => s.band !== "listed" && (s.components["identity"] ?? 0) > 0).length, "/", neg.length);
}
writeFileSync(`${P}/calibration.json`, JSON.stringify(report));
if (WRITE) {
  await post("events?on_conflict=dedupe_key", ev, "resolution=merge-duplicates");
  // Withdrawn findings are only counted here. Deleting them needs --prune, which the owner must approve.
  const current = new Set(ev.map((e) => e.dedupe_key));
  const stale = (await all<{ id: number; dedupe_key: string }>("events?select=id,dedupe_key&order=id")).filter((e) => !current.has(e.dedupe_key));
  console.log("stale events", stale.length);
  if (process.argv.includes("--prune")) {
    for (let i = 0; i < stale.length; i += 100) {
      const del = await fetch(`${B}events?id=in.(${stale.slice(i, i + 100).map((e) => e.id).join(",")})`, { method: "DELETE", headers: h });
      if (!del.ok) throw new Error(`events prune: ${del.status}`);
    }
  }
  await post("risk_scores?on_conflict=vessel_id", scored.map((s) => ({ vessel_id: s.v.id, score: s.score, band: s.band, components: s.components, computed_at: iso(now) })), "resolution=merge-duplicates");
  await post("vessel_identity_history?on_conflict=vessel_id,mmsi,name,flag,call_sign,source", vessels.flatMap((v) => (ids[v.imo] ?? []).map((i) => ({ vessel_id: v.id, mmsi: Number(i.mmsi) || null, name: i.name, flag: i.flag, call_sign: null, observed_at: i.from, source: "gfw" }))), "resolution=ignore-duplicates");
  const keep = scored.filter((s) => s.band === "listed" || s.band === "elevated").flatMap((s) => (longPts.get(s.v.mmsi) ?? []).map((p) => ({ mmsi: s.v.mmsi, ts: iso(p.ts), zone: "history", geog: geo(p), sog: p.sog, source: "openwaters_track" })));
  await post("positions?on_conflict=mmsi,ts", keep, "resolution=ignore-duplicates");
  await post("ingest_state?on_conflict=source", [{ source: "detectors", last_success_at: iso(now), last_error: null, rows_ingested: ev.length }], "resolution=merge-duplicates");
  console.log("wrote events", ev.length, "scores", scored.length, "history positions", keep.length);
}
