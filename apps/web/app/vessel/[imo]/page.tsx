import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import hubsFile from "../../../../../packages/core/src/hubs.json";
import weights from "../../../../../packages/core/src/weights.json";
import TrackMap, { type TrackEvent } from "../../../components/TrackMap";
import { stored, vessel, type Ev, type Stored } from "../../../lib/data";
import { ago, BAND, BAND_NOTE, country, date, dateTime, EVENT, EVENT_NOTE, SHAPE, SOURCE, WATCHLIST } from "../../../lib/labels";
export const revalidate = 60;
type P = { params: Promise<{ imo: string }> };
export async function generateMetadata({ params }: P): Promise<Metadata> { return { title: `IMO ${(await params).imo.slice(0, 7)}`, robots: { index: false } }; }

const HUBS = (hubsFile as unknown as { hubs: { id: string; name: string; bbox: number[] }[] }).hubs;
const BANDS = (weights as unknown as { bands: { elevated: number; watch: number } }).bands;
/** What each indicator cannot show. Only caveats for indicators this ship has are listed, plus the general ones. */
const CAVEAT: Record<string, string> = {
  age: "Age alone says nothing about conduct: many tankers over 15 years old trade lawfully.",
  flag: "A flag describes where a ship is registered or claims to be. Flags that others misuse say nothing about this ship's own registration.",
  identity: "Most name and flag changes follow ordinary sales.",
  exports_ru: "Trade in Russian oil can be lawful under the G7 price cap. Port calls do not show the cargo, its price or its owner.",
  exports_sanctioned: "Port calls do not show the cargo, who owns it or whether a licence applied.",
  gaps: "AIS gaps also come from equipment faults, poor reception, and safety reasons such as piracy risk.",
  hub: "Ships wait in these areas for orders, berths and bunkers too.",
  offshore: "Loitering offshore is often waiting for orders or a berth.",
  no_port: "Long spells without a recorded port call can be slow steaming, floating storage or missed port data.",
  detentions: "Detentions concern safety and pollution standards, not sanctions.",
  sts: "Close meetings at low speed also happen during bunkering, lightering, pilotage and towing.",
  draught: "Crews often update the reported draught late or by mistake.",
  watchlists: "Watchlists are not sanctions. The War & Sanctions catalogue is published by a party to the war.",
};
const STS_PLACE: Record<string, string> = { hub: "in a loitering hotspot", port_area: "near a port", open_sea: "in open sea" };
const s = (x: unknown): string => (typeof x === "string" ? x : x === null || x === undefined ? "" : String(x));
const n = (x: unknown): number | null => (typeof x === "number" ? x : null);

