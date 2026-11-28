/** Tarkistettavat's sitting and words: at most 25 items, the guess first, a split asked with no guess (owner rule L5). */
import { describe, expect, it } from "vitest";
import "./fixed-clock.ts";
import { eyebrow, figureOf, groupCategories, leftText, linkedFirst, offeredCategories, creditKindChoices, nameOf, NEW_SITTING, openItems, payerChoices, personOf, planEnd, questionOf, readableText, type ReviewItem, SITTING, sittingView, withFetch } from "../src/pages/review-items.ts";

const payee = (n: number): ReviewItem => ({ kind: "payee_out", id: `payee_out:Kauppa ${n}`, cents: 100_000 - n, merchant: `Kauppa ${n}`, count: 3, lastDate: "2026-09-20", picks: [] });
const queue = (n: number) => Array.from({ length: n }, (_, i) => payee(i));

describe("the bank's text under a row", () => {
  it("is shown when it holds a word, and left out when it is a reference of digits and codes", () => {
    expect(readableText("KORTTIOSTO ESIMERKKI KAUPPA")).toBe("KORTTIOSTO ESIMERKKI KAUPPA");
    expect(readableText("Vuokra 11/2026")).toBe("Vuokra 11/2026");
    expect(readableText("Sähkölasku")).toBe("Sähkölasku");
    expect(readableText("10452006790977609253 20260929258873C69449")).toBeNull();
    expect(readableText("RF18 5390 0754 7034")).toBeNull();
    expect(readableText("")).toBeNull();
  });
});

describe("a sitting", () => {
  it("names what is left by the glossary's word for an item, kysymys", () => {
    expect([leftText(1), leftText(18)]).toEqual(["1 kysymys jäi seuraavaan kertaan.", "18 kysymystä jäi seuraavaan kertaan."]);
  });

  it("shows the first open item and counts the items it will show", () => {
    const view = sittingView(queue(3), NEW_SITTING);
    expect(view).toMatchObject({ state: "item", position: 1, of: 3 });
    expect(view.state === "item" && view.item.id).toBe("payee_out:Kauppa 0");
  });

  it("counts the whole queue, the number the header badge shows, not the 25 of one sitting", () => {
    expect(sittingView(queue(40), NEW_SITTING)).toMatchObject({ state: "item", position: 1, of: 40 });
    // an answer takes one from the open ones and none from the total
    expect(sittingView(queue(40).slice(1), { answered: ["payee_out:Kauppa 0"], skipped: [] })).toMatchObject({ state: "item", position: 2, of: 40 });
  });

  it("takes an answered item away at once and moves past a skipped one", () => {
    const view = sittingView(queue(3), { answered: ["payee_out:Kauppa 0"], skipped: ["payee_out:Kauppa 1"] });
    // the answered one is no longer open; the skipped one still is
    expect(view).toMatchObject({ state: "item", position: 3, of: 3 });
    expect(view.state === "item" && view.item.id).toBe("payee_out:Kauppa 2");
  });

  it("leaves out an item of a kind the page has no card for", () => {
    const unknown = (kind: string) => ({ kind, id: `${kind}:1`, cents: 900_000 }) as unknown as ReviewItem;
    const view = sittingView([...["older", "newer"].map(unknown), payee(0)], NEW_SITTING);
    expect(view).toMatchObject({ state: "item", position: 1, of: 1 });
    expect(view.state === "item" && view.item.id).toBe("payee_out:Kauppa 0");
    expect(sittingView([unknown("newer")], NEW_SITTING)).toEqual({ state: "empty" });
    // what is wrong has its cards: each of the four kinds is an item of the sitting
    expect(sittingView(["balance", "consent", "bill", "row"].map(unknown), NEW_SITTING)).toMatchObject({ state: "item", position: 1, of: 4 });
  });

  it("ends after 25 items, answered or skipped, with the count left", () => {
    const items = queue(40);
    const answered = items.slice(0, 20).map((i) => i.id);
    const skipped = items.slice(20, 25).map((i) => i.id);
    expect(SITTING).toBe(25);
    expect(sittingView(items, { answered, skipped })).toEqual({ state: "enough", left: 20 });
    expect(sittingView(items, { answered: answered.slice(1), skipped })).toMatchObject({ state: "item", position: 25, of: 40 });
  });

  it("says when only skipped items are left, and when nothing is", () => {
    const items = queue(2);
    expect(sittingView(items, { answered: [items[0]!.id], skipped: [items[1]!.id] })).toEqual({ state: "skipped", left: 1 });
    expect(sittingView([], NEW_SITTING)).toEqual({ state: "empty" });
    // the queue read again holds no answered item: the sitting's list of them changes nothing
    expect(sittingView(items.slice(1), { answered: [items[0]!.id], skipped: [] })).toMatchObject({ state: "item", position: 2, of: 2 });
  });
});

