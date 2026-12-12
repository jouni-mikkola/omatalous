/** A row nothing recognised is filed by its evidence as a fallback guess, never left in Muut menot or Muut tulot. */
import { describe, expect, it } from "vitest";
import { enrichTransactions } from "../src/pipeline.ts";
import { detectRecurring } from "../src/recurring.ts";
import type { Account, Transaction } from "../src/types.ts";
import { tx } from "./helpers.ts";

const checking: Account = { id: "acc-1", name: "Käyttötili", iban: null, currency: "EUR", type: "checking" };
const IBAN = "FI2112345600000785";
const row = (id: string, bookingDate: string, amountCents: number, merchant: string, more: Partial<Transaction> = {}): Transaction =>
  tx({ id, bookingDate, amountCents, merchant, counterparty: merchant, ...more });
const run = (rows: Transaction[], guessOpen = true) => {
  const changed = new Map(enrichTransactions(rows, [checking], [], new Map(), undefined, undefined, undefined, undefined, guessOpen).map((t) => [t.id, t]));
  return Object.fromEntries(rows.map((t) => [t.id, [(changed.get(t.id) ?? t).category, (changed.get(t.id) ?? t).categorySource]]));
};

describe("the fallback guess", () => {
  it("files a card payment by its sum, a payment between accounts as a purchase and a monthly run as a subscription", () => {
    const monthly = ["03", "04", "05"].map((m) => row(`run${m}`, `2026-${m}-04`, -1_290, "Qwertyn Palvelu"));
    const by = run([
      row("small", "2026-06-02", -650, "Zorblax Pajaa", { description: "260601000012 Jyvaskyla" }),
      row("large", "2026-06-02", -4_200, "Zorblax Kauppa", { description: "260601000013 Jyvaskyla" }),
      row("invoice", "2026-06-03", -3_100, "Vrentex Palvelut", { counterpartyIban: IBAN, reference: "RF031214762430465852635" }),
      ...monthly,
    ]);
    expect(by).toMatchObject({ small: ["restaurants", "fallback"], large: ["shopping", "fallback"], invoice: ["shopping", "fallback"], run03: ["subscriptions", "fallback"], run05: ["subscriptions", "fallback"] });
  });

  it("reads a benefit wallet's sum and weekday, a person by a payment between accounts, and money in by its payer", () => {
    const by = run([
      row("lunch", "2026-06-03", -2_000, "Epassi"),
      row("lunch2", "2026-06-04", -2_000, "Epassi"),
      row("weekend", "2026-06-06", -2_000, "Epassi"),
      row("gym", "2026-06-06", -2_500, "Epassi"),
      row("topup", "2026-06-08", -2_000, "Zimpler"),
      row("person", "2026-06-10", -4_000, "Maija Esimerkki", { counterpartyIban: IBAN }),
      row("from-person", "2026-06-11", 5_500, "Pekka Esimerkki", { counterpartyIban: IBAN }),
      row("from-firm", "2026-06-12", 8_000, "Vrentex Palvelut", { counterpartyIban: IBAN }),
      row("interest", "2026-06-13", 3, "Esimerkki Pankki", { bankTxnCode: "MCOP-INTR" }),
    ]);
    expect(by).toMatchObject({ lunch: ["restaurants", "fallback"], weekend: ["restaurants", "fallback"], gym: ["fitness", "fallback"], topup: ["shopping", "fallback"], person: ["p2p", "fallback"], "from-person": ["p2p_in", "fallback"], "from-firm": ["income", "fallback"], interest: ["investment_income", "fallback"] });
  });

  it("files an intermediary's payments as gambling only with gambling evidence of its own rows, and its payout only with the same", () => {
    const alone = run([row("payout", "2026-06-12", 5_000, "Skrill", { counterpartyIban: IBAN })]);
    expect(alone.payout).toEqual(["income", "fallback"]);
    const paid = run([row("payout", "2026-06-12", 9_000, "Skrill"), row("deposit", "2026-06-10", -2_000, "Skrill"), ...["01", "02", "03"].map((d) => row(`more${d}`, `2026-06-${d}`, -1_000, "Skrill"))]);
    expect(paid).toMatchObject({ deposit: ["gambling", "fallback"], payout: ["gambling", "fallback"] });
    const named = run([row("deposit", "2026-06-10", -2_000, "Zimpler"), row("casino", "2026-06-11", -3_000, "Zimpler", { category: "gambling", categorySource: "user" })]);
    expect(named.deposit?.[0]).toBe("gambling");
    const deposits = ["01", "02", "03", "04"].map((d) => row(`r${d}`, `2026-06-${d}`, -2_000, "Zimpler"));
    expect(run(deposits).r01?.[0]).toBe("shopping");
    expect(run([...deposits, row("win", "2026-06-10", 7_000, "Zimpler")]).r01?.[0]).toBe("gambling");
    const partial = run([...deposits.slice(0, 3), row("part", "2026-06-08", 1_500, "Zimpler")]);
    expect(partial.r01?.[0]).toBe("shopping");
    const cashout = run([...deposits, row("win", "2026-06-10", 7_000, "Zimpler"), row("same", "2026-06-11", 2_000, "Zimpler")]);
    expect(["r01", "r02", "r03", "r04"].filter((id) => cashout[id]?.[0] === "gambling")).toHaveLength(3);
    const win = run([...deposits, row("win", "2026-06-10", 5_000, "Zimpler")]);
    expect(["r01", "r02", "r03", "r04"].filter((id) => win[id]?.[0] === "gambling")).toHaveLength(4);
    const refunded = run([row("deposit", "2026-06-10", -2_000, "Skrill"), row("back", "2026-06-12", 2_000, "Skrill")]);
    expect(refunded.deposit?.[0]).toBe("shopping");
    const evidence = [...["1", "2", "3", "4"].map((d) => row(`d${d}`, `2026-05-0${d}`, -2_000, "Skrill")), row("win", "2026-05-12", 9_000, "Skrill")];
    const repaid = run([...evidence, row("item", "2026-06-10", -4_500, "Skrill"), row("friend", "2026-06-12", 4_500, "Pekka Esimerkki", { counterpartyIban: IBAN, description: "Zorblax tilaus" })]);
    expect(repaid).toMatchObject({ item: ["shopping", "fallback"] });
    const betting = run([...evidence, row("item", "2026-06-10", -4_500, "Skrill"), row("friend", "2026-06-12", 4_500, "Pekka Esimerkki", { counterpartyIban: IBAN, description: "pokeri" })]);
    expect(betting.item?.[0]).toBe("gambling");
    const shop = run([row("shop", "2026-06-12", -3_500, "Kukkakauppa Ilo", { counterparty: "Zimpler", description: "KUKKAKAUPPA ILO VERKKOMAKSU" })]);
    expect(shop.shop?.[0]).not.toBe("gambling");
    const tie = run([row("mon", "2026-06-01", -1_000, "Epassi"), row("sat", "2026-06-06", -1_000, "Epassi")]);
    expect(tie).toMatchObject({ mon: ["restaurants", "fallback"], sat: ["fitness", "fallback"] });
  });

  it("files a company's payout that names a deposit as saved money coming back", () => {
    const by = run([row("payout", "2026-06-12", 180_000, "Esimerkki Pankki AS", { counterpartyIban: IBAN, description: "Talle\ntus" }), row("other", "2026-06-13", 8_000, "Vrentex Palvelut", { counterpartyIban: IBAN })]);
    expect(by).toMatchObject({ payout: ["savings", "fallback"], other: ["income", "fallback"] });
  });

  it("files a small payment between accounts and a monthly run between accounts as purchases, not as a café or a subscription", () => {
    const monthly = ["03", "04", "05"].map((m) => row(`rent${m}`, `2026-${m}-04`, -90_000, "Qwertyn Palvelu", { counterpartyIban: IBAN, reference: "RF031214762430465852635" }));
    const by = run([row("tiny", "2026-06-03", -650, "Vrentex Palvelut", { counterpartyIban: IBAN }), ...monthly]);
    expect(by).toMatchObject({ tiny: ["shopping", "fallback"], rent03: ["shopping", "fallback"] });
  });

  it("keeps a payee paid monthly in varying sums a bill, whatever the guess says", () => {
    const rows = ["01", "02", "03", "04", "05"].map((m, i) => row(`heat${m}`, `2026-${m}-10`, -(8_000 + i * 700), "Qwertyn Palvelu", { counterpartyIban: IBAN, reference: "RF031214762430465852635" }));
    const changed = new Map(enrichTransactions(rows, [checking], [], new Map(), undefined, undefined, undefined, undefined, true).map((t) => [t.id, t]));
    const filed = rows.map((t) => changed.get(t.id) ?? t);
    expect(filed.every((t) => t.categorySource === "fallback" && t.category === "shopping")).toBe(true);
    expect(detectRecurring(filed, "2026-05-20").some((s) => s.kind === "bill" && s.merchant === "Qwertyn Palvelu")).toBe(true);
  });

  it("leaves a row a household rule filed as Muut menot, and pairs stored guesses as a transfer", () => {
    const ruled = row("ruled", "2026-06-02", -650, "Zorblax Pajaa", { description: "260601000012 Jyvaskyla" });
    const rules = [{ id: 1, field: "merchant" as const, pattern: "Zorblax", category: "other", priority: 1 }];
    const changed = enrichTransactions([ruled], [checking], rules, new Map(), undefined, undefined, undefined, undefined, true);
    expect(changed.find((t) => t.id === "ruled")?.categorySource ?? "rule").not.toBe("fallback");
    const savings: Account = { id: "acc-2", name: "Säästötili", iban: null, currency: "EUR", type: "savings" };
    const out = row("out", "2026-06-02", -20_000, "Siirto", { category: "shopping", categorySource: "fallback" });
    const into = row("into", "2026-06-02", 20_000, "Siirto", { accountId: "acc-2", category: "income", categorySource: "fallback" });
    const paired = new Map(enrichTransactions([out, into], [checking, savings], [], new Map(), undefined, undefined, undefined, undefined, true).map((t) => [t.id, t]));
    expect([paired.get("out")?.isTransfer, paired.get("into")?.isTransfer]).toEqual([true, true]);
  });

  it("leaves a row the household set, and every row as it was when the step is not asked for", () => {
    const set = row("set", "2026-06-02", -650, "Zorblax Pajaa", { category: "health", categorySource: "user" });
    const open = row("open", "2026-06-02", -650, "Zorblax Pajaa");
    expect(run([set, open]).set).toEqual(["health", "user"]);
    expect(run([open], false).open).toEqual(["other", "default"]);
  });
});
