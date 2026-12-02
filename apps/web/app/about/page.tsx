import type { Metadata } from "next";
export const metadata: Metadata = { title: "About" };
export default function Page() {
  return <div className="page"><h1>About</h1><p>Dark Fleet Tracker is a noncommercial project by Kimball Hansen. It shows which tankers in seven monitored zones are on sanctions lists, and which show unusual activity worth a closer look. It is not for navigation, compliance screening or enforcement.</p><h2>Sources and credits</h2><ul>
    <li><a href="https://globalfishingwatch.org">Powered by Global Fishing Watch</a> (CC BY-NC 4.0): identity history and AIS gaps.</li>
    <li><a href="https://openwaters.io/ais/">Open Waters AIS</a>: positions. Data: <a href="https://www.aishub.net">AISHub contributors</a>. Historical tracks may include aisstream.io. Contains information from the <a href="https://openwaters.io/ais/">Open Waters AIS volunteer database</a>, available under the <a href="https://opendatacommons.org/licenses/odbl/1-0/">Open Database License</a>.</li>
    <li>Source: Fintraffic / digitraffic.fi, license CC 4.0 BY. Data delivered by BarentsWatch. Contains data under the Norwegian licence for Open Government data (NLOD) distributed by the Norwegian Coastal Administration.</li>
    <li>US Treasury OFAC SDN list (public domain). UK, EU, Canada, Switzerland and UN listings via <a href="https://www.opensanctions.org">OpenSanctions</a> (CC BY-NC 4.0).</li>
    <li>Land and ports: Natural Earth (public domain).</li></ul><p>This site uses no tracking or analytics.</p></div>;
}
