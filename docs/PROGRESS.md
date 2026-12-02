# Progress
## Phase 0: done except GFW tests (owner has a token)
## Phase 1: done
Migrations 1 to 3 were applied by hand in the Supabase SQL editor on 2026-12-02 (project emtruzveysefligcgmjd), so Supabase's migration history does not list them. CI has never run (nothing pushed).
## Phase 2: in progress
Done: polling in Supabase (pg_cron + pg_net, anonymous Open Waters tier, every 10 minutes), retention, OFAC listings (1,555) and ports (1,081) loaded. First scheduled run 2026-12-02T23:01Z stored 727 positions and 700 vessels. UAE Gulf had 0 tankers in that run; the feed confirmed it.
Open: 24 hour check, GFW adapter, recurring sanctions refresh (the load was one time), EU/UK/Canada/Swiss dates.
