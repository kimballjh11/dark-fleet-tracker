# Dark Fleet Tracker: Build Guide for Claude Code

Owner: Kimball Hansen. Prepared December 2, 2026.
Read this whole file before writing any code. Then follow the kickoff prompt in Section 14.

## 1. Mission and success criteria

Build a public, portfolio grade web app that watches oil tankers worldwide and flags the ones that look like part of the sanctions evading "dark fleet": tankers that switch off their AIS transponders, meet other tankers mid ocean, spoof their positions, change identities, or appear on sanctions lists.

The project must show three things at once: real analytical thinking, real engineering, and real communication. Success looks like this:

* A live, deployed site with a dark investigative map, a ranked list of suspect tankers, and a dossier page per vessel.
* Detection logic that is documented, tested, and honest about its limits.
* A methodology page, a README, a one page policy brief (PDF), a personal website embed card, and resume bullets.
* Zero paid infrastructure. The only optional cost is the Claude API for AI written dossiers, and that has a hard budget cap.

Quality bar: "ASAP without cutting corners." Move fast, but every phase ends with passing tests and a working checkpoint.

## 2. Decisions locked from the interview

| Topic | Decision |
| --- | --- |
| Purpose | Portfolio piece |
| Regions | Global scope, with a reality adjustment explained in Section 3 |
| Detectors | AIS gaps, ship to ship meetups, sanctions matching, spoofing and identity changes |
| Data mode | Live stream with saved history |
| Design | Dark investigative style |
| Stack | Next.js, Supabase, MapLibre |
| Hosting | Free tiers only (see Section 9 for the real constraints) |
| AI layer | Claude written vessel dossiers and weekly briefs |
| Extras | Methodology page and README, personal website embed and resume bullets, one page policy brief PDF |
| Working mode | Fully autonomous, with Kimball answering questions and unblocking roadblocks as they come up |

## 3. Data source reality check (read this first)

The original plan used AISStream.io. That plan is dead. As of December 2, 2026:

* AISStream's own documentation says it will be deprecated and shut down on December 31, 2026 (UTC).
* Its home page says new account sign ups and API key creation are currently disabled.
* It also had repeated outages during 2026.

Do not build on AISStream. Replace it with a two layer design that uses only sources whose terms allow a public, noncommercial site.

**Layer A, global backbone: Global Fishing Watch (GFW) API v3.** REST, free for noncommercial use under CC BY-NC 4.0. Limits are 50,000 requests per day and 1,500,000 per month per user, and exceeding them returns HTTP 429 with a 24 hour or 30 day block. Attribution is required: show "Powered by Global Fishing Watch" with a link to globalfishingwatch.org on the site. What it gives us, worldwide, for all vessel types:
* AIS gap events (GFW records every gap of 6 hours or more as a "naive gap", and the parameter that flagged intentional disabling was removed from the Events API, so we must apply our own filtering).
* Encounter events, loitering events, and port visit events.
* Vessel identity data (IMO, MMSI, flag, vessel type, registry information).
* Hourly vessel presence positions, available up to about 96 hours ago.
Its data is delayed by days, so this layer powers "global and recent history", not "live".

**Layer B, live hot zones: Open Waters AIS.** Its free tier works without an account at 2 streams, 20 messages per second and roughly a 10 by 10 degree box. A free personal token raises that to 2 streams, 50 messages per second and roughly a 20 by 20 degree box, or 50 vessels by MMSI anywhere. It offers an AISStream compatible WebSocket at `/v0/stream`, a native `/v1/stream`, and REST vessel tracks of up to 366 days. Worldwide terrestrial coverage comes via AISHub, about a minute behind. Licenses are per source (AISHub requires attribution). Everything in this paragraph comes from the vendor's own comparison page, so Phase 0 must verify it with real calls.

**What "global" means on free tiers.** There is no free global live AIS feed. So the product is: global events and identity from GFW, plus a live layer in two hot zones chosen in Phase 0. Default candidates: (1) Persian Gulf, Strait of Hormuz, Gulf of Oman, Arabian Sea, and (2) Red Sea, Bab al-Mandab, Gulf of Aden. A third zone (Malacca and Singapore, a known ship to ship transfer area) is a stretch goal that can run on a rotating schedule. Be upfront about this on the methodology page.

