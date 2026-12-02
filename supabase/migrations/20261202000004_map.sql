-- Latest position per scored vessel. Server only: the website shows these, the public API does not expose them.
create function public.map_vessels(p_hours int default 48) returns table (vessel_id bigint, imo text, mmsi bigint, name text, flag text, length_m numeric, score numeric, band text, components jsonb, lat float8, lon float8, sog real, ts timestamptz, zone text)
language sql stable set search_path = '' as $$
  select v.id, v.imo, v.mmsi, v.name, v.flag, v.length_m, r.score, r.band, r.components,
    extensions.st_y(p.geog::extensions.geometry), extensions.st_x(p.geog::extensions.geometry), p.sog, p.ts, p.zone
  from public.vessels v join public.risk_scores r on r.vessel_id = v.id
  left join lateral (select * from public.positions q where q.mmsi = v.mmsi and q.ts > now() - make_interval(hours => p_hours) order by q.ts desc limit 1) p on true
$$;
create function public.vessel_track(p_mmsi bigint, p_days int default 90) returns table (ts timestamptz, lat float8, lon float8, sog real)
language sql stable set search_path = '' as $$
  select p.ts, extensions.st_y(p.geog::extensions.geometry), extensions.st_x(p.geog::extensions.geometry), p.sog
  from public.positions p where p.mmsi = p_mmsi and p.ts > now() - make_interval(days => p_days) order by p.ts
$$;
create function public.event_points(p_days int default 90) returns table (id bigint, type text, vessel_id bigint, imo text, name text, start_ts timestamptz, end_ts timestamptz, lat float8, lon float8, confidence real, source text, details jsonb)
language sql stable set search_path = '' as $$
  select e.id, e.type, e.vessel_id, v.imo, v.name, e.start_ts, e.end_ts, extensions.st_y(e.geog::extensions.geometry), extensions.st_x(e.geog::extensions.geometry), e.confidence, e.source, e.details
  from public.events e join public.vessels v on v.id = e.vessel_id where e.start_ts > now() - make_interval(days => p_days) and e.geog is not null
$$;
revoke all on function public.map_vessels(int), public.vessel_track(bigint, int), public.event_points(int) from public, anon, authenticated;
grant execute on function public.map_vessels(int), public.vessel_track(bigint, int), public.event_points(int) to service_role;
grant usage on schema extensions to service_role;
