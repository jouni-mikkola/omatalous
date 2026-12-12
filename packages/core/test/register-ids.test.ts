/**
 * The merchants asked about in the trade register by the business id of their rows (register-ids.ts). A merchant with
 * two ids, a gambling row or a row paid through a payment service is left out. Every name and id here is made up.
 */
import { describe, expect, it } from "vitest";
import { businessIdLookups, businessIdOf } from "../src/register-ids.ts";
import type { Transaction } from "../src/types.ts";
import { tx } from "./helpers.ts";

const row = (merchant: string, extra: Partial<Transaction> = {}) =>
  tx({ bookingDate: "2026-09-01", amountCents: -1200, merchant, counterparty: merchant.toUpperCase(), counterpartyBusinessId: "0112038-9", ...extra });

describe("businessIdLookups", () => {
  it("leaves out a merchant with two ids, a gambling row or a service row", () => {
    const found = businessIdLookups(
      [
        row("Kahvila Aurinko Oy"),
        row("Pesula Kuu Oy"),
        row("Pesula Kuu Oy", { counterpartyBusinessId: "2464491-9" }),
        row("Kioski Tähti Oy", { mcc: "7995" }),
        row("Kukkakauppa Sade Oy", { counterparty: "PAYTRAIL OYJ KUKKAKAUPPA SADE OY" }),
      ],
      new Set(),
    );
    expect([...found]).toEqual([["Kahvila Aurinko Oy", "0112038-9"]]);
  });
});

describe("businessIdOf", () => {
  it("takes an id without a dash only when the bank says it is Finnish", () => {
    expect(businessIdOf("0112038-9")).toBe("0112038-9");
    expect(businessIdOf("01120389")).toBeNull();
    expect(businessIdOf("01120389", true)).toBe("0112038-9");
    expect(businessIdOf("112038-9")).toBeNull();
    expect(businessIdOf("112038-9", true)).toBe("0112038-9");
  });
});
