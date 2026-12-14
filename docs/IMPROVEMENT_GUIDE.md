# Dark Fleet Tracker: Improvement Guide

Prepared December 14, 2026, after a full audit of the code, the live database and the daily job. This guide is the spec for the second build pass. Where it conflicts with BUILD_GUIDE.md, this guide wins; where it conflicts with docs/DECISIONS.md, DECISIONS wins. Section 10 records what was built in this pass and what the owner still has to do.

## 1. Bottom line

The tracker is a sound skeleton, but today it is mostly a sanctions map. Of 1,889 scored tankers, 180 are Listed, 16 are Watch and none are Elevated. The behavior score has three parts, and nearly all its signal comes from identity changes, many of which happen *because* a ship was sanctioned. So the site mostly re-displays the lists it was trained on.

Four changes fix that:

1. **Follow the whole evasion chain, not one symptom.** Smuggling sanctioned oil is a sequence: load at a sanctions-exposed terminal, go dark, transfer at sea in a known hub, and hide behind a false or weak flag and a changing identity. The free data already covers each step (Global Fishing Watch port visits, loitering, gaps and satellite radar; OpenSanctions watchlists; port state control records). The tracker used only one step.
2. **Learn the weights from what ships did before they were sanctioned.** Train on each sanctioned tanker's record in the 12 months *before* its first listing, against unlisted tankers at the same dates. Weights then reward early-warning behavior, not the aftermath of a listing.
3. **Make unlisted ships the main story.** Listed ships are context. The default view should be "unlisted tankers that look like the listed fleet", each with plain reasons.
4. **Fix the pipeline.** The daily job has timed out every day since December 7, so scores have been frozen since December 6 and 977 of 2,866 tankers have never been scored.

## 2. Audit findings

### 2.1 Pipeline health
| Finding | Evidence | Fix |
| --- | --- | --- |
| Daily refresh job times out | GitHub Actions `refresh` cancelled at 90 minutes on Dec 7 to Dec 14. `backfill_tracks.mjs` downloads 90 days of tracks for every tanker each run; the fleet grew from 771 to 2,866. | Stop re-downloading tracks. Detectors read the positions already polled into Supabase. |
| Scores are stale and incomplete | `risk_scores.computed_at` = 2026-12-06 for all rows; 1,889 of 2,866 tankers scored; 233 tankers are on a list but only 180 show as Listed. | Fixed by the item above, plus a freshness alarm on the status page. |
| GFW identity fetch is slow | 32 minutes, one request at a time. | Four parallel workers: about 5 minutes. |
| `--prune` deletes events the detector simply could not see | Close meetings are detected from 7 days of positions, so any meeting older than 7 days is pruned the next day. | Prune only inside each detector's own look-back window. |
| Live database password in `.env.local` is rejected | Pooler `aws-1-ca-central-1` answers "password authentication failed". | Owner action: paste migration 5 into the Supabase SQL editor, or reset the password and update `.env.local`. Done December 14 through the SQL editor; the password is still rejected. |
| Local Postgres stopped working after the folder moved | Binaries had `~/Downloads/...` compiled in. | Reinstalled into `.tools/pg` with micromamba (done). |
| First visit after a quiet spell shows week-old data | Next.js serves the cached response, then revalidates. | Short revalidation on the map API plus a visible "data as of" stamp. |

### 2.2 What the score measured
Calibration on December 2 (in-sample, 60 listed and 711 unlisted): AUC 0.738 overall, but by component identity 0.732, GFW gaps 0.505, close meetings 0.500. GFW gaps and close meetings added almost nothing. No ship reached 60.

