/**
 * Transfer hubs are derived from data, not drawn by hand: grid cells where several different sanctioned tankers
 * loitered, merged with neighbouring cells. scripts/fit_weights.ts regenerates hubs.json.
 */
import generated from "./hubs.json" with { type: "json" };

export const HUB = { cellDeg: 0.25, minListedShips: 4, months: 24 } as const;

export interface Hub {
  id: string; name: string; country: string | null;
  lat: number; lon: number; bbox: [number, number, number, number];
  cells: string[]; listed: string[]; loiterEvents: number;
  /** Cells that qualify with exactly the minimum number of listed ships, with those ships: without any one of them the cell would not qualify. */
  marginal?: Record<string, string[]>;
  sar?: { months: string[]; matched: number; unmatched: number } | null;
}
export const HUBS_FILE = generated as unknown as { generated_at: string | null; method: string; hubs: Hub[] };
export const HUBS: readonly Hub[] = HUBS_FILE.hubs;

export const cellKey = (lat: number, lon: number, deg: number = HUB.cellDeg): string => `${Math.floor(lat / deg)}_${Math.floor(lon / deg)}`;
const cellHub = new Map<string, Hub>();
for (const h of HUBS) for (const c of h.cells) cellHub.set(c, h);

/**
 * The hub containing a point, if any. With `forImo`, the point's own cell must qualify without that ship's loitering,
 * so a ship never creates its own signal, even inside a large merged hub.
 */
export function hubAt(lat: number, lon: number, forImo?: string, hubs: ReadonlyMap<string, Hub> = cellHub): Hub | undefined {
  const k = cellKey(lat, lon), h = hubs.get(k);
  if (!h) return undefined;
  if (forImo && h.marginal?.[k]?.includes(forImo)) return undefined;
  return h;
}
export const hubIndex = (hubs: readonly Hub[]): Map<string, Hub> => { const m = new Map<string, Hub>(); for (const h of hubs) for (const c of h.cells) m.set(c, h); return m; };

export interface LoiterPoint { imo: string; lat: number; lon: number }
/** Cells with at least `minListedShips` different listed ships, merged into connected areas (8-neighbour). */
export function deriveHubs(points: readonly LoiterPoint[], listed: ReadonlySet<string>, deg: number = HUB.cellDeg, minShips: number = HUB.minListedShips): Omit<Hub, "id" | "name" | "country">[] {
  const ships = new Map<string, Set<string>>(), events = new Map<string, number>();
  for (const p of points) {
    const k = cellKey(p.lat, p.lon, deg);
    events.set(k, (events.get(k) ?? 0) + 1);
    if (listed.has(p.imo)) { const s = ships.get(k) ?? new Set<string>(); s.add(p.imo); ships.set(k, s); }
  }
  const hot = new Set([...ships].filter(([, s]) => s.size >= minShips).map(([k]) => k)), seen = new Set<string>(), out: Omit<Hub, "id" | "name" | "country">[] = [];
  for (const start of hot) {
    if (seen.has(start)) continue;
    const group: string[] = [], stack = [start];
    seen.add(start);
    while (stack.length) {
      const k = stack.pop() as string;
      group.push(k);
      const [a, b] = k.split("_").map(Number) as [number, number];
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const n = `${a + i}_${b + j}`; if (hot.has(n) && !seen.has(n)) { seen.add(n); stack.push(n); } }
    }
    const rows = group.map((k) => k.split("_").map(Number) as [number, number]);
    const s = Math.min(...rows.map((r) => r[0])) * deg, w = Math.min(...rows.map((r) => r[1])) * deg, n = (Math.max(...rows.map((r) => r[0])) + 1) * deg, e = (Math.max(...rows.map((r) => r[1])) + 1) * deg;
    const shipsHere = new Set(group.flatMap((k) => [...(ships.get(k) ?? [])]));
    const marginal = Object.fromEntries(group.filter((k) => ships.get(k)?.size === minShips).sort().map((k) => [k, [...(ships.get(k) ?? [])].sort()]));
    out.push({ lat: +((s + n) / 2).toFixed(3), lon: +((w + e) / 2).toFixed(3), bbox: [+s.toFixed(3), +w.toFixed(3), +n.toFixed(3), +e.toFixed(3)], cells: group.sort(), listed: [...shipsHere].sort(), loiterEvents: group.reduce((t, k) => t + (events.get(k) ?? 0), 0), marginal });
  }
  return out.sort((x, y) => y.listed.length - x.listed.length);
}
