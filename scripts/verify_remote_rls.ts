/** Checks table permissions on the live project. Writes one probe row with the service key, then removes it. */
import { loadEnv } from "../packages/core/src/config.js";
const env = loadEnv();
async function call(key: string, method: string, path: string, body?: unknown) {
  const r = await fetch(`${env.SUPABASE_URL}/rest/v1/${path}`, {
    method, headers: { apikey: key, "content-type": "application/json", prefer: "return=representation" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const json = (await r.json().catch(() => null)) as { code?: string } | unknown[] | null;
  return { status: r.status, code: json && !Array.isArray(json) ? json.code : undefined, rows: Array.isArray(json) ? json.length : undefined };
}
const pub = ["vessels", "sanction_listings", "events", "risk_scores", "dossiers", "briefs"];
const priv = ["positions", "cell_traffic", "ports", "vessel_identity_history", "voyage_reports"];
const key: Record<string, string> = { risk_scores: "vessel_id", dossiers: "vessel_id", briefs: "week_start", positions: "mmsi", voyage_reports: "mmsi", cell_traffic: "cell", ingest_state: "source" };
let bad = 0;
const check = (name: string, ok: boolean, got: unknown) => { if (!ok) bad++; console.log(ok ? "ok  " : "FAIL", name, JSON.stringify(got)); };
const denied = (r: { code?: string | undefined }) => r.code === "42501";
const A = env.SUPABASE_ANON_KEY, S = env.SUPABASE_SERVICE_ROLE_KEY, PROBE = "0000000";
if (!A) throw new Error("SUPABASE_ANON_KEY is required for this check");
for (const t of pub) { const r = await call(A, "GET", `${t}?limit=1`); check(`anon reads ${t}`, r.status === 200, r); }
for (const t of priv) { const r = await call(A, "GET", `${t}?limit=1`); check(`anon cannot read ${t}`, denied(r), r); }
for (const t of [...pub, ...priv, "ingest_state"]) {
  const c = key[t] ?? "id";
  const ins = await call(A, "POST", t, {}); check(`anon cannot insert ${t}`, denied(ins), ins);
  const del = await call(A, "DELETE", `${t}?${c}=is.null`); check(`anon cannot delete ${t}`, denied(del), del);
}
const st = await call(A, "GET", "ingest_state?select=source,last_success_at,rows_ingested"); check("anon reads freshness", st.status === 200, st);
const er = await call(A, "GET", "ingest_state?select=last_error"); check("anon cannot read last_error", denied(er), er);
const w = await call(S, "POST", "vessels", { imo: PROBE, name: "RLS PROBE" }); check("service inserts", w.status === 201, w);
try {
  const u = await call(A, "PATCH", `vessels?imo=eq.${PROBE}`, { name: "X" }); check("anon cannot update a real row", denied(u), u);
  const d = await call(A, "DELETE", `vessels?imo=eq.${PROBE}`); check("anon cannot delete a real row", denied(d), d);
} finally {
  const c = await call(S, "DELETE", `vessels?imo=eq.${PROBE}`); check("probe removed", c.status === 200 && c.rows === 1, c);
}
const left = await call(S, "GET", `vessels?imo=eq.${PROBE}&select=id`); check("no probe left", left.rows === 0, left);
const fn = await call(A, "POST", "rpc/rls_auto_enable", {}); check("anon cannot call rls_auto_enable", fn.status >= 400, fn);
const ing = await call(A, "POST", "rpc/retention", {}); check("anon cannot reach ingest functions", ing.status === 404, ing);
// Server-only functions. Each gets valid arguments, so only "permission denied" passes, not "no such function".
const rpcs: [string, Record<string, number>][] = [["voyage_changes", { p_days: 1 }], ["map_vessels", { p_hours: 1 }], ["vessel_track", { p_mmsi: 0, p_days: 1 }], ["event_points", { p_days: 1 }]];
for (const [f, args] of rpcs) { const r = await call(A, "POST", `rpc/${f}`, args); check(`anon cannot call ${f}`, denied(r), r); }
const vc = await call(S, "POST", "rpc/voyage_changes", { p_days: 1 }); check("service calls voyage_changes", vc.status === 200, vc);
console.log(bad ? `${bad} FAILED` : "ALL PASSED"); process.exit(bad ? 1 : 0);