Causes:
* **Close meetings were filtered out exactly where they happen.** The detector dropped any 0.1° cell with five or more slow tankers as a "busy anchorage". The best-documented transfer hub, Malaysia's Eastern Outer Port Limits, is that kind of anchorage: Lloyd's List reported in January 2026 that about half the tankers anchored there were fraudulently flagged. The 0.5 nm threshold also caught ordinary anchorage neighbours, which is why the filter was needed. Ships transferring cargo lie alongside, under about 0.1 nm apart.
* **Gaps came only from GFW's intentional-disabling dataset over 6 months**, which returned 27 events for 771 ships. Too sparse to separate anything.
* **No port, loitering, age, flag-quality or watchlist information**, although all of it is free.
* **The listed floor of 80** put every listed ship above every unlisted one, so the map is a sea of red diamonds.

### 2.3 Data left on the table
* Open Waters snapshots carry `draught`, `destination` and `eta` on every poll. Ingest drops them. A draught change while away from any port is the most direct sign of a transfer at sea.
* Global Fishing Watch has **port visits** and **loitering** for tankers worldwide, with years of history (tested: 760 port visits and 176 loitering events for 50 tankers since June). Neither was used. Encounters do not cover tankers (tested: zero).
* GFW **satellite radar (Sentinel-1) detections** show vessels at a hub that broadcast no AIS (tested at the EOPL box: monthly counts split into AIS-matched and unmatched).
* GFW registry records give **gross tonnage** (for cargo size) and the **IMO-sourced flag**, which can disagree with the broadcast flag.
* The OpenSanctions maritime file already downloaded contains **Ukraine's War & Sanctions shadow-fleet catalogue** (Defence Intelligence of Ukraine), the **Paris MoU banned list**, and **Tokyo, Black Sea and Abuja MoU detentions**. Among our 2,866 tankers, 50 unlisted ships are in the Ukrainian catalogue and 155 unlisted ships have Tokyo MoU detentions. None of this was shown.
* `vessels.built_year` was never filled, so the age test in the original spec was never built.

### 2.4 Validation weaknesses
* Weights were chosen by hand on the same data used to report the AUC.
* Features were measured after listing, so post-listing behavior (renaming, reflagging) inflated the result.
* One label only (sanctions). No external check against an independent source.

### 2.5 Code and product issues
* Zones are defined in three places (core, SQL, MapDesk).
* Vessel pages draw the track as dots with no basemap; most unlisted ships have no stored track beyond 7 days.
* Clicking a map marker leaves the map at once; there is no preview, no search, and no way back except the logo.
* Evidence is printed as raw keys ("flags 1, mmsis 1, window months 12"); flags mix ISO2 and ISO3 codes ("MH", "MHL").
* The identity-change event shows the 12-month scoring window as its start and end dates.
* "Medium" and "Low" confidence are never explained.

## 3. What smuggling looks like in data

Each step of the evasion chain, the free signal for it, and its status after this pass.

| Step | Why it matters | Free signal | Source | Status |
| --- | --- | --- | --- | --- |
| Load at a sanctions-exposed terminal | Iranian, Venezuelan and North Korean oil is under broad sanctions; Russian oil is under the G7 price cap and EU and UK maritime bans | Voyages out of ports in those countries: a call there whose next call is in another country | GFW port visits | Built |
| Go dark | Switching AIS off hides loading and transfers | AIS gaps that GFW flags as likely intentional | GFW gaps | Built (12-month window) |
| Wait at sea | Ships sit offshore before and after transfers | Loitering events, with location | GFW loitering | Built |
| Transfer at a hotspot | Cargo is moved ship to ship to hide its origin | Loitering in data-derived hotspots; close, slow, alongside meetings; dark radar targets at hotspots (context only) | GFW loitering, Open Waters, GFW SAR | Built |
| Change load at sea | Draught rises or falls with no port call | Draught change away from ports | Open Waters | Migration written; needs owner to apply |
| Hide the flag | False registries and weak flags reduce scrutiny | Flag on the IMO false-flag list or Paris MoU black list; Russian flag on an ocean-going tanker; broadcast flag differs from registry flag | IMO via Trade Finance Global; Paris MoU; GFW registry | Built |
| Change identity | New name, flag or MMSI after exposure | Identity history | GFW identity | Built (kept) |
| Clone an identity | Two transmitters claim one IMO number | Overlapping AIS identities for one IMO | GFW identity | Built |
| Run old, uninsured, substandard ships | Shadow tankers are mostly 15 or more years old; many are detained in port inspections | Build year; port state detentions | OpenSanctions (GUR, Tokyo, Black Sea, Abuja MoU); IMO number sequence | Built |
| Named by an investigator | Independent lists of suspected shadow-fleet ships | Ukrainian War & Sanctions catalogue; Paris MoU bans | OpenSanctions | Built, shown as third-party watchlists |

