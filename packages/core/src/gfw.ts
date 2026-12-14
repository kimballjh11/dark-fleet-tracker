/** Global Fishing Watch API v3: zod schemas and compact records. Owner and operator fields are never read. */
import { z } from "zod";

export const GFW_BASE = "https://gateway.api.globalfishingwatch.org/v3";
export const GFW_DATASETS = {
  identity: "public-global-vessel-identity:latest",
  gaps: "public-global-gaps-events:latest",
  loitering: "public-global-loitering-events:latest",
  ports: "public-global-port-visits-events:latest",
  sar: "public-global-sar-presence:latest",
} as const;

const str = z.string().nullish();
const num = z.union([z.number(), z.string()]).nullish().transform((v) => (v === null || v === undefined || v === "" ? null : Number(v)));
const latlon = z.object({ lat: z.number(), lon: z.number() });

const selfReported = z.object({ id: z.string(), ssvid: str, shipname: str, flag: str, imo: str, transmissionDateFrom: str, transmissionDateTo: str, positionsCounter: num });
const registry = z.object({ ssvid: str, flag: str, shipname: str, imo: str, tonnageGt: num, transmissionDateFrom: str, transmissionDateTo: str });
const identityEntry = z.object({ selfReportedInfo: z.array(selfReported).nullish(), registryInfo: z.array(registry).nullish() });
export const identityResponse = z.object({ entries: z.array(identityEntry) });

/** One AIS identity segment of a ship: the MMSI, name and flag it broadcast between two dates. */
export interface Segment { id: string; mmsi: string; name: string | null; flag: string | null; from: string; to: string; positions: number }
/** What an IMO-sourced registry record says about the ship. */
export interface RegistryRecord { flag: string | null; name: string | null; gt: number | null; from: string | null; to: string | null }
export interface GfwIdentity { segments: Segment[]; registry: RegistryRecord[] }

/** Keeps only records that carry the IMO number searched for, so a search hit on another ship is never attributed to this one. */
export function parseIdentity(payload: unknown, imo: string): GfwIdentity {
  const out: GfwIdentity = { segments: [], registry: [] };
  for (const e of identityResponse.parse(payload).entries) {
    for (const s of e.selfReportedInfo ?? []) {
      if (s.imo !== imo || !s.transmissionDateFrom || !s.transmissionDateTo) continue;
      out.segments.push({ id: s.id, mmsi: s.ssvid ?? "", name: s.shipname ?? null, flag: s.flag ?? null, from: s.transmissionDateFrom, to: s.transmissionDateTo, positions: s.positionsCounter ?? 0 });
    }
    for (const r of e.registryInfo ?? []) if (r.imo === imo) out.registry.push({ flag: r.flag ?? null, name: r.shipname ?? null, gt: r.tonnageGt ?? null, from: r.transmissionDateFrom ?? null, to: r.transmissionDateTo ?? null });
  }
  const seen = new Set<string>();
  out.segments = out.segments.filter((s) => (seen.has(s.id) ? false : (seen.add(s.id), true))).sort((a, b) => a.from.localeCompare(b.from));
  return out;
}

const anchorage = z.object({ id: str, name: str, flag: str, atDock: z.boolean().nullish(), distanceFromShoreKm: num, lat: z.number().nullish(), lon: z.number().nullish() }).nullish();
const event = z.object({
  id: z.string(), type: z.string(), start: z.string(), end: z.string(), position: latlon.nullish(),
  vessel: z.object({ id: z.string() }),
  port_visit: z.object({ confidence: num, durationHrs: num, startAnchorage: anchorage, endAnchorage: anchorage }).nullish(),
  loitering: z.object({ totalTimeHours: num, averageSpeedKnots: num, averageDistanceFromShoreKm: num }).nullish(),
  gap: z.object({ intentionalDisabling: z.boolean().nullish(), durationHours: num, distanceKm: num, offPosition: latlon.nullish(), onPosition: latlon.nullish() }).nullish(),
});
export const eventsResponse = z.object({ entries: z.array(z.unknown()), total: z.number().nullish() });

export type GfwEventType = "gap" | "loitering" | "port_visit";
/** A compact event. Country is the ISO3 code GFW gives the port; shore distance is in km. */
export interface GfwEvent { id: string; vesselId: string; type: GfwEventType; start: string; end: string; lat: number | null; lon: number | null; hours: number; country?: string | null; port?: string | null; portId?: string | null; confidence?: number | null; shoreKm?: number | null; speedKn?: number | null; intentional?: boolean | null; off?: { lat: number; lon: number } | null; on?: { lat: number; lon: number } | null; km?: number | null }

export function parseEvents(payload: unknown): { events: GfwEvent[]; rejected: number } {
  const out: GfwEvent[] = [];
  let rejected = 0;
  for (const raw of eventsResponse.parse(payload).entries) {
    const r = event.safeParse(raw);
    if (!r.success) { rejected++; continue; }
    const e = r.data, hours = (Date.parse(e.end) - Date.parse(e.start)) / 3_600_000;
    if (!Number.isFinite(hours) || hours < 0) { rejected++; continue; }
    const base = { id: e.id, vesselId: e.vessel.id, start: e.start, end: e.end, lat: e.position?.lat ?? null, lon: e.position?.lon ?? null, hours: +hours.toFixed(2) };
    if (e.type === "port_visit") {
      const a = e.port_visit?.startAnchorage ?? e.port_visit?.endAnchorage;
      out.push({ ...base, type: "port_visit", country: a?.flag ?? null, port: a?.name ?? null, portId: a?.id ?? null, confidence: e.port_visit?.confidence ?? null });
    } else if (e.type === "loitering") {
      out.push({ ...base, type: "loitering", shoreKm: e.loitering?.averageDistanceFromShoreKm ?? null, speedKn: e.loitering?.averageSpeedKnots ?? null });
    } else if (e.type === "gap") {
      out.push({ ...base, type: "gap", intentional: e.gap?.intentionalDisabling ?? null, off: e.gap?.offPosition ?? null, on: e.gap?.onPosition ?? null, km: e.gap?.distanceKm ?? null });
    } else rejected++;
  }
  return { events: out, rejected };
}

const sarCell = z.object({ date: z.string(), detections: z.number(), lat: z.number(), lon: z.number() });
export const sarResponse = z.object({ entries: z.array(z.record(z.string(), z.array(sarCell).nullable())) });
/** Sums radar detections by month from a 4Wings report. */
export function parseSar(payload: unknown): Map<string, number> {
  const m = new Map<string, number>();
  for (const e of sarResponse.parse(payload).entries) for (const cells of Object.values(e)) for (const c of cells ?? []) m.set(c.date, (m.get(c.date) ?? 0) + c.detections);
  return m;
}
