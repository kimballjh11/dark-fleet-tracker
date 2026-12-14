import type { Metadata } from "next";
import { state, type State } from "../../lib/data";
import { ago, dateTime, ZONE } from "../../lib/labels";
export const metadata: Metadata = { title: "Status" };
export const dynamic = "force-dynamic";
const H = 3.6e6;
function Line({ label, s, maxHours, what }: { label: string; s: State | undefined; maxHours: number; what: string }) {
  const t = s?.last_success_at, late = !t || Date.now() - Date.parse(t) > maxHours * H;
  return <tr><th scope="row">{label}</th><td className={late ? "warn" : ""}>{t ? `Updated ${ago(t)}` : "Never updated"}{late ? ` · later than expected (every ${maxHours < 1 ? `${Math.round(maxHours * 60)} minutes` : `${maxHours} hours`} or so)` : ""}</td><td className="mono dim">{dateTime(t)}</td><td className="dim">{what}</td></tr>;
}
export default async function Page() {
  const s = await state().catch(() => [] as State[]), get = (k: string) => s.find((x) => x.source === k);
  const zones = s.filter((x) => x.source.startsWith("openwaters:"));
  const fresh = zones.some((x) => x.last_success_at && Date.now() - Date.parse(x.last_success_at) < 30 * 60000);
  const scores = get("detectors"), scoresLate = !scores?.last_success_at || Date.now() - Date.parse(scores.last_success_at) > 36 * H;
  return <div className="page"><h1>Status</h1>
    <p>{fresh ? "Live positions are current." : "Live positions have not updated in 30 minutes. Scores, listings and history remain available."} {scoresLate ? "Scores are more than 36 hours old: the daily job may have failed." : `Scores were updated ${ago(scores?.last_success_at)}.`}</p>
    <div className="wrap"><table><thead><tr><th scope="col">What</th><th scope="col">State</th><th scope="col">Last success</th><th scope="col">Notes</th></tr></thead><tbody>
      <Line label="Scores and events" s={scores} maxHours={36} what="Daily job: Global Fishing Watch events, watchlists, detectors and scores." />
      <Line label="Sanctions lists" s={get("ofac_sdn")} maxHours={36} what="OFAC, UK, EU, Canada, Switzerland and UN lists, downloaded daily." />
      {zones.map((z) => { const zone = z.source.slice("openwaters:".length); return <Line key={z.source} label={`Live positions: ${ZONE[zone] ?? zone}`} s={z} maxHours={0.5} what={z.rows_ingested ? `${z.rows_ingested.toLocaleString("en")} position reports received so far.` : "No tankers received yet: no shore receiver here feeds our source."} />; })}
      <Line label="Database size check" s={get("database")} maxHours={36} what="Warns when storage passes 70 percent of the free plan." />
    </tbody></table></div>
    <p className="note">A zone with no positions has no tankers within receiver range. It does not mean no tankers are there.</p></div>;
}
