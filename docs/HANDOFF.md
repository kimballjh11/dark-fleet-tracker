# Handoff: December 14, 2026 improvement pass

For the next agent working on this repo. It covers what changed in the December 14 pass, why, the current state, how to operate it, and what to do next. Read `CLAUDE.md` first: its owner rules override anything here. Where this file and `docs/DECISIONS.md` disagree, DECISIONS wins.

## 1. State at handoff (2026-12-14)

* **Code:** `main` is pushed to GitHub (`kimballjh11/dark-fleet-tracker`), and CI passes. The working tree is clean.
* **Live data (Supabase project `emtruzveysefligcgmjd`):**
  * 2,879 tankers scored: 233 Listed, 187 Elevated indicators, 200 Watch, 2,259 Normal.
  * 5,070 events and 3,907 sanctions listings.
* **Daily job:** `.github/workflows/refresh.yml` runs once a day on the new scripts. Its first run (49373027139, started by hand) passed in 12 minutes. The old job was cancelled at 90 minutes every day from December 7 to 14.
* **Migration 5:** applied, and `voyage_reports` has been filling since 18:51 UTC.
* **Open decisions:** none. Decisions 29 and 34 were settled by the owner on December 14.
* **Committed locally, not pushed (evening of December 14):** fixes from a code review of this handoff (decisions 39 to 43): hotspots without look-ahead in training, per-cell self-exclusion, an honest forecast test and catalogue check, a new draught rule, input freshness checks, and `vessel_track` in the access checks. They include a refit. The live site keeps the morning's weights until the owner pushes and the next daily run rescores. A dry run with the new weights gave 154 Elevated indicators and 233 Watch.
* **Web app:** runs locally only. It is not deployed: Vercel is signed in, but no project exists.

## 2. The problem this pass solved

The owner said the tracker "mostly highlights the ships that we already have sanctions on". The audit (`docs/IMPROVEMENT_GUIDE.md` sections 1 and 2) confirmed this and found these causes:

1. **Listed floor:** sanctioned ships got an automatic 80 points, so the map was mostly sanctioned ships.
2. **Hand-set weights:** weights were set by hand and checked on the same data they were set on.
3. **Measured too late:** features were measured after listing. Renaming and reflagging happen after a sanction, so the "signals" were consequences of being listed, not warnings before it.
4. **Unused free data:** most of the free evidence chain was unused. That included port visits, loitering, ship age, flag quality, watchlists, port state detentions, and draught.
5. **Timeouts:** the daily job re-downloaded 90 days of tracks for every tanker and timed out every day.

## 3. What was built and the logic behind it

### 3.1 Scoring: fitted on behavior *before* listing
* **Files:**
  * `packages/core/src/features.ts`, `model.ts`, `scoring.ts`
  * `scripts/fit_weights.ts`, which writes `packages/core/src/weights.json` and `hubs.json`. Never edit those two files by hand.
* **Labels:** positives are 83 tankers first listed between June 2025 and November 2026, each measured on the day before its first listing. Negatives are 2,599 unlisted tankers measured on the same dates.
  * **Left out of the negatives:** the 50 unlisted tankers named on a third-party watchlist (all of them in the Ukrainian catalogue at this refit), because many may be positives not yet listed. So the catalogue does shape the main fit; see the outside check in 3.8.
  * **Hotspots in training:** each row's hotspot days use hotspots redrawn as of that row's date (`hubsOn` in `fit_weights.ts`): only listings dated before it, and loitering that had ended by then. Today's scores use today's hotspots.
  * **Why:** this learns what a ship looks like *before* a government acts, which is the only useful question for unlisted ships.
* **Model:** non-negative L2 logistic regression; `l2` is picked by cross-validation (10 in the evening refit). Stratified 5-fold CV uses a Fisher–Yates shuffle.
  * **Why non-negative:** every indicator may only add suspicion. A negative weight would mean "this behavior makes a ship look cleaner", which is not defensible on a public site.
* **Features:** 18 fitted features in 10 display groups (`GROUPS` in `scoring.ts`):
  * age: 15+ and 20+ years
  * flag tiers: IMO false-flag-prone or no-registry, Paris MoU black and grey lists, Russian flag for ocean-going ships only, flag mismatch
  * identity changes: flag, name, shared IMO
  * export voyages from Russia, and from Iran, Venezuela or North Korea
  * GFW intentional AIS gaps
  * hotspot loitering days and offshore loitering days
  * longest stretch without a port call
  * port state detentions
