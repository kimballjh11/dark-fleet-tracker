import { readdirSync, readFileSync } from "node:fs";
import pg from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";
import { cellCounts, isTanker, parseSnapshot, validImo, ZONES } from "../src/index.js";

const ADMIN = process.env["TEST_DATABASE_URL"] ?? "postgres://dft@127.0.0.1:54329/postgres";
if (!["127.0.0.1", "localhost"].includes(new URL(ADMIN).hostname)) throw new Error("tests must use a local database");
const name = `dft_ingest_${process.pid}`;
const dir = new URL("../../../supabase/migrations/", import.meta.url);
const raw = JSON.parse(readFileSync(new URL("../../../fixtures/openwaters/open_license_snapshot.json", import.meta.url), "utf8")) as { features: { properties: Record<string, unknown> }[] };
const NOW = "2026-12-02T22:20:00Z";
let admin: pg.Client, db: pg.Client;

const count = async (sql: string): Promise<number> => Number((await db.query(`select count(*) c from ${sql}`)).rows[0].c);
const snap = async (p: unknown, now = NOW): Promise<number> => Number((await db.query("select ingest.snapshot('gulf_finland', $1::jsonb, $2) n", [JSON.stringify(p), now])).rows[0].n);

beforeAll(async () => {
  admin = new pg.Client(ADMIN);
  await admin.connect();
  for (const r of ["anon", "authenticated", "service_role"]) await admin.query(`do $$ begin create role ${r} nologin ${r === "service_role" ? "bypassrls" : ""}; exception when duplicate_object or unique_violation then null; end $$`);
  await admin.query(`create database ${name}`);
  const url = new URL(ADMIN);
  url.pathname = `/${name}`;
  db = new pg.Client(url.toString());
  await db.connect();
  for (const f of readdirSync(dir).sort()) await db.query(readFileSync(new URL(f, dir), "utf8"));
});
afterAll(async () => {
  await db.end();
  await admin.query(`drop database if exists ${name}`);
  await admin.end();
});

