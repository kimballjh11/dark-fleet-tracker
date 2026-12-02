import { z } from "zod";
import type { Env } from "./config.js";
import type { Zone } from "./zones.js";

export interface AisRow { mmsi: number; imo: string | null; name: string | null; callSign: string | null; flag: string | null; shipType: number | null; lengthM: number | null; lat: number; lon: number; ts: string; sog: number | null; cog: number | null; heading: number | null; navStatus: number | null; source: string }
export interface AisLiveSource { snapshot(zone: Zone): Promise<Snapshot> }
export interface Snapshot { rows: AisRow[]; rejected: number; dropped: number }

const num = z.number().nullish();
const text = z.string().nullish();
const feature = z.object({
  geometry: z.object({ type: z.literal("Point"), coordinates: z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]) }),
  properties: z.object({ kind: z.string(), mmsi: z.number().int().min(1).max(999_999_999), imo: num, name: text, callsign: text, flag: text, type: num, length: num, seen: z.iso.datetime({ offset: true }), sog: num, cog: num, heading: num, nav_status: num, source: z.string().min(1) }),
});
const collection = z.object({ type: z.literal("FeatureCollection"), features: z.array(z.unknown()) });

/** IMO numbers carry a check digit: the first six digits weighted 7 to 2, sum modulo 10. */
export function validImo(value: number | string | null | undefined): string | null {
  const s = String(value ?? "");
  if (!/^[1-9]\d{6}$/.test(s)) return null;
  const sum = [...s.slice(0, 6)].reduce((n, d, i) => n + Number(d) * (7 - i), 0);
  return sum % 10 === Number(s[6]) ? s : null;
}
export const isTanker = (t: number | null): boolean => t !== null && t >= 80 && t <= 89;
const clean = (s: string | null | undefined): string | null => s?.replace(/@+$/, "").trim() || null;
/** AIS encodes "not available" as out-of-range values (sog 102.3, cog 360, heading 511). */
const range = (v: number | null | undefined, lo: number, hi: number): number | null => (v != null && v >= lo && v <= hi ? v : null);

export function parseSnapshot(payload: unknown): Snapshot {
  const out: Snapshot = { rows: [], rejected: 0, dropped: 0 };
  for (const raw of collection.parse(payload).features) {
    const r = feature.safeParse(raw);
    if (!r.success) { out.rejected++; continue; }
    const p = r.data.properties;
    const [lon, lat] = r.data.geometry.coordinates;
    if (p.kind !== "vessel" || p.source === "aisstream") { out.dropped++; continue; }
    const heading = range(p.heading, 0, 359);
    const nav = range(p.nav_status, 0, 14);
    out.rows.push({ mmsi: p.mmsi, imo: validImo(p.imo), name: clean(p.name), callSign: clean(p.callsign), flag: clean(p.flag), shipType: p.type ?? null, lengthM: range(p.length, 1, 500), lat, lon, ts: new Date(p.seen).toISOString(), sog: range(p.sog, 0, 102.2), cog: range(p.cog, 0, 359.99), heading: heading === null ? null : Math.round(heading), navStatus: nav === null ? null : Math.round(nav), source: p.source });
  }
  return out;
}

export function openWaters(env: Pick<Env, "OPENWATERS_TOKEN" | "OPENWATERS_USER_AGENT">, fetcher: typeof fetch = fetch): AisLiveSource {
  const agent = env.OPENWATERS_USER_AGENT;
  if (!agent) throw new Error("OPENWATERS_USER_AGENT is required by the Open Waters User-Agent policy");
  return {
    async snapshot(zone) {
      const r = await fetcher(`https://ais.openwaters.io/v1/vessels?bbox=${zone.bbox.join(",")}&max_age=30m`, { headers: { authorization: `Bearer ${env.OPENWATERS_TOKEN}`, "user-agent": agent }, signal: AbortSignal.timeout(45_000) });
      if (!r.ok) throw new Error(`Open Waters ${zone.id}: HTTP ${r.status}`);
      return parseSnapshot(await r.json());
    },
  };
}

export const CELL_DEG = 0.5;
export const BUCKET_MIN = 10;
export const cellOf = (lat: number, lon: number): string => `${Math.floor(lat / CELL_DEG) * CELL_DEG}_${Math.floor(lon / CELL_DEG) * CELL_DEG}`;
export function bucketOf(now: Date): string {
  const ms = BUCKET_MIN * 60_000;
  return new Date(Math.floor(now.getTime() / ms) * ms).toISOString();
}
/** Counts distinct vessels of every type per cell, for the coverage hole filter. */
export function cellCounts(rows: readonly AisRow[]): Map<string, number> {
  const seen = new Map<string, Set<number>>();
  for (const r of rows) { const c = cellOf(r.lat, r.lon); seen.set(c, (seen.get(c) ?? new Set()).add(r.mmsi)); }
  return new Map([...seen].map(([c, s]) => [c, s.size]));
}
