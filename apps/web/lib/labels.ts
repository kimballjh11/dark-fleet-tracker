import { countryName as core } from "../../../packages/core/src/reference";
export const BAND = { listed: "Listed", elevated: "Elevated indicators", watch: "Watch", normal: "Normal" } as const;
export const SHAPE = { listed: "◆", elevated: "▲", watch: "●", normal: "·" } as const;
export const BAND_NOTE = {
  listed: "On at least one government sanctions list, matched by IMO number.",
  elevated: "Not listed. Scores as high as the typical sanctioned tanker did the day before it was listed, with observed activity behind the score.",
  watch: "Not listed. Scores as high as three in four sanctioned tankers did before listing, with observed activity behind the score.",
  normal: "No indicators above the thresholds.",
} as const;
export const EVENT: Record<string, string> = { gap: "AIS gap", sts: "Close meeting at low speed", spoof: "Unusual position jump", identity_change: "Identity change", sanction_match: "Sanctions listing", loiter: "Loitering in a hotspot", draught_change: "Draught change at sea" };
/** Where each kind of event comes from, and what it can and cannot show. Replaces bare "Medium" and "Low" confidence labels. */
export const EVENT_NOTE: Record<string, string> = {
  gap: "Global Fishing Watch marks this gap as likely intentional: the ship was in good receiver coverage and stopped transmitting. Faults and safety reasons are other explanations.",
  sts: "Two large tankers within about 200 m at under 2 knots for 2 hours or more, away from berths. Bunkering, lightering and pilotage look the same.",
  loiter: "Global Fishing Watch loitering event inside an area where several sanctioned tankers have loitered. Waiting for orders or a berth looks the same.",
  identity_change: "Global Fishing Watch identity records show a new name or flag. Most changes follow ordinary sales.",
  draught_change: "The crew-reported draught changed by 1.5 m or more far from port. Crews often correct draught late.",
  spoof: "A jump in reported position. Common where satellite navigation is jammed.",
};
export const SOURCE: Record<string, string> = { gfw: "Global Fishing Watch", openwaters_track: "Open Waters AIS", openwaters: "Open Waters AIS" };
export const WATCHLIST: Record<string, { name: string; by: string }> = {
  ua_war_sanctions: { name: "War & Sanctions catalogue", by: "Defence Intelligence of Ukraine, a party to the war" },
  paris_mou_banned: { name: "Paris MoU banned ships", by: "Paris Memorandum of Understanding on Port State Control" },
};
export const ZONE: Record<string, string> = { gulf_finland: "Gulf of Finland", south_baltic: "South Baltic", sea_of_japan: "Sea of Japan", malacca: "Malacca and Singapore", uae_gulf: "UAE Gulf", red_sea_s: "Red Sea south", red_sea_n: "Red Sea north", history: "Stored track" };
export const country = (code: string | null | undefined): string => (code ? core(code) : "not reported");
export const date = (s: string | null | undefined) => (s ? s.slice(0, 10) : "unknown");
export const dateTime = (s: string | null | undefined) => (s ? `${s.slice(0, 16).replace("T", " ")} UTC` : "never");
/** "4 minutes ago", "3 days ago". */
export function ago(s: string | null | undefined, now = Date.now()): string {
  if (!s) return "never";
  const m = Math.max(0, Math.round((now - Date.parse(s)) / 60000));
  if (m < 2) return "just now";
  if (m < 90) return `${m} minutes ago`;
  const h = Math.round(m / 60);
  return h < 36 ? `${h} hours ago` : `${Math.round(h / 24)} days ago`;
}