describe("the choices", () => {
  it("put the app's guess first", () => {
    const payer: ReviewItem = { kind: "payer", id: "payer:k", cents: 90_000, key: "name:X", merchant: "Esimerkki Ville", count: 3, lastDate: "2026-09-03", options: ["cost_share", "sales", "own_money", "gift", "pay"], proposal: "pay" };
    expect(payerChoices(payer).map((c) => [c.value, c.guess])).toEqual([["pay", true], ["cost_share", false], ["sales", false], ["own_money", false], ["gift", false]]);
  });

  it("ask a split with no guess", () => {
    const split: ReviewItem = { kind: "split", id: "split:a:in:g:text:esimerkki", cents: 312_045, accountId: "a", accountName: "Yhteistili", question: "in", key: "g:text:esimerkki", label: "Esimerkki Ville" };
    expect(split).not.toHaveProperty("guess");
    expect([eyebrow(split), nameOf(split), questionOf(split)]).toEqual(["Yhteinen tili Yhteistili", "Esimerkki Ville", "Kenen rahaa tämä oli?"]);
    expect(personOf(split)).toBe(true);
  });

  it("leave the person check to the mark for a name that may be a person's", () => {
    const password: ReviewItem = { kind: "temporary_password", id: "temporary_password:u1", cents: 0, userId: "u1", name: "Eero" };
    const bill: ReviewItem = { kind: "bill", id: "bill:a", cents: 6420, seriesId: "a", subject: "series:a", comingSubject: "question:bill-due:2026-09-01:a", merchant: "Esimerkki Ville", dueDate: "2026-09-01" };
    const unresolved: ReviewItem = { kind: "unresolved", id: "unresolved:x", cents: 0, reason: "card_payer_unseen", names: ["Esimerkki Ville"], subjects: [] };
    expect([password, bill, unresolved].map(personOf)).toEqual([undefined, undefined, undefined]);
  });

  it("say a subscription's month and year", () => {
    const sub: ReviewItem = { kind: "subscription", id: "s", cents: 15_588, seriesId: "out:chk:Max", subject: "series:out:chk:Max#1299", merchant: "Max", monthlyCents: 1299, lastDate: "2026-10-08" };
    const f = figureOf(sub);
    expect([f.text.replace(/\s/g, " "), f.unit]).toEqual(["12,99 €", "kuussa"]);
    expect(f.line.replace(/\s/g, " ")).toBe("155,88 € vuodessa, viimeksi 8.10.");
  });

  it("say that a price rose, with the old and the new charge, and that a charge is new, with its first day", () => {
    const base = { kind: "subscription", id: "s", seriesId: "out:chk:Sali", subject: "series:out:chk:Sali", merchant: "Sali", lastDate: "2026-10-04" } as const;
    const rise: ReviewItem = { ...base, cents: 12_000, monthlyCents: 11_000, reason: "price", price: { fromCents: 10_000, toCents: 11_000, date: "2026-07-04" } };
    expect(eyebrow(rise)).toBe("Hinta nousi");
    expect(figureOf(rise).line.replace(/\s/g, " ")).toBe("Ennen 100,00 €, 4.7. alkaen 110,00 €");
    const fresh: ReviewItem = { ...base, cents: 23_880, monthlyCents: 1990, reason: "new", since: "2026-08-01" };
    expect(eyebrow(fresh)).toBe("Uusi toistuva veloitus");
    // a charge that began two months ago is asked whether it is in use; "vielä" stays for one that has run longer
    // a price rise asks of the price, not of the subscription
    expect([questionOf(fresh), questionOf(rise), questionOf({ ...base, cents: 15_588, monthlyCents: 1299, reason: "quiet" })]).toEqual(["Onko tilaus käytössä?", "Onko uusi hinta oikein?", "Onko tilaus vielä käytössä?"]);
    expect(figureOf(fresh).line.replace(/\s/g, " ")).toBe("238,80 € vuodessa, ensimmäinen veloitus 1.8.");
    expect(eyebrow({ ...base, cents: 15_588, monthlyCents: 1299, reason: "quiet" })).toBe("Tilaus");
  });

  it("count a plan's payments left from its latest payment, and take only a whole number from 1 to 120", () => {
    const plan = { lastDate: "2026-09-12" };
    expect(planEnd(plan, "1")).toBe("2026-10");
    expect(planEnd(plan, " 6 ")).toBe("2027-03");
    expect(planEnd(plan, "120")).toBe("2036-09");
    for (const bad of ["", "0", "121", "2,5", "-1", "kaksi"]) expect(planEnd(plan, bad), bad).toBeNull();
  });

  it("offer a payee the categories the old picker offered, grouped, and find them by a part of the name", () => {
    const cats = [
      { id: "groceries", label: "Ruokakauppa", kind: "expense", group: "Ruoka" },
      { id: "restaurants", label: "Ravintolat", kind: "expense", group: "Ruoka" },
      { id: "other", label: "Muut menot", kind: "expense", group: "Muut" },
      { id: "salary", label: "Palkka", kind: "income", group: "Tulot" },
    ];
    expect(offeredCategories(cats, false).map((c) => c.id)).toEqual(["groceries", "restaurants", "salary"]);
    expect(offeredCategories(cats, true).map((c) => c.id)).toEqual(["salary"]);
    expect(groupCategories(offeredCategories(cats, false), "").map(([g, l]) => [g, l.length])).toEqual([["Ruoka", 2], ["Tulot", 1]]);
    expect(groupCategories(cats, "ravin").map(([, l]) => l.map((c) => c.id))).toEqual([["restaurants"]]);
    // a search for a group's name finds its categories; accents and case do not matter
    expect(groupCategories(cats, "RUOKA").flatMap(([, l]) => l.map((c) => c.id))).toEqual(["groceries", "restaurants"]);
    expect(groupCategories(cats, "xyz")).toEqual([]);
  });

  it("ask a credit of unknown kind one of three kinds, none of them a guess", () => {
    expect(creditKindChoices().map((c) => [c.value, c.guess])).toEqual([["card", false], ["credit_line", false], ["consumer", false]]);
  });

  it("call a sum of the last year's rows yhteensä: a payee's, a payer's and a consent's", () => {
    // one payment of a salary, read from a few weeks of history: "2 800 € vuodessa" would say a year's pay
    const payer: ReviewItem = { kind: "payer", id: "payer:k", cents: 280_000, key: "k", merchant: "Esimerkki Oy", count: 1, lastDate: "2026-10-15", options: ["cost_share", "sales", "gift", "pay"], proposal: null };
    const f = figureOf(payer);
    expect([f.text.replace(/\s/g, " "), f.unit, f.line]).toEqual(["2 800,00 €", "yhteensä", "1 maksu viimeisen vuoden aikana, viimeksi 15.10."]);
    expect(figureOf({ kind: "payee_in", id: "i", cents: 5_000, merchant: "Kirppis", count: 1, lastDate: "2026-10-18", picks: [] }).unit).toBe("yhteensä");
    // a consent's figure is the money its accounts moved in the last 365 days, also for a bank connected a month ago
    expect(figureOf({ kind: "consent", id: "c", cents: 41_000, connection: "c", institution: "Esimerkkipankki", daysLeft: 6, accounts: ["Käyttötili"] }).unit).toBe("yhteensä");
  });

  it("name the period of every figure", () => {
    const payee: ReviewItem = { kind: "payee_out", id: "p", cents: 23_880, merchant: "Kauppa", count: 3, lastDate: "2026-09-20", picks: [] };
    expect(figureOf(payee).unit).toBe("yhteensä");
  });
});

