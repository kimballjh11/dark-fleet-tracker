/**
 * Indicator score, 0 to 100. Fitted weights come from weights.json (written by scripts/fit_weights.ts; do not edit by hand).
 * Listings never add points: Listed is a separate, factual band.
 */
import type { Facts, Feature, FeatureResult } from "./features.js";
import fitted from "./weights.json" with { type: "json" };
import { WATCHLISTS, type WatchEntry } from "./reference.js";

export interface Weights {
  generated_at: string | null; scale: number; intercept: number; weights: Record<Feature, number>;
  bands: { elevated: number; watch: number }; validation: Record<string, unknown>;
}
export const WEIGHTS = fitted as unknown as Weights;

/** Observed activity, as opposed to profile (age, flag, detentions). Both bands need some of it: a profile alone flags no ship. */
export const PROFILE_GROUPS: readonly Group[] = ["age", "flag", "detentions"];
export const BAND_RULES = { minActivity: 10 } as const;
/** Points that are set by judgment, not fitted: the data does not reach back far enough, or the source overlaps with sanctions lists. */
export const FIXED = { stsMeeting: 6, stsWithListed: 14, stsCap: 24, draughtChange: 6, draughtCap: 12, gurShadow: 25, gurOther: 10, parisBanned: 10 } as const;

/** Display groups. Each fitted feature belongs to exactly one. */
export const GROUPS = {
  age: { label: "Vessel age", features: ["age15", "age20"] },
  flag: { label: "Flag", features: ["flag_false", "flag_black", "flag_grey", "flag_ru", "flag_mismatch"] },
  identity: { label: "Identity changes", features: ["flag_changes", "name_changes", "shared_imo"] },
  exports_ru: { label: "Voyages from Russian ports", features: ["exports_ru"] },
  exports_sanctioned: { label: "Voyages from Iran, Venezuela or North Korea", features: ["exports_sanctioned"] },
  gaps: { label: "AIS gaps", features: ["gaps", "gap_days"] },
  hub: { label: "Loitering in hotspots", features: ["hub_days"] },
  offshore: { label: "Loitering offshore", features: ["offshore_days"] },
  no_port: { label: "Long stretches without a port call", features: ["no_port"] },
  detentions: { label: "Port state detentions", features: ["detentions"] },
} as const satisfies Record<string, { label: string; features: readonly Feature[] }>;
export const EXTRA = { sts: "Close meetings with other tankers", draught: "Draught change at sea", watchlists: "Third-party watchlists" } as const;
export type Group = keyof typeof GROUPS | keyof typeof EXTRA;
export const GROUP_LABEL: Record<Group, string> = { ...Object.fromEntries(Object.entries(GROUPS).map(([k, g]) => [k, g.label])), ...EXTRA } as Record<Group, string>;

export interface Live { sts: number; stsWithListed: number; draughtChanges: number }
export interface Reason { key: Group; points: number; text: string; chip: string }
export interface Scored { score: number; activity: number; band: "listed" | "elevated" | "watch" | "normal"; points: Partial<Record<Group, number>>; reasons: Reason[] }

const r1 = (n: number): number => Math.round(n * 10) / 10;
const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
const day = (s: string | null | undefined): string => (s ? s.slice(0, 10) : "unknown date");
/** GFW names some anchorages by code (for example "RUS-448"); show those as unnamed. */
export const portName = (p: string | null | undefined): string => (!p || /^[A-Z]{3}-\d+$/.test(p) ? "an unnamed anchorage" : p.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()));

