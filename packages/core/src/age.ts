/** Build year: published where we have it, otherwise estimated from the IMO number, which is issued roughly in build order. */
import table from "./imo_years.json" with { type: "json" };

export const IMO_YEARS = table as unknown as { ships: number; median_abs_error: number; within_2_years: number; age15_agreement: number; table: [number, number][] };

/** Median build year of ships whose IMO numbers fall in the same range. */
export function estimateBuildYear(imo: string | number): number | null {
  const n = Number(imo), t = IMO_YEARS.table;
  if (!Number.isInteger(n) || t.length === 0) return null;
  let lo = 0, hi = t.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if ((t[mid] as [number, number])[0] <= n) lo = mid; else hi = mid - 1; }
  const row = t[lo] as [number, number];
  return row[0] <= n ? row[1] : null;
}
export interface BuildYear { year: number; source: "published" | "estimated" }
export function buildYear(imo: string, published: number | null | undefined): BuildYear | null {
  if (published && published > 1900) return { year: published, source: "published" };
  const y = estimateBuildYear(imo);
  return y ? { year: y, source: "estimated" } : null;
}
