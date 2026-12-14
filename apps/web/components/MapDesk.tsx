"use client";
import "maplibre-gl/dist/maplibre-gl.css";
import type { GeoJSONSource, Map as MapT, MapMouseEvent } from "maplibre-gl";
import type { FeatureCollection } from "geojson";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ago, BAND, country, date, EVENT, SHAPE, ZONE } from "../lib/labels";

type Band = keyof typeof BAND;
interface V { vessel_id: number; imo: string; mmsi: number; name: string | null; flag: string | null; score: number; activity: number | null; band: Band; chips: string[] | null; reasons: { label: string; text: string }[]; lat: number | null; lon: number | null; ts: string | null; zone: string | null }
interface I { imo: string; mmsi: number; name: string | null; flag: string | null; ts: string | null; zone: string | null }
interface E { id: number; type: string; imo: string; name: string | null; start_ts: string; end_ts: string | null; lat: number; lon: number; source: string; hours: number | null; place: string | null; other: string | null; otherImo: string | null; otherListed: boolean }
interface H { id: string; name: string; lat: number; lon: number; bbox: number[]; listed: number; loiterEvents: number; sar: { months: string[]; matched: number; unmatched: number } | null }
interface Data { vessels: V[]; index: I[]; monitored: number; events: E[]; hotspots: H[]; hotspotsFrom: string | null; sources: { source: string; last_success_at: string | null }[] }
type Sel = { kind: "vessel"; imo: string; event?: number } | { kind: "hub"; id: string } | null;
type Tab = "indicators" | "listed" | "events";

const ZONES: Record<string, [number, number, number, number]> = { gulf_finland: [58.5, 20, 60.7, 30.5], south_baltic: [53.5, 10, 58.5, 21], sea_of_japan: [38, 130, 44, 142], malacca: [0, 99, 6, 106], uae_gulf: [24, 51, 27, 57], red_sea_s: [11, 40, 21, 50], red_sea_n: [20, 33, 30, 40] };
const COLOR = { listed: "#ff6b5e", elevated: "#ffb020", watch: "#7cc4ff", gap: "#c792ea", sts: "#5ee6a8", loiter: "#c3e88d", hub: "#e8eef5" } as const;
const LAYERS = [
  { id: "listed", label: "Listed", sym: "◆", color: COLOR.listed },
  { id: "elevated", label: "Elevated indicators", sym: "▲", color: COLOR.elevated },
  { id: "watch", label: "Watch", sym: "●", color: COLOR.watch },
  { id: "gap", label: "AIS gaps", sym: "▬", color: COLOR.gap },
  { id: "sts", label: "Close meetings", sym: "●●", color: COLOR.sts },
  { id: "loiter", label: "Hotspot loitering", sym: "○", color: COLOR.loiter },
  { id: "hubs", label: "Loitering hotspots", sym: "▢", color: COLOR.hub },
  { id: "zones", label: "Live AIS zones", sym: "┅", color: "#93a1b1" },
] as const;
type LayerId = (typeof LAYERS)[number]["id"];

