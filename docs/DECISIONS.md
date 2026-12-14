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
24. 2026-12-14 improvement pass (owner asked for it and was away; items marked REVIEW need a look). Scoring is fitted on each tanker's record before its first listing. Listings add no points: the listed floor of 80 is gone. Listed stays a separate, factual band. Supersedes the score rules in decision 8 and DETECTORS.md of Dec 2.
25. Bands come from the fit: Elevated indicators at the median pre-listing score of sanctioned tankers, Watch at the 25th percentile. Both need at least 10 points of observed activity (not age, flag or detentions).
26. An export voyage is a GFW port visit (confidence 3+) in Russia, Iran, Venezuela or North Korea whose next visit is in another country. Domestic shuttles do not count. Syria left out.
27. The Russian flag counts only for ocean-going tankers (120 m+, or 5,000 GT+ when length is unknown). Before this, small domestic Russian tankers topped the list.
28. Voyages from Iran, Venezuela or North Korea weigh at least as much as voyages from Russia (judgment: few training examples).
29. Third-party watchlists add fixed points and are never fitted or shown as listings: War & Sanctions catalogue shadow fleet 25, vessel of interest 10; Paris MoU ban 10. The catalogue is credited to the Defence Intelligence of Ukraine as a party to the war. Its descriptions, which name owners, are never read. Owner decision 2026-12-14: keep the catalogue in the score with these points. At that date it named 50 unlisted tankers (42 Elevated, 4 Watch); without its points about 12 would move down a band.
30. Port state detentions (Tokyo, Black Sea, Abuja MoU, 5 years) are a profile indicator, labelled as safety findings.
31. Loitering hotspots are derived from data (4+ different sanctioned tankers in a 0.25 degree cell over 24 months, neighbours merged, self-exclusion) and named from a fixed table. Satellite radar counts are shown as context, not scored. "Hotspot" replaces "transfer hub" in all wording: the data shows waiting, not transfers.
32. Close meetings, rule 2: under 0.12 nm, 2 kn or less, 2 hours or more, both 150 m+, 3 nm+ from ports and terminals, busy anchorages kept and tagged by place. Fixed points 6 per meeting, +14 with a listed tanker, cap 24, over 90 days.
33. Hotspot loitering events (12 hours+) are stored only for ships in a band, to keep the map readable.
34. Migration 5 (draught and destination changes, draught_change events) was applied on 2026-12-14 in the Supabase SQL editor at the owner's request, after checking that the live ingest.snapshot and ingest.retention matched migration 2. The database password is still rejected; the owner sets passwords.
35. The daily job uses scripts/fetch_gfw.ts (13 months) and no longer runs fetch_gfw.mjs or backfill_tracks.mjs, which timed out daily Dec 7 to 14. The owner had both deleted on 2026-12-14.
36. Pruning (decision 23) now deletes only findings the run re-checks inside their own windows. Ran with --prune on 2026-12-14: 9 events (6 old-rule close meetings).
37. Weights and hotspots are refit by hand with scripts/fit_weights.ts, never by the daily job.
38. Local Postgres was reinstalled into .tools/pg after the folder move (compiled paths). Next dev agent files (AGENTS.md) are switched off in next.config.ts.
39. 2026-12-14 evening, after a code review the owner asked to have fixed. Training rows use hotspots redrawn as of their own date (listings dated before it, loitering ended by then); today's scores use today's hotspots. This removes look-ahead from the fit and its validation. Refit the same evening: cross-validated AUC 0.895, forecast AUC 0.854.
40. Hotspot self-exclusion is per cell: a cell that qualifies with exactly the minimum of 4 listed ships does not count for any of them, even inside a large merged hotspot. Replaces the hotspot-level test in decision 31.
41. Forecast test: scale and band cutoffs come from the earlier listings only, the activity rule applies, and watchlist points are left out (the catalogue gives no dates). The share of unlisted tankers on the same dates that reach Watch is published beside it. The outside check against the Ukrainian catalogue uses a second fit in which unlisted catalogue ships stay in training as ordinary unlisted tankers. The main fit still leaves them out (decision 29 and fit_weights.ts).
42. Draught rule revised: compare with the ship's last live position before the change, not the previous stored report, which is often days old and sent in port. Needs a 1.5 m change, the new report 20 nm or more from port, the last sighting with the old draught at most 72 hours earlier, and the ship tracked through the 24 hours before that sighting, all of it 20 nm or more from port, with no GFW port call. Re-checked and pruned over the last 3 days only; older events are kept.
43. A refit reaches the live site only through a commit the owner pushes; the daily job then rescores. Nobody runs detect.ts --write by hand for a refit. fit_weights.ts refuses input files over 2 days old; detect.ts stops when watchlists.json or the GFW files are missing, and with --write when they are over 2 days old.
