/**
 * Fits indicator weights and derives transfer hubs. Run by hand after fetch_gfw.ts; the daily job never refits.
 * Writes packages/core/src/weights.json, packages/core/src/hubs.json and fixtures/private/fit_report.json.
 *
 * Training asks: what did tankers look like in the 12 months BEFORE their first sanctions listing?
 * Positives are measured the day before first listing. Unlisted tankers are measured on the same set of dates.
 * Unlisted ships on third-party watchlists are left out of training, since many are likely positives not yet listed.
 * Each training row uses hotspots as they could have been drawn on its own date, so no row sees a later listing.
 * Inputs must be under 2 days old: run scripts/download_reference.sh and scripts/fetch_gfw.ts first.
 */
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import {
  auc, countryName, scoreVessel, type Weights, crossValidatedAuc, deriveHubs, features, FEATURES, fitLogistic, GFW_BASE, GFW_DATASETS, hubIndex, hubAt, HUB, loadEnv, nm, parseSar,
  type Detention, type Feature, type FeatureResult, type GfwEvent, type GfwIdentity, type Hub, type WatchEntry,
} from "../packages/core/src/index.js";

const env = loadEnv(), P = "fixtures/private", DAY = 864e5, now = Date.now(), NO_SAR = process.argv.includes("--no-sar");
const B = `${env.SUPABASE_URL}/rest/v1/`, h = { apikey: env.SUPABASE_SERVICE_ROLE_KEY };
async function all<R>(q: string): Promise<R[]> { const o: R[] = []; for (let i = 0; ; i += 1000) { const r = await fetch(`${B}${q}&limit=1000&offset=${i}`, { headers: h }); if (!r.ok) throw new Error(`${q}: ${r.status}`); const d = (await r.json()) as R[]; o.push(...d); if (d.length < 1000) return o; } }
const MAKE: Record<string, string> = { "watchlists.json": "bash scripts/download_reference.sh <workdir> fixtures/private", "gfw/identity.json": "scripts/fetch_gfw.ts --since <30 months back>", "gfw/events.json": "scripts/fetch_gfw.ts --since <30 months back>" };
const json = <T>(f: string): T => {
  const path = `${P}/${f}`;
  if (!existsSync(path)) throw new Error(`${path} is missing: run ${MAKE[f]} first`);
  const days = (now - statSync(path).mtimeMs) / DAY;
  if (days > 2) throw new Error(`${path} is ${Math.floor(days)} days old: run ${MAKE[f]} first`);
  return JSON.parse(readFileSync(path, "utf8")) as T;
};

const vessels = await all<{ id: number; imo: string; flag: string | null; length_m: number | null }>("vessels?select=id,imo,flag,length_m&imo=not.is.null&order=id");
const listings = await all<{ imo: string; listed_on: string | null }>("sanction_listings?select=imo,listed_on&order=id");
const first = new Map<string, string>();
for (const l of listings) if (l.listed_on && (!first.has(l.imo) || l.listed_on < (first.get(l.imo) as string))) first.set(l.imo, l.listed_on);
const listed = new Set(listings.map((l) => l.imo));
const wl = json<{ watch: WatchEntry[]; detentions: Detention[]; built: Record<string, number> }>("watchlists.json");
const ids = json<Record<string, GfwIdentity>>("gfw/identity.json");
const gfw = json<{ since: string; events: (GfwEvent & { imo: string })[] }>("gfw/events.json");
const byImo = new Map<string, GfwEvent[]>(), watchBy = new Map<string, WatchEntry[]>(), detBy = new Map<string, Detention[]>();
for (const e of gfw.events) (byImo.get(e.imo) ?? byImo.set(e.imo, []).get(e.imo))?.push(e);
for (const w of wl.watch) (watchBy.get(w.imo) ?? watchBy.set(w.imo, []).get(w.imo))?.push(w);
for (const d of wl.detentions) (detBy.get(d.imo) ?? detBy.set(d.imo, []).get(d.imo))?.push(d);
console.log("vessels", vessels.length, "listed", [...listed].filter((i) => vessels.some((v) => v.imo === i)).length, "gfw events", gfw.events.length, "since", gfw.since);