/** Plain-language sentence and short chip for a group, from the facts. Templates only: no model writes text. */
export function explain(key: Group, f: Facts, live: Live): { text: string; chip: string } {
  switch (key) {
    case "age": return { text: `Built in ${f.built?.year}${f.built?.source === "estimated" ? " (estimated from its IMO number)" : ""}, so about ${f.age} years old. Most tankers in the shadow fleet are 15 years old or more.`, chip: `${f.age} years old` };
    case "flag": {
      const t = f.flagTier, n = f.flagName;
      const base = f.flag === "RU" ? "Flies the flag of Russia. Many tankers in Russian oil trade moved to the Russian flag in 2025 and 2026."
        : t === "no_registry" ? `Flies the flag of ${n}, a state that told the IMO it runs no international ship registry.`
        : t === "false_flag_prone" ? `Flies the flag of ${n}, which the IMO reports is often claimed falsely.`
        : t === "paris_black" ? `Flies the flag of ${n}, on the Paris MoU black list for port inspection results.`
        : t === "paris_grey" ? `Flies the flag of ${n}, on the Paris MoU grey list for port inspection results.` : "";
      const mm = f.registryFlag && f.flag && f.registryFlag !== f.flag ? ` Its broadcast flag (${f.flag}) differs from the flag in registry records (${f.registryFlag}).` : "";
      return { text: (base + mm).trim(), chip: f.flag === "RU" ? "Russian flag" : t === "no_registry" || t === "false_flag_prone" ? "False-flag-prone flag" : t === "paris_black" ? "Black-list flag" : t === "paris_grey" ? "Grey-list flag" : "Flag mismatch" };
    }
    case "identity": {
      const parts = [f.flagChanges ? plural(f.flagChanges, "flag change") : "", f.nameChanges ? plural(f.nameChanges, "name change") : ""].filter(Boolean).join(" and ");
      const sh = f.sharedImo ? ` Two transmitters (MMSI ${f.sharedImo.mmsis.join(" and ")}) used its IMO number at the same time for ${f.sharedImo.days} days.` : "";
      return { text: `${parts ? `${parts[0]?.toUpperCase()}${parts.slice(1)} in the past 12 months.` : ""}${sh}`.trim(), chip: f.sharedImo ? "IMO used twice" : `${f.flagChanges + f.nameChanges} identity changes` };
    }
    case "exports_ru": {
      const last = f.recentCalls.find((c) => c.country === "RU"), n = f.exports.RU ?? 0;
      return { text: `Sailed from a Russian port to a port in another country ${plural(n, "time")} in the past 12 months${last ? ` (latest Russian call: ${portName(last.port)}, ${day(last.start)})` : ""}. Trade in Russian oil can be lawful under the G7 price cap.`, chip: `Voyages from Russia ×${n}` };
    }
    case "exports_sanctioned": {
      const n = (f.exports.IR ?? 0) + (f.exports.VE ?? 0) + (f.exports.KP ?? 0), last = f.recentCalls.find((c) => c.country !== "RU");
      const where = (["IR", "VE", "KP"] as const).filter((c) => f.exports[c]).map((c) => ({ IR: "Iran", VE: "Venezuela", KP: "North Korea" })[c]).join(" and ");
      return { text: `Sailed from ${where} to a port in another country ${plural(n, "time")} in the past 12 months${last ? ` (latest call there: ${portName(last.port)}, ${day(last.start)})` : ""}.`, chip: `Voyages from ${where}` };
    }
    case "gaps": return { text: `Went dark ${plural(f.gaps, "time")} in the past 12 months, ${r1(f.gapDays)} days in total, in gaps Global Fishing Watch flags as likely intentional.`, chip: `Dark ×${f.gaps}` };
    case "hub": return { text: `Spent ${r1(f.hubDays)} days loitering at ${f.hubs.map((h) => h.name).slice(0, 2).join(" and ")}, ${f.hubs.length > 1 ? "areas" : "an area"} where several sanctioned tankers have waited.`, chip: `Hotspot loitering ${Math.round(f.hubDays)} d` };
    case "offshore": return { text: `Spent ${r1(f.offshoreDays)} days loitering at sea, 20 km or more from shore.`, chip: `Offshore loitering ${Math.round(f.offshoreDays)} d` };
    case "no_port": return { text: `Went ${f.longestNoPortDays} days without a recorded port call while transmitting AIS.`, chip: `${f.longestNoPortDays} d without port` };
    case "detentions": { const d = f.detentions[0]; return { text: `Detained after port state safety inspections ${plural(f.detentions.length, "time")} in 5 years${d ? ` (latest ${d.regime}, ${d.date})` : ""}.`, chip: `Detained ×${f.detentions.length}` }; }
    case "sts": return { text: `Lay alongside another large tanker at low speed ${plural(live.sts, "time")} in the live zones${live.stsWithListed ? `, ${live.stsWithListed} of them with a sanctioned tanker` : ""}.`, chip: live.stsWithListed ? "Met a listed tanker" : `Close meetings ×${live.sts}` };
    case "draught": return { text: `Reported a draught change of 1.5 m or more far from any port ${plural(live.draughtChanges, "time")}, a possible sign of cargo moved at sea.`, chip: "Draught change at sea" };
    case "watchlists": {
      const parts = f.watch.map((w) => w.source === "ua_war_sanctions"
        ? `Named in the ${WATCHLISTS.ua_war_sanctions.name}${w.category === "shadow_fleet" ? " as part of the shadow fleet" : ""}, published by ${WATCHLISTS.ua_war_sanctions.publisher}.`
        : `Banned from Paris MoU ports${w.since ? ` since ${w.since}` : ""} after safety findings.`);
      return { text: parts.join(" "), chip: f.watch.some((w) => w.source === "ua_war_sanctions") ? "Named on a watchlist" : "Paris MoU ban" };
    }
  }
}

