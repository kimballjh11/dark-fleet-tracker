import type { Metadata } from "next";
import Link from "next/link";
import VesselTable from "../../components/VesselTable";
import { allVessels } from "../../lib/data";
export const metadata: Metadata = { title: "Vessels" };
export const revalidate = 300;
export default async function Page() {
  const rows = await allVessels().catch(() => null);
  return <div className="page wide">
    <nav className="crumbs" aria-label="Breadcrumb"><Link href="/">Map</Link> › <span aria-current="page">Vessels</span></nav>
    <h1>All monitored tankers</h1>
    <p>Every tanker we score, with its band and main reasons. Listings are facts; everything else is an indicator with other possible explanations. <Link href="/methodology">How scores work</Link>.</p>
    {rows ? <VesselTable rows={rows.map((r) => ({ imo: r.imo, name: r.name, flag: r.flag, band: r.band, score: Number(r.score), chips: r.chips ?? [], ts: r.ts, zone: r.zone }))} /> : <p role="alert">Data is temporarily unavailable.</p>}
  </div>;
}
