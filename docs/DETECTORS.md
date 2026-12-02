# Detectors
All thresholds are in `packages/core/src/detect.ts` (constant `T`).

| Detector | Rule | Confidence |
|---|---|---|
| AIS gap, GFW | GFW gap events for vessels matched by IMO (observed: 12+ hours, 50+ nm offshore, flagged intentional by GFW) | 0.7 |
| AIS gap, live zones | 12+ hours silent after 6+ reports in the previous 24 hours, in a 0.5 degree cell used by 10+ tankers where at most 10 percent vanished | 0.3 |
| Close meeting | Two tankers within 0.5 nm, both at most 3 kn, for 1+ hour, 20+ nm from a port and outside busy anchorages (5+ stationary tankers in a 0.1 degree cell) | 0.4 |
| Position jump | Over 30 kn implied and 10+ nm; dropped when 3+ ships jump in the same 1 degree cell and hour (jamming) | 0.3 |
| Identity | Flag, name and MMSI changes in 12 months, from GFW identity records for the IMO | 0.5 |

Not implemented: position on land, same MMSI in two places, vessel age. Positions come from a single de-duplicated feed, the history API removes impossible positions itself, and no source gives build year reliably.

## Calibration, 2026-12-02 (behavior only, 60 listed, 711 unlisted)
AUC 0.738 pooled, after ignoring identity changes on ships with under 24 months of records (0.718 before; that rule was added after seeing shipyard-to-owner changes flagged). Pre-rule by zone: Gulf of Finland 0.673, Sea of Japan 0.704, South Baltic 0.926 (10 listed); Malacca and UAE have too few listed ships to judge. Component choice used the same data, so this is in-sample.
Position jumps raised pooled AUC to 0.807 but cluster at Vladivostok and St Petersburg (interference). Live gaps had AUC 0.565. Neither is scored, stored or shown. Four close meetings were all at Primorsk, missing from Natural Earth.

## Score
GFW gaps up to 30, close meetings up to 20, identity up to 40. Elevated indicators at 60, Watch at 30. Listed vessels show at least 80, but the behavior score is kept separate.
