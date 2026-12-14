/**
 * Daily detector and scoring run (see docs/DETECTORS.md). Inputs: Global Fishing Watch files from fetch_gfw.ts,
 * watchlists.json from build_watchlists.py, and the last 7 days of live positions from Supabase.
 * --write stores events and scores. --prune also deletes stored events this run no longer finds, but only inside the
 * windows it re-checks, so close meetings and draught changes older than their lookback are kept.
 * With --write, the input files must be under 2 days old: stale lists or GFW events would overwrite live scores and prune live events.
 */
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import {
  detectDraughtChanges, detectSts, DRAUGHT, draughtPairs, features, hubAt, loadEnv, nearest, pointFromEwkb, scoreVessel, T, toStored,
  type Detention, type DraughtEvent, type GfwEvent, type GfwIdentity, type Live, type NamedPoint, type Pos, type Sighting, type StsEvent, type Track, type WatchEntry,
} from "../packages/core/src/index.js";

const env = loadEnv(), WRITE = process.argv.includes("--write"), PRUNE = process.argv.includes("--prune"), P = "fixtures/private";
const now = Date.now(), DAY = 864e5, HOUR = 36e5, iso = (t: number): string => new Date(t).toISOString();
const WINDOW_DAYS = 365, LIVE_DAYS = 90, MIN_LOITER_HOURS = 12;
const h = { apikey: env.SUPABASE_SERVICE_ROLE_KEY, "content-type": "application/json" }, B = `${env.SUPABASE_URL}/rest/v1/`;

async function get(url: string, init: RequestInit = {}): Promise<Response> {
  for (let a = 0; ; a++) {
    const r = await fetch(url, { ...init, headers: { ...h, ...(init.headers ?? {}) }, signal: AbortSignal.timeout(120_000) }).catch((e: unknown) => e as Error);
    if (r instanceof Response && (r.ok || r.status < 500)) return r;
    if (a >= 3) throw new Error(`${url.replace(B, "")}: ${r instanceof Response ? r.status : r.message}`);
    await new Promise((s) => setTimeout(s, 2000 * (a + 1)));
  }
}
async function all<R>(q: string, init: RequestInit = {}): Promise<R[]> {
  const o: R[] = [];
  for (let i = 0; ; i += 1000) {
    const r = await get(`${B}${q}${q.includes("?") ? "&" : "?"}limit=1000&offset=${i}`, init);
    if (!r.ok) throw new Error(`${q.split("?")[0]}: ${r.status} ${await r.text()}`);
    const d = (await r.json()) as R[]; o.push(...d);
    if (d.length < 1000) return o;
  }
}
async function post(path: string, rows: unknown[], prefer: string): Promise<void> {
  for (let i = 0; i < rows.length; i += 500) {
    const r = await get(B + path, { method: "POST", headers: { prefer: `${prefer},return=minimal` }, body: JSON.stringify(rows.slice(i, i + 500)) });
    if (!r.ok) throw new Error(`${path.split("?")[0]}: ${r.status} ${await r.text()}`);
  }
}
const MAKE: Record<string, string> = { "watchlists.json": "bash scripts/download_reference.sh <workdir> fixtures/private", "gfw/identity.json": "scripts/fetch_gfw.ts", "gfw/events.json": "scripts/fetch_gfw.ts" };
const json = <X>(f: string): X => {
  const path = `${P}/${f}`;
  if (!existsSync(path)) throw new Error(`${path} is missing: run ${MAKE[f]} first`);
  const days = (now - statSync(path).mtimeMs) / DAY;
  if (WRITE && days > 2) throw new Error(`${path} is ${Math.floor(days)} days old: run ${MAKE[f]} before writing live scores`);
  return JSON.parse(readFileSync(path, "utf8")) as X;
};
const group = <X>(xs: readonly X[], key: (x: X) => string | number): Map<string | number, X[]> => {
  const m = new Map<string | number, X[]>();
  for (const x of xs) { const k = key(x), a = m.get(k); if (a) a.push(x); else m.set(k, [x]); }
  return m;
};

