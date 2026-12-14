/** Detector thresholds. Every value is documented in docs/DETECTORS.md. */
export const T = {
  gapHours: 12, gapMinReportsBefore: 6, gapPriorHours: 24,
  coverageCellDeg: 0.5, coverageMinVessels: 10, coverageMaxExitRate: 0.1,
  // Alongside, not merely nearby: ships transferring cargo lie under about 0.1 nm apart; anchored neighbours keep 0.2 nm or more.
  stsNm: 0.12, stsMaxKn: 2, stsMinHours: 2, stsPortNm: 3, stsMaxStepMin: 45, stsPairMin: 12, stsMinLengthM: 150, stsLookbackDays: 7,
  spoofKn: 30, spoofMinNm: 10, spoofMinMinutes: 2, spoofMaxHours: 6, jamCellDeg: 1, jamMinVessels: 3,
  identityMonths: 12, newbuildMonths: 24,
} as const;

export interface Pos { ts: number; lat: number; lon: number; sog: number | null }
export interface Track { mmsi: number; imo: string | null; pts: Pos[] }
export interface Point { lat: number; lon: number }
export interface GapEvent { mmsi: number; start: Pos; end: Pos; hours: number; nm: number; exitRate: number }
export interface StsEvent { a: number; b: number; start: number; end: number; lat: number; lon: number; minNm: number }
export interface SpoofEvent { mmsi: number; from: Pos; to: Pos; kn: number }
export interface Identity { mmsi: string; flag: string | null; name: string | null; from: string; to: string }

const HOUR = 3_600_000, RAD = Math.PI / 180;
export function nm(a: Point, b: Point): number {
  const s = Math.sin(((b.lat - a.lat) * RAD) / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(((b.lon - a.lon) * RAD) / 2) ** 2;
  return 2 * 3440.065 * Math.asin(Math.min(1, Math.sqrt(s)));
}
const cell = (p: Point, d: number): string => `${Math.floor(p.lat / d)}_${Math.floor(p.lon / d)}`;
const add = <K, V>(m: Map<K, Set<V>>, k: K, v: V): void => { const s = m.get(k); if (s) s.add(v); else m.set(k, new Set([v])); };

/**
 * Coverage hole filter: a cell where many different ships vanish is an edge of receiver range, not evasion.
 * A gap counts only if at least `coverageMinVessels` ships used the cell and at most `coverageMaxExitRate` of them vanished there.
 */
export function detectGaps(tracks: readonly Track[], minHours: number = T.gapHours): { kept: GapEvent[]; dropped: number } {
  const seen = new Map<string, Set<number>>(), exits = new Map<string, Set<number>>(), raw: Omit<GapEvent, "exitRate">[] = [];
  for (const t of tracks) {
    t.pts.forEach((p, i) => {
      add(seen, cell(p, T.coverageCellDeg), t.mmsi);
      const q = t.pts[i + 1];
      if (!q || q.ts - p.ts < minHours * HOUR) return;
      add(exits, cell(p, T.coverageCellDeg), t.mmsi);
      const prior = t.pts.filter((x) => x.ts <= p.ts && x.ts > p.ts - T.gapPriorHours * HOUR).length;
      if (prior >= T.gapMinReportsBefore) raw.push({ mmsi: t.mmsi, start: p, end: q, hours: (q.ts - p.ts) / HOUR, nm: nm(p, q) });
    });
  }
  const kept: GapEvent[] = [];
  for (const g of raw) {
    const c = cell(g.start, T.coverageCellDeg), n = seen.get(c)?.size ?? 0, rate = (exits.get(c)?.size ?? 0) / Math.max(1, n);
    if (n >= T.coverageMinVessels && rate <= T.coverageMaxExitRate) kept.push({ ...g, exitRate: rate });
  }
  return { kept, dropped: raw.length - kept.length };
}

/**
 * Two tankers alongside at low speed for hours, away from berths. Busy anchorages are not excluded: transfer hubs are anchorages,
 * so meetings are tagged by place afterwards (hub, near a port, open sea) instead of being dropped. Callers pass large tankers only.
 */
export function detectSts(tracks: readonly Track[], ports: readonly Point[]): StsEvent[] {
  const portGrid = new Map<string, Point[]>();
  for (const p of ports) { const k = cell(p, 1); portGrid.set(k, [...(portGrid.get(k) ?? []), p]); }
  const nearPort = (p: Point): boolean => {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if ((portGrid.get(`${Math.floor(p.lat) + i}_${Math.floor(p.lon) + j}`) ?? []).some((q) => nm(p, q) < T.stsPortNm)) return true;
    return false;
  };
  const slot = T.stsPairMin * 60_000, grid = new Map<string, { m: number; p: Pos }[]>();
  for (const t of tracks) for (const p of t.pts) {
    if (p.sog === null || p.sog > T.stsMaxKn || nearPort(p)) continue;
    const k = `${Math.floor(p.ts / slot)}|${cell(p, 0.05)}`;
    const g = grid.get(k); if (g) g.push({ m: t.mmsi, p }); else grid.set(k, [{ m: t.mmsi, p }]);
  }
  const pairs = new Map<string, Map<number, { lat: number; lon: number; d: number }>>();
  for (const [k, here] of grid) {
    const [s, c] = k.split("|") as [string, string], [la, lo] = c.split("_").map(Number) as [number, number];
    for (let ds = -1; ds <= 1; ds++) for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const o of grid.get(`${Number(s) + ds}|${la + i}_${lo + j}`) ?? []) for (const h of here) {
      if (h.m >= o.m || Math.abs(h.p.ts - o.p.ts) > slot) continue;
      const d = nm(h.p, o.p);
      if (d > T.stsNm) continue;
      const id = `${h.m}|${o.m}`, m = pairs.get(id) ?? new Map();
      m.set(Math.max(h.p.ts, o.p.ts), { lat: h.p.lat, lon: h.p.lon, d });
      pairs.set(id, m);
    }
  }
  const out: StsEvent[] = [];
  for (const [id, m] of pairs) {
    const [a, b] = id.split("|").map(Number) as [number, number], obs = [...m].sort((x, y) => x[0] - y[0]);
    let run: typeof obs = [];
    const flush = (): void => {
      const f = run[0], l = run.at(-1);
      if (f && l && l[0] - f[0] >= T.stsMinHours * HOUR) out.push({ a, b, start: f[0], end: l[0], lat: f[1].lat, lon: f[1].lon, minNm: Math.min(...run.map((r) => r[1].d)) });
      run = [];
    };
    for (const o of obs) { const l = run.at(-1); if (l && o[0] - l[0] > T.stsMaxStepMin * 60_000) flush(); run.push(o); }
    flush();
  }
  return out;
}

