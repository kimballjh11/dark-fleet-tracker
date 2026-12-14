-- Migration 5 (additive). Records draught and destination changes from the 10-minute poll, and allows a draught_change event type.
-- A draught change far from any port is the most direct free signal of cargo moved at sea.

alter table public.events drop constraint if exists events_type_check;
alter table public.events add constraint events_type_check
  check (type in ('gap','sts','spoof','identity_change','sanction_match','loiter','draught_change'));

-- Only changes are stored: one row when a ship's reported draught or destination differs from its last stored report.
create table public.voyage_reports (
  mmsi bigint not null, ts timestamptz not null,
  draught real check (draught is null or draught between 0.1 and 25.5),
  destination text,
  geog extensions.geography(Point, 4326) not null,
  source text not null,
  primary key (mmsi, ts),
  check (source <> 'aisstream')
);
create index on public.voyage_reports (ts);
alter table public.voyage_reports enable row level security;
revoke all on public.voyage_reports from anon, authenticated;
grant select, insert, update, delete on public.voyage_reports to service_role;

-- Same as migration 2, plus draught and destination. A new temp table name avoids clashing with the old shape in a pooled session.
create or replace function ingest.snapshot(p_zone text, p jsonb, p_now timestamptz default now()) returns int
language plpgsql set search_path = '' as $$
declare stored int;
begin
  if jsonb_typeof(p -> 'features') is distinct from 'array' then raise exception 'payload is not a FeatureCollection'; end if;
  create temp table if not exists pg_temp.snap2 (mmsi bigint, imo text, name text, call_sign text, flag text, ship_type int, length_m numeric, lat numeric, lon numeric, ts timestamptz, sog real, cog real, heading smallint, nav_status smallint, source text, draught real, destination text);
  truncate pg_temp.snap2;
  insert into pg_temp.snap2
  select x.mmsi::bigint, ingest.valid_imo(x.imo), x.name, x.call_sign, x.flag, x.typ::int,
    case when x.len between 1 and 500 then x.len end, x.lat, x.lon, x.ts,
    case when x.sog between 0 and 102.2 then x.sog end, case when x.cog between 0 and 359.99 then x.cog end,
    case when x.hdg between 0 and 359 then round(x.hdg) end, case when x.nav between 0 and 14 then round(x.nav) end, x.source,
    case when x.dr between 0.1 and 25.5 then x.dr end, left(x.dest, 40)
  from (
    select f #>> '{geometry,type}' gt, q ->> 'kind' kind, ingest.jnum(q -> 'mmsi') mmsi, ingest.jnum(q -> 'imo') imo,
      ingest.jtext(q -> 'name') name, ingest.jtext(q -> 'callsign') call_sign, ingest.jtext(q -> 'flag') flag,
      ingest.jnum(q -> 'type') typ, ingest.jnum(q -> 'length') len, ingest.jnum(f #> '{geometry,coordinates,0}') lon,
      ingest.jnum(f #> '{geometry,coordinates,1}') lat, ingest.safe_ts(q ->> 'seen') ts, ingest.jnum(q -> 'sog') sog,
      ingest.jnum(q -> 'cog') cog, ingest.jnum(q -> 'heading') hdg, ingest.jnum(q -> 'nav_status') nav, q ->> 'source' source,
      ingest.jnum(q -> 'draught') dr, upper(ingest.jtext(q -> 'destination')) dest
    from jsonb_array_elements(p -> 'features') f, lateral (select f -> 'properties') as l(q)
  ) x
  where x.gt = 'Point' and x.kind = 'vessel' and x.source <> '' and x.source <> 'aisstream'
    and x.mmsi = trunc(x.mmsi) and x.mmsi between 1 and 999999999
    and x.lat between -90 and 90 and x.lon between -180 and 180
    and (x.typ is null or x.typ between 0 and 255)
    and x.ts between p_now - interval '1 day' and p_now + interval '10 minutes';

  insert into public.cell_traffic (cell, bucket, vessels)
  select (floor(lat / 0.5) * 0.5)::float8::text || '_' || (floor(lon / 0.5) * 0.5)::float8::text,
    to_timestamp(floor(extract(epoch from p_now) / 600) * 600), count(distinct mmsi)
  from pg_temp.snap2 group by 1, 2
  on conflict (cell, bucket) do update set vessels = greatest(public.cell_traffic.vessels, excluded.vessels);

  delete from pg_temp.snap2 where ship_type is null or ship_type not between 80 and 89;

  insert into public.vessels as v (imo, mmsi, name, call_sign, flag, ship_type, length_m, first_seen, last_seen)
  select distinct on (imo) imo, mmsi, name, call_sign, flag, ship_type, length_m, ts, ts from pg_temp.snap2 where imo is not null order by imo, ts desc
  on conflict (imo) do update set mmsi = excluded.mmsi, name = coalesce(excluded.name, v.name), call_sign = coalesce(excluded.call_sign, v.call_sign),
    flag = coalesce(excluded.flag, v.flag), ship_type = excluded.ship_type, length_m = coalesce(excluded.length_m, v.length_m),
    first_seen = least(v.first_seen, excluded.first_seen), last_seen = excluded.last_seen
  where v.last_seen is null or excluded.last_seen > v.last_seen;

  insert into public.vessel_identity_history (vessel_id, mmsi, name, flag, call_sign, observed_at, source)
  select v.id, s.mmsi, s.name, s.flag, s.call_sign, min(s.ts), 'openwaters' from pg_temp.snap2 s join public.vessels v on v.imo = s.imo
  group by 1, 2, 3, 4, 5 on conflict do nothing;

  -- Latest report per ship, kept only when draught or destination changed since its last stored report.
  insert into public.voyage_reports (mmsi, ts, draught, destination, geog, source)
  select s.mmsi, s.ts, s.draught, s.destination, extensions.st_setsrid(extensions.st_makepoint(s.lon::float8, s.lat::float8), 4326)::extensions.geography, s.source
  from (select distinct on (mmsi) * from pg_temp.snap2 order by mmsi, ts desc) s
  where (s.draught is not null or s.destination is not null)
    and row(s.draught, s.destination) is distinct from (select row(r.draught, r.destination) from public.voyage_reports r where r.mmsi = s.mmsi order by r.ts desc limit 1)
  on conflict do nothing;

  insert into public.positions (mmsi, ts, zone, geog, sog, cog, heading, nav_status, source)
  select distinct on (mmsi, ts) mmsi, ts, p_zone, extensions.st_setsrid(extensions.st_makepoint(lon::float8, lat::float8), 4326)::extensions.geography, sog, cog, heading, nav_status, source
  from pg_temp.snap2 order by mmsi, ts on conflict do nothing;
  get diagnostics stored = row_count;
  return stored;
end $$;

-- Retention: voyage reports are small and kept 180 days.
create or replace function ingest.retention() returns void language plpgsql set search_path = '' as $$
declare mb bigint;
begin
  delete from public.positions p where ts < now() - interval '90 days';
  delete from public.positions p where ts < now() - interval '7 days' and not exists (
    select 1 from public.vessels v where v.mmsi = p.mmsi and (
      exists (select 1 from public.sanction_listings s where s.imo = v.imo)
      or exists (select 1 from public.risk_scores r where r.vessel_id = v.id and r.band in ('listed','elevated'))));
  delete from public.voyage_reports where ts < now() - interval '180 days';
  delete from public.cell_traffic where bucket < now() - interval '30 days';
  delete from ingest.requests where requested_at < now() - interval '1 day';
  mb := pg_database_size(current_database()) / 1048576;
  perform ingest.mark('database', 0, case when mb > 350 then format('database is %s MB, over 70 percent of 500', mb) end);
end $$;

-- Draught history for the detector, server only.
create or replace function public.voyage_changes(p_days int default 30) returns table (mmsi bigint, ts timestamptz, draught real, destination text, lat float8, lon float8)
language sql stable set search_path = '' as $$
  select r.mmsi, r.ts, r.draught, r.destination, extensions.st_y(r.geog::extensions.geometry), extensions.st_x(r.geog::extensions.geometry)
  from public.voyage_reports r where r.ts > now() - make_interval(days => p_days) order by r.mmsi, r.ts
$$;
revoke all on function public.voyage_changes(int) from public, anon, authenticated;
grant execute on function public.voyage_changes(int) to service_role;
revoke all on all functions in schema ingest from public;
