import { describe, expect, it } from "vitest";
import {
  auc, buildYear, crossValidatedAuc, deriveHubs, estimateBuildYear, explain, features, fitLogistic, flagTier, hubAt, hubIndex, parseEvents, parseIdentity, parseSar,
  scoreVessel, toStored, WEIGHTS, type GfwEvent, type Hub, type Segment, type Weights,
} from "../src/index.js";

const NOW = Date.parse("2026-12-01T00:00:00Z"), DAY = 864e5;
const at = (daysAgo: number): string => new Date(NOW - daysAgo * DAY).toISOString();
const port = (id: string, daysAgo: number, country: string, port = "PORT"): GfwEvent => ({ id, vesselId: "v", type: "port_visit", start: at(daysAgo), end: at(daysAgo - 1), lat: 0, lon: 0, hours: 24, country, port, confidence: 4 });
const seg = (mmsi: string, from: string, to: string, flag = "PAN", name = "SHIP", positions = 1000): Segment => ({ id: `${mmsi}${from}`, mmsi, name, flag, from, to, positions });
const W: Weights = { ...WEIGHTS, scale: 1, bands: { elevated: 60, watch: 40 }, weights: Object.fromEntries(Object.keys(WEIGHTS.weights).map((k) => [k, 0])) as Weights["weights"] };

describe("build year", () => {
  it("prefers a published year and estimates from the IMO number otherwise", () => {
    expect(buildYear("9000000", 2001)).toEqual({ year: 2001, source: "published" });
    const est = buildYear("9300000", null);
    expect(est?.source).toBe("estimated");
    expect(est?.year).toBeGreaterThanOrEqual(2003);
    expect(est?.year).toBeLessThanOrEqual(2007);
  });
  it("orders estimates by IMO number", () => expect(estimateBuildYear("9100000") as number).toBeLessThan(estimateBuildYear("9800000") as number));
});

describe("flags", () => {
  it("sorts flags into tiers", () => {
    expect(flagTier("GMB")).toBe("false_flag_prone");
    expect(flagTier("MW")).toBe("no_registry");
    expect(flagTier("PLW")).toBe("paris_black");
    expect(flagTier("RUS")).toBe("paris_grey");
    expect(flagTier("NOR")).toBe("other");
  });
});

describe("features", () => {
  it("counts export voyages from Russia, not domestic shuttles", () => {
    const events = [port("a", 100, "RUS"), port("b", 90, "IND"), port("c", 80, "RUS"), port("d", 70, "RUS"), port("e", 60, "RUS"), port("f", 50, "CHN")];
    const r = features({ imo: "9300000", flag: "PA", events }, NOW);
    expect(r.facts.calls.RU).toBe(4);
    expect(r.facts.exports.RU).toBe(2);
    expect(r.x.exports_ru).toBeCloseTo(Math.log1p(2));
    expect(r.facts.recentCalls[0]?.start).toBe(at(60));
  });
  it("ignores events outside the 12-month window and low-confidence port visits", () => {
    const r = features({ imo: "9300000", flag: "PA", events: [port("a", 400, "RUS"), port("b", 390, "IND"), { ...port("c", 30, "RUS"), confidence: 2 }, port("d", 20, "TUR")] }, NOW);
    expect(r.facts.exports.RU ?? 0).toBe(0);
  });
  it("gives the Russian flag weight only to ocean-going tankers", () => {
    expect(features({ imo: "9300000", flag: "RU", lengthM: 90 }, NOW).x.flag_ru).toBe(0);
    expect(features({ imo: "9300000", flag: "RU", lengthM: 240 }, NOW).x.flag_ru).toBe(1);
    expect(features({ imo: "9300000", flag: "RU", lengthM: 240 }, NOW).x.flag_grey).toBe(0);
  });
  it("uses the flag broadcast at the time, from identity segments", () => {
    const identity = { segments: [seg("1", "2020-01-01", "2026-03-01", "LBR"), seg("2", "2026-03-02", "2026-11-30", "GMB")], registry: [] };
    expect(features({ imo: "9300000", flag: "LR", identity }, NOW).facts.flag).toBe("GM");
    expect(features({ imo: "9300000", flag: "LR", identity }, Date.parse("2026-02-01")).facts.flag).toBe("LR");
  });
  it("finds one IMO number used by two transmitters at once", () => {
    const identity = { segments: [seg("1", "2025-06-01", "2026-11-01"), seg("2", "2026-05-01", "2026-11-01")], registry: [] };
    expect(features({ imo: "9300000", flag: "PA", identity }, NOW).facts.sharedImo?.days).toBeGreaterThan(150);
    const quiet = { segments: [seg("1", "2025-06-01", "2026-11-01"), seg("2", "2026-05-01", "2026-11-01", "PAN", "SHIP", 10)], registry: [] };
    expect(features({ imo: "9300000", flag: "PA", identity: quiet }, NOW).facts.sharedImo).toBeNull();
  });
  it("counts loitering days inside hubs separately from other offshore loitering", () => {
    const hub: Hub = { id: "h", name: "Test hub", country: null, lat: 1.1, lon: 1.1, bbox: [1, 1, 1.25, 1.25], cells: ["4_4"], listed: ["1", "2", "3", "4"], loiterEvents: 9 };
    const idx = hubIndex([hub]);
    const loiter = (lat: number, hours: number, shoreKm: number): GfwEvent => ({ id: `${lat}`, vesselId: "v", type: "loitering", start: at(30), end: at(29), lat, lon: 1.1, hours, shoreKm });
    const r = features({ imo: "9300000", flag: "PA", events: [loiter(1.1, 48, 50), loiter(5, 24, 50), loiter(9, 24, 5)] }, NOW, (a, b, i) => hubAt(a, b, i, idx));
    expect(r.facts.hubDays).toBe(2);
    expect(r.facts.offshoreDays).toBe(1);
    expect(r.facts.hubs[0]?.name).toBe("Test hub");
  });
});