export function scoreVessel(r: FeatureResult, listed: boolean, live: Live = { sts: 0, stsWithListed: 0, draughtChanges: 0 }, w: Weights = WEIGHTS): Scored {
  const points: Partial<Record<Group, number>> = {};
  for (const [g, def] of Object.entries(GROUPS) as [keyof typeof GROUPS, (typeof GROUPS)[keyof typeof GROUPS]][]) {
    const p = def.features.reduce((t, f) => t + (w.weights[f] ?? 0) * r.x[f] * w.scale, 0);
    if (p >= 0.5) points[g] = r1(p);
  }
  const sts = Math.min(FIXED.stsCap, live.sts * FIXED.stsMeeting + live.stsWithListed * FIXED.stsWithListed);
  if (sts) points.sts = sts;
  const dr = Math.min(FIXED.draughtCap, live.draughtChanges * FIXED.draughtChange);
  if (dr) points.draught = dr;
  const wl = r.facts.watch.reduce((t, e) => t + (e.source === "paris_mou_banned" ? FIXED.parisBanned : e.category === "shadow_fleet" ? FIXED.gurShadow : FIXED.gurOther), 0);
  if (wl) points.watchlists = wl;
  const score = r1(Math.min(100, Object.values(points).reduce((a, b) => a + b, 0)));
  const reasons = (Object.entries(points) as [Group, number][]).sort((a, b) => b[1] - a[1]).map(([key, p]) => ({ key, points: p, ...explain(key, r.facts, live) }));
  const activity = (Object.entries(points) as [Group, number][]).filter(([g]) => !PROFILE_GROUPS.includes(g)).reduce((t, [, p]) => t + p, 0);
  const active = activity >= BAND_RULES.minActivity;
  const band = listed ? "listed" : active && score >= w.bands.elevated ? "elevated" : active && score >= w.bands.watch ? "watch" : "normal";
  return { score, activity: r1(activity), band, points, reasons };
}

/** What the daily job stores in risk_scores.components. Version 2; version 1 rows held only per-component numbers. */
export interface StoredScore {
  v: 2; score: number; activity: number; band: Scored["band"]; points: Scored["points"]; reasons: (Reason & { label: string; profile: boolean })[];
  /** Up to three short labels for lists, observed activity first. */
  chips: string[];
  live: Live; facts: Omit<Facts, "watch"> & { watch: Omit<WatchEntry, "imo">[] }; fitted_on: string | null;
}
export function toStored(r: FeatureResult, s: Scored, live: Live, w: Weights = WEIGHTS): StoredScore {
  const f = r.facts;
  return {
    v: 2, score: s.score, activity: s.activity, band: s.band, points: s.points, live, fitted_on: w.generated_at?.slice(0, 10) ?? null,
    reasons: s.reasons.map((x) => ({ ...x, label: GROUP_LABEL[x.key], profile: PROFILE_GROUPS.includes(x.key) })),
    chips: [...s.reasons.filter((x) => !PROFILE_GROUPS.includes(x.key)), ...s.reasons.filter((x) => PROFILE_GROUPS.includes(x.key))].slice(0, 3).map((x) => x.chip),
    facts: {
      ...f, recentIdentities: f.recentIdentities.slice(-8), recentCalls: f.recentCalls.slice(0, 8), hubs: f.hubs.slice(0, 3),
      detentions: f.detentions.slice(0, 5), watch: f.watch.map((e) => ({ source: e.source, category: e.category, since: e.since, url: e.url })),
    },
  };
}