// Inputs.
interface V { id: number; imo: string; mmsi: number | null; name: string | null; flag: string | null; length_m: number | null }
const vessels = await all<V>("vessels?select=id,imo,mmsi,name,flag,length_m&imo=not.is.null&order=id");
const listings = await all<{ imo: string; list_name: string; listed_on: string | null }>("sanction_listings?select=imo,list_name,listed_on&order=id");
const listed = new Set(listings.map((l) => l.imo)), byImo = new Map(vessels.map((v) => [v.imo, v])), byId = new Map(vessels.map((v) => [v.id, v]));
const byMmsi = new Map(vessels.filter((v) => v.mmsi).map((v) => [v.mmsi as number, v]));
const wl = json<{ watch: WatchEntry[]; detentions: Detention[]; built: Record<string, number> }>("watchlists.json");
const ids = json<Record<string, GfwIdentity>>("gfw/identity.json");
const gfw = json<{ since: string | null; until?: string; events: (GfwEvent & { imo: string })[] }>("gfw/events.json");
if (!gfw.events.length || !Object.keys(ids).length) throw new Error("Global Fishing Watch files are missing or empty: run scripts/fetch_gfw.ts first");
const evBy = group(gfw.events, (e) => e.imo), watchBy = group(wl.watch, (w) => w.imo), detBy = group(wl.detentions, (d) => d.imo);
const portVisits = group(gfw.events.filter((e) => e.type === "port_visit"), (e) => e.imo);

type Row = { type: string; vessel_id: number; counterparty_vessel_id: number | null; start_ts: string; end_ts: string | null; geog: string | null; details: Record<string, unknown>; confidence: number; source: string; dedupe_key: string };
const rows: Row[] = [], geo = (p: { lat: number; lon: number }): string => `SRID=4326;POINT(${p.lon} ${p.lat})`;
const push = (v: V | undefined, o: Omit<Row, "vessel_id" | "counterparty_vessel_id" | "end_ts" | "geog"> & Partial<Row>): void => {
  if (v) rows.push({ counterparty_vessel_id: null, end_ts: null, geog: null, ...o, vessel_id: v.id });
};
const from = now - WINDOW_DAYS * DAY;

// 1. Global Fishing Watch gaps (likely intentional) and loitering inside transfer hubs, past 12 months.
// Hub loitering is stored only for ships in a flagged band (step 5): for others it is routine waiting and would crowd the map.
const loiters: { v: V | undefined; row: Parameters<typeof push>[1] }[] = [];
// A gap's event position is the midpoint of the off and on points, which can fall on land: plot where the ship was last heard.
for (const e of gfw.events) {
  if (Date.parse(e.start) < from) continue;
  const v = byImo.get(e.imo);
  if (e.type === "gap" && e.intentional !== false) {
    const at = e.off ?? (e.lat !== null && e.lon !== null ? { lat: e.lat, lon: e.lon } : null);
    push(v, { type: "gap", start_ts: e.start, end_ts: e.end, geog: at ? geo(at) : null, details: { hours: e.hours, km: e.km ?? null, on: e.on ?? null }, confidence: 0.7, source: "gfw", dedupe_key: `gfwgap:${e.id}` });
  } else if (e.type === "loitering" && e.lat !== null && e.lon !== null && e.hours >= MIN_LOITER_HOURS) {
    const hub = hubAt(e.lat, e.lon, e.imo);
    if (hub) loiters.push({ v, row: { type: "loiter", start_ts: e.start, end_ts: e.end, geog: geo({ lat: e.lat, lon: e.lon }), details: { hours: e.hours, hub: hub.name, hub_id: hub.id, shore_km: e.shoreKm ?? null }, confidence: 0.5, source: "gfw", dedupe_key: `gfwloiter:${e.id}` } });
  }
}

