import { describe, expect, it } from "vitest";
import { createContext } from "../src/analysis/context.ts";
import { buildInsights } from "../src/insights.ts";
import { NO_INPUTS, type Transaction } from "../src/types.ts";
import { checking, household, monthly, today } from "./charge-fixtures.ts";
import { tx } from "./helpers.ts";

const insightsOf = (txs: Transaction[]) => buildInsights(createContext(txs, [checking], today), NO_INPUTS, "fi");
const kindsOf = (txs: Transaction[]) => insightsOf(txs).map((i) => `${i.kind}:${i.subject}`);

/** An electricity bill of 74 to 93 €; the last of `count` is `last` cents. */
const USUAL = [7400, 8800, 8100, 9300, 7800, 8500];
const varying = (start: string, count: number, last: number, partial: Partial<Transaction>) => monthly(start, 15, count, (i) => (i === count - 1 ? -last : -USUAL[i % USUAL.length]!), partial);
const electricity = (start: string, count: number, last: number) => varying(start, count, last, { merchant: "Sähköyhtiö", category: "utilities" });

describe("buildInsights", () => {
  it("an ordinary household has none", () => {
    expect(insightsOf(household())).toEqual([]);
  });

  it("a new subscription is a finding with its year as the chip", () => {
    const found = insightsOf([...household(), ...monthly("2026-08", 5, 3, -1899, { merchant: "Storytel", category: "subscriptions" })]);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ kind: "new_payment", subject: "Storytel", cents: 1899, chip: { kind: "yearly", cents: 1899 * 12 }, link: { merchant: "Storytel" }, impactCents: 1899 * 12 });
  });

  it("a fixed charge that got dearer in the last two months is a rise with the step as the chip; an older rise is not news", () => {
    const rise = (dearerFrom: number) => monthly("2025-10", 20, 12, (i) => (i < dearerFrom ? -6990 : -8990), { merchant: "Vakuutusyhtiö", category: "insurance" });
    const found = insightsOf([...household(), ...rise(10)]);
    expect(found.map((i) => i.kind)).toEqual(["price_rise"]);
    expect(found[0]).toMatchObject({ subject: "Vakuutusyhtiö", cents: 8990, chip: { kind: "more", cents: 2000 } });
    expect(kindsOf([...household(), ...rise(8)])).toEqual([]);
  });

  it("a bill a quarter over its usual amount is a finding; a smaller step and the season are not", () => {
    const found = insightsOf([...household(), ...electricity("2025-10", 12, 13000)]);
    expect(found.map((i) => i.kind)).toEqual(["bill_up"]);
    // the usual amount is the one the bill pages show: the median of the latest charges (9300, 7800 and the new one)
    expect(found[0]).toMatchObject({ subject: "Sähköyhtiö", cents: 13000, chip: { kind: "more", cents: 13000 - 9300 } });
    expect(kindsOf([...household(), ...electricity("2025-10", 12, 9500)])).toEqual([]);
    // the same month a year before was as high: a winter's bill is the season
    const season = [...electricity("2025-04", 18, 13000).filter((t) => t.bookingDate !== "2025-09-15"), tx({ bookingDate: "2025-09-15", amountCents: -13000, merchant: "Sähköyhtiö", category: "utilities" })];
    expect(kindsOf([...household(), ...season])).toEqual([]);
  });

  it("a card bill over its usual amount is a finding of its own kind", () => {
    const found = insightsOf([...household(), ...varying("2025-10", 12, 13000, { merchant: "Korttiyhtiö", category: "card_bill" })]);
    expect(found).toMatchObject([{ kind: "card_bill_up", subject: "Korttiyhtiö", cents: 13000, chip: { kind: "more", cents: 13000 - 9300 }, link: { merchant: "Korttiyhtiö" } }]);
  });

  it("a category far over its usual level is a finding with the report's change as the chip, its rows run to the last day the rows reach", () => {
    const wolt = (date: string) => tx({ merchant: "Wolt", category: "food_delivery", bookingDate: date, amountCents: -3400 });
    const usual = ["2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09"].flatMap((m) => [5, 14, 23].map((d) => wolt(`${m}-${String(d).padStart(2, "0")}`)));
    const spree = ["2026-10-02", "2026-10-04", "2026-10-06", "2026-10-08"].map(wolt);
    const found = insightsOf([...household(), ...usual, ...spree]);
    expect(found).toMatchObject([{ kind: "category_over", cents: 13600, chip: { kind: "more", cents: 10200 }, link: { category: "food_delivery", from: "2026-10-01", to: "2026-10-08" } }]);
    const synced = insightsOf([...household(), ...usual, ...spree, tx({ bookingDate: "2026-10-09", amountCents: -1000, merchant: "Prisma", category: "groceries" })]);
    expect(synced[0]!.link.to).toBe("2026-10-09");
  });

  it("a large purchase of the last month is a finding with no chip, an older one is not", () => {
    const sofa = (bookingDate: string) => tx({ bookingDate, amountCents: -89000, merchant: "Isku", category: "home" });
    const found = insightsOf([...household(), sofa("2026-09-28")]);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ kind: "large_row", subject: "Isku", cents: 89000, chip: null, link: { merchant: "Isku", from: "2026-09-28", to: "2026-09-28" } });
    expect(kindsOf([...household(), sofa("2026-07-28")])).toEqual([]);
  });

  it("the findings are ranked by what they cost and at most two of a kind are kept", () => {
    const subs = ["A", "B", "C"].flatMap((name, k) => monthly("2026-08", 5 + k, 3, -1899 - k * 1000, { merchant: `Palvelu ${name}`, category: "subscriptions" }));
    const found = insightsOf([...household(), ...subs, tx({ bookingDate: "2026-09-28", amountCents: -89000, merchant: "Isku", category: "home" })]);
    expect(found.map((i) => i.subject)).toEqual(["Isku", "Palvelu C", "Palvelu B"]);
    expect(found.map((i) => i.impactCents)).toEqual([...found.map((i) => i.impactCents)].sort((a, b) => b - a));
  });
});