* **Feature judgments:**
  * An *export voyage* is a GFW port visit in an exposed country whose next visit is in a different country. Domestic shuttles don't count (decision 26).
  * The Russian flag counts only for ships of 120 m or more, or 5,000 GT or more when length is unknown, because small domestic Russian tankers were topping the list (decision 27).
  * The Iran/Venezuela/North Korea export weight is floored at the Russian export weight because there are few training examples (decision 28, `fit_weights.ts` line ~102).
* **Points:** fitted weight × feature value × `scale` (14.5976), summed per group, plus fixed points (3.3), capped at 100.
* **Listings add no points.** "Listed" is a separate, factual band: a confirmed IMO match to a named list with its date.

### 3.2 Bands
* **Cutoffs:**
  * Elevated indicators is at least the median pre-listing score of sanctioned tankers (69).
  * Watch is at least the 25th percentile (47).
  * **Why:** "this ship scores like a typical sanctioned tanker did the day before its listing" can be explained to a reader. An arbitrary cutoff can't.
* **Activity rule:** both bands also need 10 or more points outside the profile groups (age, flag, detentions). See `BAND_RULES` and `PROFILE_GROUPS`.
  * **Why:** an old ship under a bad flag that does nothing suspicious must not be flagged. Profile is context; behavior has to be observed.
* **Wording:** the unlisted high band is always "Elevated indicators", never "Suspect" (owner rule).

### 3.3 Fixed points (set by judgment, not fitted; `FIXED` in `scoring.ts`)
* **Close meetings:** 6 per meeting, 14 with a listed tanker, capped at 24 over 90 days. The live position history is too short to fit these.
* **Draught change at sea:** 6 each, capped at 12. The data only started on December 14.
* **Watchlists:** Ukraine's War & Sanctions catalogue gives 25 for ships it tags as shadow fleet and 10 for vessels of interest; a Paris MoU ban gives 10.
  * They are left out of the fit because they overlap with sanctions lists.
  * Watchlist points count as activity.
  * The owner chose on December 14 to keep the Ukrainian catalogue in the score (decision 29). It is always credited as "published by Ukraine's Defence Intelligence, a party to the war", and is never shown as a listing.
  * Its free-text descriptions name owners and must never be read or shown.

### 3.4 Loitering hotspots (`packages/core/src/hubs.ts`, `hubs.json`)
* **How they're found:** a 0.25° cell where 4 or more different sanctioned tankers loitered over 24 months, with neighbouring cells merged. There are 39 of them, named from a fixed table in `fit_weights.ts` (`AREAS`).
* **Self-exclusion, per cell:** a cell that qualifies with exactly 4 listed ships does not count for any of those 4, so a ship never creates its own signal, even inside a large merged hotspot. `hubs.json` lists these cells under `marginal` (60 of the 241 cells in the evening refit), and `hubAt` checks them.
* **Naming:** they are called "hotspots", never "transfer hubs". The data shows ships waiting, not cargo moving (decision 31).
* **Satellite radar:** GFW Sentinel-1 detection counts are shown as context on the hotspot card. They are not scored.

### 3.5 Daily pipeline (`.github/workflows/refresh.yml`, cron `40 10 * * *`)
1. `scripts/download_reference.sh`:
   * downloads OFAC, OpenSanctions sanctions sets and ports, which become `fixtures/private/sanctions.json` and `ports.json`
   * downloads the watchlists and detentions (`ua_war_sanctions`, `paris_mou_banned`, `tokyo`/`black_sea`/`abuja_mou_detention`), which become `fixtures/private/watchlists.json`
2. `scripts/load_reference_data.ts --prune` upserts sanctions listings and removes delisted ones. The owner approved `--prune` on 2026-12-02.
3. `scripts/fetch_gfw.ts --since <13 months ago>` fetches GFW identity, gaps, loitering and port visits for every tanker into `fixtures/private/gfw/`. It takes about 10 minutes with 4 workers.
4. `scripts/detect.ts --write --prune`:
   * **Inputs:** vessels and listings from Supabase, plus the private files above.
   * **Events written:**
     * GFW intentional gaps
     * hotspot loitering of 12 hours or more, stored only for ships in a band so the map stays readable
     * close meetings (rule 2, decision 32) from 7 days of slow positions in Supabase, tagged hub, port area or open sea
     * draught changes, from `rpc/voyage_changes` and each candidate ship's live positions in the 97 hours before the change; re-checked over the last 3 days; skipped if the table is absent
     * identity changes
     * sanction matches
   * **Scores:** writes `risk_scores` with `components` in version 2 format (`StoredScore` in `scoring.ts`: score, activity, band, points, reasons, chips, live counts, trimmed facts, `fitted_on`).
   * **Pruning:** `--prune` deletes only findings that the run re-checks inside their own windows (decision 36). The December 14 GitHub run pruned 0. A manual run earlier that day pruned 9 events found under the old rules.
