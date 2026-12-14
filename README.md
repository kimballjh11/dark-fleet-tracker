# Dark Fleet Tracker

A noncommercial map of tankers on sanctions lists, and of unlisted tankers whose records look like those of tankers before they were sanctioned.

Sanctions matches are facts, by IMO number, with the list and date. Everything else is an indicator with other possible explanations. The site names no owners, managers or crews, and offers no track downloads. It is not for navigation, compliance screening or enforcement.

## How it works
- Supabase polls Open Waters AIS every 10 minutes (pg_cron and pg_net) into Postgres with PostGIS and row level security.
- A daily GitHub Actions job refreshes sanctions lists and watchlists, fetches 13 months of Global Fishing Watch identity, port visits, loitering and gaps, then runs the detectors and scores.
- Weights are fitted by hand with `scripts/fit_weights.ts` on what tankers looked like the day before their first listing; the daily job never refits.
- A Next.js site reads the results on the server. The browser never holds a database key.

## Results, December 14, 2026
Trained on 83 tankers measured the day before their first listing, against 2,599 unlisted tankers measured on the same dates (unlisted tankers on third-party watchlists are left out of training). Cross-validated AUC 0.895. On the 28 tankers listed since February 24, 2026, a model fitted only on earlier listings scored AUC 0.854, and 18 of the 28 reached Watch level or above before they were listed, with cutoffs also set from earlier listings; 13 percent of unlisted tankers on the same dates did too. In a fit that keeps the catalogue's unlisted tankers in training as ordinary unlisted ships, 32 percent of the 50 highest-scoring unlisted tankers are named in Ukraine's War & Sanctions catalogue, against 1.9 percent of all unlisted tankers. With these weights: 233 listed, 154 Elevated indicators, 233 Watch, out of 2,882. See [docs/IMPROVEMENT_GUIDE.md](docs/IMPROVEMENT_GUIDE.md) and [docs/DETECTORS.md](docs/DETECTORS.md).

## Run it
Copy `.env.example` to `.env.local`, fill it in, then `pnpm install`, `pnpm check` and `pnpm --filter @dft/web dev`. Tests need Postgres with PostGIS; see `.github/workflows/ci.yml`.

## Credits
[Powered by Global Fishing Watch](https://globalfishingwatch.org) (CC BY-NC 4.0). [Open Waters AIS](https://openwaters.io/ais/) and [AISHub](https://www.aishub.net) contributors; historical tracks may include aisstream.io. Fintraffic / digitraffic.fi (CC BY 4.0). BarentsWatch and the Norwegian Coastal Administration (NLOD). Open Waters volunteer database (ODbL). OFAC. [OpenSanctions](https://www.opensanctions.org) (CC BY-NC 4.0), including the Defence Intelligence of Ukraine War & Sanctions catalogue and Paris, Tokyo, Black Sea and Abuja MoU data. Paris MoU flag lists. IMO false-flag reporting. Natural Earth.
