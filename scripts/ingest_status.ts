import { loadEnv } from "../packages/core/src/config.ts";
const env = loadEnv();
const h = { apikey: env.SUPABASE_SERVICE_ROLE_KEY };
export const get = async (p: string) => (await fetch(`${env.SUPABASE_URL}/rest/v1/${p}`, { headers: h })).json();
const n = async (t: string) => (await fetch(`${env.SUPABASE_URL}/rest/v1/${t}?select=*`, { method: "HEAD", headers: { ...h, prefer: "count=exact" } })).headers.get("content-range")?.split("/")[1];
console.table(await get("ingest_state?order=source"));
for (const t of ["vessels", "positions", "cell_traffic", "vessel_identity_history", "sanction_listings", "ports"]) console.log(t, await n(t));