* **Live AIS is not part of this job.** It is polled inside Supabase (`pg_cron` + `pg_net`, migration 3) every 10 minutes from the anonymous Open Waters tier for 7 zones (`packages/core/src/zones.ts`). `ingest.snapshot` stores it.

### 3.6 Migration 5 (`supabase/migrations/20261214000005_voyage.sql`)
* **What it adds:**
  * `voyage_reports`, which keeps one row only when a ship's draught or destination changes
  * the `draught_change` event type
  * `ingest.snapshot`, now also capturing draught and destination
  * 180-day retention for the new table
  * `public.voyage_changes(p_days)`, callable with the server key only
* **Why:** a draught change far from any port is the most direct free sign of cargo moved at sea.
* **Detector rule** (`DRAUGHT` and `detectDraughtChanges` in `packages/core/src/detect.ts`, decision 42):
  * Only changes are stored, so the report before a change is often days old and was sent in port. The rule therefore compares against the ship's last live position before the change, while it still reported the old draught.
  * It needs: a change of 1.5 m or more; the new report 20 nm or more from any port; the last sighting with the old draught at most 72 hours earlier; the ship tracked through the 24 hours before that sighting, all of it 20 nm or more from any port, with no GFW port call.
  * The live positions catch port stays that GFW port visits, which lag by days, do not show yet. The tracking test drops ships that have just entered a live zone: in a dry run, the only two candidates were tankers correcting their draught at 7 to 11 knots on approach to Singapore.
* **How it was applied:** pasted into the Supabase SQL editor. Before it ran, the live `ingest.snapshot` and `ingest.retention` were hash-checked against migration 2, and they matched.
* **Access check:** `scripts/verify_remote_rls.ts` checks that the public key cannot reach `voyage_reports`, `voyage_changes`, `map_vessels`, `vessel_track` (raw tracks) or `event_points`. Each function is called with valid arguments and must answer "permission denied" (42501): a call with missing arguments returns 404 and would pass a looser test. `packages/core/test/rls.test.ts` covers the same functions locally.

### 3.7 Web app (`apps/web`, Next.js 16, MapLibre)
* **Map (`/`, `components/MapDesk.tsx`):**
  * tabs for Indicators, Listed and Events, with counts and reason chips
  * search, an area filter and a 7/30/90-day event window
  * the legend doubles as a layer switch, and hotspot outlines are drawn on the map
  * a preview card opens before the user leaves the map, Escape closes it, and `/?v=IMO` links straight to a ship
* **Data:** `app/api/map/route.ts` returns the banded vessels, an index of normal ships for search, events, hotspots and sources.
* **Vessel page (`/vessel/[imo]`):**
  * sections: "Why this ship is here", score bars (profile groups in gray), evidence tables, port calls, a track map (`TrackMap.tsx`), lists and watchlists, detentions, identity history
  * a specific "What this does not prove" section
* **Other pages:**
  * `/vessels`: a sortable table (`VesselTable.tsx`)
  * `/status`: freshness in plain words, with a warning when scores are more than 36 hours old
  * `/methodology`: reads its numbers from `weights.json` and `hubs.json`, so it stays in step after a refit
* **Data access (`lib/data.ts`):** the public key for public tables; the server key, on the server only, for the RPCs and private tables such as identity history. Rows still in the old score format are shown as "detail appears after the next daily run".

### 3.8 Validation (in `weights.json` under `validation`, and `docs/DETECTORS.md`)
Numbers from the evening refit of December 14 (decisions 39 to 41). The morning's figures (0.894, 20 of 28, 34%) were partly in-sample and are superseded.
* **Cross-validation:** AUC 0.895, with hotspots redrawn as of each row's date. Rows from mid-2025 see less than 24 months of loitering, because the GFW download starts in June 2024.
* **Forecast test:** a model fitted only on the 55 tankers listed before February 24, 2026 scored the 28 listed from then on: AUC 0.854.
  * Scored as the daily job would have scored them, with scale and band cutoffs from the earlier listings only (Elevated 70, Watch 50) and the activity rule: 18 of the 28 reached Watch or above before their listing.
  * Watchlist points are left out, because the catalogue gives no date for when it named a ship.
  * For comparison, 12.9% of the 868 unlisted tankers measured on the same dates also reached Watch or above.
