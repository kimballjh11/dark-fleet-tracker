import { describe, expect, it } from "vitest";
import { detectGaps, detectSpoof, detectSts, identityChanges, nm, score, type Pos, type ScoreInput, type Track } from "../src/index.js";
const H = 3_600_000, M = 60_000;
const p = (h: number, lat = 10.1, lon = 10.1, sog: number | null = 10): Pos => ({ ts: h * H, lat, lon, sog });
const t = (mmsi: number, pts: Pos[]): Track => ({ mmsi, imo: null, pts });
const steady = (n: number, from: number, f = 0): Track[] => Array.from({ length: n }, (_, i) => t(from + i, [0, 1, 2, 3, 4, 5, 6].map((h) => p(h + f))));
const dark = (id: number, hours: number): Track => t(id, [...[0, 1, 2, 3, 4, 5].map((h) => p(h)), p(5 + hours)]);

it("measures distance", () => expect(nm({ lat: 0, lon: 0 }, { lat: 1, lon: 0 })).toBeCloseTo(60.04, 1));
describe("gaps", () => {
  it("fires at the threshold and not below", () => {
    expect(detectGaps([dark(1, 12), ...steady(9, 100)]).kept).toHaveLength(1);
    expect(detectGaps([dark(1, 11.99), ...steady(9, 100)]).kept).toHaveLength(0);
  });
  it("drops gaps where many ships vanish (coverage hole)", () => expect(detectGaps([dark(1, 20), dark(2, 20), ...steady(9, 100)])).toEqual({ kept: [], dropped: 2 }));
  it("drops gaps in cells with too little traffic to judge", () => expect(detectGaps([dark(1, 20), ...steady(8, 100)]).kept).toHaveLength(0));
  it("needs regular reporting first", () => expect(detectGaps([t(1, [p(0), p(20)]), ...steady(9, 100)]).kept).toHaveLength(0));
});
describe("ship to ship", () => {
  const ship = (id: number, hours: number, lon = 10, sog = 1): Track => t(id, Array.from({ length: hours * 6 + 1 }, (_, i) => p(i / 6, 10, lon, sog)));
  it("fires at one hour, not below", () => {
    expect(detectSts([ship(1, 1), ship(2, 1, 10.005)], [])).toHaveLength(1);
    expect(detectSts([ship(1, 0.5), ship(2, 0.5, 10.005)], [])).toHaveLength(0);
  });
  it("needs closeness and low speed", () => {
    expect(detectSts([ship(1, 2), ship(2, 2, 10.02)], [])).toHaveLength(0);
    expect(detectSts([ship(1, 2, 10, 4), ship(2, 2, 10.005, 4)], [])).toHaveLength(0);
  });
  it("ignores ports and anchorages", () => {
    expect(detectSts([ship(1, 2), ship(2, 2, 10.005)], [{ lat: 10.2, lon: 10 }])).toHaveLength(0);
    expect(detectSts([1, 2, 3, 4, 5].map((i) => ship(i, 2, 10 + i / 1000)), [])).toHaveLength(0);
  });
  it("splits runs broken by silence", () => expect(detectSts([1, 2].map((i) => t(i, [0, 10, 20, 90, 100, 110].map((m) => ({ ts: m * M, lat: 10, lon: 10, sog: 0 })))), [])).toHaveLength(0));
});
describe("spoofing", () => {
  const jump = (id: number, kn: number): Track => t(id, [p(0, 10, 10), p(1, 10 + kn / 60.04, 10)]);
  it("fires above 30 knots", () => { expect(detectSpoof([jump(1, 31)]).kept).toHaveLength(1); expect(detectSpoof([jump(1, 29)]).kept).toHaveLength(0); });
  it("treats shared jumps as jamming", () => expect(detectSpoof([1, 2, 3].map((i) => jump(i, 60)))).toEqual({ kept: [], jammed: 3 }));
  it("ignores long silences", () => expect(detectSpoof([t(1, [p(0, 0, 0), p(7, 10, 0)])]).kept).toHaveLength(0));
});
it("counts identity changes inside 12 months only", () => {
  const i = (mmsi: string, flag: string, name: string, from: string) => ({ mmsi, flag, name, from, to: from });
  expect(identityChanges([i("1", "A", "X", "2020-01-01"), i("2", "B", "Y", "2021-01-01"), i("3", "C", "y.", "2026-06-01")], Date.parse("2026-12-02"))).toEqual({ flags: 1, names: 0, mmsis: 1 });
});
it("ignores shipyard-to-owner changes on new ships", () => {
  const i = (mmsi: string, flag: string, name: string, from: string) => ({ mmsi, flag, name, from, to: from });
  expect(identityChanges([i("1", "CHN", "YARD 18", "2026-01-01"), i("2", "IDN", "OWNER", "2026-03-01")], Date.parse("2026-12-02"))).toEqual({ flags: 0, names: 0, mmsis: 0 });
});
describe("score", () => {
  const z: ScoreInput = { listed: false, gfwGaps: 0, gfwGapHours: 0, sts: 0, flags: 0, names: 0, mmsis: 0 };
  it("floors listed vessels but reports behavior separately", () => expect(score({ ...z, listed: true })).toMatchObject({ score: 80, behavior: 0, band: "listed" }));
  it("bands at 30 and 60", () => {
    expect(score(z).band).toBe("normal");
    expect(score({ ...z, flags: 2 }).band).toBe("watch");
    expect(score({ ...z, flags: 3, sts: 2 }).band).toBe("elevated");
  });
  it("has no component for live gaps or position jumps", () => expect(Object.keys(score(z).components).sort()).toEqual(["behavior", "gfw_gaps", "identity", "sanctions", "sts"]));
});