// 2. Close meetings between large tankers in the live zones, past 7 days of slow positions.
const ports = (await all<{ name: string; geog: string }>("ports?select=name,geog&order=id")).flatMap((p) => { const q = pointFromEwkb(p.geog); return q ? [{ ...q, name: p.name }] : []; });
// Oil terminals missing from Natural Earth. Approximate positions, used to suppress berth meetings and to name places.
const TERMINALS: NamedPoint[] = [{ name: "Primorsk", lat: 60.36, lon: 28.62 }, { name: "Ust-Luga", lat: 59.68, lon: 28.4 }, { name: "Vysotsk", lat: 60.62, lon: 28.57 }, { name: "Kozmino", lat: 42.73, lon: 132.9 }];
const places = [...ports, ...TERMINALS], nearPort15 = nearest(places, 15), nearPort20 = nearest(places, 20);
const large = new Set(vessels.filter((v) => v.mmsi && (v.length_m ?? 0) >= T.stsMinLengthM).map((v) => v.mmsi as number));
const lookFrom = now - T.stsLookbackDays * DAY, slices: [number, number][] = [];
for (let t = lookFrom; t < now; t += 6 * HOUR) slices.push([t, Math.min(now, t + 6 * HOUR)]);
const slow: (Pos & { mmsi: number })[] = [];
for (let i = 0; i < slices.length; i += 4) {
  const got = await Promise.all(slices.slice(i, i + 4).map(([a, b]) => all<{ mmsi: number; ts: string; geog: string; sog: number | null }>(`positions?select=mmsi,ts,geog,sog&ts=gte.${iso(a)}&ts=lt.${iso(b)}&sog=lte.${T.stsMaxKn}&order=mmsi,ts`)));
  for (const p of got.flat()) { if (!large.has(p.mmsi)) continue; const q = pointFromEwkb(p.geog); if (q) slow.push({ mmsi: p.mmsi, ts: Date.parse(p.ts), sog: p.sog, ...q }); }
}
const tracks: Track[] = [...group(slow, (p) => p.mmsi)].map(([m, pts]) => ({ mmsi: Number(m), imo: byMmsi.get(Number(m))?.imo ?? null, pts: pts.sort((a, b) => a.ts - b.ts) }));
const meetings: StsEvent[] = detectSts(tracks, places);
// Meetings already stored under the current rule. A meeting that spans two runs keeps its first key.
interface Stored { id: number; type: string; vessel_id: number; counterparty_vessel_id: number | null; start_ts: string; end_ts: string | null; source: string; dedupe_key: string; details: { rule?: number } }
const existing = await all<Stored>("events?select=id,type,vessel_id,counterparty_vessel_id,start_ts,end_ts,source,dedupe_key,details&order=id");
const storedSts = existing.filter((e) => e.type === "sts" && e.details?.rule === 2);
for (const s of meetings) {
  const hub = hubAt(s.lat, s.lon), port = hub ? null : nearPort15(s);
  const place = hub ? { place: "hub", place_name: hub.name, hub_id: hub.id } : port ? { place: "port_area", place_name: port.name } : { place: "open_sea", place_name: null };
  for (const [x, y] of [[s.a, s.b], [s.b, s.a]] as const) {
    const v = byMmsi.get(x), c = byMmsi.get(y);
    if (!v) continue;
    const same = storedSts.find((e) => e.vessel_id === v.id && e.counterparty_vessel_id === (c?.id ?? null) && Date.parse(e.start_ts) <= s.end && Date.parse(e.end_ts ?? e.start_ts) >= s.start);
    push(v, {
      type: "sts", counterparty_vessel_id: c?.id ?? null, start_ts: iso(same ? Math.min(s.start, Date.parse(same.start_ts)) : s.start), end_ts: iso(s.end), geog: geo(s),
      details: { rule: 2, min_nm: +s.minNm.toFixed(3), hours: +((s.end - s.start) / HOUR).toFixed(1), ...place, counterparty_listed: c ? listed.has(c.imo) : false, counterparty_name: c?.name ?? null, counterparty_imo: c?.imo ?? null },
      confidence: 0.4, source: "openwaters", dedupe_key: same?.dedupe_key ?? `sts2:${x}:${y}:${s.start}`,
    });
  }
}

