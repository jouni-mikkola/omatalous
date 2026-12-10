import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { accountNumber, accountNumberShort, formatIban } from "../src/format.ts";
import { Accounts } from "../src/pages/settings/Accounts.tsx";
import { BankConnections } from "../src/pages/settings/BankConnections.tsx";
import { fetchedText } from "../src/pages/settings/connection-text.ts";
import { ExampleData } from "../src/pages/settings/ExampleData.tsx";
import { SETTINGS_ANCHOR } from "../src/routes.ts";
import type { Account, Connection, Meta } from "../src/types.ts";

// a stamp of this year has no year, so the clock stands in the year after the dates of the tests
beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-01-15T12:00:00Z"));
});
afterAll(() => vi.useRealTimers());

describe("formatIban", () => {
  it("groups an IBAN by four, whatever spacing or case it came in", () => {
    expect(formatIban("FI2112345600000785")).toBe("FI21 1234 5600 0007 85");
    expect(formatIban("fi21 1234 5600 0007 85")).toBe("FI21 1234 5600 0007 85");
    expect(formatIban(" FI96 1234 5600 0007 93 ")).toBe("FI96 1234 5600 0007 93");
  });

  it("gives an empty text for none, and leaves a short one whole", () => {
    expect(formatIban(null)).toBe("");
    expect(formatIban(undefined)).toBe("");
    expect(formatIban("FI21")).toBe("FI21");
  });
});

describe("accountNumber", () => {
  it("is the IBAN in groups, else the card's masked number, else nothing", () => {
    expect(accountNumber({ iban: "FI7412345600000801", cardMask: null })).toBe("FI74 1234 5600 0008 01");
    expect(accountNumber({ iban: null, cardMask: "•••• 1144" })).toBe("•••• 1144");
    expect(accountNumber({ iban: null })).toBe("");
  });
});

describe("accountNumberShort", () => {
  it("cuts an IBAN to its last four digits and leaves a card's mask whole", () => {
    expect(accountNumberShort({ iban: "FI74 1234 5600 0008 01" })).toBe("•••• 0801");
    expect(accountNumberShort({ iban: null, cardMask: "•••• 1144" })).toBe("•••• 1144");
    expect(accountNumberShort({ iban: null })).toBe("");
  });
});

describe("fetchedText: the Päivitetty column of a connection in Pankkiyhteydet", () => {
  const conn = { id: "c1", state: "active" as const, lastSyncedAt: null };
  const acc = (extra: Record<string, unknown> = {}) => ({ connectionId: "c1", lastSyncedAt: null, problem: null, ...extra }) as Parameters<typeof fetchedText>[1][number];

  it("is the latest fetch of its accounts", () => {
    const text = fetchedText(conn, [acc({ lastSyncedAt: "2026-10-01T08:00:00Z" }), acc({ lastSyncedAt: "2026-10-03T08:00:00Z" }), acc({ connectionId: "c2", lastSyncedAt: "2026-10-09T08:00:00Z" })]);
    expect(text).toContain("3.10.2026");
  });

  it("says it waits for the first fetch while nothing went wrong", () => {
    expect(fetchedText(conn, [acc(), acc()])).toBe("Odottaa ensimmäistä hakua");
  });

  it("says the account is not linked in the Control Panel, before any other reason", () => {
    const notLinked = { kind: "not_linked" as const, message: "x" };
    expect(fetchedText(conn, [acc({ problem: { kind: "failed", message: "y" } }), acc({ problem: notLinked })])).toBe("Ei lisätty Control Panelissa");
  });

  it("says a failed first fetch", () => {
    expect(fetchedText(conn, [acc({ problem: { kind: "failed", message: "y" } })])).toBe("Haku epäonnistui");
  });

  it("keeps the date of the last run for a consent that ended or owns nothing", () => {
    expect(fetchedText({ ...conn, state: "broken", lastSyncedAt: "2026-10-03T08:00:00Z" }, [acc()])).toContain("3.10.2026");
    expect(fetchedText({ ...conn, lastSyncedAt: null }, [])).toBe("–");
  });
});

