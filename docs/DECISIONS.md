# Decisions
1. Seven zones, not two: they fit the 400 square degree token. Red Sea shows "no coverage".
2. Scheduled REST polling replaces the 24/7 worker (owner approved).
3. Band renamed "Elevated indicators" (owner approved).
4. AI layer dropped; templates instead (owner declined an API key).
5. Drop `aisstream` rows: no published terms. Cost: South Baltic tankers 119 to 70 in the snapshot.
6. Raw snapshots stay out of git: AISHub terms.
7. OFAC source is SDN_ENHANCED.XML because the CSV has no listing dates.
8. Calibrate on behavior components only; the sanctions floor would make the test circular.
9. Shadow tags are shown separately and never count as Listed.
10. Barrels use length bands: OFAC tonnage exists for only 44 of 829 tankers.
11. Store tanker positions only, plus per-cell traffic counts for the coverage filter.
12. Ports from Natural Earth until the World Port Index is reachable.
13. Supabase publishable/secret keys are used, not the legacy anon/service_role keys (legacy retire early 2027). Variable names unchanged.
14. Sanction listings get their own table (several lists per vessel); ingest_state.last_error is hidden from the public role.
15. Polling uses the anonymous Open Waters tier from pg_cron/pg_net, so no token is stored in Supabase.
16. Retention: 90 days for listed or elevated vessels, 7 days for other tankers, 30 days for cell counts.
17. GFW supplies identity history, gaps and loitering for vessels matched by IMO. Ship to ship detection uses live zones only.
18. Owner chose to use Open Waters past tracks although they can contain aisstream positions that cannot be separated. Credit all sources. Live rows tagged aisstream are still dropped.
19. Launch core first: map, ranked list, vessel pages, methodology, status, about, README (recommended; owner did not object).
20. Position jumps and live gaps are diagnostics only (see DETECTORS.md calibration).
21. UK, EU, Canada, Switzerland and UN listings added with dates from OpenSanctions; EU needs two sources.
22. Identity changes are ignored on ships with under 24 months of identity records (shipyard-to-owner false positives).
23. detect.ts never deletes stored events unless run with --prune, which needs owner approval. Owner approved 2026-12-02 for the daily job: delisted sanctions rows and stale events.
