# Data sources (checked December 2, 2026)

## Open Waters AIS: verified, GO
Personal token confirmed: 400 square degrees, 2 streams, 50 messages/s, 50 MMSIs. HTTP limit 120 requests/minute. `/v0/stream` needs a token; `/v1/stream` does not. A valid User-Agent with a contact is required by policy.

Single snapshot per zone, `/v1/vessels?max_age=30m`, about 15:16 MST. All boxes total 380 square degrees.

| Zone | Box (S,W,N,E) | Vessels | Tankers | Tankers excl. aisstream | Sanctioned | Shadow tag only | Median age (min) |
|---|---|---|---|---|---|---|---|
| Gulf of Finland | 58.5,20,60.7,30.5 | 537 | 75 | 74 | 20 | 19 | 1.0 |
| Sea of Japan | 38,130,44,142 | 308 | 62 | 58 | 26 | 23 | 3.3 |
| South Baltic | 53.5,10,58.5,21 | 1765 | 119 | 70 | 7 | 9 | 2.9 |
| Malacca and Singapore | 0,99,6,106 | 1604 | 517 | 499 | 1 | 1 | 2.7 |
| UAE Gulf | 24,51,27,57 | 379 | 7 | 7 | 2 | 0 | 7.7 |
| Red Sea south | 11,40,21,50 | 0 | 0 | 0 | 0 | 0 | n/a |
| Red Sea north | 20,33,30,40 | 0 | 0 | 0 | 0 | 0 | n/a |

Sanctioned and shadow counts are IMO matches among tankers excluding aisstream rows. Sanctioned means any list in OpenSanctions, not only OFAC. These are one-time snapshots and will vary.

Limits: terrestrial only, so leaving range looks like going dark. Sources: AISHub (credit "Data: AISHub contributors"; no passing on raw data), Digitraffic (CC BY 4.0), Kystverket and BarentsWatch (NLOD), volunteers (CC0; aggregate ODbL), aisstream (no terms, shutting down December 31, 2026; dropped).

## OFAC: verified, GO
`SDN_ENHANCED.XML` from sanctionslistservice.ofac.treas.gov (111 MB). 1,570 vessels, all with `datePublished`; 1,555 with IMO. 829 tankers, all with IMO and date, only 44 with tonnage. US public domain.

## OpenSanctions maritime.csv: verified, GO
CC BY-NC 4.0. 2,019 vessel IMOs tagged `sanction` (all 1,555 OFAC IMOs included), 896 tagged `mare.shadow`, 120 of those shadow only. No listing dates in this file; EU, UK, Canada and Swiss dates are unresolved.

## Global Fishing Watch: tested 2026-12-02, PARTIAL GO
Token works. Box queries, 2026-09-01 to 2026-12-02 (first 200 events of each inspected, newest first):

| Zone | Gaps | Encounters | Loitering |
|---|---|---|---|
| Gulf and Gulf of Oman | 0 | 12,118 | 80,196 |
| Red Sea and Gulf of Aden | 138 | 11,082 | 37,583 |
| Malacca | 6 | 570 | 31,682 |

- Gaps: all 144 returned were flagged intentional, at least 12 hours, starting at least 93 km offshore. The guide's "naive gap" claim is wrong for this dataset.
- Encounters: all 600 inspected were fishing-fishing. No tanker pairs seen.
- There is no tanker type; tankers must be matched by IMO.
- Newest events were about 4 days old.
- Identity lookup by IMO works and returns past MMSI and flag (9187629: IRN and TZA).

## Ports: GO with Natural Earth
`ne_10m_ports` (public domain). NGA World Port Index did not resolve from this network; retry later. Natural Earth land polygons downloaded.

## Added December 14, 2026
- **Global Fishing Watch port visits, loitering and SAR presence**: tested and in use. Port visits carry the anchorage name and ISO3 country; 99 percent have confidence 4. Loitering positions all lie 37 km or more offshore in our data. SAR 4Wings reports need `filters[0]=matched='true'|'false'` and return null arrays for empty cells. Encounters return no tanker events and stay unused. One full fetch (since June 2024): 2,866 identities, 4,218 AIS identities, 436,971 events, 5,216 requests, no failures, about 15 minutes.
- **OpenSanctions `ua_war_sanctions`** (Defence Intelligence of Ukraine War & Sanctions catalogue, CC BY-NC 4.0 via OpenSanctions): 1,484 vessels, 897 tagged shadow fleet. 245 of our tankers, 50 of them unlisted. Descriptions name owners and are never read.
- **OpenSanctions `paris_mou_banned`**: 148 ships with ban dates. **`tokyo_mou_detention`, `black_sea_mou_detention`, `abuja_mou_detention`**: 10,233 detentions with dates. Build years from these and the catalogue: 8,277 ships.
- **Paris MoU 2025 white, grey and black list** (published July 1, 2026): flag tiers in `packages/core/src/reference.ts`.
- **IMO false-flag reporting** (press briefing Nov 25, 2026; country list via Trade Finance Global, Mar 30, 2026): false-flag-prone and no-international-registry flags in `reference.ts`.
- **Open Waters draught and destination**: present on 98 percent of fixture rows; captured since 2026-12-14 (migration 5).
