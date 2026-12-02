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

## Score
GFW gaps up to 30, live gaps up to 12, close meetings up to 20, position jumps up to 20, identity up to 40; capped at 100. Elevated indicators at 60, Watch at 30. Live gaps alone cannot leave Normal. Listed vessels show at least 80, but the behavior score is kept separate and calibration uses it alone.