## 4. Sources

### 4.1 Added in this pass
| Source | What it adds | License and terms | Notes |
| --- | --- | --- | --- |
| GFW port visits (`public-global-port-visits-events`) | Port calls worldwide, with port name and country | CC BY-NC 4.0, attribution "Powered by Global Fishing Watch" | Already credited |
| GFW loitering (`public-global-loitering-events`) | Waiting at sea, with location and shore distance | Same | |
| GFW SAR presence (`public-global-sar-presence`, 4Wings report) | Monthly radar detections at each hub, matched and not matched to AIS | Same | Detections are not tied to a named ship. Unmatched targets include vessels that need not carry AIS. |
| GFW registry records | Gross tonnage, IMO-sourced flag | Same | Owner fields are never requested |
| OpenSanctions `ua_war_sanctions` | Ukraine's War & Sanctions shadow-fleet catalogue (Defence Intelligence of Ukraine), build years | CC BY-NC 4.0 | A government that is party to the war; label it so. Never show its free-text descriptions, which name owners |
| OpenSanctions `paris_mou_banned` | Ships banned from Paris MoU ports, with ban date and reason | CC BY-NC 4.0 | Safety bans, not sanctions |
| OpenSanctions `tokyo_mou_detention`, `black_sea_mou_detention`, `abuja_mou_detention` | Detentions with dates; build years | CC BY-NC 4.0 | Safety findings, not sanctions |
| Paris MoU 2025 White, Grey and Black list | Flag performance tiers (published with the 2025 Annual Report, July 1, 2026; inspections 2023 to 2025) | Public | https://parismou.org/Statistics&Current-Lists/white-grey-and-black-list |
| IMO false-flag reporting | Flags most often claimed falsely; states with no international registry | Public | IMO press briefing, Nov 25, 2026 (587 ships listed as "false flag"); country list as circulated by the IMO and reported by Trade Finance Global, Mar 30, 2026 |

### 4.2 Next candidates
| Source | Value | Blocker |
| --- | --- | --- |
| Danish Maritime Authority historical AIS (free CSV, "Contains data from the Danish Maritime Authority") | Covers the Danish straits and the Skagen anchorage, the exit for Russian Baltic oil | Files are large (gigabytes a day). Confirm the current conditions page before use. |
| Fintraffic Digitraffic AIS metadata (CC BY 4.0) | Draught and destination history for the Gulf of Finland | Partly duplicated by Open Waters |
| KSE Institute shadow-tanker reports | Independent check of unsanctioned shadow tankers | PDF only, no open license: use for validation, never republish |
| Copernicus Sentinel-2 imagery | Visual confirmation of ships alongside at hubs | Heavy; manual case studies only |

### 4.3 Do not use
Equasis, MarineTraffic, VesselFinder, MyShipTracking, Datalastic, Kpler, Windward, Lloyd's List Intelligence data (terms or cost). UANI's tanker tracker has no open license: cite its reporting, do not ingest it. IACS publishes no open class-status download; do not scrape it.

## 5. Scoring redesign

### 5.1 Principles
* Sanctions listings stay facts, shown with list and date. They never add to the indicator score.
* Third-party watchlists are facts about a list ("named by X"), shown separately with their publisher. They add fixed points but are left out of the fitted weights and of the headline validation, because they overlap with sanctions lists.
* Every other point comes from a named, capped component with a plain-language reason.
* Weights are fitted, not guessed: non-negative, L2-regularised logistic regression, so a behavior can only add risk.
* Training uses the 12 months **before** each tanker's first listing. Unlisted tankers are measured at the same set of dates. This asks the right question: what did ships look like before anyone sanctioned them?

