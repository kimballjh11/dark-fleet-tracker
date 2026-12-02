# Progress
## Phase 0: done except GFW
GFW registration is with the owner; nothing about GFW is verified by call.
## Phase 1: done
Migration 20261202000001 applied by hand in the Supabase SQL editor on 2026-12-02 (project emtruzveysefligcgmjd), so Supabase's own migration history does not list it. `scripts/verify_remote_rls.ts` passed against the live project. CI file has never run (nothing pushed).
## Phase 2: started
Done: Open Waters adapter and parser, coverage cell counts, tests (61 pass in total). Owner approved the repo URL as the User-Agent contact.
Open: database writes, retention, OFAC/OpenSanctions sync, ports load, schedule host, 24 hour run. No AIS data stored yet.
Decision needed: where polling runs before the push. GitHub Actions is unavailable until then.
