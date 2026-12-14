/**
 * Indicator features for one tanker, measured as of a date. The same code scores ships today and rebuilds
 * what a ship looked like on the day before it was first sanctioned, which is how the weights are fitted.
 */
import { buildYear, type BuildYear } from "./age.js";
import { identityChanges } from "./detect.js";
import type { GfwEvent, GfwIdentity, Segment } from "./gfw.js";
import { hubAt, type Hub } from "./hubs.js";
import { countryName, EXPOSED_PORT_COUNTRIES, flagTier, iso2, type Detention, type FlagTier, type WatchEntry } from "./reference.js";

export const F = {
  windowDays: 365, detentionYears: 5, sharedImoMinDays: 30, sharedImoMinPositions: 200,
  offshoreKm: 20, minPortConfidence: 3, noPortCapDays: 180, exportCap: 12, oceanGoingM: 120, oceanGoingGt: 5000,
} as const;
const DAY = 864e5;

/** Model features, in a fixed order. Counts are log-scaled or capped so no single behavior dominates. */
export const FEATURES = [
  "age15", "age20", "flag_false", "flag_black", "flag_grey", "flag_ru", "flag_mismatch", "flag_changes", "name_changes", "shared_imo",
  "exports_ru", "exports_sanctioned", "gaps", "gap_days", "hub_days", "offshore_days", "no_port", "detentions",
] as const;
export type Feature = (typeof FEATURES)[number];

export interface VesselInput {
  imo: string; flag: string | null; lengthM?: number | null | undefined; publishedBuildYear?: number | null | undefined;
  identity?: GfwIdentity | undefined; events?: readonly GfwEvent[] | undefined;
  detentions?: readonly Detention[] | undefined; watch?: readonly WatchEntry[] | undefined;
}
export interface PortCall { country: string; countryName: string; port: string | null; start: string; end: string }
export interface Facts {
  built: BuildYear | null; age: number | null; oceanGoing: boolean;
  flag: string | null; flagName: string; flagTier: FlagTier; registryFlag: string | null; tonnage: number | null;
  flagChanges: number; nameChanges: number; mmsiChanges: number; recentIdentities: { from: string; name: string | null; flag: string | null; mmsi: string }[];
  sharedImo: { mmsis: string[]; days: number } | null;
  calls: Partial<Record<keyof typeof EXPOSED_PORT_COUNTRIES, number>>; exports: Partial<Record<keyof typeof EXPOSED_PORT_COUNTRIES, number>>;
  recentCalls: PortCall[]; portCalls: number;
  gaps: number; gapDays: number; lastGap: string | null;
  hubDays: number; hubs: { id: string; name: string; days: number }[]; offshoreDays: number;
  longestNoPortDays: number | null; detentions: Detention[]; watch: WatchEntry[];
}
export interface FeatureResult { x: Record<Feature, number>; facts: Facts }

const inWindow = (t: string, from: number, to: number): boolean => { const v = Date.parse(t); return v >= from && v < to; };

/** Segment active at a time, or the latest one that started before it. */
function segmentAt(segs: readonly Segment[], t: number): Segment | undefined {
  let best: Segment | undefined;
  for (const s of segs) if (Date.parse(s.from) <= t && (!best || s.from > best.from)) best = s;
  return best;
}

/** Two transmitters claiming one IMO number at the same time, each with real traffic. */
export function sharedImo(segs: readonly Segment[], asOf: number): { mmsis: string[]; days: number } | null {
  const since = asOf - 2 * F.windowDays * DAY;
  let best: { mmsis: string[]; days: number } | null = null;
  for (let i = 0; i < segs.length; i++) for (let j = i + 1; j < segs.length; j++) {
    const a = segs[i] as Segment, b = segs[j] as Segment;
    if (a.mmsi === b.mmsi || a.positions < F.sharedImoMinPositions || b.positions < F.sharedImoMinPositions) continue;
    const from = Math.max(Date.parse(a.from), Date.parse(b.from), since), to = Math.min(Date.parse(a.to), Date.parse(b.to), asOf), days = (to - from) / DAY;
    if (days >= F.sharedImoMinDays && (!best || days > best.days)) best = { mmsis: [a.mmsi, b.mmsi], days: Math.round(days) };
  }
  return best;
}

