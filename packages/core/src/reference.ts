/** Reference lists used by the indicators. Every list names its source; docs/IMPROVEMENT_GUIDE.md section 4 has the links. */

// ISO 3166-1 alpha-3 to alpha-2. GFW reports flags and port countries as alpha-3; Open Waters as alpha-2.
const PAIRS = "AFG:AF ALA:AX ALB:AL DZA:DZ ASM:AS AND:AD AGO:AO AIA:AI ATA:AQ ATG:AG ARG:AR ARM:AM ABW:AW AUS:AU AUT:AT AZE:AZ BHS:BS BHR:BH BGD:BD BRB:BB BLR:BY BEL:BE BLZ:BZ BEN:BJ BMU:BM BTN:BT BOL:BO BES:BQ BIH:BA BWA:BW BVT:BV BRA:BR IOT:IO BRN:BN BGR:BG BFA:BF BDI:BI CPV:CV KHM:KH CMR:CM CAN:CA CYM:KY CAF:CF TCD:TD CHL:CL CHN:CN CXR:CX CCK:CC COL:CO COM:KM COG:CG COD:CD COK:CK CRI:CR CIV:CI HRV:HR CUB:CU CUW:CW CYP:CY CZE:CZ DNK:DK DJI:DJ DMA:DM DOM:DO ECU:EC EGY:EG SLV:SV GNQ:GQ ERI:ER EST:EE SWZ:SZ ETH:ET FLK:FK FRO:FO FJI:FJ FIN:FI FRA:FR GUF:GF PYF:PF ATF:TF GAB:GA GMB:GM GEO:GE DEU:DE GHA:GH GIB:GI GRC:GR GRL:GL GRD:GD GLP:GP GUM:GU GTM:GT GGY:GG GIN:GN GNB:GW GUY:GY HTI:HT HMD:HM VAT:VA HND:HN HKG:HK HUN:HU ISL:IS IND:IN IDN:ID IRN:IR IRQ:IQ IRL:IE IMN:IM ISR:IL ITA:IT JAM:JM JPN:JP JEY:JE JOR:JO KAZ:KZ KEN:KE KIR:KI PRK:KP KOR:KR KWT:KW KGZ:KG LAO:LA LVA:LV LBN:LB LSO:LS LBR:LR LBY:LY LIE:LI LTU:LT LUX:LU MAC:MO MDG:MG MWI:MW MYS:MY MDV:MV MLI:ML MLT:MT MHL:MH MTQ:MQ MRT:MR MUS:MU MYT:YT MEX:MX FSM:FM MDA:MD MCO:MC MNG:MN MNE:ME MSR:MS MAR:MA MOZ:MZ MMR:MM NAM:NA NRU:NR NPL:NP NLD:NL NCL:NC NZL:NZ NIC:NI NER:NE NGA:NG NIU:NU NFK:NF MKD:MK MNP:MP NOR:NO OMN:OM PAK:PK PLW:PW PSE:PS PAN:PA PNG:PG PRY:PY PER:PE PHL:PH PCN:PN POL:PL PRT:PT PRI:PR QAT:QA REU:RE ROU:RO RUS:RU RWA:RW BLM:BL SHN:SH KNA:KN LCA:LC MAF:MF SPM:PM VCT:VC WSM:WS SMR:SM STP:ST SAU:SA SEN:SN SRB:RS SYC:SC SLE:SL SGP:SG SXM:SX SVK:SK SVN:SI SLB:SB SOM:SO ZAF:ZA SGS:GS SSD:SS ESP:ES LKA:LK SDN:SD SUR:SR SJM:SJ SWE:SE CHE:CH SYR:SY TWN:TW TJK:TJ TZA:TZ THA:TH TLS:TL TGO:TG TKL:TK TON:TO TTO:TT TUN:TN TUR:TR TKM:TM TCA:TC TUV:TV UGA:UG UKR:UA ARE:AE GBR:GB USA:US UMI:UM URY:UY UZB:UZ VUT:VU VEN:VE VNM:VN VGB:VG VIR:VI WLF:WF ESH:EH YEM:YE ZMB:ZM ZWE:ZW";
const A3 = new Map(PAIRS.split(" ").map((p) => p.split(":") as [string, string]));
/** Normalises a flag or country code (alpha-2 or alpha-3, any case) to alpha-2; null if unknown. */
export function iso2(code: string | null | undefined): string | null {
  const c = (code ?? "").trim().toUpperCase();
  if (c.length === 2 && /^[A-Z]{2}$/.test(c)) return c;
  return A3.get(c) ?? null;
}
let names: Intl.DisplayNames | null = null;
/** English country name for a flag code, falling back to the code itself. */
export function countryName(code: string | null | undefined): string {
  const c = iso2(code);
  if (!c) return code ? code : "unknown";
  names ??= new Intl.DisplayNames(["en"], { type: "region" });
  try { return names.of(c) ?? c; } catch { return c; }
}

