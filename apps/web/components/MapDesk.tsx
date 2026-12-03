"use client";
import "maplibre-gl/dist/maplibre-gl.css";
import type { GeoJSONSource, Map as MapT, MapLayerMouseEvent } from "maplibre-gl";
import type { FeatureCollection } from "geojson";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { BAND, dateTime, EVENT, SHAPE } from "../lib/labels";
interface V { vessel_id: number; imo: string; name: string | null; flag: string | null; score: number; band: keyof typeof BAND; lat: number | null; lon: number | null; ts: string | null; zone: string | null }
interface E { id: number; type: string; imo: string; name: string | null; start_ts: string; lat: number; lon: number; source: string }
interface Data { vessels: V[]; monitored: number; events: E[]; sources: { source: string; last_success_at: string | null }[] }
const ZONES: Record<string, [string, number, number, number, number]> = { gulf_finland: ["Gulf of Finland", 58.5, 20, 60.7, 30.5], south_baltic: ["South Baltic", 53.5, 10, 58.5, 21], sea_of_japan: ["Sea of Japan", 38, 130, 44, 142], malacca: ["Malacca and Singapore", 0, 99, 6, 106], uae_gulf: ["UAE Gulf", 24, 51, 27, 57], red_sea_s: ["Red Sea south", 11, 40, 21, 50], red_sea_n: ["Red Sea north", 20, 33, 30, 40] };
const COLOR: Record<string, string> = { listed: "#ff6b5e", elevated: "#ffb020", watch: "#7cc4ff", gap: "#c792ea", sts: "#5ee6a8" };
function icon(shape: string, color: string): ImageData {
  const c = document.createElement("canvas"); c.width = c.height = 32; const x = c.getContext("2d"); if (!x) return new ImageData(32, 32); x.fillStyle = color; x.strokeStyle = "#07090c"; x.lineWidth = 6; x.lineJoin = "round"; x.beginPath();
  if (shape === "listed") { x.moveTo(16, 4); x.lineTo(28, 16); x.lineTo(16, 28); x.lineTo(4, 16); } else if (shape === "elevated") { x.moveTo(16, 4); x.lineTo(28, 27); x.lineTo(4, 27); } else if (shape === "watch") x.arc(16, 16, 10, 0, 7); else if (shape === "gap") { x.rect(6, 13, 20, 6); } else if (shape === "sts") { x.arc(10, 16, 6, 0, 7); x.moveTo(28, 16); x.arc(22, 16, 6, 0, 7); } else { x.moveTo(5, 5); x.lineTo(27, 27); x.lineTo(27, 16); x.lineTo(16, 5); }
  x.closePath(); x.stroke(); x.fill(); return x.getImageData(0, 0, 32, 32);
}
const fc = (features: unknown[]) => ({ type: "FeatureCollection", features }) as FeatureCollection;
const pt = (lon: number, lat: number, properties: object) => ({ type: "Feature", geometry: { type: "Point", coordinates: [lon, lat] }, properties });