// 1. Transfer hubs: offshore loitering by sanctioned tankers in the last 24 months, away from port anchorages.
const MIN_SHORE_KM = Number(process.argv[process.argv.indexOf("--shore-km") + 1] ?? NaN) || 0;
// Points near 0°, 0° are default positions from faulty transponders ("Null Island"), not real loitering.
const loiterAll = gfw.events.filter((e) => e.type === "loitering" && e.lat !== null && e.lon !== null && !(Math.abs(e.lat) < 1 && Math.abs(e.lon) < 1) && (e.shoreKm ?? 0) >= MIN_SHORE_KM);
const HUB_WINDOW = HUB.months * 30.44 * DAY, point = (e: GfwEvent & { imo: string }) => ({ imo: e.imo, lat: e.lat as number, lon: e.lon as number });
const raw = deriveHubs(loiterAll.filter((e) => Date.parse(e.start) > now - HUB_WINDOW).map(point), listed);
const ports = gfw.events.filter((e) => e.type === "port_visit" && e.lat !== null && e.port && !/^[A-Z]{3}-\d+$/.test(e.port) && !/FIELD|PLATFORM|TERMINAL \d/.test(e.port));
// Regional names for hotspots that contain these points. Reporting that names the area is cited in docs/IMPROVEMENT_GUIDE.md.
const AREAS: [number, number, string][] = [
  [1.84, 104.73, "Off eastern Johor, Malaysia"], [42.6, 132.9, "Off Nakhodka and Kozmino, Russia"], [37.4, 123.6, "Yellow Sea off Rongcheng, China"],
  [30.0, 123.2, "East China Sea off Zhoushan, China"], [25.2, 56.6, "Gulf of Oman off Fujairah, UAE"], [31.9, 32.2, "Off Port Said and Damietta, Egypt"],
  [35.1, 120.4, "Off Qingdao and Rizhao, China"], [33.8, 128.4, "Korea Strait"], [38.4, 119.6, "Bohai Sea, China"], [70.1, 33.9, "Barents Sea off Murmansk, Russia"],
  [29.5, 49.1, "Northern Gulf off Basra, Iraq"], [27.1, 35.0, "Red Sea off Safaga, Egypt"], [22.0, 68.5, "Arabian Sea off Gujarat, India"],
  [44.25, 37.6, "Black Sea off Novorossiysk, Russia"], [21.6, 114.1, "South China Sea off Hong Kong"], [41.6, 29.4, "Black Sea off the Bosphorus, Türkiye"],
  [32.75, 125.9, "Southwest of Jeju, South Korea"], [32.75, 126.75, "South of Jeju, South Korea"], [35.875, -4.6, "Alboran Sea off Ceuta"],
];
const inside = (b: readonly number[], lat: number, lon: number): boolean => lat >= (b[0] as number) && lon >= (b[1] as number) && lat < (b[2] as number) && lon < (b[3] as number);
const title = (s: string): string => s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
const used = new Set<string>();
const hubs: Hub[] = raw.map((x, i) => {
  let best: GfwEvent | undefined, d = Infinity;
  for (const p of ports) { const k = nm(x, { lat: p.lat as number, lon: p.lon as number }); if (k < d) { d = k; best = p; } }
  const near = best?.port ? `${title(best.port)}, ${countryName(best.country)}` : `${x.lat.toFixed(1)}, ${x.lon.toFixed(1)}`;
  const area = AREAS.find(([lat, lon]) => inside(x.bbox, lat, lon))?.[2];
  let name = area ?? (d < 60 ? `Off ${near}` : `Open sea near ${x.lat.toFixed(1)}°, ${x.lon.toFixed(1)}°`);
  if (used.has(name)) name = `${name} (${x.lat.toFixed(1)}°, ${x.lon.toFixed(1)}°)`;
  used.add(name);
  return { id: `hub${i + 1}`, name, country: best?.country ?? null, ...x, sar: null };
});
// Satellite radar detections inside each hub over the last six full months, split by whether an AIS broadcast matched.
if (!NO_SAR && env.GFW_TOKEN) {
  const end = new Date(); end.setUTCDate(1); const start = new Date(end); start.setUTCMonth(start.getUTCMonth() - 6);
  const range = `${start.toISOString().slice(0, 10)},${end.toISOString().slice(0, 10)}`;
  for (const hub of hubs) {
    const [s, w, n, e] = hub.bbox, geojson = { type: "Polygon", coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] };
    const got: Record<string, Map<string, number>> = {};
    for (const m of ["true", "false"]) {
      const r = await fetch(`${GFW_BASE}/4wings/report?spatial-resolution=LOW&temporal-resolution=MONTHLY&datasets[0]=${GFW_DATASETS.sar}&filters[0]=${encodeURIComponent(`matched='${m}'`)}&date-range=${range}&format=JSON`, { method: "POST", headers: { authorization: `Bearer ${env.GFW_TOKEN}`, "content-type": "application/json" }, body: JSON.stringify({ geojson }), signal: AbortSignal.timeout(60_000) });
      got[m] = r.ok ? parseSar(await r.json()) : new Map();
    }
    const sum = (x: Map<string, number> | undefined): number => [...(x ?? new Map<string, number>()).values()].reduce((a, b) => a + b, 0);
    hub.sar = { months: [range.slice(0, 7), new Date(end.getTime() - DAY).toISOString().slice(0, 7)], matched: sum(got["true"]), unmatched: sum(got["false"]) };
  }
}
const index = hubIndex(hubs);
const hubFor = (lat: number, lon: number, imo: string): Hub | undefined => hubAt(lat, lon, imo, index);
console.log("hubs", hubs.map((x) => `${x.name} [${x.listed.length} listed, ${x.cells.length} cells${x.sar ? `, radar ${x.sar.unmatched}/${x.sar.matched + x.sar.unmatched} unmatched` : ""}]`).join("\n  "));
// Hotspots as they could have been drawn on a past date: only listings dated before it, and loitering that had ended by then.
// Ships listed later never shape a training row's hotspots. Listings without a date are left out here.
const pastHubs = new Map<number, Map<string, Hub>>();
function hubsOn(t: number): (lat: number, lon: number, imo: string) => Hub | undefined {
  let idx = pastHubs.get(t);
  if (!idx) {
    const known = new Set([...first].filter(([, d]) => Date.parse(d) < t).map(([imo]) => imo));
    const pts = loiterAll.filter((e) => Date.parse(e.start) > t - HUB_WINDOW && Date.parse(e.end) <= t).map(point);
    idx = hubIndex(deriveHubs(pts, known).map((x, i) => ({ id: `past${i + 1}`, name: `Hotspot as of ${new Date(t).toISOString().slice(0, 10)}`, country: null, ...x })));
    pastHubs.set(t, idx);
  }
  const m = idx;
  return (lat, lon, imo) => hubAt(lat, lon, imo, m);
}

