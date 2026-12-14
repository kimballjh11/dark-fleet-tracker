import "server-only";
import { pointFromEwkb } from "../../../packages/core/src/detect";
export type Band = "listed" | "elevated" | "watch" | "normal";

/** One reason a ship scores, written by the daily job from templates. */
export interface Reason { key: string; label: string; points: number; text: string; chip: string; profile: boolean }
export interface PortCall { country: string; countryName: string; port: string | null; start: string; end: string }
export interface WatchEntry { source: "ua_war_sanctions" | "paris_mou_banned"; category: string; since: string | null; url: string | null }
/** risk_scores.components as the daily job stores it (version 2). Version 1 rows hold numbers only and are read as "no detail". */
export interface Stored {
  v: 2; score: number; activity: number; band: Band; points: Record<string, number>; reasons: Reason[]; chips: string[];
  live: { sts: number; stsWithListed: number; draughtChanges: number }; fitted_on: string | null;
  facts: {
    built: { year: number; source: "published" | "estimated" } | null; age: number | null; oceanGoing: boolean;
    flag: string | null; flagName: string; flagTier: string; registryFlag: string | null; tonnage: number | null;
    flagChanges: number; nameChanges: number; mmsiChanges: number; recentIdentities: { from: string; name: string | null; flag: string | null; mmsi: string }[];
    sharedImo: { mmsis: string[]; days: number } | null; calls: Record<string, number>; exports: Record<string, number>; recentCalls: PortCall[]; portCalls: number;
    gaps: number; gapDays: number; lastGap: string | null; hubDays: number; hubs: { id: string; name: string; days: number }[]; offshoreDays: number;
    longestNoPortDays: number | null; detentions: { regime: string; date: string }[]; watch: WatchEntry[];
  };
}
export const stored = (c: unknown): Stored | null => (c && typeof c === "object" && (c as { v?: unknown }).v === 2 ? (c as Stored) : null);

export interface MapVessel { vessel_id: number; imo: string; mmsi: number; name: string | null; flag: string | null; length_m: number | null; score: number; activity: number | null; band: Band; chips: string[] | null; reasons: Reason[] | null; lat: number | null; lon: number | null; sog: number | null; ts: string | null; zone: string | null }
export interface IndexVessel { imo: string; mmsi: number; name: string | null; flag: string | null; band: Band; score: number; chips: string[] | null; ts: string | null; zone: string | null }
export interface EventPoint { id: number; type: string; vessel_id: number; imo: string; name: string | null; start_ts: string; end_ts: string | null; lat: number; lon: number; confidence: number; source: string; details: Record<string, unknown> }
export interface Ev { id: number; type: string; start_ts: string; end_ts: string | null; confidence: number; source: string; details: Record<string, unknown>; counterparty_vessel_id: number | null; at: { lat: number; lon: number } | null }
export interface Listing { list_name: string; list_ref: string; listed_on: string; program: string | null }
export interface State { source: string; last_success_at: string | null; rows_ingested: number }

async function req<T>(path: string, key: "SUPABASE_SERVICE_ROLE_KEY" | "SUPABASE_ANON_KEY", init: RequestInit = {}, revalidate = 60): Promise<T> {
  const url = process.env.SUPABASE_URL, k = process.env[key];
  if (!url || !k) throw new Error("Supabase environment variables are missing");
  const r = await fetch(`${url}/rest/v1/${path}`, { ...init, headers: { apikey: k, "content-type": "application/json" }, next: { revalidate } });
  if (!r.ok) throw new Error(`Data request failed: ${r.status}`);
  return (await r.json()) as T;
}
const pub = <T,>(p: string, rv?: number) => req<T>(p, "SUPABASE_ANON_KEY", {}, rv);
async function rpc<T>(fn: string, args: object, query = ""): Promise<T[]> {
  const out: T[] = [];
  for (let o = 0; ; o += 1000) { const d = await req<T[]>(`rpc/${fn}?${query}${query ? "&" : ""}limit=1000&offset=${o}`, "SUPABASE_SERVICE_ROLE_KEY", { method: "POST", body: JSON.stringify(args) }); out.push(...d); if (d.length < 1000) return out; }
}
const BASE = "vessel_id,imo,mmsi,name,flag,length_m,score,band,lat,lon,sog,ts,zone,chips:components->chips";
/** Ships in a band, with reasons for the map card. Selecting JSON paths keeps the payload small. */
export const mapVessels = () => rpc<MapVessel>("map_vessels", { p_hours: 48 }, `select=${BASE},activity:components->activity,reasons:components->reasons&band=neq.normal`);
/** Every scored ship, for search and the vessel table. */
export const allVessels = () => rpc<IndexVessel>("map_vessels", { p_hours: 48 }, "select=imo,mmsi,name,flag,score,band,ts,zone,chips:components->chips");
export const eventPoints = () => rpc<EventPoint>("event_points", { p_days: 90 });
export const track = (mmsi: number) => rpc<{ ts: string; lat: number; lon: number; sog: number | null }>("vessel_track", { p_mmsi: mmsi, p_days: 90 });
export const state = () => pub<State[]>("ingest_state?select=source,last_success_at,rows_ingested&order=source", 30);
export async function vessel(imo: string) {
  const [v] = await pub<{ id: number; imo: string; mmsi: number; name: string | null; flag: string | null; call_sign: string | null; length_m: number | null; first_seen: string | null; last_seen: string | null }[]>(`vessels?imo=eq.${imo}&limit=1`);
  if (!v) return null;
  const [score, events, listings, history, points] = await Promise.all([
    pub<{ score: number; band: Band; components: unknown; computed_at: string }[]>(`risk_scores?vessel_id=eq.${v.id}`),
    pub<(Omit<Ev, "at"> & { geog: string | null })[]>(`events?vessel_id=eq.${v.id}&select=id,type,start_ts,end_ts,confidence,source,details,counterparty_vessel_id,geog&order=start_ts.desc&limit=300`)
      .then((rows) => rows.map(({ geog, ...e }) => ({ ...e, at: pointFromEwkb(geog) }))),
    pub<Listing[]>(`sanction_listings?imo=eq.${imo}&select=list_name,list_ref,listed_on,program&order=listed_on`),
    req<{ mmsi: number | null; name: string | null; flag: string | null; observed_at: string; source: string }[]>(`vessel_identity_history?vessel_id=eq.${v.id}&select=mmsi,name,flag,observed_at,source&order=observed_at.desc&limit=100`, "SUPABASE_SERVICE_ROLE_KEY"),
    v.mmsi ? track(v.mmsi) : Promise.resolve([]),
  ]);
  const ids = [...new Set(events.flatMap((e) => (e.counterparty_vessel_id ? [e.counterparty_vessel_id] : [])))];
  const others = ids.length ? await pub<{ id: number; imo: string; name: string | null }[]>(`vessels?id=in.(${ids.join(",")})&select=id,imo,name`) : [];
  return { v, score: score[0] ?? null, events, listings, history, points, counterparties: new Map(others.map((o) => [o.id, o])) };
}