export function features(v: VesselInput, asOf: number, hubs?: (lat: number, lon: number, imo: string) => Hub | undefined): FeatureResult {
  const from = asOf - F.windowDays * DAY, segs = v.identity?.segments ?? [], ev = v.events ?? [];
  const hubOf = hubs ?? ((lat: number, lon: number, imo: string) => hubAt(lat, lon, imo));
  const built = buildYear(v.imo, v.publishedBuildYear), age = built ? new Date(asOf).getUTCFullYear() - built.year : null;
  const seg = segmentAt(segs, asOf), flag = iso2(seg?.flag) ?? iso2(v.flag), tier = flagTier(flag);
  const reg = [...(v.identity?.registry ?? [])].sort((a, b) => (b.to ?? "").localeCompare(a.to ?? ""))[0];
  const registryFlag = iso2(reg?.flag);
  const id = identityChanges(segs.filter((s) => Date.parse(s.from) < asOf), asOf);
  // Identities that began in the window, plus the one before them, so a change shows what it changed from.
  const began = segs.filter((s) => Date.parse(s.from) < asOf), first = began.findIndex((s) => Date.parse(s.from) >= from);
  const recentIdentities = (first < 0 ? [] : began.slice(Math.max(0, first - 1))).map((s) => ({ from: s.from, name: s.name, flag: iso2(s.flag), mmsi: s.mmsi }));
  const shared = sharedImo(segs, asOf);

  const ports = ev.filter((e) => e.type === "port_visit" && inWindow(e.start, from, asOf) && (e.confidence ?? 0) >= F.minPortConfidence).sort((a, b) => a.start.localeCompare(b.start));
  // An export voyage is a call in an exposed country whose next recorded call is in another country.
  // Ships that shuttle between ports of one country (coastal and bunkering trade) do not count.
  const calls: Facts["calls"] = {}, exports: Facts["exports"] = {}, recentCalls: PortCall[] = [];
  ports.forEach((p, i) => {
    const c = iso2(p.country);
    if (!c || !(c in EXPOSED_PORT_COUNTRIES)) return;
    const k = c as keyof typeof EXPOSED_PORT_COUNTRIES, next = ports[i + 1], nc = iso2(next?.country);
    calls[k] = (calls[k] ?? 0) + 1;
    if (next && nc && nc !== c) exports[k] = (exports[k] ?? 0) + 1;
    recentCalls.push({ country: c, countryName: countryName(c), port: p.port ?? null, start: p.start, end: p.end });
  });
  const gaps = ev.filter((e) => e.type === "gap" && e.intentional !== false && inWindow(e.start, from, asOf));
  const gapDays = gaps.reduce((t, e) => t + e.hours, 0) / 24;
  let hubDays = 0, offshoreDays = 0;
  const hubTally = new Map<string, { id: string; name: string; days: number }>();
  for (const e of ev) {
    if (e.type !== "loitering" || !inWindow(e.start, from, asOf) || e.lat === null || e.lon === null) continue;
    const h = hubOf(e.lat, e.lon, v.imo), d = Math.min(e.hours, (asOf - Date.parse(e.start)) / 36e5) / 24;
    if (h) { hubDays += d; const t = hubTally.get(h.id) ?? { id: h.id, name: h.name, days: 0 }; t.days += d; hubTally.set(h.id, t); }
    else if ((e.shoreKm ?? 0) >= F.offshoreKm) offshoreDays += d;
  }
  // Longest stretch without a port call, counted only while the ship was transmitting AIS.
  const active = segs.filter((s) => Date.parse(s.to) > from && Date.parse(s.from) < asOf);
  let longest: number | null = null;
  if (active.length) {
    const start = Math.max(from, Math.min(...active.map((s) => Date.parse(s.from)))), end = Math.min(asOf, Math.max(...active.map((s) => Date.parse(s.to))));
    let prev = start;
    longest = 0;
    for (const p of ports) { longest = Math.max(longest, (Date.parse(p.start) - prev) / DAY); prev = Math.max(prev, Date.parse(p.end)); }
    longest = Math.round(Math.max(longest, (end - prev) / DAY));
  }
  const detentions = (v.detentions ?? []).filter((d) => { const t = Date.parse(d.date); return t < asOf && t >= asOf - F.detentionYears * 365.25 * DAY; }).sort((a, b) => b.date.localeCompare(a.date));
  // Coastal and river-sea tankers mostly work domestic trade; size is judged by length, or by tonnage when length is unknown.
  const oceanGoing = v.lengthM ? v.lengthM >= F.oceanGoingM : (reg?.gt ?? 0) >= F.oceanGoingGt;
  const exportsOther = (exports.IR ?? 0) + (exports.VE ?? 0) + (exports.KP ?? 0);

  const x: Record<Feature, number> = {
    age15: age !== null && age >= 15 ? 1 : 0,
    age20: age !== null && age >= 20 ? 1 : 0,
    flag_false: tier === "no_registry" || tier === "false_flag_prone" ? 1 : 0,
    flag_black: tier === "paris_black" ? 1 : 0,
    // Russia sits on the Paris MoU grey list; it gets its own feature so its weight is visible on its own.
    flag_grey: tier === "paris_grey" && flag !== "RU" ? 1 : 0,
    flag_ru: flag === "RU" && oceanGoing ? 1 : 0,
    flag_mismatch: registryFlag && flag && registryFlag !== flag ? 1 : 0,
    flag_changes: Math.min(3, id.flags),
    name_changes: Math.min(3, id.names),
    shared_imo: shared ? 1 : 0,
    exports_ru: Math.log1p(Math.min(F.exportCap, exports.RU ?? 0)),
    exports_sanctioned: Math.log1p(Math.min(F.exportCap, exportsOther)),
    gaps: Math.log1p(gaps.length),
    gap_days: Math.log1p(gapDays),
    hub_days: Math.log1p(hubDays),
    offshore_days: Math.log1p(offshoreDays),
    no_port: longest === null ? 0 : Math.min(longest, F.noPortCapDays) / 30,
    detentions: Math.min(3, detentions.length),
  };
  return {
    x,
    facts: {
      built, age, oceanGoing, flag, flagName: countryName(flag), flagTier: tier, registryFlag, tonnage: reg?.gt ?? null,
      flagChanges: id.flags, nameChanges: id.names, mmsiChanges: id.mmsis, recentIdentities, sharedImo: shared,
      calls, exports, recentCalls: recentCalls.slice(-8).reverse(), portCalls: ports.length,
      gaps: gaps.length, gapDays: +gapDays.toFixed(1), lastGap: gaps.map((g) => g.start).sort().at(-1) ?? null,
      hubDays: +hubDays.toFixed(1), hubs: [...hubTally.values()].map((h) => ({ ...h, days: +h.days.toFixed(1) })).sort((a, b) => b.days - a.days), offshoreDays: +offshoreDays.toFixed(1),
      longestNoPortDays: longest, detentions, watch: [...(v.watch ?? [])],
    },
  };
}
