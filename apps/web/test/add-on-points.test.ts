/**
 * The points an add-on module draws into (docs/MODULES.md): its mark and part on a row of Tapahtumat and its page in the user menu. The module here is made up in the
 * test; with none registered, the same views have no element of it.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { WEB_EXTENSIONS, type YearCard, type YearCardInput, extensionPages, yearCardsOf } from "../src/extensions.ts";
import { type ListedRow, TxTable } from "../src/pages/TransactionRows.tsx";
import type { TransactionItem } from "../src/types.ts";

/** What the made-up module's server half adds to a row through `rowFields`. */
type Told = TransactionItem & { exampleNote?: string };

const testModule = {
  id: "example",
  rowMark: ({ row }: { row: TransactionItem }) => ((row as Told).exampleNote ? createElement("span", { className: "example-mark" }, "E") : null),
  rowPart: ({ row }: { row: TransactionItem }) => ((row as Told).exampleNote ? createElement("p", { className: "example-part" }, (row as Told).exampleNote) : null),
  page: { label: "Esimerkki", component: () => null },
};

afterEach(() => {
  WEB_EXTENSIONS.splice(0);
});

const row = (over: Partial<Told> = {}): ListedRow =>
  ({ id: "t1", accountId: "a/1", bookingDate: "2026-10-05", merchant: "ESIMERKKI OY", amountCents: -4_000, own: true, status: "booked", category: "groceries", ...over }) as ListedRow;
const props = { categories: [], pending: null, onCategory: () => {}, onNoteSaved: () => {}, account: "Käyttötili" };
const list = (t: ListedRow, open = false) =>
  renderToStaticMarkup(
    createElement(TxTable, {
      items: [t], today: "2026-10-05", daySums: new Map(), rowProps: (r: ListedRow) => ({ t: r, ...props, onStatement: () => {} }), scope: "own",
      open: open ? t.id : null, onOpen: () => {}, view: { query: "", chip: null, group: null, sort: null }, onView: () => {},
    }),
  );

describe("a row of Tapahtumat with an add-on module", () => {
  it("wears the module's mark on its line and shows the module's part when opened, from the fields the server added", () => {
    WEB_EXTENSIONS.push(testModule);
    const told = row({ exampleNote: "Kaksi osaa" });
    const closed = list(told);
    // the mark stands on the row's line beside the tags, so the row stays one line high
    expect(closed).toMatch(/<span class="tx-line">.*<span class="example-mark">E<\/span><\/span>/);
    expect(closed).not.toContain("example-part");
    expect(list(told, true)).toContain('<p class="example-part">Kaksi osaa</p>');
    // a row the server added nothing to has neither
    expect(list(row(), true)).not.toMatch(/example-(mark|part)/);
  });

  it("is the same markup as before with no module", () => {
    const told = row({ exampleNote: "Kaksi osaa" });
    const without = [list(told), list(told, true)];
    expect(without.join("")).not.toMatch(/example-/);
    // a module that has neither point changes nothing either
    WEB_EXTENSIONS.push({ id: "example" });
    expect([list(told), list(told, true)]).toEqual(without);
  });
});

const yearCard = (id: string, order: number): YearCard => ({ id, order, tone: "sand", kicker: id, hero: "1", line: "", chart: null });
const input = { year: "2026", from: "2026-01-01", to: "2026-10-11", scope: "own" } as const;

describe("the cards of an add-on module on Vuosi", () => {
  it("are asked for the year shown, sorted by order then extension then id, and a module that fails or has none adds none", async () => {
    expect(await yearCardsOf(input, [])).toEqual([]);
    const asked: string[] = [];
    const mods = [
      { id: "b", yearCards: async (i: YearCardInput) => (asked.push(i.year), [yearCard("two", 2), yearCard("one", 1)]) },
      { id: "a", yearCards: async () => [yearCard("late", 2)] },
      { id: "broken", yearCards: async () => Promise.reject(new Error("down")) },
      { id: "plain" },
    ];
    expect((await yearCardsOf(input, mods)).map((x) => `${x.extensionId}:${x.card.id}`)).toEqual(["b:one", "a:late", "b:two"]);
    expect(asked).toEqual(["2026"]);
  });
});

describe("the page of an add-on module", () => {
  it("has its entry in the user menu only while a module with a page is registered", () => {
    expect(extensionPages()).toEqual([]);
    WEB_EXTENSIONS.push({ id: "other" }, testModule);
    expect(extensionPages().map((e) => [e.id, e.page!.label])).toEqual([["example", "Esimerkki"]]);
  });
});