/**
 * Flags the IMO reports as most often claimed falsely, as circulated by the IMO and reported by
 * Trade Finance Global (Mar 30, 2026), plus states that told the IMO they run no international ship registry.
 * Inclusion describes misuse by others. It says nothing about the flag state itself.
 */
export const FALSE_FLAG_PRONE = new Set(["KM", "GY", "GN", "AW", "CW", "MG", "CK", "ML", "SX", "SZ", "ST", "BJ", "CD", "GQ", "TO", "FJ", "TL", "TG", "MW", "GM", "MZ", "TZ", "BW", "LS", "ZW"]);
/** States reported to the IMO as operating no international ship registry (same source). A tanker claiming one is very likely falsely flagged. */
export const NO_INTERNATIONAL_REGISTRY = new Set(["AW", "BJ", "BW", "GN", "LS", "MW", "ML", "SX", "TL", "TO", "ZW", "SZ"]);
/** Paris MoU 2025 White, Grey and Black list (published July 1, 2026; inspections 2023 to 2025). */
export const PARIS_BLACK = new Set(["KN", "PW", "TG", "GW", "BZ", "VU", "VN", "KM", "TZ", "CM"]);
export const PARIS_GREY = new Set(["KR", "LT", "LV", "IN", "MA", "SM", "DZ", "SL", "TH", "RU", "LB", "PH", "EG", "VC", "CK", "AL", "BD", "TV", "TN"]);
export type FlagTier = "no_registry" | "false_flag_prone" | "paris_black" | "paris_grey" | "other";
export function flagTier(code: string | null | undefined): FlagTier {
  const c = iso2(code);
  if (!c) return "other";
  if (NO_INTERNATIONAL_REGISTRY.has(c)) return "no_registry";
  if (FALSE_FLAG_PRONE.has(c)) return "false_flag_prone";
  if (PARIS_BLACK.has(c)) return "paris_black";
  if (PARIS_GREY.has(c)) return "paris_grey";
  return "other";
}

/**
 * Countries whose crude and products face broad sanctions (Iran, Venezuela, North Korea) or the G7 price cap
 * and EU and UK maritime bans (Russia). A port call there is lawful for many ships; it is exposure, not proof.
 */
export const EXPOSED_PORT_COUNTRIES = { RU: "Russia", IR: "Iran", VE: "Venezuela", KP: "North Korea" } as const;
export type ExposedCountry = keyof typeof EXPOSED_PORT_COUNTRIES;
export const isExposed = (c: string | null | undefined): c is ExposedCountry => { const x = iso2(c); return x !== null && x in EXPOSED_PORT_COUNTRIES; };

/** Third-party watchlists. Facts about a list, never sanctions. */
export const WATCHLISTS = {
  ua_war_sanctions: { name: "War & Sanctions catalogue", publisher: "Defence Intelligence of Ukraine (a party to the war)", url: "https://war-sanctions.gur.gov.ua/en/transport/ships" },
  paris_mou_banned: { name: "Paris MoU banned ships", publisher: "Paris Memorandum of Understanding on Port State Control", url: "https://parismou.org/Inspection-Database/current-bannings" },
} as const;
export type WatchSource = keyof typeof WATCHLISTS;
export interface WatchEntry { imo: string; source: WatchSource; category: string; since: string | null; url: string | null }
export interface Detention { imo: string; regime: string; date: string }