it("stores what the TypeScript parser would, and is idempotent", async () => {
  const rows = parseSnapshot(raw).rows;
  const tankers = rows.filter((r) => isTanker(r.shipType));
  expect(tankers.length).toBeGreaterThan(0);
  expect(await snap(raw)).toBe(new Set(tankers.map((r) => `${r.mmsi}|${r.ts}`)).size);
  expect(await count("public.vessels")).toBe(new Set(tankers.flatMap((r) => r.imo ?? [])).size);
  const cells = new Map((await db.query("select cell, vessels from public.cell_traffic")).rows.map((r) => [r.cell, r.vessels]));
  expect(cells).toEqual(cellCounts(rows));
  const before = [await count("public.positions"), await count("public.vessel_identity_history"), await count("public.cell_traffic")];
  expect(await snap(raw)).toBe(0);
  expect([await count("public.positions"), await count("public.vessel_identity_history"), await count("public.cell_traffic")]).toEqual(before);
});
it("agrees with TypeScript on IMO check digits", async () => {
  for (const v of [9187629, 9187628, 9187655, 0, 123, 1000000, 9999999]) {
    expect((await db.query("select ingest.valid_imo($1) v", [v])).rows[0].v).toBe(validImo(v));
  }
});
it("skips aisstream, bad and stale rows without failing the batch", async () => {
  const base = { kind: "vessel", mmsi: 111, type: 80, seen: "2026-12-02T22:19:00Z", source: "digitraffic" };
  const f = (p: object, c: unknown = [25, 60]) => ({ geometry: { type: "Point", coordinates: c }, properties: { ...base, ...p } });
  const n = await snap({ features: [f({}), f({ mmsi: 112, source: "aisstream" }), f({ mmsi: "x" }), f({ mmsi: 113, seen: "nope" }), f({ mmsi: 114, seen: "2026-11-01T00:00:00Z" }), f({ mmsi: 115, seen: "2026-12-03T22:19:00Z" }), f({ mmsi: 116 }, [200, 60]), f({ mmsi: 117 }, "bad"), null, 5, {}] });
  expect(n).toBe(1);
});
it("records an identity change for the same IMO", async () => {
  const f = (mmsi: number, flag: string, seen: string) => ({ features: [{ geometry: { type: "Point", coordinates: [25, 60] }, properties: { kind: "vessel", mmsi, imo: 9187629, flag, type: 80, seen, source: "digitraffic" } }] });
  await snap(f(201, "AA", "2026-12-02T22:00:00Z"));
  await snap(f(202, "BB", "2026-12-02T22:10:00Z"));
  await snap(f(201, "AA", "2026-12-02T22:05:00Z"));
  expect((await db.query("select mmsi::int, flag from public.vessels where imo = '9187629'")).rows).toEqual([{ mmsi: 202, flag: "BB" }]);
  expect(await count("public.vessel_identity_history h join public.vessels v on v.id = h.vessel_id where v.imo = '9187629'")).toBe(2);
});
it("stores draught and destination only when they change", async () => {
  const f = (draught: number, destination: string, seen: string) => ({ features: [{ geometry: { type: "Point", coordinates: [25, 60] }, properties: { kind: "vessel", mmsi: 301, imo: 9187655, type: 80, draught, destination, seen, source: "digitraffic" } }] });
  await snap(f(8.5, "primorsk", "2026-12-02T20:00:00Z"));
  await snap(f(8.5, "primorsk", "2026-12-02T21:00:00Z"));
  await snap(f(12.1, "primorsk", "2026-12-02T22:00:00Z"));
  await snap(f(99, "primorsk", "2026-12-02T22:10:00Z"));
  const r = await db.query("select draught, destination from public.voyage_reports where mmsi = 301 order by ts");
  expect(r.rows.map((x) => [x.draught === null ? null : Number(Number(x.draught).toFixed(1)), x.destination])).toEqual([[8.5, "PRIMORSK"], [12.1, "PRIMORSK"], [null, "PRIMORSK"]]);
  const c = await db.query("select mmsi::int, draught, lat, lon from public.voyage_changes(36500) where mmsi = 301");
  expect(c.rows).toHaveLength(3);
  expect(c.rows[0]).toMatchObject({ mmsi: 301, lat: 60, lon: 25 });
});
it("allows draught change events", async () => {
  await db.query("insert into public.vessels (imo) values ('9000001') on conflict do nothing");
  await db.query("insert into public.events (type, vessel_id, start_ts, confidence, source, dedupe_key) select 'draught_change', id, now(), 0.4, 'openwaters', 'draught:t' from public.vessels where imo = '9000001'");
  await expect(db.query("insert into public.events (type, vessel_id, start_ts, confidence, source, dedupe_key) select 'port_call', id, now(), 0.4, 'x', 'pc:t' from public.vessels where imo = '9000001'")).rejects.toThrow(/events_type_check/);
});
it("rejects an error payload", async () => expect(snap({ error: "x" })).rejects.toThrow(/FeatureCollection/));
it("retention keeps listed vessels longer and drops the rest", async () => {
  await db.query("truncate public.positions");
  await db.query("insert into public.sanction_listings (imo, list_name, list_ref) values ('9187629','OFAC SDN','t')");
  await db.query("insert into public.positions (mmsi, ts, zone, geog, source) select m, now() - d * interval '1 day', 'z', 'POINT(1 1)', 't' from unnest(array[202, 999]) m, unnest(array[1, 8, 91]) d");
  await db.query("select ingest.retention()");
  const r = await db.query("select mmsi::int, count(*)::int c from public.positions group by 1 order by 1");
  expect(r.rows).toEqual([{ mmsi: 202, c: 2 }, { mmsi: 999, c: 1 }]);
});
it("is out of reach of public roles", async () => {
  await db.query("begin; set local role anon");
  await expect(db.query("select ingest.retention()")).rejects.toThrow(/permission denied/);
  await db.query("rollback");
});
it("uses the same zones as the app", async () => {
  const r = await db.query("select id, array[s,w,n,e]::float8[] b from ingest.zones");
  expect(new Map(r.rows.map((x) => [x.id, x.b]))).toEqual(new Map(ZONES.map((z) => [z.id, [...z.bbox]])));
});