// 3. Draught changes at sea, re-checked over the last DRAUGHT.lookbackDays. Needs migration 5 (voyage_reports).
const hasVoyage = (await get(`${B}voyage_reports?select=mmsi&limit=1`)).ok, draughtFrom = now - DRAUGHT.lookbackDays * DAY;
let draught: DraughtEvent[] = [];
if (hasVoyage) {
  const reports = (await all<{ mmsi: number; ts: string; draught: number | null; lat: number; lon: number }>("rpc/voyage_changes", { method: "POST", body: JSON.stringify({ p_days: LIVE_DAYS }) }))
    .filter((r) => byMmsi.has(r.mmsi)).map((r) => ({ mmsi: r.mmsi, ts: Date.parse(r.ts), draught: r.draught, lat: r.lat, lon: r.lon }));
  // Only changes are stored, so the report before a change can be days old. The ship's live positions in the 97 hours before
  // the change show where it was while its draught was still the old one, and whether it was near a port.
  const tracksBefore = new Map<string, Sighting[]>(), pairs = draughtPairs(reports, draughtFrom).filter((x) => !nearPort20(x.b));
  const span = (DRAUGHT.maxHoursBetween + DRAUGHT.portBufferHours + DRAUGHT.trackStartHours) * HOUR;
  for (let i = 0; i < pairs.length; i += 8) {
    await Promise.all(pairs.slice(i, i + 8).map(async ({ mmsi, b }) => {
      const pts = await all<{ ts: string; geog: string }>(`positions?select=ts,geog&mmsi=eq.${mmsi}&ts=gte.${iso(b.ts - span)}&ts=lt.${iso(b.ts)}&order=ts`);
      tracksBefore.set(`${mmsi}:${b.ts}`, pts.flatMap((p) => { const q = pointFromEwkb(p.geog); return q ? [{ ts: Date.parse(p.ts), ...q }] : []; }));
    }));
  }
  const called = (mmsi: number, a: number, b: number): boolean => (portVisits.get(byMmsi.get(mmsi)?.imo ?? "") ?? []).some((e) => Date.parse(e.start) < b && Date.parse(e.end) > a);
  draught = detectDraughtChanges(reports, nearPort20, called, ({ mmsi, b }) => tracksBefore.get(`${mmsi}:${b.ts}`) ?? [], draughtFrom);
  for (const d of draught) push(byMmsi.get(d.mmsi), { type: "draught_change", start_ts: iso(d.ts), geog: geo(d), details: { from_m: d.from, to_m: d.to, change_m: +(d.to - d.from).toFixed(1) }, confidence: 0.4, source: "openwaters", dedupe_key: `draught:${d.mmsi}:${d.ts}` });
}

// 4. Live counts per vessel over 90 days: this run's meetings plus stored ones under the current rule.
const live = new Map<number, Live>(), liveFrom = now - LIVE_DAYS * DAY, counted = new Set<string>();
const bump = (id: number, k: keyof Live): void => { const l = live.get(id) ?? { sts: 0, stsWithListed: 0, draughtChanges: 0 }; l[k]++; live.set(id, l); };
for (const e of [...rows.filter((r) => r.type === "sts"), ...storedSts]) {
  if (counted.has(e.dedupe_key) || Date.parse(e.start_ts) < liveFrom) continue;
  counted.add(e.dedupe_key);
  const c = e.counterparty_vessel_id ? byId.get(e.counterparty_vessel_id) : undefined;
  bump(e.vessel_id, "sts");
  if (c && listed.has(c.imo)) bump(e.vessel_id, "stsWithListed");
}
for (const e of [...rows.filter((r) => r.type === "draught_change"), ...existing.filter((x) => x.type === "draught_change")]) {
  if (counted.has(e.dedupe_key) || Date.parse(e.start_ts) < liveFrom) continue;
  counted.add(e.dedupe_key); bump(e.vessel_id, "draughtChanges");
}

// 5. Features, scores, identity and listing events.
const scored = vessels.map((v) => {
  const r = features({ imo: v.imo, flag: v.flag, lengthM: v.length_m, publishedBuildYear: wl.built[v.imo], identity: ids[v.imo], events: evBy.get(v.imo), detentions: detBy.get(v.imo), watch: watchBy.get(v.imo) }, now);
  const l = live.get(v.id) ?? { sts: 0, stsWithListed: 0, draughtChanges: 0 }, s = scoreVessel(r, listed.has(v.imo), l);
  const f = r.facts;
  if (f.flagChanges + f.nameChanges > 0) {
    const latest = f.recentIdentities.map((x) => x.from).sort().at(-1) ?? iso(now);
    push(v, { type: "identity_change", start_ts: latest, details: { flags: f.flagChanges, names: f.nameChanges, mmsis: f.mmsiChanges, window_months: 12, identities: f.recentIdentities.slice(-8) }, confidence: 0.5, source: "gfw", dedupe_key: `identity:${v.imo}` });
  }
  return { v, r, s, l };
});
for (const l of listings) { const v = byImo.get(l.imo); if (v && l.listed_on) push(v, { type: "sanction_match", start_ts: l.listed_on, details: { list: l.list_name, listed_on: l.listed_on }, confidence: 1, source: l.list_name, dedupe_key: `sanction:${l.list_name}:${l.imo}` }); }
const flagged = new Set(scored.filter((x) => x.s.band !== "normal").map((x) => x.v.id));
for (const l of loiters) if (l.v && flagged.has(l.v.id)) push(l.v, l.row);
// One row per key: the same listing can appear twice in a source.
const unique = [...new Map(rows.map((r) => [r.dedupe_key, r])).values()];