// 2. Training set.
const input = (v: { imo: string; flag: string | null; length_m: number | null }) => ({ imo: v.imo, flag: v.flag, lengthM: v.length_m, publishedBuildYear: wl.built[v.imo], identity: ids[v.imo], events: byImo.get(v.imo), detentions: detBy.get(v.imo), watch: watchBy.get(v.imo) });
const earliest = Date.parse(gfw.since) + 365 * DAY;
const pos = vessels.filter((v) => listed.has(v.imo) && first.has(v.imo) && Date.parse(first.get(v.imo) as string) - DAY >= earliest);
const dates = pos.map((v) => Date.parse(first.get(v.imo) as string) - DAY).sort((a, b) => a - b);
const neg = vessels.filter((v) => !listed.has(v.imo) && !watchBy.has(v.imo));
type Row = { imo: string; y: number; asOf: number; r: FeatureResult; x: number[] };
const row = (v: (typeof vessels)[number], y: number, t: number): Row => { const r = features(input(v), t, hubsOn(t)); return { imo: v.imo, y, asOf: t, r, x: FEATURES.map((f) => r.x[f]) }; };
const rows: Row[] = [...pos.map((v) => row(v, 1, Date.parse(first.get(v.imo) as string) - DAY)), ...neg.map((v, i) => row(v, 0, dates[i % dates.length] as number))];
const X = rows.map((r) => r.x), Y = rows.map((r) => r.y);
console.log("training: positives", pos.length, "negatives", neg.length, "as-of dates", new Date(dates[0] ?? 0).toISOString().slice(0, 10), "to", new Date(dates.at(-1) ?? 0).toISOString().slice(0, 10), "past hotspot sets", pastHubs.size);
const meanBy = (y: number, j: number): number => { const s = rows.filter((r) => r.y === y); return s.reduce((t, r) => t + (r.x[j] as number), 0) / Math.max(1, s.length); };
console.log("feature means (listed-to-be vs unlisted):", FEATURES.map((f, j) => `${f} ${meanBy(1, j).toFixed(2)}/${meanBy(0, j).toFixed(2)}`).join(", "));

