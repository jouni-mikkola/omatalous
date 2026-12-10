/**
 * The groups of Tarkistettavat's list without React: which group an item is listed in, and how many open items each
 * group holds with the money at stake.
 */
import { openItems, type ReviewItem, type Sitting } from "./review-items.ts";

export type GroupId = "debts" | "merchants" | "payers" | "banks" | "bills" | "other" | "small";

/** The order of the landing list. */
const GROUP_IDS: readonly GroupId[] = ["debts", "merchants", "payers", "banks", "bills", "other", "small"];

const GROUP_OF_KIND: Record<ReviewItem["kind"], Exclude<GroupId, "small">> = { loan_terms_list: "debts", loan_drift: "debts", mortgage: "debts", card_balance: "debts", payee_out: "merchants", payee_in: "merchants", row: "merchants", moved_off: "merchants", payer: "payers", split: "payers", unresolved: "payers", consent: "banks", fetch: "banks", sync_failing: "banks", balance: "banks", bill: "bills", subscription: "bills", money_back: "bills", extension: "other", temporary_password: "other", setup: "banks" };

/** The group an item is listed in on the landing; the small questions are one group of their own. */
export const groupOf = (item: ReviewItem): GroupId => (item.small ? "small" : GROUP_OF_KIND[item.kind]);

/** The groups that have open items, in landing order, each with its count and the money at stake over a year. */
export function reviewGroups(items: readonly ReviewItem[], sitting: Sitting): { id: GroupId; count: number; cents: number }[] {
  const open = openItems(items, sitting);
  return GROUP_IDS.map((id) => {
    const own = open.filter((i) => groupOf(i) === id);
    return { id, count: own.length, cents: own.reduce((sum, i) => sum + i.cents, 0) };
  }).filter((g) => g.count > 0);
}
