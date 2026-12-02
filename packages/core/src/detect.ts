/** Detector thresholds. Every value is documented in docs/DETECTORS.md. */
export const T = {
  gapHours: 12, gapMinReportsBefore: 6, gapPriorHours: 24,
  coverageCellDeg: 0.5, coverageMinVessels: 10, coverageMaxExitRate: 0.1,
  stsNm: 0.5, stsMaxKn: 3, stsMinHours: 1, stsPortNm: 20, stsMaxStepMin: 45, stsPairMin: 12,
  anchorageCellDeg: 0.1, anchorageMinVessels: 5, anchorageMaxKn: 1,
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

export function anchorages(tracks: readonly Track[]): Set<string> {
  const m = new Map<string, Set<number>>();
  for (const t of tracks) for (const p of t.pts) if (p.sog !== null && p.sog <= T.anchorageMaxKn) add(m, cell(p, T.anchorageCellDeg), t.mmsi);
  return new Set([...m].filter(([, s]) => s.size >= T.anchorageMinVessels).map(([c]) => c));
}

export function detectSts(tracks: readonly Track[], ports: readonly Point[]): StsEvent[] {
  const busy = anchorages(tracks);
  const portGrid = new Map<string, Point[]>();
  for (const p of ports) { const k = cell(p, 1); portGrid.set(k, [...(portGrid.get(k) ?? []), p]); }
  const nearPort = (p: Point): boolean => {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if ((portGrid.get(`${Math.floor(p.lat) + i}_${Math.floor(p.lon) + j}`) ?? []).some((q) => nm(p, q) < T.stsPortNm)) return true;
    return false;
  };
  const slot = T.stsPairMin * 60_000, grid = new Map<string, { m: number; p: Pos }[]>();
  for (const t of tracks) for (const p of t.pts) {
    if (p.sog === null || p.sog > T.stsMaxKn || busy.has(cell(p, T.anchorageCellDeg)) || nearPort(p)) continue;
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

/** Live gaps and position jumps are deliberately not scored: calibration showed they track receiver coverage and regional interference. */
export interface ScoreInput { listed: boolean; gfwGaps: number; gfwGapHours: number; sts: number; flags: number; names: number; mmsis: number }
export function score(x: ScoreInput): { score: number; behavior: number; band: "listed" | "elevated" | "watch" | "normal"; components: Record<string, number> } {
  const cap = (v: number, m: number): number => Math.min(m, v);
  const c = {
    gfw_gaps: cap(x.gfwGaps * 12 + x.gfwGapHours / 24, 30), sts: cap(x.sts * 10, 20),
    identity: cap(x.flags * 15 + x.names * 8 + Math.max(0, x.mmsis - x.flags) * 5, 40),
  };
  const behavior = Math.round(cap(Object.values(c).reduce((a, b) => a + b, 0), 100) * 10) / 10;
  const total = x.listed ? Math.max(80, behavior) : behavior;
  return { score: total, behavior, band: x.listed ? "listed" : behavior >= 60 ? "elevated" : behavior >= 30 ? "watch" : "normal", components: { ...c, sanctions: x.listed ? 80 : 0, behavior } };
}