describe("the kinds the page has a card for", () => {
  const KINDS = ["payee_out", "payee_in", "payer", "loan_terms_list", "split", "subscription", "mortgage", "loan_drift", "money_back", "balance", "card_balance", "consent", "bill", "row"];
  const of = (kind: string) => ({ kind, id: kind, cents: 0 }) as unknown as ReviewItem;

  it("are the fourteen that stay: a number for the removed tips page is not one of them", () => {
    expect(openItems(KINDS.map(of), NEW_SITTING).map((i) => i.kind)).toEqual(KINDS);
    // an older server may still send the question: it gets no card and is not counted
    expect(openItems([of("input"), of("mortgage")], NEW_SITTING).map((i) => i.kind)).toEqual(["mortgage"]);
    // the debts once asked one by one are asked in the one list now
    expect(openItems(["loan", "plan", "card_bill", "loan_terms"].map(of), NEW_SITTING)).toEqual([]);
    expect(sittingView([of("input")], NEW_SITTING)).toEqual({ state: "empty" });
  });
});

describe("the debts that lack a balance, a rate or a payment", () => {
  const debt = (source: string, gaps: string[] = []) => ({ id: `${source}:a`, source, name: "Esimerkkirahoitus", gaps });
  const listOf = (...debts: ReturnType<typeof debt>[]) => ({ kind: "loan_terms_list", id: `loan-terms:${debts[0]?.id ?? "none"}`, cents: 1_200_000, debts, debtsCents: null, noBalance: 1, fromRows: 1 }) as unknown as ReviewItem;
  const list = listOf();
  it("are an item with the loans' eyebrow, named by the debt when it is alone", () => {
    expect([eyebrow(list), nameOf(list)]).toEqual(["Velat", "Lainat ja kortit"]);
    expect(personOf(list)).toBe(false);
    expect(nameOf(listOf(debt("loan")))).toBe("Esimerkkirahoitus");
  });
  it("ask what the answer gives, by the kind of the debt", () => {
    const heading = (...args: Parameters<typeof debt>) => questionOf(listOf(debt(...args)));
    expect(heading("proposal")).toBe("Kerro, paljonko lainaa on jäljellä, niin näet velkasi yhteensä ja kalleimman lainan.");
    expect(heading("loan", ["payment"])).toBe("Täydennä lainan tiedot, niin näet, milloin laina päättyy ja paljonko korkoa vielä jää.");
    expect(heading("loan", ["rate"])).toBe("Kerro lainan korko, niin näet, paljonko korkoa vielä jää.");
    expect(heading("card", ["rate"])).toBe("Kerro, maksetaanko kortti kokonaan joka kuukausi, niin näet, paljonko korko maksaa.");
    expect(heading("plan")).toBe("Kerro, milloin maksuerät päättyvät, niin näet, milloin kuukausimeno pienenee.");
    expect(heading("card_bill")).toBe("Kerro kortin velka, niin se tulee mukaan velkojen kokonaismäärään.");
    expect(heading("card_gap")).toBe(heading("card_bill"));
    expect(heading("ended")).toBe("Kerro, onko luotto maksettu, niin velat eivät näy väärin.");
  });
  it("keep the old heading when the item holds no debt", () => {
    expect(questionOf(list)).toBe("Täydennä lainat");
  });
  it("are one list of several debts, named the loans and cards and asking to complete them", () => {
    const several = listOf(debt("loan", ["payment"]), debt("card", ["rate"]));
    expect([nameOf(several), questionOf(several)]).toEqual(["Lainat ja kortit", "Täydennä lainat"]);
  });
  it("show no figure of their own: the list shows the totals the server counts after each save", () => {
    expect(figureOf(list)).toMatchObject({ text: "", line: "" });
  });
});

