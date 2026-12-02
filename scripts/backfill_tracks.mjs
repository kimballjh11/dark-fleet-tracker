// Downloads past tracks to fixtures/private/tracks (git-ignored). Resumable; about 80 requests a minute against a limit of 120.
import { existsSync, rmSync, writeFileSync } from "node:fs";
const B = process.env.SUPABASE_URL + "/rest/v1/", h = { apikey: process.env.SUPABASE_SERVICE_ROLE_KEY }, ua = { "user-agent": process.env.OPENWATERS_USER_AGENT };
const dir = "fixtures/private/tracks", wait = (ms) => new Promise((r) => setTimeout(r, ms));
const V = [];
for (let i = 0; ; i += 1000) { const r = await (await fetch(`${B}vessels?select=id,imo,mmsi&order=id&limit=1000&offset=${i}`, { headers: h })).json(); V.push(...r); if (r.length < 1000) break; }
if (process.argv.includes("--reverse")) V.reverse();
const day = 864e5, now = Date.now(); let done = 0, failed = 0;
async function track(mmsi, from, interval) {
  for (let a = 0; a < 4; a++) {
    await wait(750);
    try {
      const r = await fetch(`https://ais.openwaters.io/v1/vessels/${String(mmsi).padStart(9, "0")}/track?from=${new Date(from).toISOString()}&interval=${interval}&limit=1000`, { headers: ua, signal: AbortSignal.timeout(30000) });
      if (r.status === 429) { await wait(Number(r.headers.get("retry-after") ?? 30) * 1000); continue; }
      if (r.status === 404) return null;
      if (!r.ok) throw new Error("HTTP " + r.status);
      return await r.json();
    } catch (e) { if (a === 3) { console.log("fail", mmsi, e.message); failed++; } else await wait(3000 * (a + 1)); }
  }
  return undefined;
}
for (const v of V) {
  const f = `${dir}/${v.mmsi}.json`;
  if (existsSync(f)) { done++; continue; }
  if (existsSync(f + ".lock")) continue;
  writeFileSync(f + ".lock", "");
  const long = await track(v.mmsi, now - 90 * day, "1h"), fine = await track(v.mmsi, now - 7 * day, "10m");
  if (long === undefined || fine === undefined) { rmSync(f + ".lock"); continue; }
  rmSync(f + ".lock");
  writeFileSync(f, JSON.stringify({ imo: v.imo, mmsi: v.mmsi, long, fine }));
  if (++done % 100 === 0) console.log("done", done, "/", V.length);
}
console.log("finished", done, "/", V.length, "failed", failed);
