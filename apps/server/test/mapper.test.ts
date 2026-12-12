import { describe, expect, it } from "vitest";
import { accountType, bankAccountFields, bankTxnCode, mapTransaction, pickBalance } from "../src/connectors/enable-banking/mapper.ts";

describe("the bank's own transaction code", () => {
  it.each([
    [{ code: "CCRD", sub_code: "POSD" }, "CCRD-POSD"],
    [{ code: "PMNT", sub_code: "CCRD-POSD" }, "PMNT-CCRD-POSD"],
    [{ code: "PMNT-RCDT-SALA" }, "PMNT-RCDT-SALA"],
    [{ code: " pmnt/rcdt ", sub_code: "sala" }, "PMNT-RCDT-SALA"],
    [{ description: "Korttiosto", code: "CCRD", sub_code: "POSD" }, "CCRD-POSD"],
    // a family without its sub-family, free text, a bank's own numbering, too many parts, nothing
    [{ code: "CCRD", sub_code: null }, null],
    [{ code: "Pano" }, null],
    [{ code: "Korttiosto" }, null],
    [{ code: "Käteisnosto", sub_code: "Otto" }, null],
    [{ code: "710" }, null],
    [{ code: "PMNT-CCRD-POSD-XTRA" }, null],
    [{ code: "PMNT", sub_code: "CCRD-POSD-XTRA" }, null],
    [{ code: 721 as unknown as string }, null],
    [{ description: "Korttiosto" }, null],
    [{}, null],
    [null, null],
    [undefined, null],
  ])("%j → %s", (code, expected) => expect(bankTxnCode(code)).toBe(expected));

  it("is kept on the row beside the description, and a row without one has null", () => {
    const row = { transaction_amount: { currency: "EUR", amount: "60.00" }, credit_debit_indicator: "DBIT" as const, status: "BOOK" as const, booking_date: "2026-09-30" };
    const coded = mapTransaction({ ...row, bank_transaction_code: { description: "Nosto", code: "PMNT", sub_code: "CCRD-CWDL" } });
    expect(coded).toMatchObject({ description: "Nosto", bankTxnCode: "PMNT-CCRD-CWDL", amountCents: -6000 });
    expect(mapTransaction({ ...row, remittance_information: ["Korttiosto"], bank_transaction_code: { description: "Korttiosto" } })!.bankTxnCode).toBeNull();
    expect(mapTransaction(row)!.bankTxnCode).toBeNull();
  });
});

describe("bank text is stored clean", () => {
  const row = (over: object) => ({
    entry_reference: "r",
    transaction_amount: { currency: "EUR", amount: "1.00" },
    credit_debit_indicator: "DBIT" as const,
    status: "BOOK" as const,
    booking_date: "2026-09-30",
    ...over,
  });

  it("replaces control, zero-width and line-separator characters with a space and joins blank runs", () => {
    const t = mapTransaction(row({ remittance_information: ["a\u0007b\u200Bc"], note: "d    e", creditor: { name: "X\u0000\u200B Y" } }));
    expect(t?.description).toBe("a b c d e");
    expect(t?.counterparty).toBe("X Y");
    const c = mapTransaction(row({ credit_debit_indicator: "CRDT", debtor: { name: "P\tQ\u0007R" } }));
    expect(c?.counterparty).toBe("P Q R");
  });

  it("replaces a line or paragraph separator with a space", () => {
    const t = mapTransaction(row({ remittance_information: ["a\u2028b\u2029c"], creditor: { name: "X\u2028Y" } }));
    expect(t?.description).toBe("a b c");
    expect(t?.counterparty).toBe("X Y");
  });

  it("leaves a message within the limits as it was, blanks and all", () => {
    const t = mapTransaction(row({ remittance_information: ["a  b\u00A0c"], note: "d", creditor: { name: "X  Y" } }));
    expect(t?.description).toBe("a  b\u00A0c d");
    expect(t?.counterparty).toBe("X  Y");
  });

  it("cuts a description at 2000 and a counterparty at 500", () => {
    const t = mapTransaction(row({ remittance_information: ["a".repeat(2500)], creditor: { name: "b".repeat(900) } }));
    expect(t?.description).toHaveLength(2000);
    expect(t?.counterparty).toHaveLength(500);
    const e = mapTransaction(row({ remittance_information: ["😀".repeat(2500)] }));
    expect([...e!.description!]).toHaveLength(2000);
  });

  it("maps an ordinary message to the same text as before", () => {
    const t = mapTransaction(row({ remittance_information: ["Korttiosto", "K-MARKET ÄÖ"], note: "viesti", creditor: { name: "K-MARKET" } }));
    expect(t?.description).toBe("Korttiosto K-MARKET ÄÖ viesti");
    expect(t?.counterparty).toBe("K-MARKET");
  });
});

