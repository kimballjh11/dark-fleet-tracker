# Detectors and score
Thresholds are in `packages/core/src/detect.ts` (constants `T` and `DRAUGHT`) and `features.ts` (constant `F`). Weights are in `weights.json`, written by `scripts/fit_weights.ts`. Full reasoning: docs/IMPROVEMENT_GUIDE.md sections 5 and 6.

## Events stored by the daily job
| Event | Rule | Source | Confidence |
|---|---|---|---|
| AIS gap | GFW gap events marked likely intentional, past 12 months, plotted where the ship was last heard | Global Fishing Watch | 0.7 |
| Loitering in a hotspot | GFW loitering of 12 hours or more inside a hotspot (self-excluded), past 12 months, ships in a band only | Global Fishing Watch | 0.5 |
| Close meeting (rule 2) | Two tankers of 150 m or more under 0.12 nm apart, both at 2 kn or less, for 2 hours or more, over 3 nm from any port or oil terminal, in the last 7 days of live positions. Tagged hotspot, near a port (15 nm) or open sea, with the other ship and whether it is listed | Open Waters AIS | 0.4 |
| Draught change at sea | Draught change of 1.5 m or more within 72 hours, both reports 20 nm or more from any port, no port visit between. Reports recorded since 2026-12-14 (migration 5) | Open Waters AIS | 0.4 |
| Identity change | Flag or name changes in 12 months (ships with 24 months or more of records), dated to the latest change | Global Fishing Watch | 0.5 |
| Sanctions listing | IMO match to a named list, with date | OFAC, OpenSanctions | 1 |

Position jumps and live-zone gaps remain diagnostics only (calibration of Dec 2: they track jamming and receiver coverage).

## Score
Fitted features (12 months before the scoring date): age 15+ and 20+; flag tier (false-flag-prone or no registry, Paris MoU black, grey, Russian flag on an ocean-going tanker, registry mismatch); flag and name changes; shared IMO; voyages out of Russian ports; voyages out of Iranian, Venezuelan or North Korean ports; GFW gaps (count, days); days loitering in hotspots; other offshore loitering; longest stretch without a port call; detentions in 5 years.
Fixed points: close meetings 6 each, +14 with a listed tanker, cap 24 (90 days); draught changes 6 each, cap 12; War & Sanctions catalogue 25 (shadow fleet) or 10; Paris MoU ban 10.
Score is capped at 100. Listings add nothing. Bands: Elevated indicators at the median pre-listing score of sanctioned tankers, Watch at the 25th percentile, and both need 10 points or more from observed activity.

## Validation, December 14, 2026
83 tankers first listed June 2025 to November 2026, measured the day before listing, against 2,586 unlisted tankers on the same dates. Cross-validated AUC 0.894. Forecast test on the 28 listed from February 24, 2026: AUC 0.855, 20 of 28 at Watch level or above before listing. Top 50 unlisted by fitted score: 34 percent named in the Ukrainian catalogue, against 1.9 percent of all unlisted tankers. Hand review notes: IMPROVEMENT_GUIDE.md section 10.3.

## Calibration, 2026-12-02 (superseded)
Behavior-only score with hand-set weights: AUC 0.738 in-sample on 60 listed and 711 unlisted. Identity changes carried almost all the signal; GFW gaps and close meetings added none. Replaced by the fitted score above.
