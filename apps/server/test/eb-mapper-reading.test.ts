import { describe, expect, it } from "vitest";
import { accountHolder, accountName, bankAccountFields, creditLimitCents, mapTransaction, pickBalance } from "../src/connectors/enable-banking/mapper.ts";

const bal = (balance_type: string, amount: string) => ({ balance_amount: { currency: "EUR", amount }, balance_type });
const row = { transaction_amount: { currency: "EUR", amount: "5.00" }, credit_debit_indicator: "DBIT" as const, status: "BOOK" as const, booking_date: "2026-09-30" };

describe("pickBalance reads the type as balanceReading does", () => {
  it("takes CLBD however it is cased or padded", () => {
    expect(pickBalance([bal("clbd", "1.00"), bal("OPBD", "2.00")])?.balance_amount.amount).toBe("1.00");
    expect(pickBalance([bal(" CLBD", "1.00"), bal("OPBD", "2.00")])?.balance_amount.amount).toBe("1.00");
  });
  it("skips a balance whose amount is no number", () => {
    expect(pickBalance([bal("CLBD", "x"), bal("OPBD", "2.00"), bal("ITBD", "3.00")])?.balance_type).toBe("ITBD");
  });
  it("gives null for none", () => {
    expect(pickBalance([])).toBeNull();
  });
});

describe("creditLimitCents", () => {
  it("reads a limit in lower-case eur", () => {
    expect(creditLimitCents({ uid: "1", credit_limit: { currency: "eur", amount: "500.00" } })).toBe(50000);
  });
});

describe("mapTransaction external id", () => {
  it("falls back to transaction_id when entry_reference is blank", () => {
    expect(mapTransaction({ ...row, entry_reference: "  ", transaction_id: "T1" })!.externalId).toBe("T1");
  });
  it("is null when both are blank", () => {
    expect(mapTransaction({ ...row, entry_reference: "  ", transaction_id: " " })!.externalId).toBeNull();
  });
});

describe("account text with a control or zero-width character", () => {
  it("maps the product, the holder and the name with a space", () => {
    const a = { uid: "1", name: "Anna\u0000\u200BKorhonen;Bo\u2028Li", product: "Pikatili\u0007\u200B  plus" };
    expect(bankAccountFields(a).bankProduct).toBe("Pikatili plus");
    expect(accountHolder(a)).toBe("Anna Korhonen, Bo Li");
    expect(accountName(a)).toBe("Pikatili plus");
    expect(accountName({ uid: "1", name: "A\u0001B" })).toBe("A B");
  });
  it("keeps clean text as it was", () => {
    expect(bankAccountFields({ uid: "1", product: "  A  B ", usage: "priv", psu_status: "x\ty" }).bankProduct).toBe("A  B");
    expect(accountHolder({ uid: "1", name: "A  B" })).toBe("A  B");
  });
});

describe("bank rows outside the advertised shape", () => {
  const read = (input: unknown) => mapTransaction(input as typeof row);
  const reason = (input: unknown) => {
    const why: string[] = [];
    mapTransaction(input as typeof row, undefined, (r) => why.push(r));
    return why;
  };
  it("counts a row without an amount or its currency as unreadable", () => {
    for (const currency of ["", " ", "EU", "EUR1", "XXX"]) {
      const bad = { ...row, transaction_amount: { amount: "5", currency } };
      expect(read(bad)?.currency).toBe("XXX");
      expect(reason({ ...bad, status: "PDNG" })).toEqual(["currency"]);
    }
    for (const currency of [null, 8, undefined]) {
      const bad = { ...row, transaction_amount: { amount: "5", currency } } as typeof row;
      expect(read(bad)).toBeNull();
      expect(reason(bad)).toEqual(["currency"]);
    }
    expect(read({ ...row, transaction_amount: { amount: ["5"], currency: "EUR" } })).toBeNull();
    expect(read(null)).toBeNull();
    expect(reason(null)).toEqual(["status"]);
  });

  it("keeps a single message together, reads four numeric digits and ignores malformed optional fields", () => {
    const input = {
      ...row, merchant_category_code: 5411, remittance_information: "One message", note: "extra",
      entry_reference: 21, transaction_id: "T2", creditor: { name: {}, organisation_id: { identification: 5 } },
      creditor_account: { iban: 42 }, value_date: 1, balance_after_transaction: { amount: "3", currency: 8 },
    };
    expect(read(input)).toMatchObject({
      externalId: "T2", description: "One message extra", mcc: "5411", amountCents: -500,
      counterparty: null, counterpartyBusinessId: null, counterpartyIban: null, valueDate: null, balanceAfterCents: null,
    });
    expect(read({ ...input, merchant_category_code: 35, remittance_information: [15, "word", null] }))
      .toMatchObject({ description: "word extra", mcc: null });
    expect(read({ ...row, bank_transaction_code: { description: "A\u0000B" } })?.description).toBe("A B");
  });

  it("uses the current zone after switching households and preserves booking date fallback order", () => {
    const t = { ...row, booking_date: "bad", transaction_date: "2026-09-29T22:30:00Z", value_date: "2026-10-02" };
    for (const zone of ["Europe/Helsinki", "UTC", "Europe/Helsinki"]) {
      const day = zone === "UTC" ? "2026-09-29" : "2026-09-30";
      expect(mapTransaction(t, zone)).toMatchObject({ bookingDate: day, purchaseDate: day, valueDate: t.value_date });
    }
  });
});