**Providers to avoid for a public site.** Datalastic bans exposing its data in a public facing application. MyShipTracking prohibits public or third party use. VesselFinder and Kpler restrict redistribution. AISHub requires you to operate your own receiver. Scraping MarineTraffic or Equasis violates their terms. Do not use any of them.

**Sanctions data.** Use the OFAC SDN list (vessels appear with IMO numbers) and OpenSanctions (free for noncommercial use, with attribution). Also check the UK and EU lists if they are easy to ingest. Verify current download URLs in Phase 0.

**Design for source failure.** Put every source behind an adapter interface (`AisLiveSource`, `EventSource`, `SanctionsSource`). Write the live ingest against the AISStream message schema, since Open Waters `/v0/stream` is compatible, so a future swap is cheap. If Open Waters dies or underdelivers, the app must degrade to GFW only mode and say so on the status page.

Treat every endpoint, dataset ID, field name, and limit in this file as a lead to verify against live documentation, not as truth. Known leads: GFW base `https://gateway.api.globalfishingwatch.org/v3`, bearer token auth, dataset IDs `public-global-gaps-events:latest`, `public-global-encounters-events:latest`, `public-global-loitering-events:latest`, `public-global-port-visits-events:latest`, `public-global-presence:latest`, and a vessel identity dataset (confirm its ID).

## 4. Architecture and stack

Monorepo with pnpm workspaces, TypeScript everywhere.

* `apps/web`: Next.js App Router, TypeScript, Tailwind, MapLibre GL (add deck.gl only if track rendering needs it). Deployed on Vercel Hobby.
* `apps/worker`: Node 22 long running process for the live Open Waters stream, plus scheduled jobs (GFW poll, sanctions sync, detectors, scoring, dossiers, weekly brief).
* `packages/core`: shared types, source adapters, detectors, scoring, geo helpers. This is where unit tests concentrate.
* `supabase/`: SQL migrations, seed data, row level security policies. Use Postgres with PostGIS.
* `fixtures/`: recorded real API responses and NDJSON message captures used for deterministic replay tests.
* `docs/`: DATA_SOURCES.md, DETECTORS.md, DECISIONS.md, PROGRESS.md, METHODOLOGY source text.

Rules: strict TypeScript, no `any` without a comment, zod validation on every external payload, structured logging, environment variables validated at startup, secrets only in `.env.local` and host secret stores, never committed.

If Claude Code believes Python is clearly better for the detectors, record the reasoning in DECISIONS.md and keep the web app in Next.js. Default is TypeScript to keep one toolchain.

## 5. Data model (starting point, refine in Phase 1)

* `vessels`: imo (unique where known), mmsi, name, call_sign, flag, ship_type, length_m, built_year, first_seen, last_seen, sanctioned (bool), sanction_source, sanction_ref, sanction_listed_on.
* `vessel_identity_history`: vessel_id, mmsi, name, flag, call_sign, observed_at, source.
* `positions`: mmsi, ts, geography point, sog, cog, heading, nav_status, source. Rolling retention, see Section 9.
* `events`: id, type (gap, sts, spoof, identity_change, sanction_match, loiter), vessel_id, counterparty_vessel_id, start_ts, end_ts, geography point, details jsonb, confidence, source, dedupe_key (unique). Idempotent upserts only.
* `risk_scores`: vessel_id, score, band, components jsonb, computed_at.
* `dossiers`: vessel_id, markdown, input_hash, model, generated_at, cost_estimate.
* `briefs`: week_start, markdown, generated_at.
* `ports`: from a public domain source such as the NGA World Port Index or Natural Earth. Verify the license.
* `ingest_state`: source, cursor, last_success_at, last_error, rows_ingested. Powers the status page.

Row level security: the public (anon) role gets read only access to derived tables (`vessels`, `events`, `risk_scores`, `dossiers`, `briefs`, `ingest_state`) and no access to anything else. Only the service role writes.

## 6. Detection specification

Make every threshold a named constant in one config file, documented in `docs/DETECTORS.md`, and tuned in Phase 4. Defaults below are starting points.

**Detector 1, AIS gaps.**
* Source A: GFW gap events (6 hours or longer).
* Source B: live zones, a tanker silent for at least 2 hours after previously reporting regularly.
* Coverage hole filter: if several other vessels went silent in the same grid cell in the same window, treat it as a receiver coverage hole and discount or drop the event. Many gaps are coverage artifacts, not evasion, and this filter is what separates a credible project from a naive one.
* Extra weight when the vessel reappears far from where it vanished or the gap starts or ends near a known hot zone such as an STS area, Iranian or Venezuelan loading terminals, or a sanctioned destination.

