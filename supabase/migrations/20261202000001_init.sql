create schema if not exists extensions;
create extension if not exists postgis with schema extensions;

create table public.vessels (
  id bigint generated always as identity primary key,
  imo text unique check (imo ~ '^[0-9]{7}$'),
  mmsi bigint check (mmsi between 1 and 999999999),
  name text, call_sign text, flag text, ship_type int, length_m numeric, built_year int,
  first_seen timestamptz, last_seen timestamptz
);
create index on public.vessels (mmsi);

create table public.sanction_listings (
  id bigint generated always as identity primary key,
  vessel_id bigint references public.vessels on delete cascade,
  imo text not null check (imo ~ '^[0-9]{7}$'),
  list_name text not null, list_ref text not null, listed_on date, program text,
  unique (list_name, list_ref)
);
create index on public.sanction_listings (imo);
create index on public.sanction_listings (vessel_id);

create table public.vessel_identity_history (
  id bigint generated always as identity primary key,
  vessel_id bigint not null references public.vessels on delete cascade,
  mmsi bigint, name text, flag text, call_sign text,
  observed_at timestamptz not null, source text not null,
  unique nulls not distinct (vessel_id, mmsi, name, flag, call_sign, source)
);

create table public.positions (
  mmsi bigint not null, ts timestamptz not null, zone text not null,
  geog extensions.geography(Point, 4326) not null,
  sog real, cog real, heading smallint, nav_status smallint, source text not null,
  primary key (mmsi, ts),
  check (source <> 'aisstream')
);
create index on public.positions (ts);
create index on public.positions using gist (geog);

create table public.cell_traffic (
  cell text not null, bucket timestamptz not null, vessels int not null check (vessels >= 0),
  primary key (cell, bucket)
);

create table public.events (
  id bigint generated always as identity primary key,
  type text not null check (type in ('gap','sts','spoof','identity_change','sanction_match','loiter')),
  vessel_id bigint not null references public.vessels on delete cascade,
  counterparty_vessel_id bigint references public.vessels on delete set null,
  start_ts timestamptz not null, end_ts timestamptz,
  geog extensions.geography(Point, 4326),
  details jsonb not null default '{}', confidence real not null check (confidence between 0 and 1),
  source text not null, dedupe_key text not null unique,
  check (end_ts is null or end_ts >= start_ts)
);
create index on public.events (vessel_id, start_ts desc);
create index on public.events (type, start_ts desc);
create index on public.events using gist (geog);

create table public.risk_scores (
  vessel_id bigint primary key references public.vessels on delete cascade,
  score numeric not null check (score between 0 and 100),
  band text not null check (band in ('listed','elevated','watch','normal')),
  components jsonb not null, computed_at timestamptz not null default now()
);
create index on public.risk_scores (score desc);

create table public.dossiers (
  vessel_id bigint primary key references public.vessels on delete cascade,
  markdown text not null, input_hash text not null, generated_at timestamptz not null default now()
);
create table public.briefs (week_start date primary key, markdown text not null, generated_at timestamptz not null default now());
create table public.ports (id bigint generated always as identity primary key, name text not null, geog extensions.geography(Point, 4326) not null, source text not null);
create index on public.ports using gist (geog);
create table public.ingest_state (source text primary key, cursor text, last_success_at timestamptz, last_error text, rows_ingested bigint not null default 0);

do $$
declare t text;
begin
  foreach t in array array['vessels','sanction_listings','vessel_identity_history','positions','cell_traffic','events','risk_scores','dossiers','briefs','ports','ingest_state'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop;
  foreach t in array array['vessels','sanction_listings','events','risk_scores','dossiers','briefs'] loop
    execute format('grant select on public.%I to anon, authenticated', t);
    execute format('create policy public_read on public.%I for select to anon, authenticated using (true)', t);
  end loop;
end $$;
-- The status page must not expose raw error text.
grant select (source, last_success_at, rows_ingested) on public.ingest_state to anon, authenticated;
create policy public_read on public.ingest_state for select to anon, authenticated using (true);
grant usage, select on all sequences in schema public to service_role;