### 5.2 Features (all over the 12 months before the scoring date unless noted)
| Feature | Definition |
| --- | --- |
| Age 15+, age 20+ | Build year from OpenSanctions records when known, otherwise estimated from the IMO number sequence (median error 1 year, within 2 years for 87 percent of 8,276 test ships; 96 percent agreement on the 15-year cut) |
| Flag on IMO false-flag list | Current broadcast flag is one the IMO reports as often claimed falsely, or a state that reports having no international registry |
| Flag on Paris MoU black or grey list | 2025 lists |
| Broadcast flag differs from registry flag | GFW IMO-sourced registry flag vs latest AIS flag |
| Flag changes, name changes | Existing rule, newbuilds excluded |
| Shared IMO | Two MMSIs broadcast the same IMO for 30 or more overlapping days |
| Russian flag | Broadcast flag is Russia and the tanker is ocean-going (120 m or more, or 5,000 gross tonnage or more). Small Russian tankers mostly work domestic trade and are left out |
| Voyages from Russian ports | A GFW port visit (confidence 3 or more) in Russia whose next recorded visit is in another country. Domestic shuttles do not count. log(1 + count), count capped at 12 |
| Voyages from Iran, Venezuela or North Korea | The same, for those countries. Weight set no lower than Russian voyages (judgment: few training examples). Syria is left out: its exports are small and mostly domestic coastal trade |
| AIS gaps | Count and total days, GFW likely-intentional gaps |
| Loitering in hotspots | Days loitering inside a hotspot |
| Loitering elsewhere offshore | Days loitering 20 km or more from shore outside hotspots |
| Longest stretch without a port call | Days, while the ship was transmitting |
| Port state detentions | Detentions in the past 5 years |
| Close meetings (live zones) | Alongside meetings in the past 90 days, with a bonus when the other ship is listed. Fixed points (6, +14, cap 24): positions do not go back far enough to fit |
| Third-party watchlists | Named in the War & Sanctions catalogue as shadow fleet (25) or as a vessel of interest (10); banned from Paris MoU ports (10). Fixed, never fitted |

**Loitering hotspots** (called transfer hubs in the first draft of this guide; renamed because the data shows waiting, not transfers) are derived from data: 0.25° cells where at least four different sanctioned tankers loitered in the past 24 months, merged with neighbours. Self-exclusion is per cell: a cell that qualifies only with a ship's own loitering does not count for that ship (no self-leakage), even inside a large merged hotspot. In training, hotspots are redrawn as of each row's date, so later listings never shape them (decisions 39 and 40). Hotspots are named from a fixed table of regional names where reporting names the area, otherwise after the nearest named GFW anchorage. Points near 0°, 0° ("Null Island", a transponder default) are dropped.

### 5.3 Bands
* **Listed**: confirmed IMO match to a named sanctions list, with date. Fact.
* **Elevated indicators**: unlisted, and the score is at or above the median score of tankers in the 12 months before they were sanctioned.
* **Watch**: unlisted, and the score is at or above the 25th percentile of the same group.
* **Normal**: everything else. Not a clean bill of health.

Both unlisted bands also need at least 10 points from observed activity (everything except age, flag and detentions). Without this rule, old ships under weak flags reached Elevated on profile alone.

### 5.4 Validation to publish
1. Cross-validated AUC on the pre-listing training set (5 folds).
2. Early-warning check: for tankers first listed in the last 6 months, the share already at Watch or Elevated before listing.
3. Independent check: share of top-scoring unlisted ships named in the Ukrainian catalogue (not a model input in this variant) vs the base rate.
4. A hand review of the top 20 unlisted ships, recorded in DETECTORS.md, with the false-positive patterns found.