const account = (extra: Partial<Account>): Account => ({
  id: "a1",
  userId: "u1",
  name: "Käyttötili",
  bankName: "Käyttötili",
  customName: null,
  holder: null,
  cardMask: null,
  creditLimitCents: null,
  iban: null,
  currency: "EUR",
  type: "checking",
  provider: "enablebanking",
  connectionId: "c1",
  balanceCents: null,
  balanceAt: null,
  lastSyncedAt: null,
  problem: null,
  ...extra,
});
const connection = (id: string): Connection => ({ id, institution: "Nordea", status: "active", state: "active", history: false, replaced: false, validUntil: "2027-03-01T00:00:00Z", createdAt: "2026-09-01T00:00:00Z", lastSyncedAt: null, daysLeft: 140, needsRenewal: false });
const metaOf = (accounts: Account[], connections: Connection[]) => ({ user: { id: "u1", role: "member" }, members: [{ id: "u1", displayName: "Matti" }], shares: [], sharedAccounts: [], bank: { configured: true, banks: [], redirectMode: "own", source: "user" }, connections, accounts, renewal: { due: [], round: null } }) as unknown as Meta;
const markupOf = (accounts: Account[]) => renderToStaticMarkup(createElement(Accounts, { meta: metaOf(accounts, [connection("c1")]), onChange: () => {} }));
/** What a reader sees: no tags, no React text separators, one kind of space. */
const text = (markup: string) => markup.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

describe("Pankkiyhteydet: the accounts a connection reads", () => {
  it("tells two connections of one holder apart by account name and IBAN, and says why one has not fetched", () => {
    const accounts = [
      account({ id: "a1", connectionId: "c1", iban: "FI2112345600000785", holder: "Testi Esimerkki", lastSyncedAt: "2026-10-03T08:00:00Z" }),
      account({ id: "a2", connectionId: "c2", name: "Pikasäästötili", bankName: "Pikasäästötili", iban: "FI7412345600000801", holder: "Testi Esimerkki" }),
      account({ id: "a3", connectionId: "c1", name: "Nordea Gold", bankName: "Nordea Gold", type: "credit_card", cardMask: "•••• 1144", lastSyncedAt: "2026-10-03T08:00:00Z" }),
    ];
    const out = text(renderToStaticMarkup(createElement(BankConnections, { meta: metaOf(accounts, [connection("c1"), connection("c2")]), pickerOpen: false, onChange: () => {}, onMessage: () => {} })));
    expect(out).toContain("Käyttötili · •••• 0785");
    expect(out).toContain("Nordea Gold · •••• 1144");
    expect(out).toContain("Pikasäästötili · •••• 0801");
    expect(out).toContain("3.10.2026");
    expect(out).toContain("Odottaa ensimmäistä hakua");
  });
});

