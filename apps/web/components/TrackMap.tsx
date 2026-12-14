"use client";
import "maplibre-gl/dist/maplibre-gl.css";
import type { FeatureCollection } from "geojson";
import { useEffect, useRef } from "react";

export interface TrackEvent { lat: number; lon: number; type: string; label: string }
const COLOR: Record<string, string> = { gap: "#c792ea", sts: "#5ee6a8", loiter: "#c3e88d", draught_change: "#ffb020" };
const fc = (features: unknown[]) => ({ type: "FeatureCollection", features }) as FeatureCollection;

/** Reported positions as dots (nothing is drawn between them), suspected events, and the hotspots the ship loitered in. */
export default function TrackMap({ points, events, hubs }: { points: [number, number][]; events: TrackEvent[]; hubs: { name: string; bbox: number[] }[] }) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let gone = false, m: import("maplibre-gl").Map | null = null;
    import("maplibre-gl").then((ml) => {
      if (gone || !el.current) return;
      ml.setWorkerUrl("/maplibre/maplibre-gl-worker.mjs");
      const all = [...points, ...events.map((e) => [e.lon, e.lat] as [number, number]), ...hubs.flatMap((h) => [[h.bbox[1] ?? 0, h.bbox[0] ?? 0], [h.bbox[3] ?? 0, h.bbox[2] ?? 0]] as [number, number][])];
      const lons = all.map((p) => p[0]), lats = all.map((p) => p[1]);
      const pad = 0.3, bounds: [[number, number], [number, number]] = all.length ? [[Math.min(...lons) - pad, Math.min(...lats) - pad], [Math.max(...lons) + pad, Math.max(...lats) + pad]] : [[8, -2], [145, 62]];
      m = new ml.Map({ container: el.current, bounds, fitBoundsOptions: { padding: 30, maxZoom: 9 }, maxZoom: 12, attributionControl: false, cooperativeGestures: true, style: { version: 8, sources: {
        land: { type: "geojson", data: "/land.json", attribution: "Land: Natural Earth" },
        hubs: { type: "geojson", data: fc(hubs.map((h) => { const [s = 0, w = 0, n = 0, e = 0] = h.bbox; return { type: "Feature", properties: { name: h.name }, geometry: { type: "Polygon", coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] } }; })) },
        pts: { type: "geojson", data: fc(points.map(([lon, lat]) => ({ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: [lon, lat] } }))) },
        ev: { type: "geojson", data: fc(events.map((e) => ({ type: "Feature", properties: { type: e.type, label: e.label }, geometry: { type: "Point", coordinates: [e.lon, e.lat] } }))) },
      }, layers: [
        { id: "sea", type: "background", paint: { "background-color": "#97b2b7" } },
        { id: "land", type: "fill", source: "land", paint: { "fill-color": "#1b242d", "fill-outline-color": "#0b1015" } },
        { id: "hubs", type: "fill", source: "hubs", paint: { "fill-color": "#e8eef5", "fill-opacity": 0.15 } },
        { id: "hubs-line", type: "line", source: "hubs", paint: { "line-color": "#e8eef5", "line-dasharray": [1, 1.5] } },
        { id: "pts", type: "circle", source: "pts", paint: { "circle-radius": 2.5, "circle-color": "#7cc4ff", "circle-stroke-color": "#07090c", "circle-stroke-width": 0.5 } },
        { id: "ev", type: "circle", source: "ev", paint: { "circle-radius": 6, "circle-color": ["match", ["get", "type"], "gap", COLOR.gap as string, "sts", COLOR.sts as string, "loiter", COLOR.loiter as string, "draught_change", COLOR.draught_change as string, "#ffffff"], "circle-stroke-color": "#07090c", "circle-stroke-width": 2 } },
      ] } });
      m.addControl(new ml.NavigationControl({ showCompass: false }), "top-left");
      m.addControl(new ml.AttributionControl({ compact: true, customAttribution: '<a href="https://globalfishingwatch.org">Powered by Global Fishing Watch</a> | <a href="https://openwaters.io/ais/">Open Waters AIS</a>' }));
      const pop = new ml.Popup({ closeButton: false, closeOnClick: false });
      for (const l of ["ev", "hubs"]) {
        m.on("mousemove", l, (e) => { const p = e.features?.[0]?.properties; if (!p || !m) return; m.getCanvas().style.cursor = "pointer"; pop.setLngLat(e.lngLat).setText(String(p.label ?? p.name)).addTo(m); });
        m.on("mouseleave", l, () => { if (m) m.getCanvas().style.cursor = ""; pop.remove(); });
      }
    });
    return () => { gone = true; m?.remove(); };
  }, [points, events, hubs]);
  return <div className="tmap"><div ref={el} role="img" aria-label={`Map with ${points.length} reported positions and ${events.length} suspected events. The same events are listed in the tables on this page.`} /></div>;
}