describe("hubs", () => {
  const listed = new Set(["1", "2", "3", "4", "5"]);
  const pts = ["1", "2", "3", "4"].map((imo) => ({ imo, lat: 10.1, lon: 20.1 }));
  it("needs four different listed ships in a cell, and merges neighbours", () => {
    expect(deriveHubs(pts.slice(0, 3), listed)).toHaveLength(0);
    const two = deriveHubs([...pts, ...["1", "2", "3", "5"].map((imo) => ({ imo, lat: 10.3, lon: 20.1 }))], listed);
    expect(two).toHaveLength(1);
    expect(two[0]?.cells).toHaveLength(2);
    expect(two[0]?.listed).toHaveLength(5);
  });
  it("does not let a ship's own loitering qualify a hub for itself", () => {
    const [h] = deriveHubs(pts, listed);
    const idx = hubIndex([{ ...(h as Omit<Hub, "id" | "name" | "country">), id: "x", name: "x", country: null }]);
    expect(hubAt(10.1, 20.1, "1", idx)).toBeUndefined();
    expect(hubAt(10.1, 20.1, "9", idx)?.id).toBe("x");
  });
  it("applies self-exclusion per cell, even inside a large merged hub", () => {
    // Cell A has five listed ships; neighbouring cell B has exactly four, one of them ship 6. The merged hub has six.
    const many = new Set(["1", "2", "3", "4", "5", "6"]);
    const a = ["1", "2", "3", "4", "5"].map((imo) => ({ imo, lat: 10.1, lon: 20.1 })), b = ["1", "2", "3", "6"].map((imo) => ({ imo, lat: 10.3, lon: 20.1 }));
    const [h] = deriveHubs([...a, ...b], many);
    expect(h?.listed).toHaveLength(6);
    const idx = hubIndex([{ ...(h as Omit<Hub, "id" | "name" | "country">), id: "x", name: "x", country: null }]);
    expect(hubAt(10.3, 20.1, "6", idx)).toBeUndefined();
    expect(hubAt(10.3, 20.1, "1", idx)).toBeUndefined();
    expect(hubAt(10.1, 20.1, "6", idx)?.id).toBe("x");
    expect(hubAt(10.1, 20.1, "1", idx)?.id).toBe("x");
    expect(hubAt(10.3, 20.1, "9", idx)?.id).toBe("x");
  });
});