describe("the fields only some banks send", () => {
  const base = { transaction_amount: { currency: "EUR", amount: "23.45" }, credit_debit_indicator: "DBIT" as const, status: "BOOK" as const, booking_date: "2026-09-28" };

  it("keeps the purchase day, the running balance, the row type and the paying card's last four digits", () => {
    // a bank that writes the balance's currency as XXX and the card on the account's own side
    const debit = mapTransaction({
      ...base,
      transaction_date: "2026-09-26",
      balance_after_transaction: { currency: "XXX", amount: "1204.5" },
      bank_transaction_code: { description: " Korttiosto ", code: null, sub_code: null },
      debtor_account: { iban: null, other: { identification: "4920 **** **** 0042", scheme_name: "CPAN" } },
      creditor: { name: "K-MARKET KAMPPI" },
      remittance_information: ["000012345678"],
    });
    expect(debit).toMatchObject({ purchaseDate: "2026-09-26", balanceAfterCents: 120450, bankType: "Korttiosto", payingCard: "0042", description: "000012345678" });
    // another bank: a time with an offset, the balance in the row's currency and below zero, a cash deposit with the card on the other side
    const deposit = mapTransaction({
      ...base,
      credit_debit_indicator: "CRDT",
      transaction_date: "2026-09-27T22:30:00Z",
      balance_after_transaction: { currency: "eur", amount: "-15.00" },
      bank_transaction_code: { description: "ATM talletus", code: "PMNT", sub_code: "CNTR-CDPT" },
      debtor_account: { other: { identification: "492000******0042", scheme_name: "cpan" } },
    });
    expect(deposit).toMatchObject({ purchaseDate: "2026-09-28", balanceAfterCents: -1500, bankType: "ATM talletus", payingCard: "0042", bankTxnCode: "PMNT-CNTR-CDPT" });
  });

  it("keeps the other party's business id when it is one, and no other id", () => {
    const id = (identification: string, issuer?: string) => ({ identification, scheme_name: "COID", issuer });
    // money out: the creditor's; a missing zero and a hyphen-less form are read as the id they are when the bank says Finnish
    expect(mapTransaction({ ...base, creditor: { name: "A Oy", organisation_id: id("0112038-9") }, debtor: { organisation_id: id("2464491-9") } })!.counterpartyBusinessId).toBe("0112038-9");
    expect(mapTransaction({ ...base, creditor: { organisation_id: id("1120389", "FI") } })!.counterpartyBusinessId).toBe("0112038-9");
    expect(mapTransaction({ ...base, creditor: { organisation_id: id("01120389") } })!.counterpartyBusinessId).toBeNull();
    expect(mapTransaction({ ...base, creditor: { organisation_id: id("01120389", "EE") } })!.counterpartyBusinessId).toBeNull();
    // money in: the debtor's
    expect(mapTransaction({ ...base, credit_debit_indicator: "CRDT", creditor: { organisation_id: id("0112038-9") }, debtor: { organisation_id: id("2464491-9") } })!.counterpartyBusinessId).toBe("2464491-9");
    // a wrong check digit, an account number and a text are none
    for (const bad of ["0112038-8", "FI2112345600000785", "not an id", ""]) expect(mapTransaction({ ...base, creditor: { organisation_id: id(bad) } })!.counterpartyBusinessId, bad).toBeNull();
    expect(mapTransaction(base)!.counterpartyBusinessId).toBeNull();
  });

  it("has none of them for a bank that sends none, and refuses what cannot be right", () => {
    expect(mapTransaction(base)).toMatchObject({ purchaseDate: null, balanceAfterCents: null, bankType: null, payingCard: null });
    const odd = mapTransaction({
      ...base,
      // a day after the booking, a balance in another currency, a card number masked to its end, the other party's IBAN
      transaction_date: "2026-09-29",
      balance_after_transaction: { currency: "USD", amount: "10.00" },
      debtor_account: { other: { identification: "4920 **** **** ****", scheme_name: "CPAN" } },
      creditor_account: { iban: "FI2112345600000785" },
    });
    expect(odd).toMatchObject({ purchaseDate: null, balanceAfterCents: null, payingCard: null });
    expect(mapTransaction({ ...base, transaction_date: "2026-06-01" })!.purchaseDate).toBeNull();
    // a pending row's balance is not a booked one
    expect(mapTransaction({ ...base, status: "PDNG", balance_after_transaction: { amount: "10.00" } })!.balanceAfterCents).toBeNull();
  });
});