// 6. Report.
const count = <X>(xs: readonly X[], k: (x: X) => string): Record<string, number> => Object.fromEntries([...group(xs, k)].map(([a, b]) => [a, b.length]).sort((a, b) => Number(b[1]) - Number(a[1])));
const unl = scored.filter((x) => x.s.band !== "listed");
const report = {
  run_at: iso(now), gfw_since: gfw.since, vessels: vessels.length, listed: scored.length - unl.length,
  bands: count(scored, (x) => x.s.band), unlisted_flagged_by_top_reason: count(unl.filter((x) => x.s.band !== "normal"), (x) => x.s.reasons[0]?.key ?? "none"),
  events: count(unique, (r) => `${r.type}/${r.source.startsWith("sanction") ? "list" : r.source}`),
  live: { slow_positions: slow.length, large_tankers_seen: tracks.length, meetings: meetings.length, meetings_by_place: count(rows.filter((r) => r.type === "sts" && r.dedupe_key.startsWith("sts2")), (r) => String(r.details["place"])), voyage_reports: hasVoyage, draught_changes: draught.length },
};
console.log(JSON.stringify(report, null, 1));
writeFileSync(`${P}/detect_report.json`, JSON.stringify(report, null, 1));

if (WRITE) {
  await post("events?on_conflict=dedupe_key", unique, "resolution=merge-duplicates");
  // Stale: a finding this run re-checked and no longer made. Close meetings and draught changes are re-checked only inside their own lookbacks.
  const keys = new Set(unique.map((r) => r.dedupe_key)), old = (e: Stored): boolean => Date.parse(e.start_ts) < from;
  const stale = existing.filter((e) => !keys.has(e.dedupe_key) && (
    e.type === "sanction_match" || e.type === "identity_change" || ((e.type === "gap" || e.type === "loiter") && e.source === "gfw")
    || (e.type === "sts" && (e.details?.rule !== 2 || Date.parse(e.start_ts) >= lookFrom || old(e)))
    || (e.type === "draught_change" && ((hasVoyage && Date.parse(e.start_ts) >= draughtFrom) || old(e)))));
  console.log("stale events", stale.length, count(stale, (e) => e.type));
  if (PRUNE) for (let i = 0; i < stale.length; i += 100) {
    const del = await get(`${B}events?id=in.(${stale.slice(i, i + 100).map((e) => e.id).join(",")})`, { method: "DELETE" });
    if (!del.ok) throw new Error(`events prune: ${del.status}`);
  }
  await post("risk_scores?on_conflict=vessel_id", scored.map((x) => ({ vessel_id: x.v.id, score: x.s.score, band: x.s.band, components: toStored(x.r, x.s, x.l), computed_at: iso(now) })), "resolution=merge-duplicates");
  await post("vessel_identity_history?on_conflict=vessel_id,mmsi,name,flag,call_sign,source", vessels.flatMap((v) => (ids[v.imo]?.segments ?? []).map((s) => ({ vessel_id: v.id, mmsi: Number(s.mmsi) || null, name: s.name, flag: s.flag, call_sign: null, observed_at: s.from, source: "gfw" }))), "resolution=ignore-duplicates");
  await post("ingest_state?on_conflict=source", [{ source: "detectors", last_success_at: iso(now), last_error: null, rows_ingested: unique.length }], "resolution=merge-duplicates");
  console.log("wrote events", unique.length, "scores", scored.length, PRUNE ? `pruned ${stale.length}` : "(no prune)");
}
