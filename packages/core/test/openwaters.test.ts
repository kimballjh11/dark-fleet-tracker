import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { bucketOf, cellCounts, cellOf, isTanker, openWaters, parseSnapshot, validImo, ZONES } from "../src/index.js";

const f = (p: object = {}, c: unknown = [25, 60]) => ({ geometry: { type: "Point", coordinates: c }, properties: { kind: "vessel", mmsi: 230000001, seen: "2026-12-02T21:28:33Z", source: "digitraffic", ...p } });
const fc = (...features: unknown[]) => ({ type: "FeatureCollection", features });

it("checks IMO digits", () => {
  expect(validImo(9187629)).toBe("9187629");
  for (const bad of [9187628, 0, 123, null, "IMO9187629"]) expect(validImo(bad)).toBeNull();
});
it("drops aisstream and non-vessels, rejects malformed rows, keeps the rest", () => {
  const s = parseSnapshot(fc(f(), f({ source: "aisstream" }), f({ kind: "aton" }), f({ mmsi: "x" }), f({}, [200, 60])));
  expect([s.rows.length, s.dropped, s.rejected]).toEqual([1, 2, 2]);
});
it("treats AIS sentinels as missing", () => {
  expect(parseSnapshot(fc(f({ sog: 102.3, cog: 360, heading: 511, nav_status: 15, name: "ABC@@@" }))).rows[0]).toMatchObject({ sog: null, cog: null, heading: null, navStatus: null, name: "ABC" });
});
it("rejects a payload that is not a collection", () => expect(() => parseSnapshot({ error: "x" })).toThrow());
it("classifies tanker edges", () => expect([79, 80, 89, 90, null].map(isTanker)).toEqual([false, true, true, false, false]));
it("buckets and cells, including negative coordinates", () => {
  expect(bucketOf(new Date("2026-12-02T21:29:59Z"))).toBe("2026-12-02T21:20:00.000Z");
  expect(cellOf(-0.1, -0.1)).toBe("-0.5_-0.5");
  expect(cellCounts(parseSnapshot(fc(f(), f(), f({ mmsi: 5 }))).rows)).toEqual(new Map([["60_25", 2]]));
});
it("parses the recorded fixture with no rejects", () => {
  const s = parseSnapshot(JSON.parse(readFileSync(new URL("../../../fixtures/openwaters/open_license_snapshot.json", import.meta.url), "utf8")));
  expect(s.rejected).toBe(0);
  expect(s.rows.length).toBe(180);
});
it("requires a User-Agent and surfaces HTTP errors", async () => {
  const zone = ZONES[0];
  if (!zone) throw new Error("no zones");
  expect(() => openWaters({ OPENWATERS_TOKEN: "t", OPENWATERS_USER_AGENT: undefined })).toThrow(/USER_AGENT/);
  const src = openWaters({ OPENWATERS_TOKEN: "t", OPENWATERS_USER_AGENT: "a" }, async () => new Response("", { status: 429 }));
  await expect(src.snapshot(zone)).rejects.toThrow(/429/);
});