describe("Enable Banking mapping", () => {
  it("maps a card purchase", () => {
    const t = mapTransaction({
      entry_reference: "ref-1",
      transaction_amount: { currency: "EUR", amount: "23.45" },
      credit_debit_indicator: "DBIT",
      status: "BOOK",
      booking_date: "2026-09-30",
      creditor: { name: "K-MARKET KAMPPI" },
      remittance_information: ["Korttiosto", "K-MARKET KAMPPI HELSINKI"],
      merchant_category_code: "5411",
    });
    expect(t).toMatchObject({
      externalId: "ref-1",
      amountCents: -2345,
      status: "booked",
      counterparty: "K-MARKET KAMPPI",
      description: "Korttiosto K-MARKET KAMPPI HELSINKI",
      mcc: "5411",
    });
  });

  it("maps incoming money and skips rejected transactions", () => {
    expect(
      mapTransaction({
        transaction_amount: { currency: "EUR", amount: "3420.00" },
        credit_debit_indicator: "CRDT",
        status: "PDNG",
        value_date: "2026-09-25",
        debtor: { name: "ACME OY" },
        debtor_account: { iban: "FI4712345600000123" },
      }),
    ).toMatchObject({ amountCents: 342000, status: "pending", counterparty: "ACME OY", counterpartyIban: "FI4712345600000123", bookingDate: "2026-09-25" });
    expect(mapTransaction({ transaction_amount: { currency: "EUR", amount: "1" }, credit_debit_indicator: "DBIT", status: "RJCT", booking_date: "2026-01-01" })).toBeNull();
  });

  it("recognises account types and picks the booked balance", () => {
    expect(accountType({ uid: "1", cash_account_type: "CARD" })).toBe("credit_card");
    expect(accountType({ uid: "1", product: "Nordea Mastercard luottokortti" })).toBe("credit_card");
    expect(accountType({ uid: "1", cash_account_type: "CACC", product: "Käyttötili" })).toBe("checking");
    expect(
      pickBalance([
        { balance_amount: { currency: "EUR", amount: "10" }, balance_type: "ITAV" },
        { balance_amount: { currency: "EUR", amount: "12" }, balance_type: "CLBD" },
      ])?.balance_amount.amount,
    ).toBe("12");
  });
});

describe("account types from Nordea's list", () => {
  it.each([
    [{ uid: "1", product: "Käyttötili", cash_account_type: "CACC", account_id: { iban: "FI35..." } }, "checking"],
    [{ uid: "2", product: "Pitkäsäästö", cash_account_type: "SVGS" }, "savings"],
    [{ uid: "3", product: "Lyhytsäästö" }, "savings"],
    [{ uid: "4", product: "Asuntolainatili", cash_account_type: "LOAN" }, "loan"],
    [{ uid: "5", product: "Nordea Gold (credit)", account_id: { other: { identification: "5225********1144", scheme_name: "CPAN" } } }, "credit_card"],
    [{ uid: "6", product: "Tili", account_id: { other: { identification: "5225********1144", scheme_name: "CPAN" } } }, "credit_card"],
  ])("%j → %s", (account, type) => expect(accountType(account as never)).toBe(type));
});