## 6. Detector changes
* **Close meetings**: both ships at least 150 m long (excludes bunker barges), both at 2 knots or less, under 0.12 nm apart for 2 hours or more, more than 3 nm from any port or oil terminal. No anchorage exclusion. Each meeting is tagged "in a hotspot", "near a port" (within 15 nm) or "open sea", and flags a listed counterpart. Stored with `details.rule = 2`; old-rule meetings were pruned.
* **Loitering in hotspots**: GFW loitering of 12 hours or more inside a hotspot, stored as `loiter` events with position for ships in a band only (for others it is routine waiting and crowds the map).
* **Sanctions-exposed port calls**: summarised per vessel in the stored score (latest 8 calls with port and date), shown on the vessel page. No separate event type.
* **AIS gaps**: 12-month window (was 6), plotted where the ship was last heard.
* **Shared IMO**: from GFW identity segments.
* **Draught change at sea** (after migration 5; revised by decision 42): draught change of 1.5 m or more reported more than 20 nm from any port. Because only changes are stored, it is compared with the ship's last live position before the change, not the previous report. That sighting must be at most 72 hours earlier, the ship must have been tracked through the 24 hours before it, all of it 20 nm or more from any port, and there must be no port visit in that time.

## 7. Pipeline changes
1. Daily job: reference data, then GFW fetch (identity and 12 months of events, parallel), then detectors from Supabase positions, then scores. No track backfill. Target under 30 minutes.
2. Pruning only inside each detector's look-back window.
3. Weights are fitted by `scripts/fit_weights.ts` and committed as generated code. The daily job never refits, so scores are reproducible.
4. Hubs are derived by the same script, committed with their date and method, and refitted when weights are refitted.
5. Migration 5 (additive): `voyage_reports` (draught and destination changes only), a new event type `draught_change`, and `ingest.snapshot` capturing draught. Code detects whether it is applied and skips those parts if not.

## 8. Wording and ethics
* Port calls: "Called at a port in Russia", never "loaded sanctioned oil". Say that Russian oil trade can be legal under the price cap.
* Watchlists: "Named in the War & Sanctions shadow-fleet catalogue published by Ukraine's Defence Intelligence (a party to the war)". Link the entry. Never show its descriptions.
* Flags: "Flag that the IMO reports is often claimed falsely". This describes misuse by others and says nothing about the flag state.
* Detentions: "Detained after a port state safety inspection" with the date. Safety, not sanctions.
* Hubs: "an offshore area where several sanctioned tankers have waited", with the reporting that corroborates it. Many ships there are lawful.
* Each vessel page keeps "What this does not prove", now specific to the indicators it shows.

## 9. User experience: clearer, same look

Keep the near-black base, the panel colors, the band colors (red-orange Listed, amber Elevated, blue Watch), the monospace data type, the shapes and the dashed zone outlines. Change the flow:

1. **Panel tabs instead of one long list.** "Indicators" (unlisted ships, ranked; default), "Listed" and "Events". Each shows a count.
2. **Plain reasons on every row.** Two short chips per ship, such as "Iran port call", "Dark 3 times", "Hub loitering 9 days", "20+ years", "False-flag-prone flag".
3. **Preview before leaving the map.** Clicking a marker or a row opens a card on the map (name, band, top reasons, last heard, "Open dossier"). Hovering a row highlights its marker. Escape closes the card.
4. **Search** by name, IMO or MMSI at the top of the panel.
5. **Map layers you can switch**: vessels, AIS gaps, close meetings, hotspot loitering, loitering hotspots, live zones. The legend becomes the layer switch, so every symbol is explained where it is toggled.
6. **Loitering hotspots on the map** as outlined areas; clicking one opens a card with its name and radar figures. (The map style has no font source, so names live in the card, not on the map.)
7. **Simpler time filter.** One "Events in the last 7, 30 or 90 days" control replaces the window and end-date slider.
8. **Vessel page as a dossier.** Breadcrumb back to the map; a summary box at the top ("Why this ship is here", up to five plain sentences built from templates); then sections Evidence, Score breakdown (bars, not just numbers), Port calls, Track (real map with events), Identity history, Lists and watchlists, What this does not prove. Country names, not codes.
9. **Explain confidence.** Replace "Medium" and "Low" with the source and a one-line note ("GFW flags this gap as likely intentional").
10. **A full vessel table** at `/vessels` (sortable, filterable): the keyboard-friendly alternative to the map.
11. **Status page in plain words**: "Live positions: updated 4 minutes ago" per zone, "Scores: updated 2 hours ago", and a warning when scores are over 36 hours old.
12. **Data-as-of stamps** on the map panel and every vessel page.

