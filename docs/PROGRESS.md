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