function icon(shape: string, color: string): ImageData {
  const c = document.createElement("canvas"); c.width = c.height = 32; const x = c.getContext("2d"); if (!x) return new ImageData(32, 32); x.fillStyle = color; x.strokeStyle = "#07090c"; x.lineWidth = 6; x.lineJoin = "round"; x.beginPath();
  if (shape === "listed") { x.moveTo(16, 4); x.lineTo(28, 16); x.lineTo(16, 28); x.lineTo(4, 16); } else if (shape === "elevated") { x.moveTo(16, 4); x.lineTo(28, 27); x.lineTo(4, 27); } else if (shape === "watch") x.arc(16, 16, 10, 0, 7); else if (shape === "gap") { x.rect(6, 13, 20, 6); } else if (shape === "sts") { x.arc(10, 16, 6, 0, 7); x.moveTo(28, 16); x.arc(22, 16, 6, 0, 7); } else if (shape === "loiter") { x.arc(16, 16, 8, 0, 7); x.closePath(); x.stroke(); x.strokeStyle = color; x.lineWidth = 3; x.stroke(); return x.getImageData(0, 0, 32, 32); } else { x.moveTo(5, 5); x.lineTo(27, 27); x.lineTo(27, 16); x.lineTo(16, 5); }
  x.closePath(); x.stroke(); x.fill(); return x.getImageData(0, 0, 32, 32);
}
const fc = (features: unknown[]) => ({ type: "FeatureCollection", features }) as FeatureCollection;
const pt = (lon: number, lat: number, properties: object) => ({ type: "Feature", geometry: { type: "Point", coordinates: [lon, lat] }, properties });
const box = (b: number[], properties: object) => { const [s = 0, w = 0, n = 0, e = 0] = b; return { type: "Feature", properties, geometry: { type: "Polygon", coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] } }; };
const calm = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const rank: Record<Band, number> = { listed: 3, elevated: 2, watch: 1, normal: 0 };
const eventLine = (e: E): string => {
  const when = date(e.start_ts);
  if (e.type === "gap") return `${EVENT.gap} from ${when}${e.hours ? `, ${Math.round(e.hours)} hours` : ""}`;
  if (e.type === "sts") return `${EVENT.sts} on ${when}${e.other ? ` with ${e.other}${e.otherListed ? " (listed)" : ""}` : ""}${e.place ? `, near ${e.place}` : ", open sea"}`;
  if (e.type === "loiter") return `Loitered ${e.hours ? `${Math.round(e.hours)} hours ` : ""}from ${when}${e.place ? ` in ${e.place}` : ""}`;
  return `${EVENT[e.type] ?? e.type} on ${when}`;
};