// 3. Pick the penalty by cross-validated AUC, then fit on everything.
const grid = [0.3, 1, 3, 10, 30], cv = grid.map((l2) => ({ l2, auc: crossValidatedAuc(X, Y, 5, { l2 }) }));
const bestL2 = cv.reduce((a, b) => (b.auc > a.auc ? b : a)).l2;
const fit = fitLogistic(X, Y, { l2: bestL2 });
// Judgment floor: few training ships traded with Iran, Venezuela or North Korea before listing, so the fitted weight is weak.
// Those trades face broad sanctions, so they weigh at least as much as voyages from Russia. Recorded in docs/DECISIONS.md.
const jx = (f: Feature): number => FEATURES.indexOf(f);
const floorExports = (w: number[]): void => { w[jx("exports_sanctioned")] = Math.max(w[jx("exports_sanctioned")] as number, w[jx("exports_ru")] as number); };
floorExports(fit.weights);
const dot = (w: readonly number[]) => (x: readonly number[]): number => w.reduce((t, wj, j) => t + wj * (x[j] as number), 0);
const rawScore = dot(fit.weights);
const q = (xs: number[], p: number): number => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * (s.length - 1)))] ?? 0; };
const posRaw = rows.filter((r) => r.y).map((r) => rawScore(r.x)), scale = 100 / Math.max(1e-6, q(posRaw, 0.95));
const posScores = posRaw.map((s) => s * scale), negScores = rows.filter((r) => !r.y).map((r) => rawScore(r.x) * scale);
const bands = { elevated: Math.round(q(posScores, 0.5)), watch: Math.round(q(posScores, 0.25)) };
const record = (w: readonly number[]): Record<Feature, number> => Object.fromEntries(FEATURES.map((f, j) => [f, w[j] as number])) as Record<Feature, number>;

