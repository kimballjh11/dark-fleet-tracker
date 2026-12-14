import { readdirSync, readFileSync } from "node:fs";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// Needs a disposable local Postgres with PostGIS; loopback only, so it can never touch Supabase.
const ADMIN = process.env["TEST_DATABASE_URL"] ?? "postgres://dft@127.0.0.1:54329/postgres";
if (!["127.0.0.1", "localhost"].includes(new URL(ADMIN).hostname)) throw new Error("RLS tests must use a local database");
const name = `dft_test_${process.pid}`;
const dir = new URL("../../../supabase/migrations/", import.meta.url);
let admin: pg.Client, db: pg.Client;
const PUBLIC = ["vessels", "sanction_listings", "events", "risk_scores", "dossiers", "briefs"];
const PRIVATE = ["positions", "cell_traffic", "ports", "vessel_identity_history", "voyage_reports"];
const ALL = [...PUBLIC, ...PRIVATE, "ingest_state"];

async function as(role: string, sql: string): Promise<pg.QueryResult> {
  await db.query("begin");
  try {
    await db.query(`set local role ${role}`);
    return await db.query(sql);
  } finally {
    await db.query("rollback");
  }
}

beforeAll(async () => {
  admin = new pg.Client(ADMIN);
  await admin.connect();
  for (const r of ["anon", "authenticated", "service_role"]) {
    await admin.query(`do $$ begin create role ${r} nologin ${r === "service_role" ? "bypassrls" : ""}; exception when duplicate_object then null; end $$`);
  }
  await admin.query(`create database ${name}`);
  const url = new URL(ADMIN);
  url.pathname = `/${name}`;
  db = new pg.Client(url.toString());
  await db.connect();
  // Mirror Supabase's permissive defaults so the migration has to lock things down itself.
  await db.query("grant usage on schema public to anon, authenticated, service_role; alter default privileges in schema public grant all on tables to anon, authenticated, service_role");
  for (const f of readdirSync(dir).sort()) await db.query(readFileSync(new URL(f, dir), "utf8"));
  await db.query("insert into public.vessels (imo, name) values ('9187629', 'TEST')");
  await db.query("insert into public.ingest_state (source, last_error) values ('x', 'boom')");
});
afterAll(async () => {
  await db.end();
  await admin.query(`drop database if exists ${name}`);
  await admin.end();
});

describe.each(["anon", "authenticated"])("%s", (role) => {
  it.each(PUBLIC)("reads %s", async (t) => void (await as(role, `select * from public.${t}`)));
  it.each(PRIVATE)("cannot read %s", async (t) => expect(as(role, `select * from public.${t}`)).rejects.toThrow(/permission denied/));
  it.each(ALL)("cannot write %s", async (t) => {
    await expect(as(role, `insert into public.${t} default values`)).rejects.toThrow(/permission denied/);
    await expect(as(role, `delete from public.${t}`)).rejects.toThrow(/permission denied/);
    await expect(as(role, `truncate public.${t}`)).rejects.toThrow(/permission denied/);
  });
  it.each(["voyage_changes(30)", "map_vessels(48)", "vessel_track(1, 90)", "event_points(90)"])("cannot call %s", async (f) => expect(as(role, `select * from public.${f}`)).rejects.toThrow(/permission denied/));
  it("cannot update vessels", async () => expect(as(role, "update public.vessels set name = 'X'")).rejects.toThrow(/permission denied/));
  it("sees freshness but not raw errors", async () => {
    expect((await as(role, "select source, last_success_at, rows_ingested from public.ingest_state")).rowCount).toBe(1);
    await expect(as(role, "select last_error from public.ingest_state")).rejects.toThrow(/permission denied/);
  });
});
it("service_role can write", async () => {
  expect((await as("service_role", "insert into public.vessels (imo) values ('9187655')")).rowCount).toBe(1);
});
it("has RLS on every app table", async () => {
  const r = await db.query("select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity");
  expect(r.rows).toEqual([]);
});
it("rejects aisstream positions", async () => {
  await expect(db.query("insert into public.positions (mmsi, ts, zone, geog, source) values (1, now(), 'z', 'POINT(1 1)', 'aisstream')")).rejects.toThrow(/check/);
});