describe("a payment of a saved loan that its plan did not expect", () => {
  const drift = { kind: "loan_drift", id: "loan_drift:l1", cents: 0, loanId: "l1", name: "Asuntolaina", date: "2026-11-05", paidCents: 95_000, expectedCents: 90_000, newPaymentCents: 95_000, reviewDate: null } as unknown as ReviewItem;
  it("is named by the loan and asks whether the payment changed", () => {
    expect([eyebrow(drift), nameOf(drift), questionOf(drift)]).toEqual(["Laina", "Asuntolaina", "Onko lainan kuukausierä muuttunut?"]);
  });
  it("shows what the bank took and what the plan expected", () => {
    const f = figureOf(drift);
    expect([f.text.replace(/\s/g, " "), f.unit, f.line.replace(/\s/g, " ")]).toEqual(["950,00 €".replace(/\s/g, " "), "veloitus", "Veloitus 5.11., maksu korkoineen on 900,00 €".replace(/\s/g, " ")]);
  });
  it("names the whole due amount with its interest, not the payment the form holds, for an equal principal", () => {
    const equalPrincipal = { ...drift, paidCents: 138_750, expectedCents: 133_750, newPaymentCents: 95_000 } as unknown as ReviewItem;
    const f = figureOf(equalPrincipal);
    expect(f.line.replace(/\s/g, " ")).toBe("Veloitus 5.11., maksu korkoineen on 1 337,50 €".replace(/\s/g, " "));
    expect(f.line).not.toContain("maksuerä");
  });
});