**Detector 2, ship to ship meetups.**
* Two vessels, both tanker types (AIS ship type 80 to 89), within about 0.5 nautical miles for at least 1 hour, both under about 3 knots, and at least 20 nautical miles from the nearest port or anchorage.
* Use PostGIS spatial queries, not nested loops.
* Add confidence if either vessel had a gap shortly before or after.
* Known legitimate lightering and bunkering zones get a reduced weight, not an exclusion. Maintain the zone list in config with a cited source for each.
* GFW encounter events mostly center on carrier and fishing vessel pairings. Phase 0 must test whether tanker to tanker encounters appear. If not, STS detection relies on the live zones only, and the methodology page must say so.

**Detector 3, spoofing.**
* Implied speed between consecutive positions above about 30 knots with a plausible time delta.
* Position on land beyond a tolerance.
* Same MMSI reported in two distant places at once.
* Do not over reach: keep the list to these three until real data shows more.

**Detector 4, identity and registry anomalies.**
* Name, flag, call sign, or MMSI changes for the same IMO inside 12 months, and flag hopping counts.
* IMO and MMSI mismatches.
* Vessel age above roughly 15 years combined with a flag on a configurable watch list. Source and cite every flag on that list. Do not assert that a flag state is complicit in anything.

**Sanctions matching.** Match by IMO first, then by exact normalized name plus flag as a weak secondary signal clearly labeled as lower confidence. A confirmed IMO match is a fact ("listed by OFAC on date X"), and the UI must present it differently from the statistical indicators.

**Risk score (0 to 100) and bands.**
* Components: sanctions listing, gaps (count and duration over 90 days), STS meetups, spoofing, identity churn, age and flag factor.
* Sanctioned vessels have a floor of 80.
* Bands: Listed (confirmed sanctions match), Suspect (60 and above), Watch (30 to 59), Normal.
* Store the full component breakdown so every score can be explained on the vessel page.
* Calibration test: known sanctioned tankers should score high, and a set of ordinary large tankers from major operators should score low. Report how well it separates them in the methodology.

**Barrels at risk (illustrative).** Do not claim barrels moved. Estimate capacity exposed from vessel length bands (for example Aframax, Suezmax, VLCC classes), multiplied by a stated load assumption, summed for Suspect and Listed vessels with recent events. Label it "illustrative estimate" everywhere and publish the formula.

## 7. Frontend specification: dark investigative

Look and feel: near black base, glowing risk dots from cool grey through amber to red, monospace type for data and a clean sans for prose, subtle grain and scanline touches used sparingly. It should feel like an OSINT investigation desk, not a generic dashboard.

Pages:
* `/` full screen map. Layers: live zones, event markers by type, sanctioned vessels, heat of gap density. Side panel with a ranked Suspect list and filters (zone, event type, time window of 7, 30, or 90 days). Time scrubber. Data freshness badges per source.
* `/vessel/[imo]` dossier: identity history timeline, track on a small map, every event with evidence, score breakdown, the AI written dossier, and a plain language "why flagged" and "what this does not prove" section.
* `/brief` weekly brief archive.
* `/methodology` data sources, detectors, thresholds, coverage limits, validation results, and ethics.
* `/status` per source freshness, last ingest, error counts, and whether the app is in degraded (GFW only) mode.
* `/about` author, attribution (Powered by Global Fishing Watch, OpenSanctions, OFAC, Open Waters and per source licenses).

Quality requirements: responsive down to phone width, keyboard navigable, color never the only signal (use shapes and labels too), respects reduced motion, loads fast (limit initial payload, cluster markers, cache API responses), open graph preview image for sharing, no tracking scripts. Use a free basemap whose license permits public use, with correct attribution. No Mapbox token.

Updating: polling every 30 to 60 seconds is fine. Use Supabase Realtime only if it is simple and stays inside the free limits.

## 8. AI layer