* **Outside check:** for this check the model is fitted again with the catalogue's unlisted ships kept in training as ordinary unlisted tankers, so the catalogue plays no part in it. Of its top 50 unlisted tankers, 32% are named in the Ukrainian catalogue (top 100: 25%, top 200: 16.5%), against a 1.9% base rate.
* **Hand review** of the top unlisted ships: `IMPROVEMENT_GUIDE.md` section 10.3. It was done on the morning fit.

## 4. What updates by itself and what doesn't

* **Every 10 minutes:** live positions, cell traffic, and draught and destination reports.
* **Daily (GitHub job):**
  * sanctions lists, watchlists including the Ukrainian catalogue (OpenSanctions refreshes it daily), detentions, GFW events
  * then every score and band
  * new catalogue entries gain points the next day; removed ones lose them; a ship that becomes sanctioned moves to Listed
* **Only by hand:**
  * fitted weights, band cutoffs, hotspots, and the validation numbers on the methodology page
  * the fixed points
* **Refitting:** by hand only (decision 37), every few months (`IMPROVEMENT_GUIDE.md` 10.5). The daily job checks out the repo's `weights.json` and `hubs.json`, so a refit reaches the live site only by being committed and pushed (decision 43):
  1. Refresh the lists: `bash scripts/download_reference.sh "$(mktemp -d)" fixtures/private`. This rebuilds `watchlists.json` (watchlists, detentions, build years), `sanctions.json` and `ports.json`. Nothing else refreshes the local copies; the daily job builds its own on the runner.
  2. `pnpm exec tsx --env-file=.env.local scripts/fetch_gfw.ts --since <30 months back>`
  3. `pnpm exec tsx --env-file=.env.local scripts/fit_weights.ts`. It refuses input files over 2 days old.
  4. Review the diff in `weights.json` and `hubs.json`, then run `pnpm check`.
  5. Preview: `pnpm exec tsx --env-file=.env.local scripts/detect.ts` with no flags. It reads the live data but writes only `fixtures/private/detect_report.json`, so you can compare band counts.
  6. Record the new results in DETECTORS.md, `IMPROVEMENT_GUIDE.md` 10.2, README and this file. Commit them with `weights.json` and `hubs.json`.
  7. Ask the owner to push. The next daily run (10:40 UTC) rescores every ship with the new weights and stores hotspot loitering for the new hotspots.
  * Do not run `detect.ts --write` by hand for a refit: the next daily run, using the pushed files, would undo it. `--prune` outside the daily job also needs owner approval (decision 23).

## 5. Operating notes and traps

* **Tools:** `pnpm` lives in `.tools/bin`, so run `export PATH="$PWD/.tools/bin:$PATH"` first. No global installs (owner rule).
* **Secrets:** they are in `.env.local`. Load them with `pnpm exec tsx --env-file=.env.local <script>`, and never print their values.
* **Local Postgres:** for tests, start it with the command in `CLAUDE.md` (port 54329). Then run `pnpm check` for lint, types and 129 tests. CI runs the same checks on PostGIS 17.
* **Input files:** `detect.ts` stops when `watchlists.json` or the GFW files are missing (it used to score silently without watchlists), and with `--write` when any is over 2 days old.
* **Live database DDL:**
  * The `SUPABASE_DB_PASSWORD` in `.env.local` is rejected, and agents never set or type passwords (owner rule). So the only way to run schema changes is the Supabase SQL editor in the owner's browser, signed in with GitHub.
  * Ask before any destructive SQL.
  * Supabase's migration history does not list migrations 1 to 5, because all were pasted by hand.
* **PostgREST:**
  * it returns at most 1,000 rows per request, so page with `offset`
  * geography columns come back as EWKB hex; decode them with `pointFromEwkb` in `packages/core/src/detect.ts`
* **Dev server:**
  * Start it on its own port: `cd apps/web && node copy-worker.mjs && pnpm exec next dev -p 3940 -H 127.0.0.1`.
  * Port 3939 runs this folder's production build with `next start` (log in `.tools/web.log`). The owner had it restarted on December 14. It does not reload: after a change, run `pnpm --filter @dft/web build` and restart it, or check the change on a dev server on another port.
  * `next dev` rewrites `apps/web/next-env.d.ts`. Run `git checkout -- apps/web/next-env.d.ts` before committing.
  * `next.config.ts` turns off the generated `AGENTS.md` files.