describe("money a merchant may owe back", () => {
  const double = { kind: "money_back", id: "money_back:double:r2", cents: 16_743, merchant: "Verkkokauppa", reason: "double", count: 2, lastDate: "2026-09-20", askedOn: null, subject: "alert:double:r2" } as unknown as ReviewItem;
  const cancelled = { ...double, id: "money_back:cancelled:r9", merchant: "Elixia", reason: "cancelled", cents: 5_900, count: 1, lastDate: "2026-10-01", subject: "alert:cancelled:r9" } as unknown as ReviewItem;
  const plain = (s: string) => s.replace(/\s/g, " ");

  it("asks of a charge made twice, naming the merchant and what it owes", () => {
    expect([eyebrow(double), nameOf(double), questionOf(double)]).toEqual(["Tuplaveloitus", "Verkkokauppa", "Veloittiko myyjä saman summan useammin kuin kerran?"]);
    const f = figureOf(double);
    expect([plain(f.text), f.unit, f.line]).toEqual([plain("167,43 €"), "takaisin", "2 samaa veloitusta, viimeksi 20.9."]);
  });

  it("asks of a charge after Lopetettu", () => {
    expect([eyebrow(cancelled), questionOf(cancelled)]).toEqual(["Veloitus lopetuksen jälkeen", "Veloittiko palvelu, vaikka lopetit sen?"]);
    expect(figureOf(cancelled).line).toBe("Veloitus 1.10.");
    expect(figureOf({ ...cancelled, count: 2 } as ReviewItem).line).toBe("2 veloitusta, viimeksi 1.10.");
  });

  it("says the day the refund was asked when it comes back", () => {
    expect(figureOf({ ...double, askedOn: "2026-09-09" } as ReviewItem).line).toBe("Pyysit hyvitystä 9.9., mutta hyvitystä ei ole tullut.");
  });
});

