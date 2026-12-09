/**
 * The kinds of eating out. A row of Ravintolat ja kahvilat or Ruoan kotiinkuljetus is one of six kinds, read from the
 * row on every run and stored nowhere, so a change of rule is felt by the next run with no migration.
 *
 * The bank gives a day and no time of day, so lunch is a payee that names it, or a weekday purchase of at most two
 * lunches at a place whose name tells no other kind.
 */
import { dayNumber, fromDayNumber, weekdayOf } from "./dates.ts";
import { fold } from "./merchant.ts";
import type { Transaction } from "./types.ts";
import { words } from "./wording.ts";
import { alternation } from "./wordlists.ts";

/** In the order a legend lists them. */
export const EATING_OUT_KINDS = ["lunch", "restaurant", "cafe", "fast_food", "delivery", "bar"] as const;
export type EatingOutKind = (typeof EATING_OUT_KINDS)[number];

const EATING_OUT_CATEGORIES: ReadonlySet<string> = new Set(["restaurants", "food_delivery"]);

/** Two lunches of 16 euros: a weekday meal above this is no lunch. */
const LUNCH_MAX_CENTS = 3200;
const FRIDAY = 4;
/** A card purchase is booked within this many days of its day. */
const BOOKING_LAG_DAYS = 7;

/** First hit wins: a burger bar is fast food, a lunch cafe is lunch. */
const BY_NAME: readonly (readonly [EatingOutKind, RegExp])[] = [
  ["fast_food", words(alternation("EATING_FAST_FOOD_WORDS"))],
  ["lunch", words(alternation("EATING_LUNCH_WORDS"))],
  ["cafe", words(alternation("EATING_CAFE_WORDS"))],
  ["bar", words(alternation("EATING_BAR_WORDS"))],
];

type Row = Pick<Transaction, "merchant" | "counterparty" | "category" | "bookingDate" | "amountCents" | "reference">;

/**
 * The weekday of a card purchase, 0 for Monday. A debit card row is booked days later (a weekend's purchases on Monday)
 * and its reference starts with the purchase day as YYMMDD; any other row has only its booking day.
 */
function purchaseWeekday(row: Pick<Row, "bookingDate" | "reference">): number {
  const m = /^(\d{2})(\d{2})(\d{2})\d{6}$/.exec(row.reference ?? "");
  const booked = dayNumber(row.bookingDate);
  const lag = m ? booked - dayNumber(`20${m[1]}-${m[2]}-${m[3]}`) : 0;
  // a reference that is no day of the last week is a number of another kind
  return weekdayOf(fromDayNumber(lag > 0 && lag <= BOOKING_LAG_DAYS ? booked - lag : booked));
}

/** The kind of a row of eating out; null for a row of any other category. */
export function eatingOutKind(row: Row): EatingOutKind | null {
  if (!EATING_OUT_CATEGORIES.has(row.category)) return null;
  if (row.category === "food_delivery") return "delivery";
  const name = fold(`${row.merchant} ${row.counterparty ?? ""}`);
  for (const [kind, re] of BY_NAME) if (re.test(name)) return kind;
  return purchaseWeekday(row) <= FRIDAY && Math.abs(row.amountCents) <= LUNCH_MAX_CENTS ? "lunch" : "restaurant";
}
