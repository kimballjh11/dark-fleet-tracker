# Detectors and score
Thresholds are in `packages/core/src/detect.ts` (constants `T` and `DRAUGHT`) and `features.ts` (constant `F`). Weights are in `weights.json`, written by `scripts/fit_weights.ts`. Full reasoning: docs/IMPROVEMENT_GUIDE.md sections 5 and 6.

## Events stored by the daily job
| Event | Rule | Source | Confidence |
|---|---|---|---|
| AIS gap | GFW gap events marked likely intentional, past 12 months, plotted where the ship was last heard | Global Fishing Watch | 0.7 |
| Loitering in a hotspot | GFW loitering of 12 hours or more inside a hotspot (self-excluded), past 12 months, ships in a band only | Global Fishing Watch | 0.5 |
| Close meeting (rule 2) | Two tankers of 150 m or more under 0.12 nm apart, both at 2 kn or less, for 2 hours or more, over 3 nm from any port or oil terminal, in the last 7 days of live positions. Tagged hotspot, near a port (15 nm) or open sea, with the other ship and whether it is listed | Open Waters AIS | 0.4 |
| Draught change at sea | Draught change of 1.5 m or more reported 20 nm or more from any port. Compared with the ship's last live position before the change, while it still reported the old draught: at most 72 hours earlier, with the ship tracked through the 24 hours before that sighting (first position within the first hour), every position in that time 20 nm or more from any port, and no GFW port visit. Re-checked over the last 3 days. Reports recorded since 2026-12-14 (migration 5) | Open Waters AIS | 0.4 |
| Identity change | Flag or name changes in 12 months (ships with 24 months or more of records), dated to the latest change | Global Fishing Watch | 0.5 |
| Sanctions listing | IMO match to a named list, with date | OFAC, OpenSanctions | 1 |

Position jumps and live-zone gaps remain diagnostics only (calibration of Dec 2: they track jamming and receiver coverage).

## Score
Fitted features (12 months before the scoring date): age 15+ and 20+; flag tier (false-flag-prone or no registry, Paris MoU black, grey, Russian flag on an ocean-going tanker, registry mismatch); flag and name changes; shared IMO; voyages out of Russian ports; voyages out of Iranian, Venezuelan or North Korean ports; GFW gaps (count, days); days loitering in hotspots; other offshore loitering; longest stretch without a port call; detentions in 5 years.
Fixed points: close meetings 6 each, +14 with a listed tanker, cap 24 (90 days); draught changes 6 each, cap 12; War & Sanctions catalogue 25 (shadow fleet) or 10; Paris MoU ban 10.
Score is capped at 100. Listings add nothing. Bands: Elevated indicators at the median pre-listing score of sanctioned tankers, Watch at the 25th percentile, and both need 10 points or more from observed activity.

## Validation, December 14, 2026 (evening refit)
83 tankers first listed June 2025 to November 2026, measured the day before listing, against 2,599 unlisted tankers on the same dates. The 50 unlisted tankers on a third-party watchlist are left out of training. Each row's hotspots are redrawn from listings and loitering known on its date.
- Cross-validated AUC 0.895.
- Forecast test, fitted on the 55 tankers listed before February 24, 2026, scored on the 28 listed from then on: AUC 0.854. With scale and band cutoffs from the earlier listings only (Elevated 70, Watch 50), the activity rule, and no watchlist points, 18 of 28 reached Watch level or above before listing; so did 12.9 percent of the 868 unlisted tankers on the same dates.
- Outside check, on a second fit that keeps the catalogue's unlisted tankers in training as ordinary unlisted ships: 32 percent of its top 50 unlisted tankers are named in the Ukrainian catalogue (top 100: 25, top 200: 16.5), against 1.9 percent of all unlisted tankers.
- Superseded figures from the morning fit (AUC 0.894, 20 of 28, 34 percent) were partly in-sample: hotspots used later listings, the 20 of 28 used the full fit and its own cutoffs, and the catalogue decided who was in training.
Hand review notes: IMPROVEMENT_GUIDE.md section 10.3.

## Calibration, 2026-12-02 (superseded)
Behavior-only score with hand-set weights: AUC 0.738 in-sample on 60 listed and 711 unlisted. Identity changes carried almost all the signal; GFW gaps and close meetings added none. Replaced by the fitted score above.
