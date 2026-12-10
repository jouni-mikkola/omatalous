/**
 * The products of a year by pieces bought. Decision: which goods the household buys most, counted from the lines of its visits.
 * Bags, deposits, fuel, charging and discounts are other kinds and are not products here.
 */
import { inYear, type Line, piecesOf } from "./types.ts";

export interface TopProducts {
  /** Most pieces first, equal counts by cents, then name. `name` is the first spelling seen. */
  top: { name: string; count: number; cents: number }[];
  /** Pieces of all products. */
  pieces: number;
  /** Different products, a name compared without case and extra spaces. */
  distinct: number;
}

const productKey = (name: string): string => name.toLowerCase().replace(/\s+/g, " ").trim();

/** Null when the year has no product line. */
export function topProducts(lines: readonly Line[], year: number, n: number): TopProducts | null {
  const byName = new Map<string, { name: string; count: number; cents: number }>();
  let pieces = 0;
  for (const line of lines) {
    if (line.kind !== "item" || !inYear(line.day, year)) continue;
    const key = productKey(line.name);
    const entry = byName.get(key) ?? { name: line.name, count: 0, cents: 0 };
    const count = piecesOf(line);
    entry.count += count;
    entry.cents += line.cents;
    pieces += count;
    byName.set(key, entry);
  }
  if (byName.size === 0) return null;
  const top = [...byName.values()].sort((a, b) => b.count - a.count || b.cents - a.cents || (a.name < b.name ? -1 : 1)).slice(0, n);
  return { top, pieces, distinct: byName.size };
}