export default function MapDesk() {
  const el = useRef<HTMLDivElement>(null), map = useRef<MapT | null>(null);
  const [data, setData] = useState<Data | null>(null), [err, setErr] = useState(false), [ready, setReady] = useState(false);
  const [zone, setZone] = useState("all"), [type, setType] = useState("all"), [days, setDays] = useState(90), [back, setBack] = useState(0);
  useEffect(() => {
    let on = true;
    const load = () => fetch("/api/map").then((r) => (r.ok ? r.json() : Promise.reject())).then((d) => { if (on) { setData(d); setErr(false); } }).catch(() => on && setErr(true));
    load(); const t = setInterval(load, 60000); return () => { on = false; clearInterval(t); };
  }, []);
  useEffect(() => {
    let gone = false;
    import("maplibre-gl").then((ml) => {
      if (gone || !el.current) return;
      ml.setWorkerUrl("/maplibre/maplibre-gl-worker.mjs");
      const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
      const m = new ml.Map({ container: el.current, bounds: [[8, -2], [145, 62]], fitBoundsOptions: { padding: 24 }, maxZoom: 11, fadeDuration: calm ? 0 : 300, attributionControl: false, style: { version: 8, sources: { land: { type: "geojson", data: "/land.json", attribution: "Land: Natural Earth" }, zones: { type: "geojson", data: fc(Object.entries(ZONES).map(([id, [name, s, w, n, e]]) => ({ type: "Feature", properties: { id, name }, geometry: { type: "Polygon", coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] } }))) } }, layers: [{ id: "sea", type: "background", paint: { "background-color": "#97b2b7" } }, { id: "land", type: "fill", source: "land", paint: { "fill-color": "#1b242d", "fill-outline-color": "#0b1015" } }, { id: "zones", type: "line", source: "zones", paint: { "line-color": "#4d6075", "line-width": 1.5, "line-dasharray": [3, 3] } }] } });
      m.addControl(new ml.NavigationControl({ showCompass: false }), "top-left");
      m.addControl(new ml.AttributionControl({ compact: false, customAttribution: '<a href="https://globalfishingwatch.org">Powered by Global Fishing Watch</a> | <a href="https://openwaters.io/ais/">Open Waters AIS</a> | Data: <a href="https://www.aishub.net">AISHub contributors</a> | <a href="/about">all sources</a>' }));
      m.on("load", () => {
        for (const [k, color] of Object.entries(COLOR)) m.addImage(k, icon(k, color), { pixelRatio: 2 });
        m.addSource("ev", { type: "geojson", data: fc([]) }); m.addSource("vs", { type: "geojson", data: fc([]) });
        m.addLayer({ id: "heat", type: "heatmap", source: "ev", filter: ["==", ["get", "type"], "gap"], paint: { "heatmap-radius": 22, "heatmap-opacity": 0.45, "heatmap-color": ["interpolate", ["linear"], ["heatmap-density"], 0, "rgba(0,0,0,0)", 0.4, "#3b2a5c", 1, "#c792ea"] } });
        m.addLayer({ id: "ev", type: "symbol", source: "ev", layout: { "icon-image": ["get", "type"], "icon-size": 1, "icon-allow-overlap": true } });
        m.addLayer({ id: "vs", type: "symbol", source: "vs", layout: { "icon-image": ["get", "band"], "icon-allow-overlap": true } });
        for (const l of ["ev", "vs"]) { m.on("click", l, (e: MapLayerMouseEvent) => { const imo = e.features?.[0]?.properties?.imo; if (imo) location.href = `/vessel/${imo}`; }); m.on("mouseenter", l, () => { m.getCanvas().style.cursor = "pointer"; }); m.on("mouseleave", l, () => { m.getCanvas().style.cursor = ""; }); }
        setReady(true);
      });
      map.current = m;
    });
    return () => { gone = true; map.current?.remove(); map.current = null; };
  }, []);
  const end = Date.now() - back * 864e5;
  const events = useMemo(() => (data?.events ?? []).filter((e) => { const t = Date.parse(e.start_ts); return t <= end && t >= end - days * 864e5 && (type === "all" || e.type === type); }), [data, type, days, Math.floor(end / 60000)]);
  const withEvent = useMemo(() => new Set(events.map((e) => e.imo)), [events]);
  const vessels = useMemo(() => (data?.vessels ?? []).filter((v) => (zone === "all" || v.zone === zone) && (type === "all" || withEvent.has(v.imo))).sort((a, b) => Number(b.band === "listed") - Number(a.band === "listed") || b.score - a.score || (a.name ?? "").localeCompare(b.name ?? "")), [data, zone, type, withEvent]);
  useEffect(() => {
    if (!ready || !map.current) return;
    (map.current.getSource("ev") as GeoJSONSource).setData(fc(events.filter((e) => COLOR[e.type]).map((e) => pt(e.lon, e.lat, { type: e.type, imo: e.imo }))));
    (map.current.getSource("vs") as GeoJSONSource).setData(fc(vessels.flatMap((v) => (v.lat === null || v.lon === null ? [] : [pt(v.lon, v.lat, { band: v.band, imo: v.imo })]))));
  }, [ready, events, vessels]);
  useEffect(() => { const z = ZONES[zone]; if (ready && map.current) { if (z) map.current.fitBounds([[z[2], z[1]], [z[4], z[3]]], { padding: 30, animate: !matchMedia("(prefers-reduced-motion: reduce)").matches }); } }, [zone, ready]);
  const listed = vessels.filter((v) => v.band === "listed"), other = vessels.filter((v) => v.band !== "listed");
  const fresh = (p: string) => data?.sources.filter((s) => s.source.startsWith(p)).map((s) => s.last_success_at).filter(Boolean).sort().at(-1);
  const rows = (vs: V[]) => <ul className="list">{vs.map((v) => <li key={v.imo}><Link href={`/vessel/${v.imo}`} prefetch={false}><span>{v.name ?? "Name not reported"}</span><span className={`band ${v.band}`}>{SHAPE[v.band]} {BAND[v.band]}</span><span className="mono dim">IMO {v.imo}{v.flag ? ` · ${v.flag}` : ""}</span><span className="mono dim">{v.band === "listed" ? "" : `score ${v.score}`}</span></Link></li>)}</ul>;
  return <div className="desk">
    <div className="map"><div ref={el} role="application" aria-label="Map of monitored tankers and events. The same vessels are listed beside the map." /><div className="legend"><span style={{ color: COLOR.listed }}>◆ Listed</span><span style={{ color: COLOR.elevated }}>▲ Elevated indicators</span><span style={{ color: COLOR.watch }}>● Watch</span><span style={{ color: COLOR.gap }}>▬ AIS gap</span><span style={{ color: COLOR.sts }}>●● Close meeting</span><span className="dim">Dashed: live zones</span></div></div>
    <aside className="panel" aria-label="Vessels">
      <h1>Tankers of interest</h1>
      <p className="note">{data ? `${data.monitored} tankers monitored. ` : ""}Listings are facts. Everything else is an indicator with other possible explanations.</p>
      <div className="filters">
        <label>Zone<select value={zone} onChange={(e) => setZone(e.target.value)}><option value="all">All zones</option>{Object.entries(ZONES).map(([k, z]) => <option key={k} value={k}>{z[0]}</option>)}</select></label>
        <label>Event<select value={type} onChange={(e) => setType(e.target.value)}><option value="all">All events</option>{["gap", "sts"].map((k) => <option key={k} value={k}>{EVENT[k]}</option>)}</select></label>
        <label>Window<select value={days} onChange={(e) => setDays(Number(e.target.value))}>{[7, 30, 90].map((d) => <option key={d} value={d}>{d} days</option>)}</select></label>
        <label>Ending {back === 0 ? "today" : `${back} days ago`}<input type="range" min={0} max={83} value={83 - back} onChange={(e) => setBack(83 - Number(e.target.value))} aria-valuetext={back === 0 ? "today" : `${back} days ago`} /></label>
      </div>
      <p className="note">Live AIS: {dateTime(fresh("openwaters"))}<br />Detectors: {dateTime(fresh("detectors"))}</p>
      {err && <p role="alert">Data is temporarily unavailable. Retrying every minute.</p>}
      {!data && !err && <p className="note">Loading</p>}
      {data && <><h2>Elevated and watch ({other.length})</h2>{other.length ? rows(other) : <p className="note">No unlisted tanker meets this filter.</p>}<h2>On a sanctions list ({listed.length})</h2>{listed.length ? rows(listed) : <p className="note">No listed tanker meets this filter.</p>}</>}
    </aside>
  </div>;
}