describe("Tilit: what tells accounts apart", () => {
  const render = (accounts: Account[]) => text(renderToStaticMarkup(createElement(Accounts, { meta: metaOf(accounts, [connection("c1")]), onChange: () => {} })));

  it("shows the own name and a card's limit and use on the row; the bank's name, the holder and the number are behind Muokkaa", () => {
    const out = render([
      account({ name: "Yhteinen tili", customName: "Yhteinen tili", iban: "FI2112345600000785", holder: "Testi Esimerkki, Maija Mallikas" }),
      account({ id: "a2", name: "Nordea Gold", bankName: "Nordea Gold", type: "credit_card", cardMask: "•••• 1144", creditLimitCents: 200000, balanceCents: -34000, holder: "Testi Esimerkki" }),
    ]);
    for (const hidden of ["FI21 1234", "Pankin nimi", "Maija Mallikas", "•••• 1144"]) expect(out).not.toContain(hidden);
    expect(out).toContain("Nordea Gold Luottoraja 2 000 €, käytössä 340 €");
    expect(out).not.toContain("yli luottorajan");
  });

  it("starts a row with the account's name as text, with no logo of its bank", () => {
    const markup = renderToStaticMarkup(createElement(Accounts, { meta: metaOf([account({ customName: "Arki", name: "Arki" })], [connection("c1")]), onChange: () => {} }));
    expect(text(markup)).not.toContain("Pankin nimi");
    expect(markup).not.toContain("<img");
  });

  it("says in words that a card is over its limit and by how much: the bar tells it by colour and is hidden from a screen reader", () => {
    const card = (balanceCents: number) => account({ id: "a2", name: "Nordea Gold", bankName: "Nordea Gold", type: "credit_card", creditLimitCents: 300000, balanceCents });
    expect(render([card(-320000)])).toContain("Luottoraja 3 000 €, käytössä 3 200 €, yli luottorajan 200 €");
    // at the limit nothing is over
    const full = render([card(-300000)]);
    expect(full).toContain("Luottoraja 3 000 €, käytössä 3 000 €");
    expect(full).not.toContain("yli luottorajan");
  });

  it("has no column of users, and a row under a joint account for its split", () => {
    const alone = render([account({})]);
    expect(alone).not.toContain("Osuuksien mukaan");
    const use = { users: [{ userId: "u1", label: "Matti", weight: 1 }, { userId: null, label: "Maija Mallikas", weight: 1 }], source: "bank" as const };
    const joint = render([account({ use })]);
    // who uses the account is chosen in the edit form of the row
    expect(joint).not.toContain("Käyttäjä");
    // the split's one control; its ways are drawn when the agreements are read (account-split.dom.test.ts)
    expect(markupOf([account({ use })])).toContain('aria-label="Tilin Käyttötili jako"');
    // near miss: the same two holders but one user's part is 0, so the account is one user's and has no parts to open
    expect(markupOf([account({ use: { ...use, users: [{ ...use.users[0]!, weight: 1 }, { ...use.users[1]!, weight: 0 }] } })])).not.toContain("jako\"");
    expect(markupOf([account({})])).not.toContain("jako\"");
  });

  it("has no Haettu column and names no provider after the number: the table is the account and Muokkaa, and its money is Varat ja velat's", () => {
    const out = render([account({ iban: "FI2112345600000785", lastSyncedAt: "2026-10-03T08:00:00Z" }), account({ id: "a2", provider: "demo", connectionId: null })]);
    expect(out).not.toContain("Haettu");
    expect(out).not.toContain("3.10.2026");
    // the toolbar of every table offers "Lataa CSV", which is not an import
    expect(out.replace("Lataa CSV", "")).not.toMatch(/pankkiyhteys|demo|CSV/);
    expect(out).toMatch(/Tili/);
    expect(out).not.toContain("Saldo ");
    expect(markupOf([account({})])).toContain('href="#/balances"');
    // the type is chosen in the edit form of the row
    expect(out).not.toContain("Tyyppi");
  });

  it("says what to do, with no column heads, when there is no account", () => {
    // a household whose bank has no connection fills an account from a statement file: the line names both ways
    expect(render([])).toContain("Tilit tulevat tähän, kun yhdistät pankin tai tuot tiliotteen tiedostosta. Kokeile esimerkkitiedoilla.");
    expect(markupOf([])).not.toContain('href="#/balances"');
    // the link goes to the card that loads the data, on Tiedot
    const markup = renderToStaticMarkup(createElement(Accounts, { meta: metaOf([], [connection("c1")]), onChange: () => {} }));
    expect(markup).toContain(`href="#/settings/data#${SETTINGS_ANCHOR.exampleData}"`);
    expect(renderToStaticMarkup(createElement(ExampleData, { meta: metaOf([], []), busy: null, run: async () => {} }))).toContain(`id="${SETTINGS_ANCHOR.exampleData}"`);
  });

  it("every account has Muokkaa, a bank account too", () => {
    expect(render([account({}), account({ id: "a2", provider: "csv", connectionId: null })]).split("Muokkaa").length - 1).toBe(2);
  });
});