export default function MapDesk() {
  const el = useRef<HTMLDivElement>(null), map = useRef<MapT | null>(null), cardRef = useRef<HTMLDivElement>(null);
  const [data, setData] = useState<Data | null>(null), [err, setErr] = useState(false), [ready, setReady] = useState(false);
  const [tab, setTab] = useState<Tab>("indicators"), [q, setQ] = useState(""), [zone, setZone] = useState("all"), [days, setDays] = useState(30);
  const [layers, setLayers] = useState<Record<LayerId, boolean>>({ listed: true, elevated: true, watch: true, gap: true, sts: true, loiter: false, hubs: true, zones: true });
  const [sel, setSel] = useState<Sel>(null), [hover, setHover] = useState<string | null>(null), [legendOpen, setLegendOpen] = useState(true);

  useEffect(() => {
    let on = true;
    const load = () => fetch("/api/map").then((r) => (r.ok ? r.json() : Promise.reject())).then((d: Data) => { if (on) { setData(d); setErr(false); } }).catch(() => on && setErr(true));
    load(); const t = setInterval(load, 60000);
    const v = new URLSearchParams(location.search).get("v");
    if (v && /^\d{7}$/.test(v)) setSel({ kind: "vessel", imo: v });
    if (matchMedia("(max-width: 820px)").matches) setLegendOpen(false);
    return () => { on = false; clearInterval(t); };
  }, []);

  const byImo = useMemo(() => new Map((data?.vessels ?? []).map((v) => [v.imo, v])), [data]);
  const select = useCallback((s: Sel, fly = true) => {
    setSel(s);
    const url = new URL(location.href);
    if (s?.kind === "vessel") url.searchParams.set("v", s.imo); else url.searchParams.delete("v");
    history.replaceState(null, "", url);
    const m = map.current;
    if (!m || !fly || !s) return;
    const target = s.kind === "vessel" ? (s.event !== undefined ? data?.events.find((e) => e.id === s.event) : byImo.get(s.imo)) : data?.hotspots.find((h) => h.id === s.id);
    if (target && typeof target.lat === "number" && typeof target.lon === "number") m.easeTo({ center: [target.lon, target.lat], zoom: Math.max(m.getZoom(), 5), duration: calm() ? 0 : 600 });
  }, [data, byImo]);

  useEffect(() => {
    let gone = false;
    import("maplibre-gl").then((ml) => {
      if (gone || !el.current) return;
      ml.setWorkerUrl("/maplibre/maplibre-gl-worker.mjs");
      const m = new ml.Map({ container: el.current, bounds: [[8, -2], [145, 62]], fitBoundsOptions: { padding: 24 }, maxZoom: 11, fadeDuration: calm() ? 0 : 300, attributionControl: false, style: { version: 8, sources: { land: { type: "geojson", data: "/land.json", attribution: "Land: Natural Earth" }, zones: { type: "geojson", data: fc(Object.entries(ZONES).map(([id, b]) => box(b, { id }))) } }, layers: [{ id: "sea", type: "background", paint: { "background-color": "#97b2b7" } }, { id: "land", type: "fill", source: "land", paint: { "fill-color": "#1b242d", "fill-outline-color": "#0b1015" } }, { id: "zones", type: "line", source: "zones", paint: { "line-color": "#4d6075", "line-width": 1.5, "line-dasharray": [3, 3] } }] } });
      m.addControl(new ml.NavigationControl({ showCompass: false }), "top-left");
      m.addControl(new ml.AttributionControl({ compact: false, customAttribution: '<a href="https://globalfishingwatch.org">Powered by Global Fishing Watch</a> | <a href="https://openwaters.io/ais/">Open Waters AIS</a> | Data: <a href="https://www.aishub.net">AISHub contributors</a> | <a href="/about">all sources</a>' }));
      m.on("load", () => {
        for (const k of ["listed", "elevated", "watch", "gap", "sts", "loiter"] as const) m.addImage(k, icon(k, COLOR[k]), { pixelRatio: 2 });
        for (const s of ["hubs", "ev", "vs", "hl"]) m.addSource(s, { type: "geojson", data: fc([]) });
        m.addLayer({ id: "hubs-fill", type: "fill", source: "hubs", paint: { "fill-color": COLOR.hub, "fill-opacity": ["case", ["boolean", ["get", "sel"], false], 0.28, 0.12] } });
        m.addLayer({ id: "hubs-line", type: "line", source: "hubs", paint: { "line-color": COLOR.hub, "line-width": 1.2, "line-dasharray": [1, 1.5] } });
        m.addLayer({ id: "heat", type: "heatmap", source: "ev", filter: ["==", ["get", "type"], "gap"], paint: { "heatmap-radius": 22, "heatmap-opacity": 0.45, "heatmap-color": ["interpolate", ["linear"], ["heatmap-density"], 0, "rgba(0,0,0,0)", 0.4, "#3b2a5c", 1, "#c792ea"] } });
        m.addLayer({ id: "ev", type: "symbol", source: "ev", layout: { "icon-image": ["get", "type"], "icon-allow-overlap": true } });
        m.addLayer({ id: "vs", type: "symbol", source: "vs", layout: { "icon-image": ["get", "band"], "icon-allow-overlap": true, "symbol-sort-key": ["get", "rank"] } });
        m.addLayer({ id: "hl", type: "circle", source: "hl", paint: { "circle-radius": 15, "circle-color": "rgba(0,0,0,0)", "circle-stroke-color": "#ffffff", "circle-stroke-width": 2.5 } });
        m.on("mousemove", (e: MapMouseEvent) => { m.getCanvas().style.cursor = m.queryRenderedFeatures(e.point, { layers: ["vs", "ev", "hubs-fill"].filter((l) => m.getLayer(l)) }).length ? "pointer" : ""; });
        setReady(true);
      });
      map.current = m;
    });
    return () => { gone = true; map.current?.remove(); map.current = null; };
  }, []);

  // One click handler, in priority order: ships, then events, then hotspots.
  useEffect(() => {
    const m = map.current;
    if (!ready || !m) return;
    const onClick = (e: MapMouseEvent) => {
      for (const l of ["vs", "ev", "hubs-fill"]) {
        if (m.getLayoutProperty(l, "visibility") === "none") continue;
        const f = m.queryRenderedFeatures(e.point, { layers: [l] })[0]?.properties;
        if (!f) continue;
        if (l === "hubs-fill") select({ kind: "hub", id: String(f.id) }, false);
        else select({ kind: "vessel", imo: String(f.imo), ...(l === "ev" ? { event: Number(f.id) } : {}) }, false);
        return;
      }
      select(null, false);
    };
    m.on("click", onClick);
    return () => { m.off("click", onClick); };
  }, [ready, select]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape" && sel) select(null, false); };
    addEventListener("keydown", k); return () => removeEventListener("keydown", k);
  }, [sel, select]);

  const since = Date.now() - days * 864e5;
  const events = useMemo(() => (data?.events ?? []).filter((e) => Date.parse(e.start_ts) >= since && (layers as Record<string, boolean>)[e.type] !== false), [data, days, layers, Math.floor(since / 3.6e6)]);
  const needle = q.trim().toLowerCase();
  const match = useCallback((v: { name: string | null; imo: string; mmsi: number }) => !needle || (v.name ?? "").toLowerCase().includes(needle) || v.imo.includes(needle) || String(v.mmsi).includes(needle), [needle]);
  const inZone = useCallback((v: { zone: string | null }) => zone === "all" || v.zone === zone, [zone]);
  const vessels = useMemo(() => (data?.vessels ?? []).filter((v) => match(v) && inZone(v)).sort((a, b) => rank[b.band] - rank[a.band] || b.score - a.score || (b.activity ?? 0) - (a.activity ?? 0) || (a.name ?? "").localeCompare(b.name ?? "")), [data, match, inZone]);
  const indicators = vessels.filter((v) => v.band === "elevated" || v.band === "watch"), listed = vessels.filter((v) => v.band === "listed");
  const others = useMemo(() => (needle ? (data?.index ?? []).filter((v) => match(v) && inZone(v)).slice(0, 30) : []), [data, needle, match, inZone]);
  const evList = useMemo(() => events.filter((e) => (!needle || (e.name ?? "").toLowerCase().includes(needle) || e.imo.includes(needle)) && (zone === "all" || inBox(e, ZONES[zone]))).sort((a, b) => b.start_ts.localeCompare(a.start_ts)), [events, needle, zone]);

  useEffect(() => {
    const m = map.current;
    if (!ready || !m) return;
    const selHub = sel?.kind === "hub" ? sel.id : null;
    (m.getSource("hubs") as GeoJSONSource).setData(fc((data?.hotspots ?? []).map((h) => box(h.bbox, { id: h.id, sel: h.id === selHub }))));
    (m.getSource("ev") as GeoJSONSource).setData(fc(events.filter((e) => e.type in COLOR).map((e) => pt(e.lon, e.lat, { type: e.type, imo: e.imo, id: e.id }))));
    (m.getSource("vs") as GeoJSONSource).setData(fc(vessels.flatMap((v) => (v.lat === null || v.lon === null || !layers[v.band as LayerId] ? [] : [pt(v.lon, v.lat, { band: v.band, imo: v.imo, rank: rank[v.band] })]))));
    for (const [l, on] of [["hubs-fill", layers.hubs], ["hubs-line", layers.hubs], ["zones", layers.zones], ["heat", layers.gap]] as const) m.setLayoutProperty(l, "visibility", on ? "visible" : "none");
  }, [ready, data, events, vessels, layers, sel]);

  // Ring around the hovered row's or selected ship's marker.
  useEffect(() => {
    const m = map.current;
    if (!ready || !m) return;
    const imo = hover ?? (sel?.kind === "vessel" ? sel.imo : null), v = imo ? byImo.get(imo) : undefined;
    const e = sel?.kind === "vessel" && sel.event !== undefined && !hover ? data?.events.find((x) => x.id === sel.event) : undefined;
    const at = e ?? (v && v.lat !== null && v.lon !== null ? v : undefined);
    (m.getSource("hl") as GeoJSONSource).setData(fc(at && typeof at.lat === "number" && typeof at.lon === "number" ? [pt(at.lon, at.lat, {})] : []));
  }, [ready, hover, sel, byImo, data]);

  useEffect(() => { const z = ZONES[zone]; if (ready && map.current && z) map.current.fitBounds([[z[1], z[0]], [z[3], z[2]]], { padding: 30, animate: !calm() }); }, [zone, ready]);
  useEffect(() => { if (sel) cardRef.current?.focus({ preventScroll: true }); }, [sel]);

  const fresh = (p: string) => data?.sources.filter((s) => s.source.startsWith(p)).map((s) => s.last_success_at).filter((x): x is string => Boolean(x)).sort().at(-1) ?? null;
  const scoresAt = fresh("detectors"), stale = scoresAt !== null && Date.now() - Date.parse(scoresAt) > 36 * 3.6e6;
  const selV = sel?.kind === "vessel" ? byImo.get(sel.imo) : undefined, selE = sel?.kind === "vessel" && sel.event !== undefined ? data?.events.find((e) => e.id === sel.event) : undefined;
  const selH = sel?.kind === "hub" ? data?.hotspots.find((h) => h.id === sel.id) : undefined, selN = sel?.kind === "vessel" && !selV ? data?.index.find((v) => v.imo === sel.imo) : undefined;

  const where = (v: { lat?: number | null; ts: string | null; zone: string | null }) => (v.ts && v.zone ? `${ZONE[v.zone] ?? "live zone"}, ${ago(v.ts)}` : "Not in a live zone in the last 48 hours");
  const row = (v: V) => <li key={v.imo}><button type="button" className={`row${sel?.kind === "vessel" && sel.imo === v.imo ? " on" : ""}`} onClick={() => select({ kind: "vessel", imo: v.imo })} onMouseEnter={() => setHover(v.imo)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(v.imo)} onBlur={() => setHover(null)}>
    <span className="name">{v.name ?? "Name not reported"}</span><span className={`band ${v.band}`}>{SHAPE[v.band]} {BAND[v.band]}</span>
    {v.chips?.length ? <span className="chips">{v.chips.slice(0, 2).map((c) => <span key={c} className="chip">{c}</span>)}</span> : null}
    <span className="mono dim meta">IMO {v.imo}{v.flag ? ` · ${country(v.flag)}` : ""} · {v.lat !== null ? where(v) : "no live position"}</span>
  </button></li>;

  const card = selV || selN || selH ? <div className="card" ref={cardRef} tabIndex={-1} role="dialog" aria-label={selH ? selH.name : (selV?.name ?? selN?.name ?? "Vessel")}>
    <button type="button" className="x" onClick={() => select(null, false)} aria-label="Close">×</button>
    {selH ? <>
      <p className="kicker">Loitering hotspot</p><h2>{selH.name}</h2>
      <p>{selH.listed} different sanctioned tankers loitered here in the 24 months to {date(data?.hotspotsFrom)}, in {selH.loiterEvents} Global Fishing Watch loitering events by all tracked tankers.</p>
      {selH.sar && selH.sar.matched + selH.sar.unmatched > 0 ? <p>Satellite radar, {selH.sar.months[0]} to {selH.sar.months[1]}: {(selH.sar.matched + selH.sar.unmatched).toLocaleString("en")} vessel detections, of which {selH.sar.unmatched.toLocaleString("en")} ({Math.round((100 * selH.sar.unmatched) / (selH.sar.matched + selH.sar.unmatched))}%) matched no AIS broadcast.</p> : <p className="dim">No satellite radar detections recorded here in the last six months. Radar coverage is patchy far from coasts.</p>}
      <p className="note">An area, not a finding about any ship. Ships wait here for orders, berths and bunkers too. Unmatched radar detections include ships whose AIS was simply not received.</p>
    </> : selV ? <>
      <p className={`band ${selV.band}`}>{SHAPE[selV.band]} {BAND[selV.band]}{selV.band !== "listed" ? ` · score ${selV.score}` : ""}</p>
      <h2>{selV.name ?? "Name not reported"}</h2>
      <p className="mono dim">IMO {selV.imo}{selV.flag ? ` · ${country(selV.flag)}` : ""}</p>
      {selE && <p className="evline">{eventLine(selE)}</p>}
      {selV.reasons.length ? <ul className="reasons">{selV.reasons.map((r) => <li key={r.label}><strong>{r.label}.</strong> {r.text}</li>)}</ul> : <p className="dim">{selV.band === "listed" ? "Listed. No indicators recorded in our data." : "No detail stored yet."}</p>}
      <p className="note">{where(selV)}</p>
    </> : selN ? <>
      <p className="band normal">{SHAPE.normal} {BAND.normal}</p><h2>{selN.name ?? "Name not reported"}</h2><p className="mono dim">IMO {selN.imo}{selN.flag ? ` · ${country(selN.flag)}` : ""}</p>{selE && <p className="evline">{eventLine(selE)}</p>}<p>No indicators above the thresholds.</p><p className="note">{where(selN)}</p>
    </> : null}
    {sel?.kind === "vessel" && <Link className="go" href={`/vessel/${sel.imo}`}>Open dossier →</Link>}
  </div> : null;

  return <div className="desk">
    <div className="map">
      <div ref={el} role="application" aria-label="Map of monitored tankers, events and loitering hotspots. The same ships and events are listed beside the map." />
      <details className="legend" open={legendOpen} onToggle={(e) => setLegendOpen((e.target as HTMLDetailsElement).open)}>
        <summary>Map layers</summary>
        {LAYERS.map((l) => <label key={l.id}><input type="checkbox" checked={layers[l.id]} onChange={(e) => setLayers({ ...layers, [l.id]: e.target.checked })} /><span style={{ color: l.color }} aria-hidden>{l.sym}</span> {l.label}</label>)}
      </details>
      {card}
    </div>
    <aside className="panel" aria-label="Ships and events">
      <h1>Tankers of interest</h1>
      <p className="note">{data ? `${data.monitored.toLocaleString("en")} tankers monitored. ` : ""}Listings are facts. Everything else is an indicator with other possible explanations. <Link href="/methodology">How scores work</Link></p>
      {data && <p className="note asof">Scores updated {ago(scoresAt)} · Live AIS {ago(fresh("openwaters"))}{stale ? <strong className="warn"> · Scores are over 36 hours old</strong> : null}</p>}
      <div className="search"><label htmlFor="q" className="vh">Search by name, IMO or MMSI</label><input id="q" type="search" placeholder="Search name, IMO or MMSI" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" /></div>
      <div className="filters">
        <label>Zone<select value={zone} onChange={(e) => setZone(e.target.value)}><option value="all">All areas</option>{Object.keys(ZONES).map((k) => <option key={k} value={k}>{ZONE[k]}</option>)}</select></label>
        <fieldset className="seg"><legend>Events in the last</legend>{[7, 30, 90].map((d) => <button key={d} type="button" aria-pressed={days === d} onClick={() => setDays(d)}>{d} days</button>)}</fieldset>
      </div>
      <div className="tabs" role="tablist" aria-label="Lists">
        {([["indicators", "Indicators", indicators.length], ["listed", "Listed", listed.length], ["events", "Events", evList.length]] as const).map(([k, label, n]) => <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{label} <span className="mono">{n}</span></button>)}
      </div>
      {err && <p role="alert">Data is temporarily unavailable. Retrying every minute.</p>}
      {!data && !err && <p className="note">Loading</p>}
      {data && <div role="tabpanel">
        {tab === "indicators" && <><p className="note">Unlisted tankers whose record looks like sanctioned tankers did before they were listed. <Link href="/vessels">Table view</Link></p>{indicators.length ? <ul className="list">{indicators.map(row)}</ul> : <p className="note">No unlisted tanker meets this filter.</p>}</>}
        {tab === "listed" && <><p className="note">On at least one government sanctions list, matched by IMO number.</p>{listed.length ? <ul className="list">{listed.map(row)}</ul> : <p className="note">No listed tanker meets this filter.</p>}</>}
        {tab === "events" && <><p className="note">Suspected events with a map position. Switch types on and off under Map layers.</p>{evList.length ? <ul className="list">{evList.slice(0, 300).map((e) => <li key={e.id}><button type="button" className={`row${sel?.kind === "vessel" && sel.event === e.id ? " on" : ""}`} onClick={() => select({ kind: "vessel", imo: e.imo, event: e.id })}>
          <span className="name">{e.name ?? `IMO ${e.imo}`}</span><span className="mono dim">{date(e.start_ts)}</span><span className="evline">{eventLine(e)}</span>
        </button></li>)}</ul> : <p className="note">No events of the selected types in this window.</p>}{evList.length > 300 && <p className="note">Showing the latest 300 of {evList.length}.</p>}</>}
        {others.length > 0 && <><h2>Other monitored tankers</h2><ul className="list">{others.map((v) => <li key={v.imo}><Link className="row" href={`/vessel/${v.imo}`} prefetch={false}><span className="name">{v.name ?? "Name not reported"}</span><span className="band normal">{BAND.normal}</span><span className="mono dim meta">IMO {v.imo}{v.flag ? ` · ${country(v.flag)}` : ""}</span></Link></li>)}</ul></>}
      </div>}
    </aside>
  </div>;
}
function inBox(p: { lat: number; lon: number }, z: [number, number, number, number] | undefined): boolean { return !z || (p.lat >= z[0] && p.lat <= z[2] && p.lon >= z[1] && p.lon <= z[3]); }