* Vessel dossiers: Claude writes a short plain English risk summary per vessel from structured evidence only (events, score components, identity history). The prompt must forbid speculation beyond the evidence, require the phrase "suspected" for anything statistical, and require a closing line on limitations.
* Weekly brief: top movers, new Listed vessels, notable events, data health notes.
* Cost control: this is the one non free item. Generate dossiers only for Suspect and Listed vessels, cache by `input_hash` so unchanged evidence never regenerates, use a small cheap model (for example `claude-haiku-5-5`), enforce a monthly spend cap in config, log estimated cost per call. Ship a feature flag so the app works fully with a deterministic template fallback when no Anthropic key is set.
* Never put raw third party text into prompts unsanitized, and never let model output change scores. The model explains, it does not decide.

## 9. Hosting and free tier constraints (Kimball chose free tiers only)

These constraints shape the design:

* Supabase Free: 500 MB database per project and 2 active projects. Free projects pause after about a week of low activity. The worker writing constantly should keep it active, and add a scheduled keepalive query as a safeguard.
* Storage plan to fit 500 MB: keep full position history only for Suspect and Listed vessels. For everyone else in live zones, downsample to one position per vessel every 10 minutes and keep 7 days. Store events for much longer since they are small. Add a nightly retention job and a database size alarm at 70 percent.
* Vercel Hobby: fine for the web app (noncommercial use). It cannot hold a long running WebSocket, so the live worker must run elsewhere.
* Live worker host, in order of preference: (1) Oracle Cloud Always Free Arm VM (up to 4 OCPUs and 24 GB RAM, but capacity in some regions is often unavailable, so Kimball may need to retry or try another region), (2) Kimball's own Mac as an interim worker using launchd, with a documented switch to the VM later, (3) GFW only mode with GitHub Actions scheduled jobs if no live host is available. Do not assume Fly.io, Railway, or Render have a free always on tier without checking their current terms.
* GitHub Actions: scheduled jobs for GFW polling, sanctions sync, retention, and keepalive. Mind the Actions free minutes.
* The worker must reconnect with exponential backoff, detect a silent stream (connected but no data for N minutes) and reconnect, and write heartbeats to `ingest_state`.

## 10. Phased build plan with acceptance criteria

Work in phases. Finish each one fully, commit with a clear message, update PROGRESS.md, then continue without waiting for approval unless a Section 11 trigger applies.

**Phase 0: Setup and data reality spike (go or no go).**
Create the repo, `CLAUDE.md` (summarize Sections 1, 4, 11, and 13), and the folder structure. Verify every external source with real calls and save fixtures:
* GFW: a token works, gap events return for a Gulf bounding box, identity lookup returns IMO and MMSI, and test whether tanker to tanker encounters appear.
* Open Waters: connect with a free token, subscribe to a hot zone box, capture 5 minutes of messages, measure message rate, check ship type and IMO availability via static data messages, and confirm the real box size limit and stream count.
* Sanctions: download OFAC SDN and OpenSanctions, parse vessel entries, count IMO matches.
* Ports dataset chosen and license checked.
Write `docs/DATA_SOURCES.md` with findings, limits, and license notes. Make the go or no go call and note any scope changes in DECISIONS.md. Ask Kimball (one batched message) for every credential and account needed.
Acceptance: fixtures committed, DATA_SOURCES.md complete, scope confirmed or adjusted.

**Phase 1: Foundations.**
Migrations, PostGIS, indexes, RLS policies, typed DB client, config module, logging, CI (lint, typecheck, test).
Acceptance: migrations apply cleanly to a fresh Supabase project, RLS verified by a test that the anon role cannot write.

**Phase 2: Ingest.**
Source adapters, GFW poller with cursor and backfill of about 90 days, live worker with reconnect, backoff, silence detection, downsampling, and retention, weekly sanctions sync, ports load.
Acceptance: worker runs 24 hours unattended locally with no crash, idempotent re-runs create no duplicates, `ingest_state` shows healthy sources.

**Phase 3: Detectors.**
Implement all four detectors and sanctions matching in `packages/core` with unit tests and a replay harness over fixtures.
Acceptance: tests cover each threshold edge, the coverage hole filter has a test, replay produces the same events every time.

**Phase 4: Scoring and calibration.**
Implement scoring, compute for all vessels, run the calibration test with known sanctioned tankers and negative controls, tune thresholds, document results in DETECTORS.md.
Acceptance: documented separation between Listed or Suspect and Normal groups, with false positive discussion.