// 4. Validation.
// a. Time split: fit on ships listed earlier, test on the most recent third of listings. Scale and band cutoffs also come from
// the earlier listings only, and test ships are banded as the daily job would have banded them (activity rule included).
// Watchlist points are left out: the Ukrainian catalogue does not say when it named a ship, so they could come from after the listing.
const cut = dates[Math.floor(dates.length * 0.67)] as number;
const trainIdx = rows.map((r, i) => i).filter((i) => (rows[i]?.asOf ?? 0) < cut), testIdx = rows.map((r, i) => i).filter((i) => (rows[i]?.asOf ?? 0) >= cut);
const tfit = fitLogistic(trainIdx.map((i) => X[i] as number[]), trainIdx.map((i) => Y[i] as number), { l2: bestL2 });
floorExports(tfit.weights);
const tscore = dot(tfit.weights);
const timeAuc = auc(testIdx.map((i) => tscore(X[i] as number[])), testIdx.map((i) => Y[i] as number));
const trainPosRaw = trainIdx.filter((i) => Y[i]).map((i) => tscore(X[i] as number[])), tScale = 100 / Math.max(1e-6, q(trainPosRaw, 0.95));
const tPos = trainPosRaw.map((s) => s * tScale), tBands = { elevated: Math.round(q(tPos, 0.5)), watch: Math.round(q(tPos, 0.25)) };
const TW: Weights = { generated_at: null, scale: tScale, intercept: tfit.intercept, weights: record(tfit.weights), bands: tBands, validation: {} };
const bandBefore = (i: number): string => { const r = (rows[i] as Row).r; return scoreVessel({ x: r.x, facts: { ...r.facts, watch: [] } }, false, undefined, TW).band; };
const testPos = testIdx.filter((i) => Y[i]), testNeg = testIdx.filter((i) => !Y[i]);
const flaggedEarly = testPos.filter((i) => bandBefore(i) !== "normal").length, negFlagged = testNeg.filter((i) => bandBefore(i) !== "normal").length;
// b. Today's ships, today's features, scored exactly as the daily job will (band rules and watchlist points included).
const weights = Object.fromEntries(FEATURES.map((f, j) => [f, +(fit.weights[j] as number).toFixed(4)])) as Record<Feature, number>;
const W: Weights = { generated_at: null, scale, intercept: fit.intercept, weights, bands, validation: {} };
const todayX = vessels.map((v) => features(input(v), now, hubFor));
const today = vessels.map((v, i) => { const r = todayX[i] as FeatureResult, sc = scoreVessel(r, false, undefined, W); return { imo: v.imo, listed: listed.has(v.imo), watch: watchBy.get(v.imo) ?? [], s: rawScore(FEATURES.map((f) => r.x[f])) * scale, band: sc.band }; });
const todayAuc = auc(today.map((t) => t.s), today.map((t) => (t.listed ? 1 : 0)));
// c. Outside check against the Ukrainian catalogue. The main fit leaves unlisted watchlisted ships out of training, so the catalogue
// shapes it. This check uses a second fit in which unlisted ships named in the catalogue stay in training as ordinary unlisted
// tankers, so the catalogue plays no part in the model being checked. Are its top unlisted ships named in the catalogue more often than the base rate?
const onCatalogue = (imo: string): boolean => (watchBy.get(imo) ?? []).some((w) => w.source === "ua_war_sanctions");
const checkNeg = vessels.filter((v) => !listed.has(v.imo) && (watchBy.get(v.imo) ?? []).every((w) => w.source === "ua_war_sanctions"));
const checkRows = [...rows.filter((r) => r.y), ...checkNeg.map((v, i) => row(v, 0, dates[i % dates.length] as number))];
const cfit = fitLogistic(checkRows.map((r) => r.x), checkRows.map((r) => r.y), { l2: bestL2 });
floorExports(cfit.weights);
const cscore = dot(cfit.weights);
const unl = today.filter((t) => !t.listed).sort((a, b) => b.s - a.s);
const unlCheck = vessels.flatMap((v, i) => (listed.has(v.imo) ? [] : [{ imo: v.imo, s: cscore(FEATURES.map((f) => (todayX[i] as FeatureResult).x[f])) }])).sort((a, b) => b.s - a.s);
const share = (xs: readonly { imo: string }[]): number => xs.filter((t) => onCatalogue(t.imo)).length / Math.max(1, xs.length);
const validation = {
  fitted_on: new Date(now).toISOString().slice(0, 10), positives: pos.length, negatives: neg.length, negatives_left_out_watchlisted: vessels.filter((v) => !listed.has(v.imo) && watchBy.has(v.imo)).length, l2: bestL2,
  cv_auc_by_l2: Object.fromEntries(cv.map((c) => [c.l2, +c.auc.toFixed(3)])), cv_auc: +Math.max(...cv.map((c) => c.auc)).toFixed(3),
  time_split: { test_from: new Date(cut).toISOString().slice(0, 10), test_positives: testPos.length, test_negatives: testNeg.length, auc: +timeAuc.toFixed(3),
    bands_from_earlier_listings: tBands, flagged_watch_or_above_before_listing: `${flaggedEarly}/${testPos.length}`, unlisted_flagged_share: +(negFlagged / Math.max(1, testNeg.length)).toFixed(3) },
  today: { listed: today.filter((t) => t.listed).length, unlisted: unl.length, auc_listed_vs_unlisted: +todayAuc.toFixed(3),
    unlisted_elevated: unl.filter((t) => t.band === "elevated").length, unlisted_watch: unl.filter((t) => t.band === "watch").length,
    listed_would_be_elevated_or_watch: `${today.filter((t) => t.listed && t.band !== "normal").length}/${today.filter((t) => t.listed).length}` },
  watchlist_check: { fit_negatives: checkNeg.length, base_rate: +share(unlCheck).toFixed(3), top50: +share(unlCheck.slice(0, 50)).toFixed(3), top100: +share(unlCheck.slice(0, 100)).toFixed(3), top200: +share(unlCheck.slice(0, 200)).toFixed(3) },
  pre_listing_scores: { listed_median: +q(posScores, 0.5).toFixed(1), listed_p25: +q(posScores, 0.25).toFixed(1), unlisted_median: +q(negScores, 0.5).toFixed(1), unlisted_p90: +q(negScores, 0.9).toFixed(1) },
};
writeFileSync("packages/core/src/weights.json", JSON.stringify({ generated_at: new Date(now).toISOString(), scale: +scale.toFixed(4), intercept: +fit.intercept.toFixed(4), weights, bands, validation }, null, 1) + "\n");
writeFileSync("packages/core/src/hubs.json", JSON.stringify({ generated_at: new Date(now).toISOString(), method: `0.25 degree cells where ${HUB.minListedShips} or more different sanctioned tankers loitered (Global Fishing Watch loitering events, which in this data all lie 37 km or more offshore) in the ${HUB.months} months before ${new Date(now).toISOString().slice(0, 10)}, merged with neighbouring cells.`, hubs }, null, 1) + "\n");
writeFileSync(`${P}/fit_report.json`, JSON.stringify({ validation, weights, top_unlisted: unl.slice(0, 40).map((t) => ({ imo: t.imo, score: +t.s.toFixed(1), watch: t.watch.map((w) => w.source) })) }, null, 1));
console.log("points per unit:", FEATURES.map((f) => `${f} ${(weights[f] * scale).toFixed(1)}`).join(", "));
console.log(JSON.stringify(validation, null, 1));