describe("a card with no balance", () => {
  const card = { kind: "card_balance", id: "card_balance:card", cents: 12_340, accountId: "card", accountName: "Luottokortti" } as unknown as ReviewItem;
  it("is named by its card, in the words of the tile that waits for it", () => {
    expect([eyebrow(card), nameOf(card), questionOf(card)]).toEqual(["Kortin saldo", "Luottokortti", "Kortin saldo puuttuu"]);
    const f = figureOf(card);
    expect([f.text.replace(/\s/g, " "), f.unit]).toEqual(["123,40 €", "yhteensä"]);
    expect(f.line).toContain("Käytettävissä palkkapäivään");
  });
  it("in another currency says which, and that the figure counts in euros only", () => {
    const sek = { ...card, currency: "SEK" } as ReviewItem;
    expect([eyebrow(sek), nameOf(sek), questionOf(sek)]).toEqual(["Kortin saldo", "Luottokortti", "Kortin saldo on muussa valuutassa"]);
    expect(figureOf(sek).line).toBe("Kortin Luottokortti saldo on valuutassa SEK. Laskemme Käytettävissä palkkapäivään -luvun vain euroista, joten emme voi näyttää sitä, kun tämä kortti on mukana.");
  });
});

describe("a link to one item", () => {
  it("shows that item first and keeps the order of the rest", () => {
    const items = queue(3);
    expect(linkedFirst(items, items[2]!.id).map((i) => i.id)).toEqual([items[2]!.id, items[0]!.id, items[1]!.id]);
  });
  it("changes nothing when the item is not in the queue or no item is named", () => {
    const items = queue(3);
    expect(linkedFirst(items, "loan-terms")).toEqual(items);
    expect(linkedFirst(items, null)).toEqual(items);
  });
  it("opens the first debt's question for the old link `loan-terms`, and a debt's own question for its id", () => {
    const loan = (id: string) => ({ kind: "loan_terms_list", id: `loan-terms:${id}`, cents: 0, debts: [], debtsCents: null, noBalance: 0, fromRows: 0 }) as unknown as ReviewItem;
    const items = [payee(0), loan("a"), loan("b")];
    expect(linkedFirst(items, "loan-terms").map((i) => i.id)).toEqual(["loan-terms:a", payee(0).id, "loan-terms:b"]);
    expect(linkedFirst(items, "loan-terms:b").map((i) => i.id)).toEqual(["loan-terms:b", payee(0).id, "loan-terms:a"]);
  });
  it("opens the one list of several debts for the id of any debt in it", () => {
    const all = { kind: "loan_terms_list", id: "loan-terms:all", cents: 0, debts: [{ id: "x" }, { id: "y" }], debtsCents: null, noBalance: 2, fromRows: 0 } as unknown as ReviewItem;
    expect(linkedFirst([payee(0), all], "loan-terms:y").map((i) => i.id)).toEqual(["loan-terms:all", payee(0).id]);
  });

});

describe("old bank data", () => {
  const account = { id: "a1", name: "Käyttötili", shared: false, state: "action", lastSyncedAt: "2026-09-20T05:00:00Z", ageMs: 3 * 86_400_000 };
  const freshness = (state: string) => ({ state, ageMs: account.ageMs, gapMs: 0, oldest: account, accounts: [account] }) as unknown as Parameters<typeof withFetch>[1];
  it("is the first item of the queue while the state is action, with the account and its age", () => {
    const items = withFetch(queue(2), freshness("action"));
    expect(items).toHaveLength(3);
    expect(items[0]).toMatchObject({ kind: "fetch", id: "fetch:a1", at: "2026-09-20T05:00:00Z", message: "Käyttötili: tiedot ovat 3 päivää vanhat." });
  });
  it("leaves the queue as it is when the data is current or late, or unknown", () => {
    expect(withFetch(queue(2), freshness("late"))).toHaveLength(2);
    expect(withFetch(queue(2), freshness("current"))).toHaveLength(2);
    expect(withFetch(queue(2), null)).toHaveLength(2);
  });
  it("adds nothing when a due consent has its own item", () => {
    const consent = { kind: "consent", id: "consent:c", cents: 0 } as unknown as ReviewItem;
    expect(withFetch([consent, ...queue(1)], freshness("action"))).toHaveLength(2);
  });
});
