/**
 * Sums of the lines of a year's visits: discounts, fuel and charging, small items. Decision: what the purchases gave
 * back and what the car and the bags took, as exact sums.
 */
import { inYear, type Line, piecesOf } from "./types.ts";

export interface DiscountSummary {
  /** Positive cents given off. */
  cents: number;
  /** Index 0 is January. */
  months: number[];
  /** Most cents first, equal sums by store name. */
  byStore: { store: string; cents: number }[];
}

/** Null when the year has no discount line. */
export function discountSummary(lines: readonly Line[], year: number): DiscountSummary | null {
  const months = Array.from({ length: 12 }, () => 0);
  const stores = new Map<string, number>();
  let cents = 0;
  let found = false;
  for (const line of lines) {
    if (line.kind !== "discount" || !inYear(line.day, year)) continue;
    found = true;
    cents -= line.cents;
    months[Number(line.day.slice(5, 7)) - 1]! -= line.cents;
    stores.set(line.store, (stores.get(line.store) ?? 0) - line.cents);
  }
  if (!found) return null;
  const byStore = [...stores].map(([store, c]) => ({ store, cents: c })).sort((a, b) => b.cents - a.cents || (a.store < b.store ? -1 : 1));
  return { cents, months, byStore };
}

export interface FuelFill {
  day: string;
  store: string;
  millilitres: number;
  cents: number;
  /** The price of that fill in thousandths of a euro per litre (1999 = 1,999 €/l). */
  milliEurosPerLitre: number;
}

export interface Fuel {
  /** In time order. */
  fills: FuelFill[];
  millilitres: number;
  cents: number;
  charging: { count: number; milliKwh: number; cents: number };
}

/** Null when the year has neither a fuel nor a charging line with a quantity. */
export function fuelFills(lines: readonly Line[], year: number): Fuel | null {
  const fills: FuelFill[] = [];
  const charging = { count: 0, milliKwh: 0, cents: 0 };
  for (const line of lines) {
    if (!inYear(line.day, year) || line.qtyMilli === null || line.qtyMilli <= 0) continue;
    if (line.kind === "fuel") {
      fills.push({ day: line.day, store: line.store, millilitres: line.qtyMilli, cents: line.cents, milliEurosPerLitre: Math.round((line.cents * 10_000) / line.qtyMilli) });
    } else if (line.kind === "charge") {
      charging.count++;
      charging.milliKwh += line.qtyMilli;
      charging.cents += line.cents;
    }
  }
  if (fills.length === 0 && charging.count === 0) return null;
  fills.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
  return { fills, millilitres: fills.reduce((s, f) => s + f.millilitres, 0), cents: fills.reduce((s, f) => s + f.cents, 0), charging };
}

export interface SmallFigures {
  /** Deposits paid. */
  deposits: { pieces: number; cents: number };
  /** Deposits given back, positive cents, and the visits they came on. */
  returns: { cents: number; visits: number };
  bags: { pieces: number; cents: number };
  /** Pieces of the take-away buffet line ("noutopöytä"). */
  pickupTables: number;
}

const PICKUP_TABLE = /^noutopöytä/i;

/** Null when the year has no line. */
export function smallFigures(lines: readonly Line[], year: number): SmallFigures | null {
  const out: SmallFigures = { deposits: { pieces: 0, cents: 0 }, returns: { cents: 0, visits: 0 }, bags: { pieces: 0, cents: 0 }, pickupTables: 0 };
  const returnVisits = new Set<string>();
  let found = false;
  for (const line of lines) {
    if (!inYear(line.day, year)) continue;
    found = true;
    if (line.kind === "deposit") {
      out.deposits.pieces += piecesOf(line);
      out.deposits.cents += line.cents;
    } else if (line.kind === "deposit_return") {
      out.returns.cents -= line.cents;
      returnVisits.add(line.visit);
    } else if (line.kind === "bag") {
      out.bags.pieces += piecesOf(line);
      out.bags.cents += line.cents;
    } else if (line.kind === "item" && PICKUP_TABLE.test(line.name)) {
      out.pickupTables += piecesOf(line);
    }
  }
  out.returns.visits = returnVisits.size;
  return found ? out : null;
}