describe("score", () => {
  const base = features({ imo: "9300000", flag: "PA", publishedBuildYear: 2000 }, NOW);
  const w = (x: Partial<Weights["weights"]>): Weights => ({ ...W, weights: { ...W.weights, ...x } });
  it("never adds points for a listing; Listed is its own band", () => {
    const s = scoreVessel(base, true, undefined, w({ age15: 10 }));
    expect(s.band).toBe("listed");
    expect(s.score).toBe(10);
  });
  it("needs observed activity before a ship enters a band", () => {
    const profileOnly = scoreVessel(base, false, undefined, w({ age15: 50, age20: 50 }));
    expect(profileOnly.score).toBe(100);
    expect(profileOnly.band).toBe("normal");
    const withMeetings = scoreVessel(base, false, { sts: 2, stsWithListed: 0, draughtChanges: 0 }, w({ age15: 50, age20: 50 }));
    expect(withMeetings.activity).toBe(12);
    expect(withMeetings.band).toBe("elevated");
  });
  it("uses the fitted band thresholds", () => {
    const live = { sts: 1, stsWithListed: 1, draughtChanges: 0 };
    expect(scoreVessel(base, false, live, w({ age15: 25 })).band).toBe("watch");
    expect(scoreVessel(base, false, live, w({ age15: 5 })).band).toBe("normal");
  });
  it("adds fixed points for third-party watchlists and explains them with the publisher", () => {
    const r = features({ imo: "9300000", flag: "PA", watch: [{ imo: "9300000", source: "ua_war_sanctions", category: "shadow_fleet", since: null, url: null }] }, NOW);
    const s = scoreVessel(r, false, undefined, W);
    expect(s.points.watchlists).toBe(25);
    expect(s.reasons[0]?.text).toContain("a party to the war");
  });
  it("stores reasons with labels and no IMO inside watchlist entries", () => {
    const r = features({ imo: "9300000", flag: "PA", watch: [{ imo: "9300000", source: "paris_mou_banned", category: "banned", since: "2025-01-01", url: null }] }, NOW);
    const st = toStored(r, scoreVessel(r, false, undefined, W), { sts: 0, stsWithListed: 0, draughtChanges: 0 }, W);
    expect(st.v).toBe(2);
    expect(st.reasons[0]?.label).toBe("Third-party watchlists");
    expect(st.facts.watch[0]).not.toHaveProperty("imo");
    expect(st.chips).toEqual(["Paris MoU ban"]);
  });
  it("writes every explanation without accusatory words", () => {
    const r = features({ imo: "9300000", flag: "GM", events: [port("a", 50, "RUS"), port("b", 40, "IRN"), port("c", 30, "IND")] }, NOW);
    const live = { sts: 1, stsWithListed: 1, draughtChanges: 1 };
    for (const k of ["age", "flag", "identity", "exports_ru", "exports_sanctioned", "gaps", "hub", "offshore", "no_port", "detentions", "sts", "draught", "watchlists"] as const) {
      expect(explain(k, r.facts, live).text).not.toMatch(/smuggl|illegal|criminal|guilty|suspect\b/i);
    }
  });
});

describe("model", () => {
  it("computes AUC with ties counted half", () => {
    expect(auc([1, 2, 3, 4], [0, 0, 1, 1])).toBe(1);
    expect(auc([1, 1], [0, 1])).toBe(0.5);
  });
  it("fits non-negative weights that separate a clear signal", () => {
    const x = Array.from({ length: 200 }, (_, i) => [i % 2, (i * 7) % 3 === 0 ? 1 : 0]), y = x.map((r) => r[0] as number);
    const f = fitLogistic(x, y, { l2: 0.1, iterations: 500 });
    expect(f.weights.every((v) => v >= 0)).toBe(true);
    expect(f.weights[0]).toBeGreaterThan(f.weights[1] as number);
    expect(crossValidatedAuc(x, y, 5, { l2: 0.1, iterations: 300 })).toBeGreaterThan(0.95);
  });
});

describe("Global Fishing Watch payloads", () => {
  it("keeps only identity records with the IMO searched for", () => {
    const id = parseIdentity({ entries: [{ selfReportedInfo: [
      { id: "a", ssvid: "1", shipname: "A", flag: "PAN", imo: "9300000", transmissionDateFrom: "2024-01-01", transmissionDateTo: "2025-01-01", positionsCounter: 10 },
      { id: "b", ssvid: "2", shipname: "B", flag: "PAN", imo: "9300001", transmissionDateFrom: "2024-01-01", transmissionDateTo: "2025-01-01", positionsCounter: 10 },
    ], registryInfo: [{ ssvid: "1", flag: "LBR", shipname: "A", imo: "9300000", tonnageGt: "60000", transmissionDateFrom: null, transmissionDateTo: null }] }] }, "9300000");
    expect(id.segments.map((s) => s.id)).toEqual(["a"]);
    expect(id.registry[0]?.gt).toBe(60000);
  });
  it("reads gaps, loitering and port visits and rejects malformed rows", () => {
    const { events, rejected } = parseEvents({ entries: [
      { id: "g", type: "gap", start: "2026-01-01T00:00:00Z", end: "2026-01-02T00:00:00Z", vessel: { id: "v" }, gap: { intentionalDisabling: true, offPosition: { lat: 1, lon: 2 } } },
      { id: "p", type: "port_visit", start: "2026-01-01T00:00:00Z", end: "2026-01-01T12:00:00Z", vessel: { id: "v" }, port_visit: { confidence: 4, startAnchorage: { name: "PRIMORSK", flag: "RUS" } } },
      { id: "x", type: "gap", start: "2026-01-02T00:00:00Z", end: "2026-01-01T00:00:00Z", vessel: { id: "v" } },
      { nonsense: true },
    ] });
    expect(events.map((e) => [e.type, e.hours])).toEqual([["gap", 24], ["port_visit", 12]]);
    expect(events[0]?.off).toEqual({ lat: 1, lon: 2 });
    expect(events[1]?.country).toBe("RUS");
    expect(rejected).toBe(2);
  });
  it("sums radar detections by month and accepts empty cells", () => {
    const m = parseSar({ entries: [{ a: [{ date: "2026-01", detections: 3, lat: 0, lon: 0 }, { date: "2026-01", detections: 2, lat: 1, lon: 0 }], b: null }] });
    expect(m.get("2026-01")).toBe(5);
  });
});
