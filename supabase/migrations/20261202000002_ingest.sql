-- Ingest logic lives in a schema that the Data API does not expose.
create schema ingest;
revoke all on schema ingest from public;

create table ingest.zones (id text primary key, name text not null, s numeric not null, w numeric not null, n numeric not null, e numeric not null);
insert into ingest.zones values
  ('gulf_finland','Gulf of Finland',58.5,20,60.7,30.5),
  ('south_baltic','South Baltic',53.5,10,58.5,21),
  ('sea_of_japan','Sea of Japan',38,130,44,142),
  ('malacca','Malacca and Singapore',0,99,6,106),
  ('uae_gulf','UAE Gulf',24,51,27,57),
  ('red_sea_s','Red Sea south and Gulf of Aden',11,40,21,50),
  ('red_sea_n','Red Sea north',20,33,30,40);
create table ingest.requests (request_id bigint primary key, zone text not null references ingest.zones, requested_at timestamptz not null default now());
alter table ingest.zones enable row level security;
alter table ingest.requests enable row level security;

create function ingest.jnum(j jsonb) returns numeric language sql immutable set search_path = '' as
$$ select case when jsonb_typeof(j) = 'number' then (j #>> '{}')::numeric end $$;

create function ingest.jtext(j jsonb) returns text language sql immutable set search_path = '' as
$$ select case when jsonb_typeof(j) = 'string' then nullif(btrim(regexp_replace(j #>> '{}', '@+$', '')), '') end $$;

create function ingest.valid_imo(v numeric) returns text language sql immutable set search_path = '' as $$
  select case when v = trunc(v) and v between 1000000 and 9999999 and
    (select sum(substr(v::bigint::text, i, 1)::int * (8 - i)) % 10 from generate_series(1, 6) i) = right(v::bigint::text, 1)::int
  then v::bigint::text end $$;

create function ingest.safe_ts(t text) returns timestamptz language plpgsql stable set search_path = '' as $$
begin
  if t !~ '^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?(Z|[+-]\d\d:\d\d)$' then return null; end if;
  return t::timestamptz;
exception when others then return null;
end $$;

create function ingest.snapshot(p_zone text, p jsonb, p_now timestamptz default now()) returns int
language plpgsql set search_path = '' as $$
declare stored int;
begin
  if jsonb_typeof(p -> 'features') is distinct from 'array' then raise exception 'payload is not a FeatureCollection'; end if;
  create temp table if not exists pg_temp.snap (mmsi bigint, imo text, name text, call_sign text, flag text, ship_type int, length_m numeric, lat numeric, lon numeric, ts timestamptz, sog real, cog real, heading smallint, nav_status smallint, source text);
  truncate pg_temp.snap;
  insert into pg_temp.snap
  select x.mmsi::bigint, ingest.valid_imo(x.imo), x.name, x.call_sign, x.flag, x.typ::int,
    case when x.len between 1 and 500 then x.len end, x.lat, x.lon, x.ts,
    case when x.sog between 0 and 102.2 then x.sog end, case when x.cog between 0 and 359.99 then x.cog end,
    case when x.hdg between 0 and 359 then round(x.hdg) end, case when x.nav between 0 and 14 then round(x.nav) end, x.source
  from (
    select f #>> '{geometry,type}' gt, q ->> 'kind' kind, ingest.jnum(q -> 'mmsi') mmsi, ingest.jnum(q -> 'imo') imo,
      ingest.jtext(q -> 'name') name, ingest.jtext(q -> 'callsign') call_sign, ingest.jtext(q -> 'flag') flag,
      ingest.jnum(q -> 'type') typ, ingest.jnum(q -> 'length') len, ingest.jnum(f #> '{geometry,coordinates,0}') lon,
      ingest.jnum(f #> '{geometry,coordinates,1}') lat, ingest.safe_ts(q ->> 'seen') ts, ingest.jnum(q -> 'sog') sog,
      ingest.jnum(q -> 'cog') cog, ingest.jnum(q -> 'heading') hdg, ingest.jnum(q -> 'nav_status') nav, q ->> 'source' source
    from jsonb_array_elements(p -> 'features') f, lateral (select f -> 'properties') as l(q)
  ) x
  where x.gt = 'Point' and x.kind = 'vessel' and x.source <> '' and x.source <> 'aisstream'
    and x.mmsi = trunc(x.mmsi) and x.mmsi between 1 and 999999999
    and x.lat between -90 and 90 and x.lon between -180 and 180
    and (x.typ is null or x.typ between 0 and 255)
    and x.ts between p_now - interval '1 day' and p_now + interval '10 minutes';

  -- All vessel types feed the coverage filter, but only as counts.
  insert into public.cell_traffic (cell, bucket, vessels)
  select (floor(lat / 0.5) * 0.5)::float8::text || '_' || (floor(lon / 0.5) * 0.5)::float8::text,
    to_timestamp(floor(extract(epoch from p_now) / 600) * 600), count(distinct mmsi)
  from pg_temp.snap group by 1, 2
  on conflict (cell, bucket) do update set vessels = greatest(public.cell_traffic.vessels, excluded.vessels);

  delete from pg_temp.snap where ship_type is null or ship_type not between 80 and 89;

  insert into public.vessels as v (imo, mmsi, name, call_sign, flag, ship_type, length_m, first_seen, last_seen)
  select distinct on (imo) imo, mmsi, name, call_sign, flag, ship_type, length_m, ts, ts from pg_temp.snap where imo is not null order by imo, ts desc
  on conflict (imo) do update set mmsi = excluded.mmsi, name = coalesce(excluded.name, v.name), call_sign = coalesce(excluded.call_sign, v.call_sign),
    flag = coalesce(excluded.flag, v.flag), ship_type = excluded.ship_type, length_m = coalesce(excluded.length_m, v.length_m),
    first_seen = least(v.first_seen, excluded.first_seen), last_seen = excluded.last_seen
  where v.last_seen is null or excluded.last_seen > v.last_seen;

  insert into public.vessel_identity_history (vessel_id, mmsi, name, flag, call_sign, observed_at, source)
  select v.id, s.mmsi, s.name, s.flag, s.call_sign, min(s.ts), 'openwaters' from pg_temp.snap s join public.vessels v on v.imo = s.imo
  group by 1, 2, 3, 4, 5 on conflict do nothing;

  insert into public.positions (mmsi, ts, zone, geog, sog, cog, heading, nav_status, source)
  select distinct on (mmsi, ts) mmsi, ts, p_zone, extensions.st_setsrid(extensions.st_makepoint(lon::float8, lat::float8), 4326)::extensions.geography, sog, cog, heading, nav_status, source
  from pg_temp.snap order by mmsi, ts on conflict do nothing;
  get diagnostics stored = row_count;
  return stored;
end $$;

create function ingest.mark(p_source text, p_rows int, p_error text) returns void language sql set search_path = '' as $$
  insert into public.ingest_state as i (source, last_success_at, last_error, rows_ingested)
  values (p_source, case when p_error is null then now() end, p_error, coalesce(p_rows, 0))
  on conflict (source) do update set last_success_at = coalesce(excluded.last_success_at, i.last_success_at),
    last_error = excluded.last_error, rows_ingested = i.rows_ingested + excluded.rows_ingested $$;

create function ingest.retention() returns void language plpgsql set search_path = '' as $$
declare mb bigint;
begin
  delete from public.positions p where ts < now() - interval '90 days';
  delete from public.positions p where ts < now() - interval '7 days' and not exists (
    select 1 from public.vessels v where v.mmsi = p.mmsi and (
      exists (select 1 from public.sanction_listings s where s.imo = v.imo)
      or exists (select 1 from public.risk_scores r where r.vessel_id = v.id and r.band in ('listed','elevated'))));
  delete from public.cell_traffic where bucket < now() - interval '30 days';
  delete from ingest.requests where requested_at < now() - interval '1 day';
  mb := pg_database_size(current_database()) / 1048576;
  perform ingest.mark('database', 0, case when mb > 350 then format('database is %s MB, over 70 percent of 500', mb) end);
end $$;

revoke all on all functions in schema ingest from public;