export default async function Page({ params }: P) {
  const { imo } = await params;
  if (!/^\d{7}$/.test(imo)) notFound();
  const d = await vessel(imo);
  if (!d) notFound();
  const { v, score, events, listings, history, points, counterparties } = d;
  const band = score?.band ?? "normal", st: Stored | null = stored(score?.components), f = st?.facts;
  const of = (t: string): Ev[] => events.filter((e) => e.type === t);
  const gaps = of("gap"), sts = of("sts").filter((e) => e.details["rule"] === 2 || e.source !== "openwaters_track"), loiter = of("loiter"), draught = of("draught_change");
  const reasons = st?.reasons ?? [], keys = new Set(reasons.map((r) => r.key));
  const lists = [...new Map(listings.map((l) => [l.list_name, l])).values()];
  const watch = f?.watch ?? [];
  const trackEvents: TrackEvent[] = [...gaps, ...sts, ...loiter.slice(0, 40), ...draught].flatMap((e) => (e.at ? [{ ...e.at, type: e.type, label: `${EVENT[e.type] ?? e.type}, ${date(e.start_ts)}` }] : []));
  const hubBoxes = (f?.hubs ?? []).flatMap((h) => { const x = HUBS.find((y) => y.id === h.id); return x ? [{ name: `${x.name}: ${h.days} days loitering`, bbox: x.bbox }] : []; });
  const step = Math.max(1, Math.ceil(points.length / 3000)), pts = points.filter((_, i) => i % step === 0).map((p) => [+p.lon.toFixed(4), +p.lat.toFixed(4)] as [number, number]);
  const name = v.name ?? "Name not reported";

  return <div className="page">
    <nav className="crumbs" aria-label="Breadcrumb"><Link href="/">Map</Link> › <Link href="/vessels">Vessels</Link> › <span aria-current="page">{name}</span></nav>
    <h1>{name}</h1>
    <p><span className={`band pill ${band}`}>{SHAPE[band]} {BAND[band]}</span>{st && band !== "listed" ? <span className="mono dim"> · indicator score {st.score} of 100</span> : null}</p>
    <dl className="kv">
      <dt>IMO</dt><dd className="mono">{v.imo}</dd>
      <dt>MMSI</dt><dd className="mono">{v.mmsi ?? "not reported"}</dd>
      <dt>Flag</dt><dd>{country(f?.flag ?? v.flag)}{f?.registryFlag && f.flag && f.registryFlag !== f.flag ? ` (registry records: ${country(f.registryFlag)})` : ""}</dd>
      {v.length_m ? <><dt>Length</dt><dd>{v.length_m} m{f?.tonnage ? ` · ${f.tonnage.toLocaleString("en")} gross tonnage` : ""}</dd></> : null}
      {f?.built ? <><dt>Built</dt><dd>{f.built.year}{f.built.source === "estimated" ? " (estimated from the IMO number, usually within two years)" : ""}</dd></> : null}
      <dt>Last live position</dt><dd>{v.last_seen ? `${dateTime(v.last_seen)} (${ago(v.last_seen)})` : "never in a live zone"}</dd>
      <dt>Scores computed</dt><dd>{score ? `${dateTime(score.computed_at)} (${ago(score.computed_at)})` : "not yet"}</dd>
    </dl>

    <section className={`summary ${band}`} aria-labelledby="why">
      <h2 id="why" style={{ marginTop: 0 }}>Why this ship is here</h2>
      <p>{BAND_NOTE[band]}</p>
      {lists.length > 0 && <p><strong>Listed by {lists.map((l) => `${l.list_name} on ${date(l.listed_on)}`).join(", ")}.</strong></p>}
      {st ? reasons.length ? <ul>{reasons.slice(0, 5).map((r) => <li key={r.key}>{r.text}</li>)}</ul> : <p className="dim">No indicators in our data.</p> : <p className="dim">Indicator detail appears after the next daily run.</p>}
    </section>

    <div className="limits"><strong>What this does not prove</strong><ul>
      {lists.length > 0 && <li>A listing is a government decision about this IMO number. A ship can broadcast an IMO number that is not its own; check the official list.</li>}
      {[...keys].filter((k) => CAVEAT[k]).map((k) => <li key={k}>{CAVEAT[k]}</li>)}
      <li>None of this shows intent or wrongdoing by anyone. We do not name owners, managers or crews.</li>
    </ul></div>

    {st && <><h2>Score breakdown</h2>
      <p className="note">Score {st.score} of 100. Watch starts at {BANDS.watch} and Elevated indicators at {BANDS.elevated}, and both need at least 10 points from observed activity. Listings add no points. Gray bars are profile (age, flag, detentions); blue bars are observed activity. Weights fitted {st.fitted_on ?? "unknown"}; see <Link href="/methodology">methodology</Link>.</p>
      {reasons.length ? <div className="bars">{reasons.map((r) => <div key={r.key} className={`bar${r.profile ? " profile" : ""}`}><span>{r.label}</span><span className="t"><span style={{ width: `${Math.min(100, r.points)}%` }} /></span><span className="mono">{r.points}</span></div>)}</div> : <p className="dim">No points.</p>}
    </>}

    <h2>Evidence</h2>
    {gaps.length > 0 && <><h3>{EVENT.gap}s ({gaps.length})</h3><p className="note">{EVENT_NOTE.gap} Source: {SOURCE.gfw}.</p><div className="wrap"><table><thead><tr><th scope="col">Went dark</th><th scope="col">Reappeared</th><th scope="col">Hours</th><th scope="col">Distance</th></tr></thead><tbody>{gaps.map((e) => <tr key={e.id}><td className="mono">{dateTime(e.start_ts)}</td><td className="mono">{e.end_ts ? dateTime(e.end_ts) : "open"}</td><td className="mono">{n(e.details["hours"])?.toFixed(0) ?? ""}</td><td className="mono">{n(e.details["km"]) !== null ? `${Math.round(n(e.details["km"]) as number)} km` : ""}</td></tr>)}</tbody></table></div></>}
    {sts.length > 0 && <><h3>{EVENT.sts}s ({sts.length})</h3><p className="note">{EVENT_NOTE.sts} Source: {SOURCE.openwaters}.</p><div className="wrap"><table><thead><tr><th scope="col">Start</th><th scope="col">Hours</th><th scope="col">With</th><th scope="col">Where</th></tr></thead><tbody>{sts.map((e) => { const c = e.counterparty_vessel_id ? counterparties.get(e.counterparty_vessel_id) : undefined; return <tr key={e.id}><td className="mono">{dateTime(e.start_ts)}</td><td className="mono">{n(e.details["hours"]) ?? ""}</td><td>{c ? <Link href={`/vessel/${c.imo}`}>{c.name ?? `IMO ${c.imo}`}</Link> : "unidentified tanker"}{e.details["counterparty_listed"] === true ? " (listed)" : ""}</td><td>{s(e.details["place_name"]) || STS_PLACE[s(e.details["place"])] || ""}{e.details["place"] === "hub" ? " (hotspot)" : ""}</td></tr>; })}</tbody></table></div></>}
    {loiter.length > 0 && <><h3>{EVENT.loiter} ({loiter.length})</h3><p className="note">{EVENT_NOTE.loiter} Source: {SOURCE.gfw}.</p><div className="wrap"><table><thead><tr><th scope="col">Start</th><th scope="col">Hours</th><th scope="col">Hotspot</th><th scope="col">From shore</th></tr></thead><tbody>{loiter.slice(0, 40).map((e) => <tr key={e.id}><td className="mono">{dateTime(e.start_ts)}</td><td className="mono">{n(e.details["hours"])?.toFixed(0) ?? ""}</td><td>{s(e.details["hub"])}</td><td className="mono">{n(e.details["shore_km"]) !== null ? `${Math.round(n(e.details["shore_km"]) as number)} km` : ""}</td></tr>)}</tbody></table></div>{loiter.length > 40 && <p className="note">Showing the latest 40 of {loiter.length}.</p>}</>}
    {draught.length > 0 && <><h3>{EVENT.draught_change}s ({draught.length})</h3><p className="note">{EVENT_NOTE.draught_change} Source: {SOURCE.openwaters}.</p><div className="wrap"><table><thead><tr><th scope="col">Reported</th><th scope="col">From</th><th scope="col">To</th></tr></thead><tbody>{draught.map((e) => <tr key={e.id}><td className="mono">{dateTime(e.start_ts)}</td><td className="mono">{n(e.details["from_m"])} m</td><td className="mono">{n(e.details["to_m"])} m</td></tr>)}</tbody></table></div></>}
    {f && (f.flagChanges + f.nameChanges > 0 || f.sharedImo) && <><h3>Identity changes in the past 12 months</h3><p className="note">{EVENT_NOTE.identity_change} The first row is the identity the ship had before. Source: {SOURCE.gfw}.</p>
      {f.sharedImo && <p>Two transmitters (MMSI {f.sharedImo.mmsis.join(" and ")}) broadcast this IMO number at the same time for {f.sharedImo.days} days.</p>}
      <div className="wrap"><table><thead><tr><th scope="col">From</th><th scope="col">Name</th><th scope="col">Flag</th><th scope="col">MMSI</th></tr></thead><tbody>{f.recentIdentities.map((i, k) => <tr key={k}><td className="mono">{date(i.from)}</td><td>{i.name ?? "not reported"}</td><td>{country(i.flag)}</td><td className="mono">{i.mmsi}</td></tr>)}</tbody></table></div></>}
    {!gaps.length && !sts.length && !loiter.length && !draught.length && !(f && f.flagChanges + f.nameChanges) && <p>No suspected events recorded in the past 12 months.</p>}

    {f && <><h2>Port calls</h2>
      <p>{f.portCalls} port calls recorded by Global Fishing Watch in the past 12 months.{f.longestNoPortDays ? ` Longest stretch without a recorded call while transmitting: ${f.longestNoPortDays} days.` : ""}</p>
      {f.recentCalls.length ? <><p className="note">Latest calls in Russia, Iran, Venezuela or North Korea. A voyage counts when the next call is in another country.</p><div className="wrap"><table><thead><tr><th scope="col">Arrived</th><th scope="col">Port</th><th scope="col">Country</th></tr></thead><tbody>{f.recentCalls.map((c, k) => <tr key={k}><td className="mono">{date(c.start)}</td><td>{c.port && !/^[A-Z]{3}-\d+$/.test(c.port) ? c.port.toLowerCase().replace(/\b\w/g, (x) => x.toUpperCase()) : "Unnamed anchorage"}</td><td>{c.countryName}</td></tr>)}</tbody></table></div></> : <p className="note">No calls in Russia, Iran, Venezuela or North Korea in the past 12 months.</p>}
    </>}

    <h2>Track and hotspots</h2>
    {pts.length || hubBoxes.length || trackEvents.length ? <TrackMap points={pts} events={trackEvents} hubs={hubBoxes} /> : <p className="dim">No live positions in the last 90 days and no hotspot loitering. Live positions cover only the monitored zones.</p>}
    <p className="note">Small blue dots are reported positions from the live zones over up to 90 days; nothing is drawn between them. Larger dots are suspected events (purple: AIS gap, where the ship was last heard; green: close meeting; pale green: hotspot loitering). Outlined areas are loitering hotspots where this ship spent time.</p>

    <h2>Lists and watchlists</h2>
    {lists.length ? <div className="wrap"><table><thead><tr><th scope="col">Sanctions list</th><th scope="col">Listed on</th><th scope="col">Reference</th></tr></thead><tbody>{listings.map((l) => <tr key={`${l.list_name}${l.list_ref}`}><td>{l.list_name}</td><td className="mono">{date(l.listed_on)}</td><td className="mono">{l.list_ref}</td></tr>)}</tbody></table></div> : <p>Not on any sanctions list we check (OFAC, UK, EU, Canada, Switzerland, UN).</p>}
    {watch.length > 0 && <><p className="note">Third-party watchlists are not sanctions. They add points to the score and are shown with their publisher.</p><ul>{watch.map((w, k) => <li key={k}>{WATCHLIST[w.source]?.name ?? w.source}{w.source === "ua_war_sanctions" ? (w.category === "shadow_fleet" ? ", as part of the shadow fleet" : ", as a vessel of interest") : ""}{w.since ? `, since ${w.since}` : ""}. Published by {WATCHLIST[w.source]?.by ?? "unknown"}.{w.url ? <> <a href={w.url} rel="noopener noreferrer">Source</a></> : null}</li>)}</ul></>}
    {f && f.detentions.length > 0 && <><p className="note">Port state detentions in the last 5 years (safety and pollution inspections):</p><ul>{f.detentions.map((x, k) => <li key={k}>{x.regime}, {x.date}</li>)}</ul></>}

    <h2>Identity history</h2>
    {history.length ? <div className="wrap"><table><thead><tr><th scope="col">From</th><th scope="col">Name</th><th scope="col">Flag</th><th scope="col">MMSI</th><th scope="col">Source</th></tr></thead><tbody>{history.map((i, k) => <tr key={k}><td className="mono">{date(i.observed_at)}</td><td>{i.name ?? "not reported"}</td><td>{country(i.flag)}</td><td className="mono">{i.mmsi ?? ""}</td><td>{SOURCE[i.source] ?? i.source}</td></tr>)}</tbody></table></div> : <p>No identity records.</p>}
    <p className="note"><a href="https://globalfishingwatch.org">Powered by Global Fishing Watch</a>. AIS: <a href="https://openwaters.io/ais/">Open Waters AIS</a>, Data: <a href="https://www.aishub.net">AISHub contributors</a>. Watchlists and detentions via <a href="https://www.opensanctions.org">OpenSanctions</a> (CC BY-NC 4.0). <Link href="/about">All sources</Link>.</p>
  </div>;
}
