import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { vessel } from "../../../lib/data";
import { BAND, COMPONENT, date, dateTime, EVENT, SHAPE, SOURCE } from "../../../lib/labels";
export const revalidate = 60;
type P = { params: Promise<{ imo: string }> };
export async function generateMetadata({ params }: P): Promise<Metadata> { return { title: `IMO ${(await params).imo.slice(0, 7)}`, robots: { index: false } }; }
function Track({ points }: { points: { lat: number; lon: number }[] }) {
  if (points.length < 2) return <p className="dim">Not enough stored positions to draw a track.</p>;
  const la = points.map((p) => p.lat), lo = points.map((p) => p.lon), a = Math.min(...la), b = Math.max(...la), c = Math.min(...lo), d = Math.max(...lo), s = Math.max(d - c, (b - a) * 2, 0.02);
  const xy = points.map((p) => `${(20 + ((p.lon - c) / s) * 760).toFixed(1)},${(20 + ((b - p.lat) / s) * 760).toFixed(1)}`), h = Math.min(420, 40 + ((b - a) / s) * 760);
  const step = Math.ceil(xy.length / 600), dots = xy.filter((_, i) => i % step === 0);
  return <svg className="track" viewBox={`0 0 800 ${h.toFixed(0)}`} role="img" aria-label={`${points.length} reported positions between latitude ${a.toFixed(1)} and ${b.toFixed(1)}, longitude ${c.toFixed(1)} and ${d.toFixed(1)}`}>{dots.map((p, i) => { const [x, y] = p.split(","); return <circle key={i} cx={x} cy={y} r="2.5" fill="#7cc4ff" />; })}</svg>;
}
export default async function Page({ params }: P) {
  const { imo } = await params;
  if (!/^\d{7}$/.test(imo)) notFound();
  const d = await vessel(imo);
  if (!d) notFound();
  const { v, score, events, listings, history, points } = d, band = score?.band ?? "normal", obs = events.filter((e) => e.type !== "sanction_match"), c = score?.components ?? {};
  const why = Object.entries(c).filter(([k, n]) => k !== "behavior" && k !== "sanctions" && n > 0);
  return <div className="page">
    <h1>{v.name ?? "Name not reported"}</h1>
    <p className="mono dim">IMO {v.imo} · MMSI {v.mmsi}{v.flag ? ` · flag ${v.flag}` : ""}{v.length_m ? ` · ${v.length_m} m` : ""} · last heard {dateTime(v.last_seen)}</p>
    <p className={`band ${band}`}>{SHAPE[band]} {BAND[band]}</p>
    {listings.length > 0 && <div className="fact"><strong>This IMO number is on a sanctions list</strong><ul>{listings.map((l) => <li key={l.list_name}>Listed by {l.list_name} on {l.listed_on}</li>)}</ul><p className="note">Matched by IMO number broadcast on AIS. A ship can broadcast a number that is not its own.</p></div>}
    <h2>Why flagged</h2>
    {why.length ? <ul>{why.map(([k]) => <li key={k}>{COMPONENT[k] ?? k}: suspected unusual activity, detailed below.</li>)}</ul> : <p>{listings.length ? "Because of the listing above. No unusual behavior has been detected in the data we hold." : "No indicators above the thresholds."}</p>}
    <div className="limits"><strong>What this does not prove</strong><p>AIS gaps often come from receiver coverage, equipment faults, or safety and legal reasons. Position jumps are common where satellite navigation is jammed. Slow, close meetings can be bunkering, pilotage or towing. Name and flag changes are often ordinary sales. None of these shows intent or wrongdoing.</p></div>
    {score && <><h2>Behavior score: {c.behavior ?? 0} of 100</h2><p className="note">Listings do not add to this number. Computed {dateTime(score.computed_at)}.</p><div className="wrap"><table><thead><tr><th scope="col">Component</th><th scope="col">Points</th></tr></thead><tbody>{Object.entries(c).filter(([k]) => k !== "sanctions" && k !== "behavior").map(([k, n]) => <tr key={k}><td>{COMPONENT[k] ?? k}</td><td className="mono">{Math.round(n * 10) / 10}</td></tr>)}</tbody></table></div></>}
    <h2>Events</h2>
    {obs.length ? <div className="wrap"><table><thead><tr><th scope="col">Suspected event</th><th scope="col">Start</th><th scope="col">End</th><th scope="col">Evidence</th><th scope="col">Confidence</th><th scope="col">Source</th></tr></thead><tbody>{obs.map((e) => <tr key={e.id}><td>{EVENT[e.type] ?? e.type}</td><td className="mono">{dateTime(e.start_ts)}</td><td className="mono">{e.end_ts ? dateTime(e.end_ts) : "open"}</td><td className="mono">{Object.entries(e.details).map(([k, x]) => `${k.replaceAll("_", " ")} ${String(x)}`).join(", ")}</td><td>{e.confidence >= 0.6 ? "Medium" : "Low"}</td><td>{SOURCE[e.source] ?? e.source}</td></tr>)}</tbody></table></div> : <p>No events detected in the last 90 days.</p>}
    <h2>Reported track, up to 90 days</h2><Track points={points} /><p className="note">North is up. Dots are reported positions; nothing is drawn between them.</p>
    <h2>Identity history</h2>
    {history.length ? <div className="wrap"><table><thead><tr><th scope="col">From</th><th scope="col">Name</th><th scope="col">Flag</th><th scope="col">MMSI</th><th scope="col">Source</th></tr></thead><tbody>{history.map((i, n) => <tr key={n}><td className="mono">{date(i.observed_at)}</td><td>{i.name ?? "not reported"}</td><td>{i.flag ?? "not reported"}</td><td className="mono">{i.mmsi ?? ""}</td><td>{SOURCE[i.source] ?? i.source}</td></tr>)}</tbody></table></div> : <p>No identity records.</p>}
    <p className="note"><a href="https://globalfishingwatch.org">Powered by Global Fishing Watch</a>. AIS: <a href="https://openwaters.io/ais/">Open Waters AIS</a>, Data: <a href="https://www.aishub.net">AISHub contributors</a>.</p>
  </div>;
}