/** Drops jumps shared by several ships in one area and hour: that pattern points to regional GPS jamming, not to one ship. */
export function detectSpoof(tracks: readonly Track[]): { kept: SpoofEvent[]; jammed: number } {
  const raw: SpoofEvent[] = [], area = new Map<string, Set<number>>();
  const keys = (e: SpoofEvent): string[] => [e.from, e.to].map((p) => `${cell(p, T.jamCellDeg)}|${Math.floor(e.to.ts / HOUR)}`);
  for (const t of tracks) t.pts.forEach((p, i) => {
    const q = t.pts[i + 1];
    if (!q) return;
    const h = (q.ts - p.ts) / HOUR, d = nm(p, q);
    if (h * 60 < T.spoofMinMinutes || h > T.spoofMaxHours || d < T.spoofMinNm || d / h <= T.spoofKn) return;
    const e = { mmsi: t.mmsi, from: p, to: q, kn: d / h };
    raw.push(e);
    for (const k of keys(e)) add(area, k, t.mmsi);
  });
  const kept = raw.filter((e) => keys(e).every((k) => (area.get(k)?.size ?? 0) < T.jamMinVessels));
  return { kept, jammed: raw.length - kept.length };
}

/** Counts flag, name and MMSI changes between consecutive identities that began inside the window. */
export function identityChanges(ids: readonly Identity[], now: number): { flags: number; names: number; mmsis: number } {
  const since = new Date(now); since.setUTCMonth(since.getUTCMonth() - T.identityMonths);
  const norm = (s: string | null): string => (s ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const sorted = [...ids].sort((x, y) => Date.parse(x.from) - Date.parse(y.from)), n = { flags: 0, names: 0, mmsis: 0 };
  // A new ship swaps its yard name and flag on delivery, so it needs an older record before changes count.
  const old = new Date(now); old.setUTCMonth(old.getUTCMonth() - T.newbuildMonths);
  if (!sorted[0] || Date.parse(sorted[0].from) > old.getTime()) return n;
  sorted.forEach((b, i) => {
    const a = sorted[i - 1];
    if (!a || Date.parse(b.from) < since.getTime()) return;
    if (a.flag && b.flag && a.flag !== b.flag) n.flags++;
    if (norm(a.name) && norm(b.name) && norm(a.name) !== norm(b.name)) n.names++;
    if (a.mmsi !== b.mmsi) n.mmsis++;
  });
  return n;
}

/** Reads a point from PostGIS extended well-known binary, the hex form PostgREST returns for geography columns. */
export function pointFromEwkb(hex: string | null | undefined): Point | null {
  if (!hex || hex.length < 42 || !/^[0-9a-fA-F]+$/.test(hex)) return null;
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.slice(2 * i, 2 * i + 2), 16);
  const v = new DataView(bytes.buffer), le = bytes[0] === 1, type = v.getUint32(1, le);
  if ((type & 0xff) !== 1) return null;
  const off = 5 + (type & 0x20000000 ? 4 : 0);
  if (bytes.length < off + 16) return null;
  const lon = v.getFloat64(off, le), lat = v.getFloat64(off + 8, le);
  return Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : null;
}

