/** Rows that show a shop behind a processor, a foreign or web terminal text, and a casino's round deposits. Every row is made up. */
import { describe, expect, it } from "vitest";
import { hasTerminalShape, isBusinessRow } from "../src/industry.ts";
import { normalizeMerchant } from "../src/merchant.ts";
import type { Account } from "../src/types.ts";
import { row, run } from "./flow-helpers.ts";
import { tx } from "./helpers.ts";

const checking: Account = { id: "chk", name: "Käyttötili", iban: "FI2112345600000785", currency: "EUR", type: "checking" };

describe("business evidence", () => {
  const openBanking = (counterparty: string) =>
    tx({ accountId: "chk", bookingDate: "2026-09-01", amountCents: -2500, counterparty, counterpartyIban: "FI4950009420028731", reference: "1234561", merchant: normalizeMerchant(counterparty, null) });

  it("a shop named behind a payment service is a business", () => {
    expect(isBusinessRow(openBanking("Paytrail Oyj Hutunki"), new Set())).toBe(true);
  });

  it("a terminal text with a foreign amount or a web address is a card terminal's", () => {
    expect(hasTerminalShape({ counterparty: "SAMSUNG ELECTRONICS", description: "12345678 EUR 26,00 Kista" })).toBe(true);
    expect(hasTerminalShape({ counterparty: "PETEN KOIRATARVIKE", description: "4500123456 WWW.PETEN.FI" })).toBe(true);
    expect(hasTerminalShape({ counterparty: "MATTI MEIKALAINEN", description: "Kiitos viime viikosta" })).toBe(false);
  });
});

describe("casino deposits through a payment service", () => {
  const deposits = [20, 45, 60, 100].map((euros, i) => row("chk", `2026-0${i + 1}-10`, -euros, "VIITEMAKSU 4471", "ZIMPLER"));

  it("round deposits and a payout that is no deposit given back are gambling", () => {
    const { final } = run([...deposits, row("chk", "2026-05-12", 310.17, "VIITEMAKSU 4471", "ZIMPLER")], [checking]);
    expect(final.filter((t) => t.amountCents < 0).every((t) => t.category === "gambling")).toBe(true);
  });

  it("a refund of a deposit's own sum is no sign of gambling", () => {
    const { final } = run([...deposits, row("chk", "2026-05-12", 20, "VIITEMAKSU 4471", "ZIMPLER")], [checking]);
    expect(final.some((t) => t.category === "gambling")).toBe(false);
  });
});
