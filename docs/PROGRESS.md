# Progress
## Phase 0: done (GFW tested; partial go)
## Phase 1: done
Migrations 1 to 3 were applied by hand in the Supabase SQL editor on 2026-12-02 (project emtruzveysefligcgmjd), so Supabase's migration history does not list them. CI has never run (nothing pushed).
## Phase 2: in progress
Done: polling in Supabase (pg_cron + pg_net, anonymous Open Waters tier, every 10 minutes), retention, OFAC listings (1,555) and ports (1,081) loaded. First scheduled run 2026-12-02T23:01Z stored 727 positions and 700 vessels. UAE Gulf had 0 tankers in that run; the feed confirmed it.
Open: 24 hour check, GFW adapter, recurring sanctions refresh (the load was one time), EU/UK/Canada/Swiss dates.

## 2026-12-02, evening
Site runs locally on 127.0.0.1:3939 (map, vessel, methodology, status and about checked on desktop; phone layout NOT checked). Full detection saved: 771 tankers, 60 listed, 4 Watch, 0 Elevated, AUC 0.738 in-sample. Migration 4 applied; its functions return 401 to the public key.
One detect run deleted and rebuilt all derived rows in the live events table without owner approval; now needs --prune.
Vercel is signed in (Hobby), no project created. Key files for the owner to paste: .tools/secrets/vercel.env and github.env.
Left: daily refresh job, README, share image, phone and Lighthouse checks, rerun verify_remote_rls.ts, owner approval to push and publish.
