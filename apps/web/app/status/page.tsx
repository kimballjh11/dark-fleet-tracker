import type { Metadata } from "next";
import { state } from "../../lib/data";
import { dateTime } from "../../lib/labels";
export const metadata: Metadata = { title: "Status" };
export const dynamic = "force-dynamic";
export default async function Page() {
  const s = await state(), live = s.filter((x) => x.source.startsWith("openwaters:")), fresh = live.some((x) => x.last_success_at && Date.now() - Date.parse(x.last_success_at) < 30 * 60000);
  return <div className="page"><h1>Status</h1><p>{fresh ? "Live AIS polling is current." : "Degraded: live AIS has not updated in 30 minutes. Sanctions and Global Fishing Watch data remain available."}</p><div className="wrap"><table><thead><tr><th scope="col">Source</th><th scope="col">Last success</th><th scope="col">Rows stored</th></tr></thead><tbody>{s.map((x) => <tr key={x.source}><td>{x.source}</td><td className="mono">{dateTime(x.last_success_at)}</td><td className="mono">{x.rows_ingested}</td></tr>)}</tbody></table></div><p className="note">A zone with zero rows has no tankers within receiver range. It does not mean no tankers are there.</p></div>;
}
