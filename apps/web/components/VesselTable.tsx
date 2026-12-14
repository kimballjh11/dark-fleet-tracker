"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { ago, BAND, country, SHAPE, ZONE } from "../lib/labels";
type Band = keyof typeof BAND;
interface Row { imo: string; name: string | null; flag: string | null; band: Band; score: number; chips: string[]; ts: string | null; zone: string | null }
type Key = "name" | "band" | "score" | "flag" | "ts";
const rank: Record<Band, number> = { listed: 3, elevated: 2, watch: 1, normal: 0 };

/** Sortable, filterable table: the keyboard-friendly alternative to the map. */
export default function VesselTable({ rows }: { rows: Row[] }) {
  const [q, setQ] = useState(""), [band, setBand] = useState("flagged"), [live, setLive] = useState(false), [sort, setSort] = useState<{ k: Key; up: boolean }>({ k: "score", up: false }), [limit, setLimit] = useState(200);
  const view = useMemo(() => {
    const n = q.trim().toLowerCase();
    const xs = rows.filter((r) => (!n || (r.name ?? "").toLowerCase().includes(n) || r.imo.includes(n)) && (band === "all" || (band === "flagged" ? r.band !== "normal" : r.band === band)) && (!live || r.zone));
    const val = (r: Row): string | number => (sort.k === "band" ? rank[r.band] * 1000 + r.score : sort.k === "score" ? r.score : sort.k === "name" ? (r.name ?? "").toLowerCase() : sort.k === "flag" ? country(r.flag) : r.ts ?? "");
    return xs.sort((a, b) => { const x = val(a), y = val(b); return (x < y ? -1 : x > y ? 1 : 0) * (sort.up ? 1 : -1); });
  }, [rows, q, band, live, sort]);
  const th = (k: Key, label: string) => <th scope="col" aria-sort={sort.k === k ? (sort.up ? "ascending" : "descending") : "none"}><button type="button" onClick={() => setSort({ k, up: sort.k === k ? !sort.up : k === "name" || k === "flag" })}>{label}{sort.k === k ? (sort.up ? " ↑" : " ↓") : ""}</button></th>;
  return <>
    <div className="toolbar">
      <label>Search<input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name or IMO" /></label>
      <label>Band<select value={band} onChange={(e) => setBand(e.target.value)}><option value="flagged">Listed, Elevated and Watch</option><option value="all">All bands</option>{(Object.keys(BAND) as Band[]).map((b) => <option key={b} value={b}>{BAND[b]}</option>)}</select></label>
      <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 14, color: "inherit" }}><input type="checkbox" checked={live} onChange={(e) => setLive(e.target.checked)} /> In a live zone now</label>
      <span className="note" aria-live="polite">{view.length.toLocaleString("en")} of {rows.length.toLocaleString("en")} tankers</span>
    </div>
    <div className="wrap"><table><thead><tr>{th("name", "Name")}{th("band", "Band")}{th("score", "Score")}<th scope="col">Main reasons</th>{th("flag", "Flag")}{th("ts", "Live position")}</tr></thead>
      <tbody>{view.slice(0, limit).map((r) => <tr key={r.imo}><td><Link href={`/vessel/${r.imo}`} prefetch={false}>{r.name ?? "Name not reported"}</Link><br /><span className="mono dim">IMO {r.imo}</span></td><td className={`band ${r.band}`}>{SHAPE[r.band]} {BAND[r.band]}</td><td className="mono">{r.score}</td><td><span className="chips">{r.chips.map((c) => <span key={c} className="chip">{c}</span>)}</span></td><td>{country(r.flag)}</td><td className="dim">{r.ts && r.zone ? `${ZONE[r.zone] ?? r.zone}, ${ago(r.ts)}` : "none in 48 h"}</td></tr>)}</tbody></table></div>
    {view.length > limit && <p><button type="button" className="go" onClick={() => setLimit(limit + 500)}>Show more ({(view.length - limit).toLocaleString("en")} left)</button></p>}
  </>;
}
