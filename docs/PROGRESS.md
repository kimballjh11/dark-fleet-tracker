# Progress
Latest handoff for a new agent: docs/HANDOFF.md (December 14 pass: what changed, why, how to run it, next steps).
## Phase 0: done (GFW tested; partial go)
## Phase 1: done
Migrations 1 to 3 were applied by hand in the Supabase SQL editor on 2026-12-02 (project emtruzveysefligcgmjd), so Supabase's migration history does not list them. Migrations 4 and 5 were applied the same way (5 on 2026-12-14).
## Phase 2: in progress
Done: polling in Supabase (pg_cron + pg_net, anonymous Open Waters tier, every 10 minutes), retention, OFAC listings (1,555) and ports (1,081) loaded. First scheduled run 2026-12-02T23:01Z stored 727 positions and 700 vessels. UAE Gulf had 0 tankers in that run; the feed confirmed it.
Open: 24 hour check, GFW adapter, recurring sanctions refresh (the load was one time), EU/UK/Canada/Swiss dates.

## 2026-12-02, evening
Site runs locally on 127.0.0.1:3939 (map, vessel, methodology, status and about checked on desktop; phone layout NOT checked). Full detection saved: 771 tankers, 60 listed, 4 Watch, 0 Elevated, AUC 0.738 in-sample. Migration 4 applied; its functions return 401 to the public key.
One detect run deleted and rebuilt all derived rows in the live events table without owner approval; now needs --prune.
Vercel is signed in (Hobby), no project created. Key files for the owner to paste: .tools/secrets/vercel.env and github.env.
Left: daily refresh job, README, share image, phone and Lighthouse checks, rerun verify_remote_rls.ts, owner approval to push and publish.

## 2026-12-14: improvement pass (autonomous, owner away)
Audit and plan: docs/IMPROVEMENT_GUIDE.md (section 10 has results and owner actions).
Done: GFW port visits, loitering, gaps, identity and SAR; OpenSanctions watchlists and detentions; fitted pre-listing score with activity rule; 39 loitering hotspots; new daily detector reading live positions from Supabase; refresh workflow without track backfill; web overhaul (tabs, chips, preview card, search, layers, hotspots, dossier pages, /vessels, plain status). Live database rescored with --prune: 2,874 tankers, 233 listed, 187 Elevated, 200 Watch; 5,069 events. `pnpm check` passes (121 tests); `next build` passes; checked at desktop and phone width.
Owner-requested follow-up, same day: deleted scripts/fetch_gfw.mjs and backfill_tracks.mjs; applied migration 5 in the Supabase SQL editor (live functions matched the repo first; verify_remote_rls.ts now covers voyage_reports and the server-only functions and passes); pushed to GitHub (CI passed). First run of the new daily job on GitHub (run 49373027139, started by hand): all steps passed in 12 minutes; 2,879 tankers scored (233 listed, 187 Elevated, 200 Watch), 5,070 events, nothing pruned, voyage_reports detected. The scratch query saved in the Supabase SQL editor was deleted.
Owner kept the Ukrainian catalogue in the score (DECISIONS 29). Nothing open for the owner; the database password in .env.local is still rejected but nothing needs it.

## 2026-12-14, evening: code review fixes (committed locally, not pushed)
The owner asked for the 2 important and 6 pre-existing findings of a code review of the handoff to be fixed (DECISIONS 39 to 43). Hotspots in training are redrawn as of each row's date; self-exclusion is per cell; the forecast test uses only earlier listings for its cutoffs and applies the activity rule; the catalogue check uses a fit that keeps catalogue ships in training; the draught rule compares against the last live sighting and needs a tracked day at sea; detect.ts and fit_weights.ts check their input files; `vessel_track` is in both access checks. Refit with fresh files from that morning: CV AUC 0.895, forecast 18 of 28 (12.9 percent of unlisted on the same dates), outside check 32 percent against 1.9. Dry run of detect.ts (no write): 233 listed, 154 Elevated, 233 Watch of 2,882; 0 draught changes (the 2 candidates were draught corrections on approach to Singapore). `pnpm check` passes (129 tests). The live site changes only after the owner pushes and the next daily run.

## 2026-12-14, afternoon: look of the header and methodology page (owner request)
Main menu now has a Map tab first and underlines the current page (a vessel page counts as Vessels): `components/MainNav.tsx`. Header height is the `--top` CSS variable (48px), which the map desk uses. Methodology: the four bands are cards, "How the score is built" is three numbered steps plus a callout for the judgment-set points (wording unchanged), and the scoring table breaks out to 1180px so Points stays on one line; on phones it scrolls sideways. Checked at 1470px and at 390px (emulated phone, no horizontal overflow). Typecheck passes; `next build` not run because the owner's server on port 3939 serves the old build from `.next`.