## 10. Implementation status (this pass)

Built and run on December 14, 2026. Pushed to GitHub the same day at the owner's request.

### 10.1 Built
| Area | What changed | Where |
| --- | --- | --- |
| Data | GFW identity, gaps, loitering and port visits for all 2,866 tankers since June 2024 (436,971 events, 4 parallel workers, about 15 minutes); watchlists, detentions and build years from OpenSanctions; IMO-number build-year estimator | `scripts/fetch_gfw.ts`, `scripts/build_watchlists.py`, `packages/core/src/gfw.ts`, `age.ts`, `reference.ts` |
| Scoring | 18 fitted features measured as of any date; non-negative logistic regression fitted on pre-listing records; fixed points for watchlists, meetings and draught; activity rule for both bands; no listed floor | `features.ts`, `model.ts`, `scoring.ts`, `scripts/fit_weights.ts`, `weights.json` |
| Hotspots | 39 data-derived loitering hotspots with regional names and six months of satellite radar counts | `hubs.ts`, `hubs.json` |
| Daily job | Reads 7 days of slow positions from Supabase (no track backfill), new close-meeting rule tagged by place, GFW gaps and hotspot loitering as events, identity events dated to the latest change, scores stored as version 2 with reasons and facts, pruning only inside each window | `scripts/detect.ts`, `.github/workflows/refresh.yml`, `scripts/download_reference.sh` |
| Draught | Migration 5 applied to the live database on December 14; draught and destination changes are recorded from then on, so the detector finds events once ships have a few days of reports | `supabase/migrations/20261214000005_voyage.sql`, `detectDraughtChanges` |
| Interface | Every item in section 9: tabs with counts, reason chips, preview card with Escape and deep links (`/?v=IMO`), hover ring, search, legend as layer switch, hotspots, one time control, dossier vessel page with specific caveats, score bars, evidence tables, port calls and a real map, `/vessels` table, plain status page, data-as-of stamps. Checked at desktop and 390 px phone width | `apps/web` |
| Tests | 129 tests pass (was 86): features, scoring, explanations (no accusatory words), model, GFW parsers, hotspots and per-cell self-exclusion, EWKB decoding, draught rule, migration 5 ingest and access, server-only functions including `vessel_track` | `packages/core/test` |

### 10.2 Results
Fit of December 14, 2026, redone that evening after a code review (decisions 39 to 43): 83 tankers first listed June 2025 to November 2026, 2,599 unlisted. The morning fit's validation was partly in-sample (hotspots drawn with later listings, a forecast count from the full fit, and a catalogue check on a fit the catalogue had shaped); its figures are in brackets.

| Measure | Before (Dec 2) | Now |
| --- | --- | --- |
| Ranking test (AUC) | 0.738, in-sample, after listing | 0.895 cross-validated, before listing, hotspots as of each date (0.894) |
| Forecast test, 28 tankers listed from Feb 24, 2026 | not run | AUC 0.854 (0.855); 18 of 28 at Watch level or above before listing, with cutoffs from earlier listings, the activity rule and no watchlist points (20 of 28); 12.9% of unlisted tankers on the same dates also reached Watch |
| Outside check: top 50 unlisted named in the Ukrainian catalogue, on a fit that keeps catalogue ships in training as unlisted | not run | 32% (top 100: 25%, top 200: 16.5%) against a 1.9% base rate (34%) |
| Tankers scored | 1,889 of 2,866 | all 2,882 (dry run with the evening weights) |
| Unlisted Elevated / Watch | 0 / 16 | 154 / 233 in the dry run (187 / 200) |
| Listed tankers that would reach a band if they were unlisted | not measured | 209 of 233 (207) |

