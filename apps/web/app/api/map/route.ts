import hubsFile from "../../../../../packages/core/src/hubs.json";
import { allVessels, eventPoints, mapVessels, state } from "../../../lib/data";
export const revalidate = 60;

interface HubJson { id: string; name: string; lat: number; lon: number; bbox: number[]; listed: string[]; loiterEvents: number; sar: { months: string[]; matched: number; unmatched: number } | null }
const hotspots = (hubsFile as unknown as { generated_at: string | null; hubs: HubJson[] }).hubs.map((h) => ({ id: h.id, name: h.name, lat: h.lat, lon: h.lon, bbox: h.bbox, listed: h.listed.length, loiterEvents: h.loiterEvents, sar: h.sar }));
const str = (x: unknown): string | null => (typeof x === "string" ? x : null), num = (x: unknown): number | null => (typeof x === "number" ? x : null);

/** Display data only: latest point per ship in a band, a search index, event points and hotspots. No raw track export (AISHub terms). */
export async function GET() {
  try {
    const [vessels, index, events, sources] = await Promise.all([mapVessels(), allVessels(), eventPoints(), state()]);
    return Response.json({
      vessels: vessels.map(({ reasons, ...v }) => ({ ...v, reasons: (reasons ?? []).slice(0, 3).map((r) => ({ label: r.label, text: r.text })) })),
      index: index.filter((v) => v.band === "normal").map((v) => ({ imo: v.imo, mmsi: v.mmsi, name: v.name, flag: v.flag, ts: v.ts, zone: v.zone })),
      monitored: index.length,
      events: events.map(({ id, type, imo, name, start_ts, end_ts, lat, lon, source, details: d }) => ({
        id, type, imo, name, start_ts, end_ts, lat: +lat.toFixed(2), lon: +lon.toFixed(2), source,
        hours: num(d["hours"]), place: str(d["place_name"]) ?? str(d["hub"]), other: str(d["counterparty_name"]), otherImo: str(d["counterparty_imo"]), otherListed: d["counterparty_listed"] === true,
      })),
      hotspots, hotspotsFrom: (hubsFile as { generated_at: string | null }).generated_at,
      sources,
    });
  } catch { return Response.json({ error: "Data is temporarily unavailable" }, { status: 503 }); }
}
