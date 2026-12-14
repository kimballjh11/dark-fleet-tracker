import { describe, expect, it } from "vitest";
import { detectDraughtChanges, detectGaps, draughtPairs, detectSpoof, detectSts, identityChanges, nearest, nm, pointFromEwkb, type DraughtReport, type Pos, type Track } from "../src/index.js";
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
  it("fires at two hours, not below", () => {
    expect(detectSts([ship(1, 2), ship(2, 2, 10.001)], [])).toHaveLength(1);
    expect(detectSts([ship(1, 1.5), ship(2, 1.5, 10.001)], [])).toHaveLength(0);
  });
  it("needs ships alongside, not merely nearby, and slow", () => {
    expect(detectSts([ship(1, 3), ship(2, 3, 10.002)], [])).toHaveLength(1);
    expect(detectSts([ship(1, 3), ship(2, 3, 10.0025)], [])).toHaveLength(0);
    expect(detectSts([ship(1, 3, 10, 2.5), ship(2, 3, 10.001, 2.5)], [])).toHaveLength(0);
  });
  it("ignores berths but keeps busy anchorages, where transfer hubs are", () => {
    expect(detectSts([ship(1, 3), ship(2, 3, 10.001)], [{ lat: 10.02, lon: 10 }])).toHaveLength(0);
    expect(detectSts([ship(1, 3), ship(2, 3, 10.001)], [{ lat: 10.06, lon: 10 }])).toHaveLength(1);
    expect(detectSts([1, 2, 3, 4, 5].map((i) => ship(i, 3, 10 + i * 0.004)), [])).toHaveLength(0);
    expect(detectSts([1, 2, 3, 4, 5, 6].map((i) => ship(i, 3, 10 + Math.floor(i / 2) * 0.01 + (i % 2) * 0.001)), [])).toHaveLength(2);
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
it("reads PostGIS points as PostgREST returns them", () => {
  expect(pointFromEwkb("0101000020E610000073D712F241EB374062FBB64DDE014E40")).toEqual({ lat: expect.closeTo(60.0146, 3) as number, lon: expect.closeTo(23.9190, 3) as number });
  expect(pointFromEwkb("0101000000000000000000F03F0000000000000040")).toEqual({ lat: 2, lon: 1 });
  expect(pointFromEwkb("0102000020E6100000")).toBeNull();
  expect(pointFromEwkb(null)).toBeNull();
});
it("finds the nearest named point within range", () => {
  const near = nearest([{ name: "A", lat: 10, lon: 10 }, { name: "B", lat: 10.5, lon: 10 }], 20);
  expect(near({ lat: 10.4, lon: 10 })?.name).toBe("B");
  expect(near({ lat: 12, lon: 10 })).toBeNull();
});
describe("draught change at sea", () => {
  const H = 3_600_000;
  const r = (h: number, draught: number, lat = 30): DraughtReport => ({ mmsi: 1, ts: h * H, draught, lat, lon: 30 });
  const port = nearest([{ name: "P", lat: 31, lon: 30 }], 20), never = (): boolean => false;
  // Live positions every 10 minutes from hour `from` to hour `to`, at latitude `lat` (30.9 is near the port).
  const track = (from: number, to: number, lat = 30) => Array.from({ length: (to - from) * 6 }, (_, i) => ({ ts: (from + i / 6) * H, lat, lon: 30 }));
  const atSea = () => track(-30, 200);
  it("fires on 1.5 m within 72 hours of the last sighting, far from port", () => {
    expect(detectDraughtChanges([r(0, 8), r(24, 12)], port, never, atSea)).toEqual([expect.objectContaining({ mmsi: 1, from: 8, to: 12 })]);
    expect(detectDraughtChanges([r(0, 8), r(24, 9.4)], port, never, atSea)).toHaveLength(0);
    expect(detectDraughtChanges([r(0, 8), r(80, 12)], port, never, () => track(-30, 1))).toHaveLength(0);
  });
  it("ignores changes reported near a port or across a port call", () => {
    expect(detectDraughtChanges([r(0, 8), r(24, 12, 30.9)], port, never, atSea)).toHaveLength(0);
    expect(detectDraughtChanges([r(0, 8, 30.9), r(24, 12)], port, never, atSea)).toHaveLength(0);
    expect(detectDraughtChanges([r(0, 8), r(24, 12)], port, () => true, atSea)).toHaveLength(0);
  });
  it("uses the last live sighting when the report before the change is old and from port", () => {
    // Draught set at the loading port, five days waiting offshore, then a lighter draught reported at sea.
    const reports = [r(0, 14, 30.9), r(120, 8)];
    expect(detectDraughtChanges(reports, port, never)).toHaveLength(0);
    expect(detectDraughtChanges(reports, port, never, () => [...track(0, 2, 30.9), ...track(24, 120)])).toEqual([expect.objectContaining({ mmsi: 1, from: 14, to: 8 })]);
    expect(detectDraughtChanges(reports, port, never, () => track(24, 40))).toHaveLength(0);
  });
  it("ignores a change made within a day of being near a port, even before Global Fishing Watch shows the call", () => {
    // Left port at hour 100: a change at hour 110 is a late update; one at hour 130 is not.
    const left = () => [...track(80, 100, 30.9), ...track(100, 130)];
    expect(detectDraughtChanges([r(0, 14, 30.9), r(110, 8)], port, never, left)).toHaveLength(0);
    expect(detectDraughtChanges([r(0, 14, 30.9), r(130, 8)], port, never, left)).toHaveLength(1);
  });
  it("needs the ship tracked through the day before the change", () => {
    // Entered the live zone from unseen waters an hour before the change, as ships approaching port often do.
    expect(detectDraughtChanges([r(0, 8), r(1, 12)], port, never, () => track(0, 1))).toHaveLength(0);
    expect(detectDraughtChanges([r(0, 8), r(30, 12)], port, never, () => track(0, 30))).toHaveLength(1);
  });
  it("checks for port calls from a day before the last sighting", () => {
    const windows: [number, number][] = [];
    detectDraughtChanges([r(0, 14, 30.9), r(120, 8)], port, (_, from, to) => { windows.push([from / H, to / H]); return false; }, () => track(70, 101));
    expect(windows.map(([a, b]) => [Math.round(a), b])).toEqual([[77, 120]]);
  });
  it("lists only large changes since a date", () => {
    expect(draughtPairs([r(0, 8), r(24, 12), r(48, 12.5), r(72, 7)])).toHaveLength(2);
    expect(draughtPairs([r(0, 8), r(24, 12), r(48, 12.5), r(72, 7)], 60 * H)).toHaveLength(1);
    expect(detectDraughtChanges([r(0, 8), r(24, 12)], port, never, atSea, 48 * H)).toHaveLength(0);
  });
});
