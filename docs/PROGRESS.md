# Progress
## Phase 0: done except GFW
GFW registration is with the owner; nothing about GFW is verified by call.
## Phase 1: built and passing locally, not yet applied to Supabase
Workspace, env validation, logging, zones, typed client, migration, RLS tests, CI file. Lint, typecheck and 53 tests pass on Postgres 18 / PostGIS 3.7. CI has never run because nothing is pushed.
Supabase keys are in .env.local and accepted by the project (emtruzveysefligcgmjd).
Remaining: apply the migration to Supabase and re-check RLS there with the publishable key.
## Next
Phase 2: ingest adapters and scheduled polling.