**Phase 5: Frontend.**
Build all pages in Section 7 against real data.
Acceptance: Lighthouse performance and accessibility scores of 90 or higher on the main pages, checked at phone and desktop widths with screenshots, keyboard only walkthrough passes.

**Phase 6: AI layer.**
Dossiers, weekly brief, caching, spend cap, template fallback.
Acceptance: dossiers generated for the top vessels, regeneration skipped when evidence is unchanged, spend cap tested.

**Phase 7: Deploy.**
Vercel for the web app, chosen worker host, GitHub Actions schedules, status page, keepalive, alarms for stale data and database size, environment documentation.
Acceptance: public URL works, status page shows live freshness, a 48 hour soak test shows no gaps in ingest.

**Phase 8: Extras and polish.**
* README with screenshots, architecture diagram, setup steps, and honest limitations.
* Methodology page content in plain language a non technical reader can follow.
* One page policy brief PDF, written in State Department or consulting style: bottom line up front, three findings with evidence, implications for sanctions enforcement, recommendations, limitations. Use real numbers from the live data with the date range stated.
* Personal website embed: a project card (title, one line pitch, screenshot, link) matching Kimball's existing personal site, plus the HTML or component snippet to drop in. Ask Kimball for the site repo location only if you cannot find the format.
* Resume bullets: 3 to 4 bullets, each starting with a strong verb, quantified with real figures from the finished project (vessels monitored, events detected, data sources integrated, uptime), no buzzword filler, tailored for consulting and policy readers.
* Final QA: secrets scan, dependency audit, security review of RLS and API routes, copy review for defamation risk (Section 13), full test run.

## 11. Autonomy rules

Kimball wants this to run autonomously while he handles questions, comments, concerns, and roadblocks as they come up.

Default behavior: decide, keep moving, and log the decision with a one line reason in `docs/DECISIONS.md`. Keep `docs/PROGRESS.md` current so a fresh session can resume from it. Commit at the end of every phase and at any stable midpoint.

Stop and ask Kimball only for:
1. Credentials, accounts, or manual sign ups (batch them all into one message in Phase 0).
2. Any action that spends money or could exceed a free tier limit.
3. A terms of service or license question where a wrong guess could get him banned or break a noncommercial license.
4. A failed go or no go test that forces a scope change.
5. Wording that names real companies, people, or flags in a way that could be read as an accusation.
6. Anything destructive or irreversible.

When asking: give one short message with the context, your recommended answer, and the fallback you will use if he does not reply. Keep working on unblocked tasks in the meantime. Do not ask about things you can verify yourself, and do not ask permission for routine engineering choices.

## 12. Testing and verification standards

* Unit tests for all detectors, scoring, and adapters, run against recorded fixtures.
* A replay harness so any detector change can be checked against the same data.
* Integration test for the ingest path with a mocked stream.
* End to end smoke test of the main pages.
* Before calling any phase done: run lint, typecheck, and the full test suite, and open the running app to confirm it works. Do not mark work complete on unverified assumptions.

## 13. Ethics, legal, and wording guardrails

* Only sanctions list matches are stated as facts, and always with the list name and date. Everything else is an indicator and uses "suspected" or "unusual activity", never "smuggling" or "criminal".
* Every vessel page includes what the evidence does not prove, including that AIS gaps frequently come from coverage holes, equipment faults, or safety and legal reasons.
* Do not name or speculate about owners, managers, or crews. Vessel level data only.
* Respect licenses: GFW is CC BY-NC 4.0 with required attribution, so the site must stay noncommercial with no ads or paid tier. Honor OpenSanctions and Open Waters source attribution.
* Do not scrape sites that forbid it.
* No tracking or analytics that collect personal data.

## 14. Kickoff prompt (paste this into Claude Code)

Read BUILD_GUIDE.md in full. You are building the Dark Fleet Tracker end to end, autonomously. Start with Phase 0: create the repo and CLAUDE.md, verify every data source with real calls and save fixtures, and write docs/DATA_SOURCES.md. Then send me one batched message listing every credential and account you need, with a recommendation for each and what you will do in the meantime. Follow the autonomy rules in Section 11: decide and log routine choices in docs/DECISIONS.md, keep docs/PROGRESS.md current, commit at the end of every phase, and only stop to ask when a Section 11 trigger applies. Remember that AISStream is shutting down, so do not use it. Do not mark any phase done until tests pass and you have run the app yourself.