describe("account type without the bank's code", () => {
  const joint = { uid: "1", name: "Ricardo Laine;Sloane Virta", product: "Käyttötili", account_id: { iban: "FI2112345600000785" } };

  it("never reads the holders' names: two holders whose names hold 'card' and 'loan' keep a current account", () => {
    expect(accountType(joint)).toBe("checking");
    expect(accountType({ ...joint, cash_account_type: "OTHR" })).toBe("checking");
    // near miss: the bank's own code still makes it a loan
    expect(accountType({ ...joint, cash_account_type: "LOAN" })).toBe("loan");
  });

  it("calls an account with an IBAN and no word for its kind a current account, one with neither other", () => {
    expect(accountType({ uid: "1", name: "Aino Laina", account_id: { iban: "FI2112345600000785" } })).toBe("checking");
    expect(accountType({ uid: "1", name: "Aino Laina" })).toBe("other");
    expect(accountType({ uid: "1", product: "Asuntolaina", account_id: { iban: "FI2112345600000785" } })).toBe("loan");
  });

  it("keeps what the bank says of the account as sent, trimmed, the code in upper case and \"\" when none was sent", () => {
    expect(bankAccountFields({ ...joint, cash_account_type: " cacc ", usage: "priv", psu_status: "Co-account Holder" })).toEqual({
      bankTypeCode: "CACC",
      bankUsage: "PRIV",
      bankProduct: "Käyttötili",
      psuStatus: "Co-account Holder",
    });
    expect(bankAccountFields({ uid: "1", cash_account_type: "not a code!" })).toEqual({ bankTypeCode: "", bankUsage: null, bankProduct: null, psuStatus: null });
  });
});

describe("the other party's account given as another identification", () => {
  const paid = (other: { identification?: string; scheme_name?: string }) =>
    mapTransaction({ transaction_amount: { currency: "EUR", amount: "617.00" }, credit_debit_indicator: "DBIT", status: "BOOK", booking_date: "2026-03-02", creditor_account: { other } })?.counterpartyIban;

  it("reads a Finnish account number as its IBAN, so the payment to an own account is found by it", () => {
    expect(paid({ identification: "123456-785", scheme_name: "BBAN" })).toBe("FI2112345600000785");
    // a bank whose numbers start with 4 or 5 takes the zeros after the seventh digit
    expect(paid({ identification: "423456-781", scheme_name: "BBAN" })).toBe("FI5542345670000081");
    expect(paid({ identification: "12345600000785" })).toBe("FI2112345600000785");
  });

  it("takes an IBAN the bank put there, whatever its scheme", () => {
    expect(paid({ identification: "fi21 1234 5600 0007 85", scheme_name: "IBAN" })).toBe("FI2112345600000785");
  });

  it("leaves a number whose check fails, or of another scheme, unknown", () => {
    expect(paid({ identification: "123456-786", scheme_name: "BBAN" })).toBeNull();
    expect(paid({ identification: "FI2112345600000786" })).toBeNull();
    expect(paid({ identification: "12345600000785", scheme_name: "CPAN" })).toBeNull();
  });
});

describe("a row is mapped into the form the import takes", () => {
  const row = (extra: object, currency = "EUR") =>
    mapTransaction({ transaction_amount: { currency, amount: "1.00" }, credit_debit_indicator: "DBIT", status: "BOOK", booking_date: "2026-03-02", ...extra });

  it("trims the currency and puts it in upper case", () => {
    expect(row({}, " eur ")?.currency).toBe("EUR");
    expect(row({}, "EUR")?.currency).toBe("EUR");
  });

  it("takes blanks out of the IBAN, upper-cases it and drops one that fails its check", () => {
    expect(row({ creditor_account: { iban: " fi21 1234 5600 0007 85 " } })?.counterpartyIban).toBe("FI2112345600000785");
    expect(row({ creditor_account: { iban: "FI2112345600000785" } })?.counterpartyIban).toBe("FI2112345600000785");
    expect(row({ creditor_account: { iban: "FI2112345600000786" } })?.counterpartyIban).toBeNull();
    expect(row({ creditor_account: { iban: "FI21" + "1".repeat(46) } })?.counterpartyIban).toBeNull();
  });

  it("maps a merchant code only when it is four digits", () => {
    expect(row({ merchant_category_code: "5411" })?.mcc).toBe("5411");
    expect(row({ merchant_category_code: " 5411 " })?.mcc).toBe("5411");
    expect(row({ merchant_category_code: "54\u00071" })?.mcc).toBeNull();
    expect(row({ merchant_category_code: "541" })?.mcc).toBeNull();
    expect(row({})?.mcc).toBeNull();
  });
});