Points per unit (rounded): age 15+ 20, age 20+ 20, false-flag-prone flag 17, Paris black list 17, Russian flag (ocean-going) 16, flag change 7, name change 4, detention 6, voyages from Russia or from Iran, Venezuela or North Korea 23 per log unit (3 voyages about 32 points), hotspot loitering 3 per log-day (5 in the morning fit, before hotspots were redrawn without later listings). AIS gaps, grey-list flags and flag mismatches fitted at or near zero: they did not separate future listings from other tankers. Band cutoffs: Elevated 69, Watch 47 (63 and 45).

Largest hotspots: off eastern Johor, Malaysia (111 sanctioned tankers; 2,151 of 7,047 radar detections unmatched to AIS, June to November 2026), off Nakhodka and Kozmino (79), Yellow Sea off Rongcheng (68), East China Sea off Zhoushan (59), Gulf of Oman off Fujairah (48; 14,524 of 23,326 unmatched).

Daily run of December 14: 5,069 events (3,704 hotspot loitering by ships in a band, 670 listings, 358 identity changes, 259 likely-intentional gaps, 39 close meetings between large tankers in the live zones, none in a hotspot). Nine stale events pruned (six old-rule close meetings).

### 10.3 Hand review of the top unlisted ships
The highest scorers are mostly 200 to 290 m tankers built 2002 to 2008, under Panama, Barbados, Liberia, Marshall Islands or Palau flags, with three or more voyages out of Russian ports in the year; about a third of the top 50 are named in the Ukrainian catalogue. False-positive patterns seen: tankers in the lawful Sakhalin trade to Japan (Japanese flag), LPG carriers waiting in hotspot areas, and old ships whose main points are age plus loitering. Some names arrive garbled from AIS (for example "VALIDE???0"); they are shown as received.

### 10.4 Known limits
* For 308 of the 387 flagged unlisted ships (dry run with the evening weights; 312 in the morning), age is the largest single component. The activity rule keeps age from flagging a ship alone, but age still decides many close calls.
* The model learns what governments chose to list, which recently means Russian trade. Iranian and Venezuelan trade is underrepresented (the judgment floor helps only partly).
* Close meetings only cover the live zones and the last 7 days of positions; none of the 39 found lies in a hotspot, because the hotspots sit outside receiver range.
* Fixed points (watchlists, meetings, draught) are judgment, recorded in DECISIONS.md.

### 10.5 Owner actions
1. **Apply migration 5.** Done December 14: run in the Supabase SQL editor. The live functions it replaces matched the repo before it ran, and `scripts/verify_remote_rls.ts` (which now covers the new table and functions) passes. The password in `.env.local` is still rejected; reset it only if you want scripts to reach the database directly.
2. **Ukrainian catalogue** (DECISIONS 29). Decided December 14: keep it in the score with its points. It is published by a party to the war, labelled as such, and never shown as a listing. Of the 50 unlisted tankers it names, 42 are Elevated and 4 Watch; without its points about 12 would move down a band.
3. **Push.** Done December 14. The daily job on GitHub now runs the new scripts; its first run passed in 12 minutes (the old job was cancelled at 90 minutes every day from December 7).
4. **Delete the superseded scripts.** Done December 14: `scripts/fetch_gfw.mjs` and `scripts/backfill_tracks.mjs` are removed (still in git history).
5. Refit weights by hand every few months, following `docs/HANDOFF.md` section 4: refresh the lists, fetch GFW, fit, review, commit, then push. The daily job never refits; it applies the pushed weights on its next run.
