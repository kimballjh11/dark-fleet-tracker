import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Env } from "./config.js";

export type EventType = "gap" | "sts" | "spoof" | "identity_change" | "sanction_match" | "loiter";
export type Band = "listed" | "elevated" | "watch" | "normal";
export interface Database {
  public: {
    Tables: {
      vessels: T<{ id: number; imo: string | null; mmsi: number | null; name: string | null; call_sign: string | null; flag: string | null; ship_type: number | null; length_m: number | null; built_year: number | null; first_seen: string | null; last_seen: string | null }>;
      events: T<{ id: number; type: EventType; vessel_id: number; counterparty_vessel_id: number | null; start_ts: string; end_ts: string | null; geog: unknown; details: Record<string, unknown>; confidence: number; source: string; dedupe_key: string }>;
      risk_scores: T<{ vessel_id: number; score: number; band: Band; components: Record<string, number>; computed_at: string }>;
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
  };
}
interface T<Row> { Row: Row; Insert: Partial<Row>; Update: Partial<Row>; Relationships: [] }

/** Server only: bypasses row level security. Never import from browser code. */
export function serviceClient(env: Env): SupabaseClient<Database> {
  return createClient<Database>(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
}
