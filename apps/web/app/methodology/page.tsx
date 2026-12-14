import type { Metadata } from "next";
import Link from "next/link";
import hubsFile from "../../../../packages/core/src/hubs.json";
import fitted from "../../../../packages/core/src/weights.json";
export const metadata: Metadata = { title: "Methodology" };

interface Fitted {
  generated_at: string; scale: number; weights: Record<string, number>; bands: { elevated: number; watch: number };
  validation: { positives: number; negatives: number; negatives_left_out_watchlisted: number; cv_auc: number;
    time_split: { test_from: string; test_positives: number; auc: number; flagged_watch_or_above_before_listing: string; unlisted_flagged_share: number };
    today: { listed: number; unlisted: number; unlisted_elevated: number; unlisted_watch: number }; watchlist_check: { base_rate: number; top50: number; top100: number; top200: number };
    pre_listing_scores: { listed_median: number; listed_p25: number; unlisted_median: number; unlisted_p90: number } };
}
const W = fitted as unknown as Fitted, V = W.validation, hubs = (hubsFile as unknown as { hubs: { sar: unknown }[] }).hubs;
const pts = (...f: string[]): string => f.map((k) => Math.round((W.weights[k] ?? 0) * W.scale * 10) / 10).join(" / ");
const pct = (x: number): string => `${Math.round(x * 100)}%`;
const [early, tested] = V.time_split.flagged_watch_or_above_before_listing.split("/").map(Number) as [number, number];
const ROWS: [string, string, string, string][] = [
  ["Age", "15 years or older / 20 years or older. Published build year where known, otherwise estimated from the IMO number.", "OpenSanctions maritime data; IMO number", pts("age15", "age20")],
  ["Flag", "Flag often claimed falsely or from a state with no international registry / Paris MoU black list / Russian flag on an ocean-going tanker / Paris MoU grey list", "IMO, Paris MoU 2025 list, Global Fishing Watch", pts("flag_false", "flag_black", "flag_ru", "flag_grey")],
  ["Identity changes", "Each flag change / each name change in 12 months (up to 3) / one IMO number used by two transmitters at once", "Global Fishing Watch identity", pts("flag_changes", "name_changes", "shared_imo")],
  ["Voyages from Russian ports", "A call at a Russian port whose next call is in another country. Points grow with the logarithm of the count, capped at 12.", "Global Fishing Watch port visits", pts("exports_ru")],
  ["Voyages from Iran, Venezuela or North Korea", "The same, for ports in these countries. Set no lower than Russian voyages (judgment, see below).", "Global Fishing Watch port visits", pts("exports_sanctioned")],
  ["AIS gaps", "Gaps of 12 hours or more that Global Fishing Watch marks as likely intentional: count / total days", "Global Fishing Watch", pts("gaps", "gap_days")],
  ["Loitering in hotspots", "Days loitering inside a hotspot (logarithm)", "Global Fishing Watch loitering", pts("hub_days")],
  ["Other offshore loitering", "Days loitering 20 km or more from shore, outside hotspots (logarithm)", "Global Fishing Watch loitering", pts("offshore_days")],
  ["No port calls", "Longest stretch without a port call while transmitting, per 30 days, capped at 180 days", "Global Fishing Watch", pts("no_port")],
  ["Port state detentions", "Each detention in 5 years (up to 3)", "Tokyo, Black Sea and Abuja MoU via OpenSanctions", pts("detentions")],
  ["Close meetings", "Each meeting alongside another large tanker at low speed away from berths in the past 90 days; more if the other ship is listed (cap 24)", "Open Waters AIS, live zones only", "6 / +14 (fixed)"],
  ["Draught change at sea", "Reported draught changes of 1.5 m or more far from port (cap 12). Recorded since December 14, 2026, so events appear once ships have a few days of reports.", "Open Waters AIS", "6 (fixed)"],
  ["Third-party watchlists", "Named as shadow fleet / as a vessel of interest in the War & Sanctions catalogue / banned from Paris MoU ports", "Defence Intelligence of Ukraine; Paris MoU; via OpenSanctions", "25 / 10 / 10 (fixed)"],
];

