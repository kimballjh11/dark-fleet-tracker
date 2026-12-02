export const BAND = { listed: "Listed", elevated: "Elevated indicators", watch: "Watch", normal: "Normal" } as const;
export const SHAPE = { listed: "◆", elevated: "▲", watch: "●", normal: "·" } as const;
export const EVENT: Record<string, string> = { gap: "AIS gap", sts: "Close meeting at low speed", spoof: "Unusual position jump", identity_change: "Identity change", sanction_match: "Sanctions listing", loiter: "Loitering" };
export const SOURCE: Record<string, string> = { gfw: "Global Fishing Watch", openwaters_track: "Open Waters AIS", openwaters: "Open Waters AIS" };
export const COMPONENT: Record<string, string> = { gfw_gaps: "AIS gaps (Global Fishing Watch)", live_gaps: "AIS gaps (live zones, low confidence)", sts: "Close meetings at low speed", spoof: "Unusual position jumps", identity: "Identity changes, 12 months", behavior: "Behavior total" };
export const date = (s: string | null | undefined) => (s ? s.slice(0, 10) : "unknown");
export const dateTime = (s: string | null | undefined) => (s ? `${s.slice(0, 16).replace("T", " ")} UTC` : "never");
