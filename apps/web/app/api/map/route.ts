import { eventPoints, mapVessels, state } from "../../../lib/data";
export const revalidate = 60;
/** Display data only: latest point per vessel above the normal band, and event points. No raw track export (AISHub terms). */
export async function GET() {
  try {
    const [vessels, events, sources] = await Promise.all([mapVessels(), eventPoints(), state()]);
    return Response.json({ vessels: vessels.filter((v) => v.band !== "normal"), monitored: vessels.length, events: events.map(({ id, type, imo, name, start_ts, lat, lon, source }) => ({ id, type, imo, name, start_ts, lat: +lat.toFixed(2), lon: +lon.toFixed(2), source })), sources });
  } catch { return Response.json({ error: "Data is temporarily unavailable" }, { status: 503 }); }
}
