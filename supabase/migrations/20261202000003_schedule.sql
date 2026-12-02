-- Supabase only: skipped where pg_cron and pg_net are unavailable (local tests, CI).
do $outer$
begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    execute 'revoke execute on function public.rls_auto_enable() from public, anon, authenticated';
  end if;
  if (select count(*) from pg_available_extensions where name in ('pg_cron','pg_net')) < 2 then return; end if;
  execute 'create extension if not exists pg_cron';
  execute 'create extension if not exists pg_net with schema extensions';

  execute $f$
    create or replace function ingest.poll() returns void language plpgsql set search_path = '' as $$
    declare z record;
    begin
      for z in select * from ingest.zones loop
        insert into ingest.requests (request_id, zone) values (net.http_get(
          url := format('https://ais.openwaters.io/v1/vessels?bbox=%s,%s,%s,%s&max_age=30m', z.s, z.w, z.n, z.e),
          headers := '{"User-Agent":"dark-fleet-tracker/0.1 (+https://github.com/kimballjh11/dark-fleet-tracker)"}'::jsonb,
          timeout_milliseconds := 45000), z.id);
      end loop;
    end $$ $f$;

  execute $f$
    create or replace function ingest.collect() returns void language plpgsql set search_path = '' as $$
    declare r record; n int;
    begin
      for r in select q.request_id, q.zone, q.requested_at, h.id as hid, h.status_code, h.content, h.error_msg
               from ingest.requests q left join net._http_response h on h.id = q.request_id order by q.requested_at loop
        if r.hid is null then
          if r.requested_at > now() - interval '8 minutes' then continue; end if;
          perform ingest.mark('openwaters:' || r.zone, 0, 'no response');
        elsif r.status_code is distinct from 200 then
          perform ingest.mark('openwaters:' || r.zone, 0, coalesce(r.error_msg, 'HTTP ' || r.status_code, 'unknown error'));
        else
          begin
            n := ingest.snapshot(r.zone, r.content::jsonb, now());
            perform ingest.mark('openwaters:' || r.zone, n, null);
          exception when others then
            perform ingest.mark('openwaters:' || r.zone, 0, left(sqlerrm, 300));
          end;
        end if;
        delete from ingest.requests where request_id = r.request_id;
        delete from net._http_response where id = r.request_id;
      end loop;
    end $$ $f$;
  execute 'revoke all on all functions in schema ingest from public';

  perform cron.schedule('dft-poll', '*/10 * * * *', 'select ingest.poll()');
  perform cron.schedule('dft-collect', '1-59/10,4-59/10 * * * *', 'select ingest.collect()');
  perform cron.schedule('dft-retention', '17 9 * * *', 'select ingest.retention()');
  perform cron.schedule('dft-cron-log', '23 9 * * *', $c$delete from cron.job_run_details where end_time < now() - interval '3 days'$c$);
end $outer$;
