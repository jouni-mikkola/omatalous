/** The household's own accounts that no connection holds, read from its transfers (`ownAccountsElsewhere`). Made-up people, accounts and sums. */
import { describe, expect, it } from "vitest";
import { type Account, type AnalysisTx, ownAccountsElsewhere } from "../src/index.ts";
import { ibanOf } from "./kit/generate-rows.ts";

const [CHK_IBAN, SAV_IBAN, OTHER_IBAN] = [ibanOf(1), ibanOf(2), ibanOf(3)];
const spaced = (iban: string) => iban.replace(/(.{4})/g, "$1 ").trim();

const account = (id: string, iban: string | null, over: Partial<Account> = {}): Account => ({ id, name: "Käyttötili", iban, currency: "EUR", type: "checking", holder: "VIRTANEN MAIJA", ...over });
const ACCOUNTS = [account("chk", CHK_IBAN), account("sav", SAV_IBAN, { name: "Säästötili", type: "savings" })];

let n = 0;
const row = (bookingDate: string, amountCents: number, counterparty: string, over: Partial<AnalysisTx> = {}): AnalysisTx =>
  ({ id: `t${++n}`, accountId: "chk", bookingDate, amountCents, status: "booked", counterparty, counterpartyIban: null, merchant: counterparty, category: "savings", categorySource: "rule", isTransfer: false, ...over }) as AnalysisTx;

describe("own accounts that are not connected", () => {
  it("finds an account in the user's own name from three transfers to one account number, in either order of the name", () => {
    const txs = [
      row("2026-03-02", -5000, "MAIJA VIRTANEN", { counterpartyIban: OTHER_IBAN }),
      row("2026-04-02", -7000, "Virtanen Maija", { counterpartyIban: spaced(OTHER_IBAN) }),
      row("2026-05-04", 2000, "VIRTANEN MAIJA", { counterpartyIban: OTHER_IBAN }),
    ];
    expect(ownAccountsElsewhere({ txs, accounts: ACCOUNTS })).toEqual([{ key: `account:${OTHER_IBAN}`, kind: "account", name: null, digits: OTHER_IBAN.slice(-4), rows: 3, outCents: 12000, inCents: 2000, firstDay: "2026-03-02", lastDay: "2026-05-04" }]);
  });

  it("reads the rows of a bank that gives no account number as one account, and leaves a single transfer alone", () => {
    const incoming = ["2026-01-10", "2026-02-10", "2026-03-10"].map((day) => row(day, 4990, "VIRTANEN MAIJA"));
    expect(ownAccountsElsewhere({ txs: incoming, accounts: ACCOUNTS })).toMatchObject([{ key: "account:", digits: null, rows: 3, inCents: 14970, outCents: 0 }]);
    expect(ownAccountsElsewhere({ txs: incoming.slice(0, 2), accounts: ACCOUNTS })).toEqual([]);
  });

  it("leaves out a transfer that paired with a connected account, a connected account's own number and another person", () => {
    const txs = [
      // both legs are in view: out of the checking account, in on the savings account the same day
      ...["2026-01-10", "2026-02-10", "2026-03-10"].flatMap((day) => [
        row(day, -10000, "VIRTANEN MAIJA", { isTransfer: true, category: "transfer", counterpartyIban: SAV_IBAN }),
        row(day, 10000, "VIRTANEN MAIJA", { isTransfer: true, category: "transfer", accountId: "sav", counterpartyIban: CHK_IBAN }),
      ]),
      ...["2026-01-11", "2026-02-11", "2026-03-11"].map((day) => row(day, -10000, "VIRTANEN MAIJA", { counterpartyIban: spaced(SAV_IBAN) })),
      ...["2026-01-12", "2026-02-12", "2026-03-12"].map((day) => row(day, -10000, "VIRTANEN PEKKA", { counterpartyIban: OTHER_IBAN })),
    ];
    expect(ownAccountsElsewhere({ txs, accounts: ACCOUNTS })).toEqual([]);
  });

  it("finds the account when the rows were filed as transfers and no other leg is in view, and not when another member shares it", () => {
    const lone = ["2026-01-10", "2026-02-10", "2026-03-10"].map((day) => row(day, 4990, "VIRTANEN MAIJA", { isTransfer: true, category: "transfer", counterpartyIban: OTHER_IBAN }));
    expect(ownAccountsElsewhere({ txs: lone, accounts: ACCOUNTS })).toMatchObject([{ digits: OTHER_IBAN.slice(-4), rows: 3, inCents: 14970 }]);
    expect(ownAccountsElsewhere({ txs: lone, accounts: ACCOUNTS }, [OTHER_IBAN])).toEqual([]);
  });

  it("finds a service that holds own money when no account is with it, whatever the rows are filed as", () => {
    const topUps = ["2026-09-01", "2026-10-01", "2026-11-01"].map((day) => row(day, -5000, "Siirto kortilta IRL Dublin Revolut**1234*", { accountId: "card", merchant: "Revolut", isTransfer: true }));
    expect(ownAccountsElsewhere({ txs: topUps, accounts: ACCOUNTS })).toMatchObject([{ key: "service:REVOLUT", kind: "service", name: "Revolut", rows: 3, outCents: 15000 }]);
    expect(ownAccountsElsewhere({ txs: topUps, accounts: [...ACCOUNTS, account("rev", null, { name: "Revolut" })] })).toEqual([]);
  });

  it("finds nothing by name when the bank names no holder", () => {
    const txs = ["2026-01-10", "2026-02-10", "2026-03-10"].map((day) => row(day, 4990, "VIRTANEN MAIJA"));
    expect(ownAccountsElsewhere({ txs, accounts: ACCOUNTS.map((a) => ({ ...a, holder: "" })) })).toEqual([]);
  });
});
