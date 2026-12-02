import "server-only";
export type Band = "listed" | "elevated" | "watch" | "normal";
export interface MapVessel { vessel_id: number; imo: string; mmsi: number; name: string | null; flag: string | null; length_m: number | null; score: number; band: Band; components: Record<string, number>; lat: number | null; lon: number | null; sog: number | null; ts: string | null; zone: string | null }
export interface EventPoint { id: number; type: string; vessel_id: number; imo: string; name: string | null; start_ts: string; end_ts: string | null; lat: number; lon: number; confidence: number; source: string; details: Record<string, unknown> }
export interface Ev { id: number; type: string; start_ts: string; end_ts: string | null; confidence: number; source: string; details: Record<string, unknown> }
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
async function rpc<T>(fn: string, args: object): Promise<T[]> {
  const out: T[] = [];
  for (let o = 0; ; o += 1000) { const d = await req<T[]>(`rpc/${fn}?limit=1000&offset=${o}`, "SUPABASE_SERVICE_ROLE_KEY", { method: "POST", body: JSON.stringify(args) }); out.push(...d); if (d.length < 1000) return out; }
}
export const mapVessels = () => rpc<MapVessel>("map_vessels", { p_hours: 48 });
export const eventPoints = () => rpc<EventPoint>("event_points", { p_days: 90 });
export const track = (mmsi: number) => rpc<{ ts: string; lat: number; lon: number; sog: number | null }>("vessel_track", { p_mmsi: mmsi, p_days: 90 });
export const state = () => pub<State[]>("ingest_state?select=source,last_success_at,rows_ingested&order=source", 30);
export async function vessel(imo: string) {
  const [v] = await pub<{ id: number; imo: string; mmsi: number; name: string | null; flag: string | null; call_sign: string | null; length_m: number | null; first_seen: string | null; last_seen: string | null }[]>(`vessels?imo=eq.${imo}&limit=1`);
  if (!v) return null;
  const [score, events, listings, history, points] = await Promise.all([
    pub<{ score: number; band: Band; components: Record<string, number>; computed_at: string }[]>(`risk_scores?vessel_id=eq.${v.id}`),
    pub<Ev[]>(`events?vessel_id=eq.${v.id}&select=id,type,start_ts,end_ts,confidence,source,details&order=start_ts.desc&limit=200`),
    pub<Listing[]>(`sanction_listings?imo=eq.${imo}&select=list_name,list_ref,listed_on,program&order=listed_on`),
    req<{ mmsi: number | null; name: string | null; flag: string | null; observed_at: string; source: string }[]>(`vessel_identity_history?vessel_id=eq.${v.id}&select=mmsi,name,flag,observed_at,source&order=observed_at.desc&limit=100`, "SUPABASE_SERVICE_ROLE_KEY"),
    track(v.mmsi),
  ]);
  return { v, score: score[0] ?? null, events, listings, history, points };
}
