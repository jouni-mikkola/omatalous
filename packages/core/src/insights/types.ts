/**
 * The input of the receipt insights: plain rows the add-on builds from its receipts. Core reads no add-on table and
 * every figure it returns is a count, a sum, a date or a named actual. No text for the reader is made here.
 */
import type { IsoDate } from "../types.ts";

/** One shop visit: a receipt. */
export interface Visit {
  day: IsoDate;
  /** "HH:MM" as printed on the receipt. */
  time: string;
  store: string;
  /** The chain the store belongs to ("S-market", "K-kaupat"), named by the add-on. */
  chain: string;
  /** The receipt total in cents. */
  cents: number;
  /** The pieces on the receipt. */
  items: number;
}

export type LineKind = "item" | "discount" | "deposit" | "deposit_return" | "bag" | "fuel" | "charge";

/** One receipt line. A discount and a returned deposit carry negative cents, as printed. */
export interface Line {
  /** Names the receipt the line is on; unique per receipt. */
  receipt: string;
  day: IsoDate;
  store: string;
  name: string;
  cents: number;
  /** The quantity in thousandths of the unit (1 kpl = 1000, 41,2 l = 41200), null when the receipt gives none. */
  qtyMilli: number | null;
  /** "kpl", "kg", "l", "kwh" or null. */
  unit: string | null;
  kind: LineKind;
}

export const inYear = (day: IsoDate, year: number): boolean => day.startsWith(`${year}-`);

/** Whole pieces a line stands for: a counted line gives its quantity, anything weighed or without one is one piece. */
export function piecesOf(line: Line): number {
  const counted = line.unit === null || line.unit === "kpl";
  return counted && line.qtyMilli !== null && line.qtyMilli > 0 ? Math.round(line.qtyMilli / 1000) : 1;
}