* **Data licensing (from `CLAUDE.md`):**
  * `fixtures/private/` is git-ignored: AISHub forbids passing on raw data.
  * Drop Open Waters rows with source `aisstream`.
  * OpenSanctions `mare.shadow` and `mare.detained` are not sanctions.
* **Wording:**
  * Only list matches are facts. Everything else is "suspected" or "unusual activity".
  * Never name owners, managers or crews.
  * Every vessel page states what the evidence does not prove.
  * The test "writes every explanation without accusatory words" in `packages/core/test/scoring.test.ts` guards the explanation templates.
* **Pushing:** the owner decides when to push. Commit locally at the end of each phase.

## 6. Next steps, in suggested order

1. **Check the draught detector after about a week of data.**
   * **Why:** `voyage_reports` started on December 14, and the rule was revised the same evening (decision 42), so it has not produced any events yet.
   * **What to do:** look at the first `draught_change` events by hand, with the ship's track. Crews often correct draught at anchor or on approach to port, so check false positives against the thresholds in `DRAUGHT` before trusting the 6 points. The 24-hour port buffer is a judgment: a crew that updates draught more than a day after leaving port still counts.
2. **Investigate the Red Sea zones.**
   * **Why:** `ingest_state.rows_ingested` (cumulative) is 0 for `openwaters:red_sea_n` and `red_sea_s`: no tanker positions have ever been stored there.
   * **What to do:** find out whether the anonymous Open Waters tier has coverage there. If it doesn't, drop the zones or document the gap on `/status`.
3. **Reduce known false positives** (`IMPROVEMENT_GUIDE.md` 10.3 and 10.4):
   * **Sakhalin trade:** Japanese-flag tankers in the lawful Sakhalin-to-Japan trade.
   * **LPG carriers:** they wait in hotspot areas. The GFW registry ship type may separate them out.
   * **Age:** it is the largest component for 312 of the 387 flagged unlisted ships. Options: cap age points, or require activity from two different groups.
   * **Before changing anything:** rerun the fit and compare the validation numbers.
4. **Show when a ship was added to a watchlist.**
   * **Why:** `build_watchlists.py` stores `since=None` for the Ukrainian catalogue, so vessel pages can't say "named since…".
   * **What to do:** check whether the OpenSanctions entities carry a usable first-seen date. If they do, it would also allow a proper time-split test against the catalogue.
5. **Widen close-meeting coverage.**
   * **Why:** meetings are only found inside the 7 live zones and the last 7 days of positions. None of the 39 found lies in a hotspot, because the hotspots sit outside receiver range.
   * **Candidates:** IMPROVEMENT_GUIDE section 4.2, for example Danish Maritime Authority AIS for Skagen, and Digitraffic. Check each license first.
6. **Remaining launch work from `BUILD_GUIDE.md` (Phases 5, 7 and 8):**
   * Lighthouse 90 or higher and a keyboard-only walkthrough.
   * Deploy to Vercel. The owner creates the project and pastes environment variables, because the owner does sign-ups. Key files are in `.tools/secrets/`.
   * A 48-hour ingest soak test.
   * Alarms for stale data.
   * The policy brief PDF, a personal-site card, resume bullets.
   * Final QA: secrets scan, dependency audit, security review, copy review for defamation risk.
   * Phase 6 (AI dossiers) is replaced by deterministic templates: no Anthropic API (owner rule).
7. **Housekeeping:**
   * `apps/worker/` is empty, because polling moved into Supabase.
   * The `scripts/phase0_*` files are one-off spike scripts.
   * Delete either only with owner approval.

## 7. Where to find more

| File | What it holds |
| --- | --- |
| `CLAUDE.md` | Owner rules (binding) |
| `docs/DECISIONS.md` | Every decision with its reason. Decisions 24 to 38 are from this pass |
| `docs/IMPROVEMENT_GUIDE.md` | The audit, the evidence chain, sources (added, next, do not use), the scoring design, the UX plan, results, known limits |
| `docs/DETECTORS.md` | Detector rules, thresholds, validation results |
| `docs/DATA_SOURCES.md` | Every source, its license and its limits |
| `docs/PROGRESS.md` | Dated progress log, the resume point |
| `BUILD_GUIDE.md` | The original spec and phase plan (DECISIONS wins where they conflict) |