export default function Page() {
  return <div className="page"><h1>Methodology</h1>
    <p>This site answers two questions about tankers: is the ship on a sanctions list, and does its record look like the records of tankers that were later sanctioned? The first is a fact with a date. The second is a prompt to look closer, never a finding.</p>

    <h2>The four bands</h2>
    <ul className="bands">
      <li className="listed"><strong className="band listed">◆ Listed</strong><p>The IMO number is on at least one of the OFAC, UK, EU, Canadian, Swiss or UN lists. A fact, with its date.</p></li>
      <li className="elevated"><strong className="band elevated">▲ Elevated indicators</strong><p>Not listed, with a score of {W.bands.elevated} or more. That is as high as the typical sanctioned tanker scored on the day before its first listing.</p></li>
      <li className="watch"><strong className="band watch">● Watch</strong><p>Not listed, with a score of {W.bands.watch} or more, the level three in four sanctioned tankers reached before listing.</p></li>
      <li className="normal"><strong className="band normal">Normal</strong><p>Everything else. A low score is not a clean bill of health.</p></li>
    </ul>
    <p>Both unlisted bands also need at least 10 points from observed activity, such as voyages, loitering, identity changes or meetings. Age, flag and detentions describe a ship&apos;s profile; on their own they never put a ship in a band.</p>

    <h2>How the score is built</h2>
    <p>Earlier versions added points mainly for things that happen after a listing, so the map mostly showed ships already sanctioned. The score now learns from the months <em>before</em> a listing.</p>
    <ol className="steps">
      <li><strong>Rebuild</strong><p>We rebuilt each of {V.positives} tankers first listed between mid-2025 and late 2026 as it looked the day before its first listing, using only data from the 12 months before that day, and hotspots drawn only from listings and loitering known by then.</p></li>
      <li><strong>Compare</strong><p>We compared them with {V.negatives.toLocaleString("en")} unlisted tankers measured on the same dates, leaving out the {V.negatives_left_out_watchlisted} unlisted ships named on third-party watchlists, because those lists overlap with sanctions decisions.</p></li>
      <li><strong>Fit</strong><p>A logistic regression, whose weights cannot go below zero, sets the points for each indicator.</p></li>
    </ol>
    <p><strong>Being listed adds nothing to the score.</strong></p>
    <div className="callout">
      <p><strong>Three kinds of points are set by judgment rather than fitted</strong>, and say so:</p>
      <ul>
        <li>Watchlists (they overlap with sanctions decisions, so fitting them would be circular)</li>
        <li>Close meetings and draught changes (our live data does not reach back far enough)</li>
      </ul>
      <p>Few tankers called in Iran, Venezuela or North Korea before listing, so voyages from those ports get at least the weight of voyages from Russia.</p>
    </div>
    <div className="wrap bleed"><table className="score"><thead><tr><th scope="col">Indicator</th><th scope="col">What counts</th><th scope="col">Source</th><th scope="col" className="pts">Points</th></tr></thead><tbody>{ROWS.map((r) => <tr key={r[0]}><td>{r[0]}</td><td>{r[1]}</td><td>{r[2]}</td><td className="mono pts">{r[3]}</td></tr>)}</tbody></table></div>
    <p className="note">Points per unit, fitted {W.generated_at.slice(0, 10)}. Scores are capped at 100. A zero means the indicator did not help tell future listings apart in our data: AIS gaps, for example, were as common among unlisted tankers as among tankers about to be listed.</p>

    <h2>How well it works</h2>
    <div className="wrap"><table><thead><tr><th scope="col">Test</th><th scope="col">Result</th></tr></thead><tbody>
      <tr><td>Cross-validated ranking: how often a tanker about to be listed outranks an unlisted one (50% is chance)</td><td className="mono">{pct(V.cv_auc)}</td></tr>
      <tr><td>Forecast test: fitted only on earlier listings, scored on the {V.time_split.test_positives} tankers listed from {V.time_split.test_from}</td><td className="mono">{pct(V.time_split.auc)}</td></tr>
      <tr><td>Of those {tested}, how many reached Watch level or above before they were listed, with band cutoffs also set from earlier listings only and the activity rule applied. Watchlist points are left out, because the catalogue does not say when it named a ship</td><td className="mono">{early} of {tested}</td></tr>
      <tr><td>Unlisted tankers measured on the same dates that reached Watch level or above in the same test</td><td className="mono">{pct(V.time_split.unlisted_flagged_share)}</td></tr>
      <tr><td>Outside check: share of the 50 / 100 / 200 highest-scoring unlisted tankers named in the War & Sanctions catalogue, against {pct(V.watchlist_check.base_rate)} of all unlisted tankers. For this check the model is fitted again with the catalogue&apos;s unlisted ships kept in training as ordinary unlisted tankers, so the catalogue plays no part in it</td><td className="mono">{pct(V.watchlist_check.top50)} / {pct(V.watchlist_check.top100)} / {pct(V.watchlist_check.top200)}</td></tr>
      <tr><td>Today: unlisted tankers in Elevated indicators / Watch, of {V.today.unlisted.toLocaleString("en")}</td><td className="mono">{V.today.unlisted_elevated} / {V.today.unlisted_watch}</td></tr>
    </tbody></table></div>
    <p>The score learns what sanctioning governments chose to target, and recent listings focus on tankers in Russian oil trade. It is therefore better at finding ships like those than at finding every kind of evasion. It will miss ships that keep a clean profile, and it will flag some old tankers in lawful trade. The forecast test shows that {tested - early} of {tested} tankers listed recently would not have been flagged in advance.</p>

    <h2>Loitering hotspots</h2>
    <p>A hotspot is an area of 0.25 degree squares where at least four different sanctioned tankers loitered (Global Fishing Watch loitering events) in the past 24 months, joined with neighbouring squares. There are {hubs.length}. A square that qualifies only because of a ship&apos;s own loitering does not count for that ship. Each hotspot shows satellite radar detections from Global Fishing Watch for the last six months, and the share that matched no AIS broadcast. Hotspots describe places, not ships: many lawful ships wait in the same areas.</p>

    <h2>Close meetings</h2>
    <p>Two tankers of 150 m or more within about 200 m of each other, both under 2 knots, for at least 2 hours, and more than 3 nautical miles from any port or oil terminal. This only works inside the live zones, where we receive positions every 10 minutes. Meetings are tagged by place: in a hotspot, near a port, or in open sea.</p>

    <h2>Coverage limits</h2>
    <p>Live positions come from shore receivers that reach tens of miles. The Red Sea zones have no tankers because no receiver there feeds our source. Global Fishing Watch events run several days behind, and its port visits depend on AIS: a ship that switches AIS off in port leaves no visit. Build years are estimated from the IMO number for most ships, usually within two years.</p>

    <h2>Sanctions matching</h2>
    <p>Matches use the IMO number only, against OFAC, UK, EU, Canadian, Swiss and UN lists, downloaded daily. A ship can broadcast an IMO number that is not its own. Lists change; check the official source. Third-party watchlists and port detentions are never shown as listings.</p>

    <h2>Ethics</h2>
    <p>We do not name owners, managers or crews. We do not say that any unlisted ship has done anything wrong, and every vessel page states what its evidence does not prove. No track download is offered. The code that writes every sentence on this site is a fixed template; no language model writes text. <Link href="/about">Sources and credits</Link>.</p>
  </div>;
}
