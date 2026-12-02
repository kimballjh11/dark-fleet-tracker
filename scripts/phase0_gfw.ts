/** Phase 0 probe of Global Fishing Watch v3. Prints shapes and counts; never prints the token. */
const B = "https://gateway.api.globalfishingwatch.org/v3", H = { authorization: `Bearer ${process.env["GFW_TOKEN"] ?? ""}`, "content-type": "application/json" };
async function j(path: string, init: RequestInit = {}) { const r = await fetch(B + path, { ...init, headers: H, signal: AbortSignal.timeout(60_000) }); const t = await r.text(); let d: any = null; /* probe only */ try { d = JSON.parse(t); } catch { /* not json */ } return { s: r.status, d, t }; } // eslint-disable-line @typescript-eslint/no-explicit-any
const box = (s: number, w: number, n: number, e: number) => ({ type: "Polygon", coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] });
const zones = { gulf: box(22, 48, 30, 58), red_sea: box(11, 33, 30, 50), malacca: box(0, 99, 6, 106) };
const tally = (xs: unknown[]) => JSON.stringify(Object.fromEntries([...xs.reduce((m: Map<string, number>, x) => m.set(String(x), (m.get(String(x)) ?? 0) + 1), new Map())].sort((a, b) => b[1] - a[1]).slice(0, 8)));
for (const [k, ds] of [["gap", "gaps"], ["encounter", "encounters"], ["loitering", "loitering"]] as const) for (const [z, g] of Object.entries(zones)) {
  const r = await j("/events?limit=200&offset=0&sort=-start", { method: "POST", body: JSON.stringify({ datasets: [`public-global-${ds}-events:latest`], startDate: "2026-09-01", endDate: "2026-12-02", geometry: g }) });
  const e = r.d?.entries ?? [];
  console.log(k, z, r.s, "total", r.d?.total, "got", e.length, r.s < 300 ? "" : r.t.slice(0, 300));
  if (e.length) {
    console.log("  types", tally(e.map((x: any) => x.vessel?.type)), "newest", e[0].start); // eslint-disable-line @typescript-eslint/no-explicit-any
    if (k === "gap") { const hrs = e.map((x: any) => Number(x.gap?.durationHours ?? (Date.parse(x.end) - Date.parse(x.start)) / 36e5)).sort((a: number, b: number) => a - b); console.log("  hours min/median/max", hrs[0], hrs[hrs.length >> 1], hrs.at(-1), "intentional", tally(e.map((x: any) => x.gap?.intentionalDisabling)), "shore km", tally(e.map((x: any) => { const d = Number(x.distances?.startDistanceFromShoreKm); return Number.isFinite(d) ? (d < 93 ? "<93" : ">=93") : "?"; }))); } // eslint-disable-line @typescript-eslint/no-explicit-any
    if (k === "encounter") console.log("  pairs", tally(e.map((x: any) => `${x.vessel?.type}-${x.encounter?.vessel?.type}`))); // eslint-disable-line @typescript-eslint/no-explicit-any
  }
  await new Promise((s) => setTimeout(s, 400));
}
const v = await j(`/vessels/search?query=9187629&datasets[0]=public-global-vessel-identity:latest&limit=3`);
console.log("identity", v.s, "total", v.d?.total, v.s < 300 ? JSON.stringify(v.d?.entries?.[0]?.selfReportedInfo?.slice(0, 2)?.map((x: any) => ({ imo: x.imo, ssvid: x.ssvid, flag: x.flag, shiptypes: x.shiptypes }))) : v.t.slice(0, 300)); // eslint-disable-line @typescript-eslint/no-explicit-any