export interface NamedPoint extends Point { name: string }
/** Nearest named point within `maxNm`, using a one-degree grid. */
export function nearest(points: readonly NamedPoint[], maxNm: number): (p: Point) => (NamedPoint & { nm: number }) | null {
  const grid = new Map<string, NamedPoint[]>();
  for (const q of points) { const k = cell(q, 1); grid.set(k, [...(grid.get(k) ?? []), q]); }
  return (p) => {
    let best: (NamedPoint & { nm: number }) | null = null;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const q of grid.get(`${Math.floor(p.lat) + i}_${Math.floor(p.lon) + j}`) ?? []) {
      const d = nm(p, q);
      if (d <= maxNm && (!best || d < best.nm)) best = { ...q, nm: d };
    }
    return best;
  };
}

/**
 * Draught report rule. Values are documented in docs/DETECTORS.md. The daily job re-checks changes from the last `lookbackDays`:
 * positions of every tanker are kept 7 days, so the 97 hours (72 + 24 + 1) before each re-checked change are still stored.
 */
export const DRAUGHT = { minChangeM: 1.5, minPortNm: 20, maxHoursBetween: 72, portBufferHours: 24, trackStartHours: 1, lookbackDays: 3 } as const;
export interface DraughtReport { mmsi: number; ts: number; draught: number | null; lat: number; lon: number }
export interface DraughtPair { mmsi: number; a: DraughtReport; b: DraughtReport }
export interface Sighting { ts: number; lat: number; lon: number }
export interface DraughtEvent { mmsi: number; ts: number; lat: number; lon: number; from: number; to: number; portNm: number | null }

/** Consecutive draught reports from one ship that differ by `minChangeM` or more, the later one sent at or after `since`. */
export function draughtPairs(reports: readonly DraughtReport[], since = -Infinity): DraughtPair[] {
  const by = new Map<number, DraughtReport[]>();
  for (const r of reports) if (r.draught !== null) by.set(r.mmsi, [...(by.get(r.mmsi) ?? []), r]);
  const out: DraughtPair[] = [];
  for (const [mmsi, rs] of by) {
    rs.sort((a, b) => a.ts - b.ts);
    for (let i = 1; i < rs.length; i++) {
      const a = rs[i - 1] as DraughtReport, b = rs[i] as DraughtReport;
      if (b.ts >= since && Math.abs((b.draught as number) - (a.draught as number)) >= DRAUGHT.minChangeM) out.push({ mmsi, a, b });
    }
  }
  return out;
}

/**
 * A reported draught change of 1.5 m or more at sea. Reports are stored only when draught or destination changes, so the report
 * before a change is often days old and was sent in port. The ship's last live position before the change, while it still
 * reported the old draught, therefore stands in for that report when there is one. `track` gives the ship's live positions before
 * the change. The change counts when:
 * - the new report is 20 nm or more from any port;
 * - the last sighting with the old draught came at most 72 hours before it;
 * - the ship was tracked through the 24 hours before that sighting (first position within the first hour), every sighting from
 *   then until the change was 20 nm or more from any port, and the ship made no port call in that time.
 * Crews often update draught late or on approach to port, so these tests keep corrections made in port, just after leaving it,
 * or soon after entering a live zone from unseen waters from counting. The live positions also catch recent port stays that
 * Global Fishing Watch port visits, which run days behind, do not show yet.
 */
export function detectDraughtChanges(
  reports: readonly DraughtReport[], nearPort: (p: Point) => { nm: number } | null, calledPort: (mmsi: number, from: number, to: number) => boolean,
  track: (pair: DraughtPair) => readonly Sighting[] = () => [], since = -Infinity,
): DraughtEvent[] {
  const out: DraughtEvent[] = [];
  for (const pair of draughtPairs(reports, since)) {
    const { mmsi, a, b } = pair, before = [a, ...track(pair)].filter((s) => s.ts < b.ts).sort((x, y) => x.ts - y.ts);
    const seen = before.filter((s) => s.ts >= a.ts).at(-1) ?? a, from = seen.ts - DRAUGHT.portBufferHours * HOUR;
    const watched = before.filter((s) => s.ts >= from), tracked = (watched[0]?.ts ?? Infinity) <= from + DRAUGHT.trackStartHours * HOUR;
    if (nearPort(b) || b.ts - seen.ts > DRAUGHT.maxHoursBetween * HOUR || !tracked) continue;
    if (watched.some((s) => nearPort(s)) || calledPort(mmsi, from, b.ts)) continue;
    out.push({ mmsi, ts: b.ts, lat: b.lat, lon: b.lon, from: a.draught as number, to: b.draught as number, portNm: null });
  }
  return out;
}
