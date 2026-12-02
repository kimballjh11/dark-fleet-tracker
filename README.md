# Dark Fleet Tracker

A noncommercial map of tankers on sanctions lists, and of unlisted tankers with unusual identity or AIS records, in seven monitored zones.

Sanctions matches are facts, by IMO number, with the list and date. Everything else is an indicator with other possible explanations. The site names no owners, managers or crews, and offers no track downloads. It is not for navigation, compliance screening or enforcement.

## How it works
- Supabase polls Open Waters AIS every 10 minutes (pg_cron and pg_net) into Postgres with PostGIS and row level security.
- A daily GitHub Actions job refreshes sanctions lists, Global Fishing Watch data and track history, then runs the detectors and scores.
- A Next.js site reads the results on the server. The browser never holds a database key.

## Results, December 2, 2026
60 listed and 711 unlisted tankers. Using behavior alone, a listed tanker outscores an unlisted one 74 percent of the time (AUC 0.738, in-sample). Eleven of 60 listed and 4 of 711 unlisted score 30 or more; none reaches 60. Position jumps and short live gaps were tested and left out. See [docs/DETECTORS.md](docs/DETECTORS.md).

## Run it
Copy `.env.example` to `.env.local`, fill it in, then `pnpm install`, `pnpm check` and `pnpm --filter @dft/web dev`. Tests need Postgres with PostGIS; see `.github/workflows/ci.yml`.

## Credits
[Powered by Global Fishing Watch](https://globalfishingwatch.org) (CC BY-NC 4.0). [Open Waters AIS](https://openwaters.io/ais/) and [AISHub](https://www.aishub.net) contributors; historical tracks may include aisstream.io. Fintraffic / digitraffic.fi (CC BY 4.0). BarentsWatch and the Norwegian Coastal Administration (NLOD). Open Waters volunteer database (ODbL). OFAC. [OpenSanctions](https://www.opensanctions.org) (CC BY-NC 4.0). Natural Earth.
