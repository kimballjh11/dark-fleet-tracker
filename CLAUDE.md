# Dark Fleet Tracker

Public, noncommercial portfolio site that flags tankers showing dark fleet indicators. Full spec: BUILD_GUIDE.md. Where it conflicts with docs/DECISIONS.md, DECISIONS wins. Resume from docs/PROGRESS.md.

## Rules from the owner
- Do NOT push to GitHub until the project is finished and the owner says so. Commit locally at the end of each phase.
- All tools stay inside this folder (`.tools/`, git-ignored). No Homebrew or global installs.
- No Anthropic API. Summaries use deterministic templates.
- The unlisted high-score band is called "Elevated indicators", never "Suspect".
- Live data comes from scheduled polling, not a 24/7 worker.
- Never set or type passwords. The owner does account sign-ups.

## Stack
pnpm workspace, strict TypeScript: `apps/web` (Next.js), `apps/worker` (scheduled jobs), `packages/core` (adapters, detectors, scoring), `supabase/` (migrations, RLS). Zod on every external payload. Secrets only in `.env.local`.

## Data rules
- `fixtures/private/` is git-ignored: AISHub forbids passing on raw data. Commit only openly licensed rows.
- Drop Open Waters rows with source `aisstream` (no published terms).
- "Listed" means a confirmed IMO match to a named list with its date. OpenSanctions `mare.shadow` and `mare.detained` are not sanctions.

## Wording
Only list matches are facts. Everything else is "suspected" or "unusual activity". No owners, managers or crews. Each vessel page states what the evidence does not prove.

## Stop and ask the owner for
Credentials, spending, license questions, failed go/no-go tests, accusatory wording, anything destructive.

## Local database
`.tools/pg/bin/pg_ctl -D .tools/pgdata -o "-p 54329 -c listen_addresses=127.0.0.1 -c unix_socket_directories=''" -l .tools/pg.log -w start`
User `dft`, trust auth, loopback only. Postgres 18, PostGIS 3.7.
