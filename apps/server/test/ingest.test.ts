/**
 * Fetch and import robustness: overlapping windows, pending rows that get booked, identical purchases,
 * a CSV over fetched data, signs and dates, and a fetch that fails halfway.
 */
import { addDays, type RawTransaction } from "@banking/core";
import { describe, expect, it } from "vitest";
import { mapTransaction } from "../src/connectors/enable-banking/mapper.ts";
import { splitByCurrency } from "../src/connectors/foreign-split.ts";
import { syncUser } from "../src/connectors/sync.ts";
import { ingestTransactions } from "../src/services/ingest.ts";
import { reprocess } from "../src/services/enrich.ts";
import { accountKey } from "../src/db/household-repo.ts";
import { setupApp } from "./helpers.ts";
import { connectedFeed, ebRow } from "./feed-bank.ts";

const raw = (bookingDate: string, euros: number, counterparty: string | null, extra: Partial<RawTransaction> = {}): RawTransaction => ({
  externalId: null,
  bookingDate,
  valueDate: null,
  amountCents: Math.round(euros * 100),
  currency: "EUR",
  status: "booked",
  counterparty,
  counterpartyIban: null,
  description: null,
  reference: null,
  mcc: null,
  ...extra,
});

async function withAccount() {
  const t = await setupApp();
  const repo = t.s.finance(t.adminId);
  await repo.upsertAccount({ id: "chk", connectionId: null, provider: "enablebanking", externalId: "u", identity: null, name: "Käyttötili", iban: "FI2112345600000785", currency: "EUR", type: "checking" });
  const rows = async () => (await repo.transactionsOfAccount("chk")).map((r) => `${r.bookingDate} ${r.status} ${r.amountCents} ${r.merchant} ${r.source}`);
  const fetchBank = (rawRows: RawTransaction[]) => ingestTransactions(repo, "chk", rawRows, "enablebanking");
  const importCsv = (rawRows: RawTransaction[]) => ingestTransactions(repo, "chk", rawRows, "csv");
  return { ...t, repo, rows, fetchBank, importCsv };
}

describe("overlapping fetch windows", () => {
  it.each([
    ["with the bank's ids", (n: number) => ({ externalId: `ref-${n}` })],
    ["without ids", () => ({})],
  ])("do not duplicate rows, %s", async (_name, ids) => {
    const { fetchBank, rows } = await withAccount();
    const a = raw("2026-10-01", -12, "KAHVILA A", { ...ids(1) });
    const b = raw("2026-10-03", -30, "KAUPPA B", { ...ids(2) });
    const c = raw("2026-10-05", -8, "KIOSKI C", { ...ids(3) });
    expect(await fetchBank([a, b])).toMatchObject({ inserted: 2 });
    expect(await fetchBank([b, c])).toMatchObject({ inserted: 1, updated: 1 });
    expect(await fetchBank([a, b, c])).toMatchObject({ inserted: 0, updated: 3 });
    expect(await rows()).toHaveLength(3);
  });

  it("two identical purchases on one day stay two rows, through overlaps and when the second arrives later", async () => {
    const { fetchBank, rows } = await withAccount();
    const coffee = () => raw("2026-10-06", -3.5, "ESPRESSO HOUSE", { description: "KORTTIOSTO" });
    await fetchBank([coffee()]);
    expect(await rows()).toHaveLength(1);
    await fetchBank([coffee(), coffee()]);
    expect(await rows()).toHaveLength(2);
    await fetchBank([coffee(), coffee(), raw("2026-10-07", -5, "KIOSKI")]);
    await fetchBank([coffee(), coffee()]);
    expect((await rows()).filter((r) => r.includes("Espresso"))).toHaveLength(2);
  });

  it("rows with the same bank id on one day are all kept", async () => {
    const { fetchBank, rows } = await withAccount();
    const same = () => [raw("2026-10-06", -3.5, "ESPRESSO HOUSE", { externalId: "dup" }), raw("2026-10-06", -3.5, "ESPRESSO HOUSE", { externalId: "dup" })];
    await fetchBank(same());
    await fetchBank(same());
    expect(await rows()).toHaveLength(2);
  });
});

describe("a repeated external reference", () => {
  const part = (euros: number, description: string, day = "2026-10-08", status: "booked" | "pending" = "booked") =>
    raw(day, -euros, "ESIMERKKI", { externalId: "shared", description, status });

  it.each([
    ["counterpartyIban", "X", "Y"], ["purchaseDate", "2026-10-06", "2026-10-07"],
    ["counterpartyBusinessId", "a", "b"], ["balanceAfterCents", 900, 600], ["valueDate", "2026-10-07", "2026-10-08"],
    ["mcc", "1111", "2222"], ["bankType", "a", "b"], ["bankTxnCode", "a", "b"],
  ] as const)("uses the bank's %s when later information arrives", async (field, left, right) => {
    const { fetchBank, repo } = await withAccount();
    const a = { ...part(3, "KORTTIOSTO"), [field]: left }, b = { ...a, [field]: right };
    await fetchBank([a, b]);
    const old = await repo.transactionsOfAccount("chk");
    const id = old.find((r) => r[field] === left)!.id;
    await repo.setNote(id, "lounas", "2026-10-08T11:00:00Z");
    for (const result of [[a, b], [b, a], [a]]) {
      const updated = result.map((r) => ({ ...r, reference: r === a ? "r1" : "r2" }));
      expect(await fetchBank(updated)).toMatchObject({ inserted: 0 });
      const rows = await repo.transactionsOfAccount("chk");
      expect(rows).toHaveLength(2);
      expect(rows.find((r) => r.id === id)).toMatchObject({ [field]: left, reference: "r1" });
      expect((await repo.notesOf([id])).get(id)).toBe("lounas");
    }
  });

  it("preserves an earlier purchase when both seller and price differ and there is no payment reference", async () => {
    const { fetchBank, repo } = await withAccount();
    const a = raw("2026-10-04", -20, "KAUPPA A", { externalId: "x" });
    const b = { ...a, counterparty: "KAUPPA B", amountCents: -4000 };
    await fetchBank([a]);
    const id = (await repo.transactionsOfAccount("chk"))[0]!.id;
    await repo.setUserCategory(id, "groceries");
    expect(await fetchBank([b])).toMatchObject({ inserted: 1 });
    expect(await fetchBank([b, a])).toMatchObject({ inserted: 0, changed: 0 });
    const rows = await repo.transactionsOfAccount("chk");
    expect(rows).toHaveLength(2);
    expect(rows.find((t) => t.id === id)).toMatchObject({ amountCents: -2000, category: "groceries" });
  });

  it("does not overwrite a different seller with the same day and price", async () => {
    const { fetchBank, repo } = await withAccount();
    const a = { ...part(3, "A"), counterpartyBusinessId: "a" }, b = part(7, "B");
    const c = { ...part(3, "C"), counterparty: "TOINEN", counterpartyBusinessId: "b" };
    await fetchBank([a, b]);
    const id = (await repo.transactionsOfAccount("chk")).find((r) => r.description === "A")!.id;
    await repo.setNote(id, "lounas", "2026-10-08T11:00:00Z");
    await fetchBank([b, c]);
    expect(await fetchBank([c])).toMatchObject({ inserted: 0, changed: 0 });
    const rows = await repo.transactionsOfAccount("chk");
    expect(rows.reduce((n, r) => n + r.amountCents, 0)).toBe(-1300);
    expect(rows.find((r) => r.id === id)?.description).toBe("A");
    expect((await repo.notesOf([id])).get(id)).toBe("lounas");
  });

  it("keeps a card's choice when even the bank id is missing", async () => {
    const { fetchBank, repo } = await withAccount();
    const a = { ...part(3, "A"), externalId: null, payingCard: "1234" }, b = { ...a, payingCard: "5678" };
    await fetchBank([a, b]);
    const id = (await repo.transactionsOfAccount("chk")).find((r) => r.payingCard === b.payingCard)!.id;
    await repo.setUserCategory(id, "groceries");
    await repo.setNote(id, "lounas", "2026-10-08T11:00:00Z");
    for (const rows of [[b], [b, a], [a, b]]) expect(await fetchBank(rows)).toMatchObject({ changed: 0, inserted: 0 });
    expect((await repo.transactionsOfAccount("chk")).find((r) => r.id === id)).toMatchObject({ payingCard: "5678", category: "groceries" });
    expect((await repo.notesOf([id])).get(id)).toBe("lounas");
  });

  it.each([true, false])("an identified hold can settle at a different price (still listed %s)", async (both) => {
    const { fetchBank, repo } = await withAccount();
    const p = { ...part(3, "A", undefined, "pending"), reference: "r1", payingCard: "1234" };
    const b = { ...p, status: "booked" as const, amountCents: -350 };
    await fetchBank([p]);
    const id = (await repo.transactionsOfAccount("chk"))[0]!.id;
    await repo.setNote(id, "lounas", "2026-10-08T11:00:00Z");
    await repo.setUserCategory(id, "groceries");
    const answer = both ? [p, b] : [b];
    await fetchBank(answer);
    expect(await fetchBank(answer)).toMatchObject({ changed: 0 });
    const rows = await repo.transactionsOfAccount("chk");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ amountCents: -350, status: "booked", category: "groceries" });
    expect((await repo.notesOf([rows[0]!.id])).get(rows[0]!.id)).toBe("lounas");
  });

  it.each([true, false])("a unique reference settles a hold even if the shop name changes (still listed %s)", async (both) => {
    const { fetchBank, repo } = await withAccount();
    const held = { ...part(20, "purchase", undefined, "pending"), reference: "ref", counterparty: "RAVINTOLA" };
    await fetchBank([held]);
    const [before] = await repo.transactionsOfAccount("chk");
    await repo.setUserCategory(before!.id, "groceries");
    await repo.setNote(before!.id, "lounas", "2026-10-08T11:00:00Z");
    const paid = { ...held, amountCents: -2100, status: "booked" as const, counterparty: "KAUPPA" };
    const rows = both ? [held, paid] : [paid];
    expect(await fetchBank(rows)).toMatchObject({ inserted: 1, pending: 0 });
    expect(await fetchBank(rows)).toMatchObject({ inserted: 0, pending: 0, changed: 0 });
    const after = await repo.transactionsOfAccount("chk");
    expect(after).toHaveLength(1);
    expect(after[0]).toMatchObject({ category: "groceries", amountCents: -2100 });
    expect((await repo.notesOf([after[0]!.id])).get(after[0]!.id)).toBe("lounas");
  });

  it("two different purchase days cannot be the same payment", async () => {
    const { fetchBank, repo } = await withAccount();
    const p = { ...part(3, "KORTTIOSTO", undefined, "pending"), payingCard: "1234", purchaseDate: "2026-10-07" };
    const b = { ...p, status: "booked" as const, externalId: "b", purchaseDate: "2026-10-06" };
    await fetchBank([p]);
    const id = (await repo.transactionsOfAccount("chk"))[0]!.id;
    await repo.setNote(id, "lounas", "2026-10-08T11:00:00Z");
    await fetchBank([p, b]);
    const rows = await repo.transactionsOfAccount("chk");
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.id === id)?.status).toBe("pending");
    expect((await repo.notesOf([id])).get(id)).toBe("lounas");
  });

  it("cannot move a hold's note onto a booking that predates it", async () => {
    const { fetchBank, repo } = await withAccount();
    await fetchBank([part(3, "A", undefined, "pending")]);
    const id = (await repo.transactionsOfAccount("chk"))[0]!.id;
    await repo.setNote(id, "lounas", "2026-10-08T11:00:00Z");
    await fetchBank([{ ...part(3, "B", "2026-10-03"), externalId: "b" }]);
    const rows = await repo.transactionsOfAccount("chk");
    expect((await repo.notesOf(rows.map((r) => r.id))).size).toBe(0);
  });

  it.each([false, true])("moves a hold's marks after backfill, respecting an existing choice (%s)", async (chosen) => {
    const { fetchBank, repo } = await withAccount();
    const p = { ...part(3, "A", undefined, "pending"), reference: "r1", payingCard: "1234" };
    const b = { ...p, status: "booked" as const };
    await fetchBank([p]);
    const id = (await repo.transactionsOfAccount("chk"))[0]!.id;
    await repo.setNote(id, "lounas", "2026-10-08T11:00:00Z");
    await repo.setUserCategory(id, "groceries");
    await ingestTransactions(repo, "chk", [b], "enablebanking", { keepPending: true });
    const booking = (await repo.transactionsOfAccount("chk")).find((r) => r.status === "booked")!.id;
    if (chosen) {
      await repo.setNote(booking, "eväät", "2026-10-08T12:00:00Z");
      await repo.setUserCategory(booking, "shopping");
    }
    await fetchBank([b]);
    expect(await fetchBank([b])).toMatchObject({ changed: 0 });
    const rows = await repo.transactionsOfAccount("chk");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "booked", category: chosen ? "shopping" : "groceries", categorySource: "user" });
    expect((await repo.notesOf([booking])).get(booking)).toBe(chosen ? "eväät" : "lounas");
  });

  it.each(["booked", "pending"] as const)("assigns complementary new details together for %s rows even without bank ids", async (status) => {
    for (const externalId of [null, "shared"]) {
      for (const reverse of [false, true]) {
        const { fetchBank, repo } = await withAccount();
        const common = { ...part(3, "KORTTIOSTO", undefined, status), externalId };
        const a = { ...common, purchaseDate: "2026-10-06" }, b = { ...common, payingCard: "1234" };
        await fetchBank([a, b]);
        const id = (await repo.transactionsOfAccount("chk")).find((r) => r.purchaseDate === a.purchaseDate)!.id;
        await repo.setNote(id, "lounas", "2026-10-08T11:00:00Z");
        await repo.setUserCategory(id, "groceries");
        const richer = [{ ...a, payingCard: "1234" }, { ...b, purchaseDate: "2026-10-07" }];
        await fetchBank(reverse ? richer.reverse() : richer);
        expect(await fetchBank(richer.reverse())).toMatchObject({ inserted: 0, changed: 0 });
        const rows = await repo.transactionsOfAccount("chk");
        expect(rows).toHaveLength(2);
        expect(rows.find((r) => r.id === id)).toMatchObject({ purchaseDate: a.purchaseDate, category: "groceries" });
        expect((await repo.notesOf([id])).get(id)).toBe("lounas");
      }
    }
  });

  it("a shared bank id cannot turn a debit into its refund or another shop's card payment", async () => {
    const { fetchBank, repo } = await withAccount();
    const a = { ...part(3, "KORTTIOSTO"), reference: "r1" }, b = part(7, "B");
    await fetchBank([a, b]);
    const id = (await repo.transactionsOfAccount("chk")).find((r) => r.reference === "r1")!.id;
    await repo.setNote(id, "lounas", "2026-10-08T11:00:00Z");
    expect(await fetchBank([{ ...a, description: "HYVITYS", amountCents: 300 }])).toMatchObject({ inserted: 1 });
    expect(await fetchBank([{ ...a, reference: null, counterparty: "TOINEN" }])).toMatchObject({ inserted: 1 });
    const rows = await repo.transactionsOfAccount("chk");
    expect(rows).toHaveLength(4);
    expect(rows.find((r) => r.id === id)).toMatchObject({ amountCents: -300, counterparty: a.counterparty });
    expect((await repo.notesOf([id])).get(id)).toBe("lounas");
  });

  it.each([true, false])("settles both holds when complementary details arrive (same answer %s)", async (both) => {
    for (const reverse of [true, false]) {
      const { fetchBank, repo } = await withAccount();
      const p = part(3, "KORTTIOSTO", undefined, "pending");
      const a = { ...p, purchaseDate: "2026-10-06" }, b = { ...p, payingCard: "1234" };
      const paid = { ...a, ...b, status: "booked" as const };
      const answers = [paid, { ...paid, purchaseDate: "2026-10-07" }];
      if (reverse) answers.reverse();
      if (!both) {
        await fetchBank([a, b]);
        const id = (await repo.transactionsOfAccount("chk")).find((r) => r.purchaseDate === a.purchaseDate)!.id;
        await repo.setNote(id, "lounas", "2026-10-08T11:00:00Z");
        await repo.setUserCategory(id, "groceries");
      }
      const answer = both ? [a, b, ...answers] : answers;
      expect(await fetchBank(answer)).toMatchObject({ pending: 0, inserted: 2 });
      expect(await fetchBank(answer)).toMatchObject({ changed: 0 });
      const rows = await repo.transactionsOfAccount("chk");
      expect(rows).toHaveLength(2);
      if (!both) {
        const first = rows.find((r) => r.purchaseDate === a.purchaseDate)!;
        expect(first.category).toBe("groceries");
        expect((await repo.notesOf([first.id])).get(first.id)).toBe("lounas");
      }
    }
  });

  it.each(["counterparty", "description"] as const)("fills a missing %s across a repeated price on two cards", async (field) => {
    const { fetchBank, repo } = await withAccount();
    const a = { ...part(3, "KORTTIOSTO"), payingCard: "1234", [field]: null };
    const b = { ...a, payingCard: "5678" };
    await fetchBank([a, b]);
    const id = (await repo.transactionsOfAccount("chk")).find((r) => r.payingCard === b.payingCard)!.id;
    const updated = [{ ...b, [field]: "MARKET B" }, { ...a, [field]: "MARKET A" }];
    expect(await fetchBank(updated)).toMatchObject({ inserted: 0, updated: 2 });
    expect(await fetchBank(updated.slice(0, 1))).toMatchObject({ changed: 0 });
    expect(await fetchBank([{ ...b, [field]: field === "counterparty" ? "B MARKET" : "MARKET B" }])).toMatchObject({ inserted: 0 });
    expect((await repo.transactionsOfAccount("chk")).find((r) => r.id === id)?.payingCard).toBe("5678");
  });

  it("can still correct a debit when the refund has the same reference", async () => {
    const { fetchBank, repo } = await withAccount();
    const debit = { ...part(3, "A"), reference: "ref" };
    const credit = { ...debit, amountCents: 300 };
    await fetchBank([debit, credit]);
    expect(await fetchBank([credit, { ...debit, amountCents: -350 }])).toMatchObject({ inserted: 0 });
    expect((await repo.transactionsOfAccount("chk")).map((r) => r.amountCents).sort()).toEqual([-350, 300]);
  });

  it.each(["counterparty", "description"] as const)("reserves the one compatible card before a filled %s", async (field) => {
    for (const status of ["pending", "booked"] as const) for (const externalId of [null, "shared"]) {
      const { fetchBank, repo } = await withAccount();
      const a = { ...part(3, "KORTTIOSTO", undefined, status), externalId };
      const b = { ...a, [field]: null, payingCard: "1234" };
      await fetchBank([a, b]);
      const id = (await repo.transactionsOfAccount("chk")).find((r) => !r.payingCard)!.id;
      await repo.setNote(id, "lounas", "2026-10-08T11:00:00Z");
      const richer = [{ ...a, payingCard: "1234" }, { ...a, payingCard: "5678" }];
      await fetchBank(richer);
      expect(await fetchBank(richer.reverse())).toMatchObject({ inserted: 0, changed: 0 });
      const rows = await repo.transactionsOfAccount("chk");
      expect(rows).toHaveLength(2);
      expect(rows.find((r) => r.id === id)?.payingCard).toBe("5678");
      expect((await repo.notesOf([id])).get(id)).toBe("lounas");
    }
  });

  it("keeps notes on their own purchase through a reversal, a single-row overlap and a correction", async () => {
    const { fetchBank, repo } = await withAccount();
    const [a, b] = [part(3, "A"), part(7, "B")];
    await fetchBank([a, b]);
    const original = await repo.transactionsOfAccount("chk");
    const id = original.find((r) => r.description === "B")!.id;
    await repo.setUserCategory(id, "groceries");
    await repo.setNote(id, "lounas", "2026-10-08T11:00:00Z");
    for (const rows of [[b, a], [b], [a], [b, a]]) {
      expect(await fetchBank(rows)).toMatchObject({ inserted: 0, changed: 0 });
    }
    expect(await fetchBank([part(9, "C"), part(8, "B"), a])).toMatchObject({ inserted: 1, updated: 2 });
    const after = await repo.transactionsOfAccount("chk");
    expect(after).toHaveLength(3);
    expect(after.find((r) => r.id === id)).toMatchObject({ amountCents: -800, description: "B", category: "groceries", categorySource: "user" });
    expect((await repo.notesOf([id])).get(id)).toBe("lounas");
  });

  it("reserves old numbers before assigning a new purchase, including equal amounts", async () => {
    const { fetchBank, repo } = await withAccount();
    const a = part(3, "A"), b = part(3, "B"), c = part(3, "C");
    await fetchBank([a]);
    const [first] = await repo.transactionsOfAccount("chk");
    await fetchBank([b, a, c]);
    expect(await fetchBank([c, b, a])).toMatchObject({ inserted: 0, updated: 3, changed: 0 });
    expect((await repo.transactionsOfAccount("chk")).find((r) => r.id === first!.id)?.description).toBe("A");
  });

  it("a narrow date window can return only the later occurrence", async () => {
    const { fetchBank, repo } = await withAccount();
    const rows = Array.from({ length: 10 }, (_, i) => part(i + 1, "A", addDays("2026-10-01", i)));
    await fetchBank(rows);
    expect(await fetchBank(rows.slice(-1))).toMatchObject({ inserted: 0, updated: 1, changed: 0 });
    expect(await fetchBank([...rows].reverse())).toMatchObject({ inserted: 0, updated: 10, changed: 0 });
    expect((await repo.transactionsOfAccount("chk")).map((t) => t.amountCents).sort((a, b) => b - a)).toEqual(rows.map((t) => t.amountCents));
  });

  it("does not replace a different purchase in a partial response or a backfill", async () => {
    const { fetchBank, repo } = await withAccount();
    const a = part(3, "A"), b = part(7, "B");
    await fetchBank([a, b]);
    const id = (await repo.transactionsOfAccount("chk")).find((r) => r.description === "A")!.id;
    await repo.setUserCategory(id, "groceries");
    await repo.setNote(id, "lounas", "2026-10-08T11:00:00Z");
    expect(await fetchBank([b, part(9, "C")])).toMatchObject({ inserted: 1, updated: 1 });
    expect(await ingestTransactions(repo, "chk", [part(12, "D", "2026-09-10")], "enablebanking", { keepPending: true })).toMatchObject({ inserted: 1 });
    const after = await repo.transactionsOfAccount("chk");
    expect(after).toHaveLength(4);
    expect(after.find((r) => r.id === id)).toMatchObject({ amountCents: -300, category: "groceries", description: "A" });
    expect((await repo.notesOf([id])).get(id)).toBe("lounas");
  });

  it("uses the corrected payment's reference or text before its former price", async () => {
    for (const field of ["reference", "description"]) {
      const { fetchBank, repo } = await withAccount();
      const p = (n: number, ref: string) => ({ ...part(n, "X"), [field]: ref });
      await fetchBank([p(3, "A"), p(7, "B")]);
      const id = (await repo.transactionsOfAccount("chk")).find((r) => r.amountCents === -700)!.id;
      await repo.setUserCategory(id, "groceries");
      await fetchBank([p(3, "A"), p(7, "C"), p(8, "B")]);
      expect((await repo.transactionsOfAccount("chk")).find((r) => r.id === id)).toMatchObject({ [field]: "B", category: "groceries", amountCents: -800 });
    }
  });

  it("distinguishes the rest of the bank fields, including the paying card", async () => {
    const { fetchBank } = await withAccount();
    const a = { ...part(3, "A"), payingCard: "1234" }, b = { ...a, payingCard: "5678" };
    await fetchBank([a, b]);
    expect(await fetchBank([b, a])).toMatchObject({ inserted: 0, updated: 2, changed: 0 });
  });

  it("does not turn a partial update of a card payment into a price correction for another", async () => {
    const { fetchBank, repo } = await withAccount();
    const [a, b] = [part(3, "KORTTIOSTO"), part(7, "KORTTIOSTO")];
    await fetchBank([a, b]);
    const id = (await repo.transactionsOfAccount("chk")).find((r) => r.amountCents === -700)!.id;
    await repo.setNote(id, "lounas", "2026-10-08T11:00:00Z");
    await fetchBank([{ ...a, mcc: "1234", balanceAfterCents: 10000 }]);
    const rows = await repo.transactionsOfAccount("chk");
    expect(rows.reduce((sum, r) => sum + r.amountCents, 0)).toBe(-1000);
    expect(rows.find((r) => r.id === id)?.amountCents).toBe(-700);
    expect((await repo.notesOf([id])).get(id)).toBe("lounas");
  });

  it.each(["reference", "counterpartyIban", "counterparty", "payingCard"])("recognises the same payments when the bank fills %s", async (field) => {
    const { fetchBank, repo } = await withAccount();
    const [a, b] = [part(3, "A"), part(7, "B")];
    await fetchBank([a, b]);
    const richer = [{ ...b, [field]: "ESIMERKKI B" }, { ...a, [field]: "ESIMERKKI A" }];
    expect(await fetchBank(richer)).toMatchObject({ inserted: 0, updated: 2 });
    expect(await fetchBank(richer.slice(0, 1))).toMatchObject({ inserted: 0, changed: 0 });
    const rows = await repo.transactionsOfAccount("chk");
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.amountCents).sort()).toEqual([-300, -700]);
  });

  it.each(["booked", "pending"] as const)("reserves the still open hold before a %s purchase of the same price", async (status) => {
    const { fetchBank, repo } = await withAccount();
    const a = { ...part(3, "A", undefined, "pending"), reference: "ref-A" };
    const b = { ...part(3, "B", undefined, status), externalId: "new", reference: "ref-B" };
    await fetchBank([a]);
    const id = (await repo.transactionsOfAccount("chk"))[0]!.id;
    await repo.setNote(id, "lounas", "2026-10-08T11:00:00Z");
    await repo.setUserCategory(id, "groceries");
    for (const result of [[b, a], [a, b]]) {
      await fetchBank(result);
      const rows = await repo.transactionsOfAccount("chk");
      expect(rows).toHaveLength(2);
      expect(rows.find((r) => r.id === id)).toMatchObject({ status: "pending", description: "A", category: "groceries" });
      expect([...await repo.notesOf(rows.map((r) => r.id))]).toEqual([[id, "lounas"]]);
    }
  });

  it.each([true, false])("distinguishes a pair of identical purchases on different cards (ids change %s)", async (change) => {
    const { fetchBank, repo } = await withAccount();
    const a = { ...part(3, "KORTTIOSTO", undefined, "pending"), payingCard: "1234" };
    const b = { ...a, payingCard: "5678" };
    await fetchBank([a, b]);
    const id = (await repo.transactionsOfAccount("chk")).find((r) => r.payingCard === b.payingCard)!.id;
    await repo.setNote(id, "lounas", "2026-10-08T11:00:00Z");
    const result = [{ ...b, status: "booked" as const, externalId: change ? "newB" : b.externalId }, { ...a, externalId: change ? "newA" : a.externalId }];
    await fetchBank(result);
    expect(await fetchBank(result)).toMatchObject({ changed: 0 });
    const rows = await repo.transactionsOfAccount("chk");
    expect(rows).toHaveLength(2);
    const paid = rows.find((r) => r.status === "booked")!;
    expect(paid.payingCard).toBe(b.payingCard);
    expect([...await repo.notesOf(rows.map((r) => r.id))]).toEqual([[paid.id, "lounas"]]);
  });

  it("does not reintroduce a duplicate pending payment on replay", async () => {
    const { fetchBank, repo } = await withAccount();
    const both = [part(3, "A", undefined, "pending"), part(3, "A")];
    await fetchBank(both);
    expect(await fetchBank(both)).toMatchObject({ changed: 0, pending: 0, replaced: 1 });
    expect(await repo.transactionsOfAccount("chk")).toHaveLength(1);
  });

  it("finds a later occurrence even if earlier numbers were skipped as file twins", async () => {
    const { fetchBank, repo, importCsv } = await withAccount();
    const a = part(3, "A"), b = part(7, "B"), c = part(9, "C");
    await importCsv([{ ...a, externalId: null }, { ...b, externalId: null }]);
    expect(await fetchBank([a, b, c])).toMatchObject({ skipped: 2, inserted: 1 });
    expect(await fetchBank([c])).toMatchObject({ inserted: 0, changed: 0 });
    expect(await fetchBank([a, b, c])).toMatchObject({ skipped: 2, inserted: 0 });
    expect(await repo.transactionsOfAccount("chk")).toHaveLength(3);
  });

  it("keeps the other hold when a booking has its same amount and reference", async () => {
    const { fetchBank, repo } = await withAccount();
    const a = part(3, "A", undefined, "pending"), b = part(3, "B", undefined, "pending");
    await fetchBank([a, b]);
    const id = (await repo.transactionsOfAccount("chk")).find((r) => r.description === "B")!.id;
    await repo.setNote(id, "lounas", "2026-10-08T11:00:00Z");
    await fetchBank([part(3, "B"), a]);
    const after = await repo.transactionsOfAccount("chk");
    expect(after).toHaveLength(2);
    expect(after.find((r) => r.description === "A")?.status).toBe("pending");
    const paid = after.find((r) => r.description === "B")!;
    expect(paid.status).toBe("booked");
    expect((await repo.notesOf([paid.id])).get(paid.id)).toBe("lounas");
  });

  it("reserves a hold for a later exact booking instead of an earlier unrelated one", async () => {
    const { fetchBank, repo } = await withAccount();
    await fetchBank([part(3, "A", undefined, "pending")]);
    const [hold] = await repo.transactionsOfAccount("chk");
    await repo.setUserCategory(hold!.id, "groceries");
    await fetchBank([{ ...part(3, "B"), externalId: "other" }, part(3, "A")]);
    const after = await repo.transactionsOfAccount("chk");
    expect(after.find((r) => r.description === "A")?.category).toBe("groceries");
    expect(after.find((r) => r.description === "B")?.category).not.toBe("groceries");
  });

  it("keeps repeated holds attached to their own notes", async () => {
    const { fetchBank, repo } = await withAccount();
    const a = part(3, "A", undefined, "pending"), b = part(4, "B", undefined, "pending");
    await fetchBank([a, b]);
    const id = (await repo.transactionsOfAccount("chk")).find((r) => r.amountCents === -300)!.id;
    await repo.setNote(id, "lounas", "2026-10-08T11:00:00Z");
    expect(await fetchBank([b, a])).toMatchObject({ changed: 0, pending: 2 });
    expect((await repo.notesOf([id])).get(id)).toBe("lounas");
  });
});

describe("a bank description read more clearly on the next fetch", () => {
  const input = {
    transaction_amount: { currency: "EUR", amount: "7.00" }, credit_debit_indicator: "DBIT" as const,
    booking_date: "2026-10-08", status: "BOOK" as const,
  };

  it.each([
    { extra: { remittance_information: "MARKET" }, old: "M A R K E T", now: "MARKET" },
    { extra: { remittance_information: "MA\u200bRKET", note: "U  V" }, old: "M A R K E T U V", now: "MA RKET U V" },
    { extra: { bank_transaction_code: { description: "ABC\u0000XYZ" } }, old: "ABC\u0000XYZ", now: "ABC XYZ" },
  ])("keeps both equal purchases and the member's note when the text becomes $now", async ({ extra, old, now }) => {
    const { fetchBank, repo } = await withAccount();
    const before = raw("2026-10-08", -7, null, { description: old });
    await fetchBank([before, before]);
    const [first, second] = await repo.transactionsOfAccount("chk");
    await repo.setUserCategory(first!.id, "groceries");
    await repo.setNote(first!.id, "lounas", "2026-10-08T11:00:00Z");
    const mapped = mapTransaction({ ...input, ...extra } as typeof input)!;
    expect(mapped.description).toBe(now);
    expect(await fetchBank([mapped, mapped])).toMatchObject({ inserted: 0, updated: 2, skipped: 0 });
    const after = await repo.transactionsOfAccount("chk");
    expect(after.map((r) => r.id).sort()).toEqual([first!.id, second!.id].sort());
    expect(after.find((r) => r.id === first!.id)).toMatchObject({ category: "groceries", categorySource: "user", description: now });
    expect((await repo.notesOf([first!.id])).get(first!.id)).toBe("lounas");
    expect(await fetchBank([mapped, mapped])).toMatchObject({ inserted: 0, changed: 0 });
  });

  it.each([["booked", "booked"], ["pending", "pending"], ["pending", "booked"]] as const)(
    "matches a reversed pair by the old spelling when a string becomes a list (%s to %s)", async (from, to) => {
      for (const asList of [true, false]) {
        for (const externalId of [null, "x"]) {
          const { fetchBank, repo } = await withAccount();
          const fields = { status: from, externalId, reference: "shared" };
          const old = (i: number) => raw("2026-10-08", -7, "KAUPPA", { ...fields, description: `M A R K E T ${i}` });
          await fetchBank([old(0), old(1)]);
          const id = (await repo.transactionsOfAccount("chk")).find((r) => r.description === old(0).description)!.id;
          await repo.setUserCategory(id, "groceries");
          await repo.setNote(id, "lounas", "2026-10-08T11:00:00Z");
          const now = (i: number) => {
            const text = `MARKET${i}`;
            const data = { ...input, remittance_information: asList ? [text] : text };
            return { ...mapTransaction(data as typeof input)!, ...fields, counterparty: "KAUPPA", status: to };
          };
          expect(await fetchBank([now(1), now(0)])).toMatchObject({ inserted: from === "pending" && to === "booked" ? 2 : 0 });
          const after = await repo.transactionsOfAccount("chk");
          expect(after).toHaveLength(2);
          const chosen = after.find((r) => r.description === "MARKET0")!;
          expect(chosen.category).toBe("groceries");
          expect((await repo.notesOf([chosen.id])).get(chosen.id)).toBe("lounas");
          expect(await fetchBank([now(0), now(1)])).toMatchObject({ changed: 0 });
        }
      }
    },
  );

  it.each([
    { title: "MARKET OY", message: "M A R K E T O Y", note: undefined },
    { title: "ABC", message: "A B C", note: undefined },
    { title: "AB C", message: "A B C SELITE", note: "SELITE" },
  ])("recognises a list after a string field even when the name is $title", async ({ title, message, note }) => {
    for (const externalId of [null, "x"]) {
      for (const status of ["pending", "booked"] as const) {
        const { fetchBank, repo } = await withAccount();
        await fetchBank([raw("2026-10-08", -7, null, { description: message, externalId, status })]);
        const [old] = await repo.transactionsOfAccount("chk");
        await repo.setUserCategory(old!.id, "groceries");
        const data = { ...input, remittance_information: [title], note };
        const mapped = { ...mapTransaction(data)!, externalId };
        expect(mapped.identityDescription).toBeUndefined();
        expect(await fetchBank([mapped])).toMatchObject({ inserted: status === "pending" ? 1 : 0 });
        const after = await repo.transactionsOfAccount("chk");
        expect(after).toMatchObject([{ description: note ? `${title} ${note}` : title, category: "groceries" }]);
        expect(await fetchBank([mapped])).toMatchObject({ changed: 0 });
      }
    }
  });

  it("accepts delayed shop evidence when the bare card text is in the description", async () => {
    const { fetchBank, repo } = await withAccount();
    const card = raw("2026-10-08", -7, null, { externalId: "x", description: "USD USA SAN FRANCISCO" });
    await fetchBank([card]);
    expect(await fetchBank([{ ...card, description: "USD IRL DUBLIN TESTKAUPPA" }])).toMatchObject({ inserted: 0, updated: 1 });
    expect(await repo.transactionsOfAccount("chk")).toMatchObject([{ merchant: "Testkauppa" }]);
  });

  it("updates the original purchase when the bank corrects the amount on the first fetch with clearer text", async () => {
    const { fetchBank, repo } = await withAccount();
    const old = raw("2026-10-08", -3, null, { externalId: "x", description: "M A R K E T" });
    await fetchBank([old]);
    const id = (await repo.transactionsOfAccount("chk"))[0]!.id;
    const updated = { ...input, remittance_information: "MARKET" };
    const mapped = { ...mapTransaction(updated as typeof input)!, externalId: "x" };
    expect(await fetchBank([mapped])).toMatchObject({ inserted: 0, updated: 1 });
    expect(await repo.transactionsOfAccount("chk")).toMatchObject([{ id, description: "MARKET", amountCents: -700 }]);
    expect(await fetchBank([mapped])).toMatchObject({ changed: 0 });
  });

  it("reuses the keys of foreign purchases even when their text is now readable", () => {
    const row = { ...input, transaction_amount: { ...input.transaction_amount, currency: "USD" }, remittance_information: "MARKET" };
    const mapped = mapTransaction(row as typeof input)!;
    const old = { ...mapped, identityDescription: undefined, description: "M A R K E T" };
    const before = splitByCurrency([old, old], "x").foreign;
    const after = splitByCurrency([mapped, mapped], "x").foreign;
    expect(after).toHaveLength(2);
    expect(after.map((v) => v.rawKey)).toEqual(before.map((v) => v.rawKey));
    expect(after[0]).toMatchObject({ amountMinor: -700, text: "MARKET" });
  });

  it("keeps choices on a pending row booked under the corrected description", async () => {
    const { fetchBank, repo } = await withAccount();
    await fetchBank([raw("2026-10-08", -7, null, { description: "M A R K E T", status: "pending" })]);
    const [p] = await repo.transactionsOfAccount("chk");
    await repo.setUserCategory(p!.id, "groceries");
    await repo.setNote(p!.id, "lounas", "2026-10-08T11:00:00Z");
    const t = { ...input, remittance_information: "MARKET" };
    await fetchBank([mapTransaction(t as typeof input)!]);
    const [booked] = await repo.transactionsOfAccount("chk");
    expect(booked).toMatchObject({ status: "booked", description: "MARKET", category: "groceries" });
    expect((await repo.notesOf([booked!.id])).get(booked!.id)).toBe("lounas");
  });
});

describe("a pending row that gets booked", () => {
  const pending = (date = "2026-10-08", extra: Partial<RawTransaction> = {}) => raw(date, -8.5, "ESPRESSO HOUSE", { status: "pending", description: "KORTTIOSTO", ...extra });

  it("is replaced by the booked row, which has another id, text and date, and keeps the user's category", async () => {
    const { fetchBank, rows, repo } = await withAccount();
    await fetchBank([pending()]);
    const [p] = await repo.transactionsOfAccount("chk");
    await repo.setUserCategory(p!.id, "groceries");
    await fetchBank([raw("2026-10-09", -8.5, "ESPRESSO HOUSE HELSINKI", { externalId: "new-id", description: "Korttiosto 12.10" })]);
    expect(await rows()).toEqual(["2026-10-09 booked -850 Espresso House enablebanking"]);
    expect((await repo.transactionsOfAccount("chk"))[0]).toMatchObject({ category: "groceries", categorySource: "user" });
  });

  it("is not kept next to its booked row when the bank lists both", async () => {
    const { fetchBank, rows } = await withAccount();
    await fetchBank([pending("2026-10-08"), raw("2026-10-09", -8.5, "ESPRESSO HOUSE", { externalId: "b1", description: "KORTTIOSTO" })]);
    expect(await rows()).toHaveLength(1);
    expect((await rows())[0]).toContain("booked");
  });
});

describe("a CSV over fetched data", () => {
  it("skips a row the bank already gave and keeps a different purchase of the same amount on the same day", async () => {
    const { fetchBank, importCsv, rows } = await withAccount();
    await fetchBank([raw("2026-10-06", -3.5, "ESPRESSO HOUSE", { externalId: "e1", description: "KORTTIOSTO" })]);
    const r = await importCsv([raw("2026-10-06", -3.5, "KAHVILA TUOMAS", { description: "KORTTIOSTO" }), raw("2026-10-06", -3.5, "ESPRESSO HOUSE", { description: "KORTTIOSTO" })]);
    expect(r).toMatchObject({ inserted: 1, skipped: 1 });
    expect((await rows()).sort()).toEqual(["2026-10-06 booked -350 Espresso House enablebanking", "2026-10-06 booked -350 Kahvila Tuomas csv"]);
  });

  it("keeps the second of two identical purchases when the bank has only one, and skips both when it has two", async () => {
    const { fetchBank, importCsv, rows } = await withAccount();
    const coffee = () => raw("2026-10-06", -3.5, "ESPRESSO HOUSE", { description: "KORTTIOSTO" });
    await fetchBank([{ ...coffee(), externalId: "e1" }]);
    expect(await importCsv([coffee(), coffee()])).toMatchObject({ inserted: 1, skipped: 1 });
    expect(await rows()).toHaveLength(2);
    expect(await importCsv([coffee(), coffee()])).toMatchObject({ inserted: 0 });
    expect(await rows()).toHaveLength(2);
    await fetchBank([{ ...coffee(), externalId: "e1" }, { ...coffee(), externalId: "e2" }]);
    expect(await rows()).toHaveLength(2);
  });

  it("keeps a row whose message names another counterparty's stored payment of the same day and amount", async () => {
    const { fetchBank, importCsv, rows } = await withAccount();
    await fetchBank([raw("2026-10-06", -40, "ALPHA OY", { externalId: "a1" })]);
    expect(await importCsv([raw("2026-10-06", -40, "BETA OY", { description: "ALPHA OY lasku" })])).toMatchObject({ inserted: 1, skipped: 0 });
    const stored = await rows();
    expect(stored).toHaveLength(2);
    expect(stored.filter((r) => /alpha.* enablebanking$/i.test(r))).toHaveLength(1);
    expect(stored.filter((r) => /beta.* csv$/i.test(r))).toHaveLength(1);
  });

  it("keeps a later row of another counterparty that a stored row's message names, and stores re-imports once", async () => {
    const { fetchBank, importCsv, rows } = await withAccount();
    const beta = () => raw("2026-10-06", -40, "BETA OY", { description: "ALPHA OY lasku" });
    await importCsv([beta()]);
    expect(await fetchBank([raw("2026-10-06", -40, "ALPHA OY", { externalId: "a1" })])).toMatchObject({ inserted: 1, skipped: 0 });
    const stored = await rows();
    expect(stored).toHaveLength(2);
    expect(stored.filter((r) => /alpha.* enablebanking$/i.test(r))).toHaveLength(1);
    expect(stored.filter((r) => /beta.* csv$/i.test(r))).toHaveLength(1);
    await importCsv([beta()]);
    await fetchBank([raw("2026-10-06", -40, "ALPHA OY", { externalId: "a1" })]);
    expect(await rows()).toHaveLength(2);
  });

  it("matches a CSV row to a bank row whose description names it, in either order", async () => {
    const bank = () => raw("2026-10-06", -12, "ACME OY", { externalId: "k1", description: "KIOSKI" });
    const file = () => raw("2026-10-06", -12, "KIOSKI", { description: "Korttiosto" });
    const first = await withAccount();
    await first.fetchBank([bank()]);
    expect(await first.importCsv([file()])).toMatchObject({ inserted: 0, skipped: 1 });
    expect(await first.rows()).toHaveLength(1);
    const second = await withAccount();
    await second.importCsv([file()]);
    expect(await second.fetchBank([bank()])).toMatchObject({ inserted: 0, skipped: 1 });
    expect(await second.rows()).toHaveLength(1);
  });

  it("matches the same payment when the texts differ a little", async () => {
    const { fetchBank, importCsv } = await withAccount();
    await fetchBank([raw("2026-10-06", -54.2, "IF VAHINKOVAKUUTUS OY", { externalId: "i1", description: "Kotivakuutus 10/2026" })]);
    expect(await importCsv([raw("2026-10-06", -54.2, "IF VAHINKOVAKUUTUS OY", { description: "E-LASKU KOTIVAKUUTUS" })])).toMatchObject({ inserted: 0, skipped: 1 });
  });
});

describe("two layouts of the same purchases from one source", () => {
  // an export and an older layout of it write the same purchases with other columns, so the row ids differ
  const current = [
    raw("2026-09-30", -23.45, null, { description: "K-MARKET KAMPPI" }),
    raw("2026-09-29", -12.9, null, { description: "SPOTIFY" }),
    raw("2026-09-29", -3.5, null, { description: "ESPRESSO HOUSE" }),
    raw("2026-09-29", -3.5, null, { description: "ESPRESSO HOUSE" }),
  ];
  const olderRow = (date: string, euros: number, name: string) => raw(date, euros, name, { description: "Korttiosto" });
  const olderFile = (...more: RawTransaction[]) => [
    olderRow("2026-09-30", -23.45, "K-MARKET KAMPPI"),
    olderRow("2026-09-29", -12.9, "SPOTIFY"),
    olderRow("2026-09-29", -3.5, "ESPRESSO HOUSE"),
    olderRow("2026-09-29", -3.5, "ESPRESSO HOUSE"),
    ...more,
  ];
  const older = olderFile();

  it("store each purchase once, identical purchases included", async () => {
    const { importCsv, rows } = await withAccount();
    expect(await importCsv(current)).toMatchObject({ inserted: 4 });
    expect(await importCsv(older)).toMatchObject({ inserted: 0, skipped: 4 });
    expect(await rows()).toHaveLength(4);
    // the same files again are the same rows, not twins
    expect(await importCsv(older)).toMatchObject({ inserted: 0, skipped: 4 });
    expect(await importCsv(current)).toMatchObject({ inserted: 0, updated: 4 });
    expect(await rows()).toHaveLength(4);
  });

  it("keeps what only the second layout has, and a third identical purchase", async () => {
    const { importCsv, rows } = await withAccount();
    await importCsv(current);
    const more = olderFile(olderRow("2026-09-28", -9.9, "NETFLIX"), olderRow("2026-09-29", -3.5, "ESPRESSO HOUSE"));
    expect(await importCsv(more)).toMatchObject({ inserted: 2, skipped: 4 });
    expect(await rows()).toHaveLength(6);
  });

  it("does not take a bank's own rows with different ids for twins of each other", async () => {
    const { fetchBank, rows } = await withAccount();
    await fetchBank([raw("2026-10-06", -3.5, "ESPRESSO HOUSE", { externalId: "e1", description: "KORTTIOSTO" })]);
    await fetchBank([raw("2026-10-06", -3.5, "ESPRESSO HOUSE", { externalId: "e2", description: "KORTTIOSTO" })]);
    expect(await rows()).toHaveLength(2);
  });

  it("keeps two equal purchases of one day when the answer names both", async () => {
    const { fetchBank, rows } = await withAccount();
    const coffee = (id: string) => raw("2026-10-06", -3.5, "ESPRESSO HOUSE", { externalId: id, description: "KORTTIOSTO" });
    expect(await fetchBank([coffee("e1"), coffee("e2")])).toMatchObject({ inserted: 2 });
    expect(await fetchBank([coffee("e1"), coffee("e2")])).toMatchObject({ inserted: 0, skipped: 0 });
    expect(await fetchBank([coffee("e1"), coffee("e2"), coffee("e3")])).toMatchObject({ inserted: 1 });
    expect(await rows()).toHaveLength(3);
  });

  it("keeps a stored row the answer no longer names because the window moved", async () => {
    const { fetchBank, rows } = await withAccount();
    await fetchBank([raw("2026-10-01", -12, "K-MARKET", { externalId: "k1" }), raw("2026-10-06", -3.5, "ESPRESSO HOUSE", { externalId: "e1" })]);
    expect(await fetchBank([raw("2026-10-06", -3.5, "ESPRESSO HOUSE", { externalId: "e1" }), raw("2026-10-09", -5, "R-KIOSKI", { externalId: "r1" })])).toMatchObject({ inserted: 1, changed: 1 });
    expect(await rows()).toHaveLength(3);
  });
});

describe("amounts and dates", () => {
  const eb = (amount: string, indicator: "CRDT" | "DBIT" | undefined, dates: Record<string, string> = { booking_date: "2026-10-08" }) =>
    mapTransaction({ transaction_amount: { currency: "EUR", amount }, credit_debit_indicator: indicator as "CRDT", status: "BOOK", ...dates });

  it("money out is negative and money in positive, whatever the sign the bank writes", () => {
    expect(eb("12.50", "DBIT")!.amountCents).toBe(-1250);
    expect(eb("-12.50", "DBIT")!.amountCents).toBe(-1250);
    expect(eb("12.50", "CRDT")!.amountCents).toBe(1250);
    expect(eb("-12.50", undefined)!.amountCents).toBe(-1250);
    expect(eb("12.50", undefined)!.amountCents).toBe(1250);
    expect(eb("0.29", "DBIT")!.amountCents).toBe(-29);
    expect(eb("1234567.89", "CRDT")!.amountCents).toBe(123456789);
  });

  it("a date with a time is read in the household's time zone", () => {
    expect(eb("1", "DBIT", { booking_date: "2026-10-08" })!.bookingDate).toBe("2026-10-08");
    expect(eb("1", "DBIT", { booking_date: "2026-10-08T00:00:00" })!.bookingDate).toBe("2026-10-08");
    // 22:30 UTC on 8 October is 01:30 on the 9th in Helsinki (summer time ends on 25 October)
    expect(eb("1", "DBIT", { booking_date: "2026-10-08T22:30:00Z" })!.bookingDate).toBe("2026-10-09");
    expect(eb("1", "DBIT", { booking_date: "2026-10-08T22:30:00+00:00" })!.bookingDate).toBe("2026-10-09");
    expect(eb("1", "DBIT", { booking_date: "2026-10-08T22:30:00Z" })!.bookingDate).toBe("2026-10-09");
    expect(eb("1", "DBIT", { transaction_date: "2026-10-08T10:00:00+03:00" })!.bookingDate).toBe("2026-10-08");
    expect(eb("1", "DBIT", { booking_date: "garbage", value_date: "2026-10-07" })!.bookingDate).toBe("2026-10-07");
    expect(eb("1", "DBIT", { booking_date: "not a date" })).toBeNull();
  });
});

describe("rows the bank sends that cannot be read", () => {
  it("are counted per reason for the account's last fetch, and the count goes when a fetch reads every row", async () => {
    const f = await connectedFeed();
    f.feed.rows = [
      ebRow("a", "2026-10-01", "10.00", "DBIT", "KAUPPA A"),
      ebRow("h1", "2026-10-02", "45.00", "DBIT", "HOTELLI", "HOLD"),
      ebRow("h2", "2026-10-03", "60.00", "DBIT", "HUOLTOASEMA", "OTHR"),
      ebRow("x", "2026-10-04", "1,2,3", "DBIT", "KAUPPA X"),
      { ...ebRow("y", "2026-10-05", "5.00", "DBIT", "KAUPPA Y"), booking_date: "5.10." },
    ];
    expect((await syncUser(f.s, f.adminId, "manual")).status).toBe("ok");
    const refused = async () => ((await f.admin.call("GET", "/api/meta")).body.accounts as { id: string; refused: unknown }[]).find((a) => a.id === f.chk.id)!.refused;
    expect(await refused()).toEqual({ status: 2, amount: 1, date: 1 });
    expect(await f.stored()).toHaveLength(1);

    f.feed.rows = [ebRow("a", "2026-10-01", "10.00", "DBIT", "KAUPPA A")];
    await syncUser(f.s, f.adminId, "manual");
    expect(await refused()).toBeNull();
  });
});

describe("every fetched row is accounted for", () => {
  it("ends stored, or counted as skipped, replaced, pending or refused, with duplicates and broken rows in one answer", async () => {
    const f = await connectedFeed();
    const dup = ebRow("d", "2026-10-02", "12.00", "DBIT", "KAUPPA D");
    f.feed.rows = [
      ebRow("a", "2026-10-01", "10.00", "DBIT", "KAUPPA A"),
      dup,
      { ...dup },
      ebRow("p", "2026-10-08", "8.50", "DBIT", "KAHVILA", "PDNG"),
      ebRow("x", "2026-10-04", "1,2,3", "DBIT", "KAUPPA X"),
      { ...ebRow("y", "2026-10-05", "5.00", "DBIT", "KAUPPA Y"), booking_date: "5.10." },
      ebRow("h", "2026-10-03", "45.00", "DBIT", "HOTELLI", "HOLD"),
    ];
    expect((await syncUser(f.s, f.adminId, "manual")).status).toBe("ok");
    const shown = async () => ((await f.admin.call("GET", "/api/meta")).body.accounts as { id: string; refused: Record<string, number> | null }[]).find((a) => a.id === f.chk.id)!.refused;
    // The bank names "d" twice in one answer: the repeat is a second payment (the rule of the equal purchases above), so
    // both are stored. Rows a, d, d and p are stored; x, y and h are refused and listed. Nothing vanishes unseen.
    const stored = await f.stored();
    const refused = (await shown()) ?? {};
    const refusedCount = Object.values(refused).reduce((n, v) => n + v, 0);
    expect(refusedCount).toBe(3);
    expect(stored.length + refusedCount).toBe(f.feed.rows.length);
    expect(refused).toEqual({ status: 1, amount: 1, date: 1 });
  });

  it("splits a fetch into inserted, updated, skipped, replaced and pending with no row left over", async () => {
    const { fetchBank, importCsv } = await withAccount();
    await importCsv([raw("2026-10-01", -12, "KAUPPA A")]);
    const rows = [
      raw("2026-10-01", -12, "KAUPPA A"), // the CSV holds it: the bank row takes its place
      raw("2026-10-02", -5, "KAUPPA B", { externalId: "b" }),
      raw("2026-10-02", -5, "KAUPPA B", { externalId: "b" }),
      raw("2026-10-03", -9, "KAUPPA C", { externalId: "c1", status: "pending" }),
      raw("2026-10-04", -9, "KAUPPA C", { externalId: "c2" }),
      raw("2026-10-06", -3, "KAUPPA E", { externalId: "e", status: "pending" }),
    ];
    const r = await fetchBank(rows);
    expect(r.fetched).toBe(rows.length);
    expect(r.inserted + r.updated + r.skipped + r.replaced + r.pending).toBe(rows.length);
    expect(r).toMatchObject({ updated: 1, replaced: 1, pending: 1 });

    // the other way round, a CSV over rows the bank gave is skipped and counted, not dropped unseen
    const csv = await importCsv([raw("2026-10-02", -5, "KAUPPA B"), raw("2026-10-09", -7, "KAUPPA F")]);
    expect(csv).toMatchObject({ fetched: 2, inserted: 1, skipped: 1 });
  });
});

describe("a fetch that fails or is cut short", () => {
  it("never clears a pending note or category on a page with an unreadable pending payment", async () => {
    const f = await connectedFeed();
    const p = ebRow("p", "2026-10-08", "8.00", "DBIT", "KAHVILA", "PDNG");
    f.feed.rows = [p];
    await syncUser(f.s, f.adminId, "manual");
    const [original] = await f.repo.transactionsOfAccount(f.chk.id);
    await f.repo.setUserCategory(original!.id, "groceries");
    await f.repo.setNote(original!.id, "lounas", "2026-10-08T11:00:00Z");
    for (const bad of [{ transaction_amount: { amount: "8" } }, { transaction_amount: { amount: "8", currency: "" } }, { booking_date: "bad" }]) {
      f.feed.rows = [{ ...p, ...bad }];
      expect((await syncUser(f.s, f.adminId, "manual")).status).toBe("partial");
      expect(await f.repo.transactionsOfAccount(f.chk.id)).toMatchObject([{ id: original!.id, category: "groceries", status: "pending" }]);
      expect((await f.repo.notesOf([original!.id])).get(original!.id)).toBe("lounas");
    }
    for (const bad of [
      { status: "pdng" }, { status: " PDNG " }, { status: "BOOK", booking_date: "bad" },
      { status: "BOOK", transaction_amount: { amount: "bad", currency: "EUR" } },
      ...["EURO", "", "XXX"].map((currency) => ({ status: "BOOK", transaction_amount: { amount: "8.00", currency } })),
    ]) {
      f.feed.rows = [{ ...p, ...bad }];
      expect((await syncUser(f.s, f.adminId, "manual")).status).toBe("partial");
      expect(await f.repo.transactionsOfAccount(f.chk.id)).toMatchObject([{ id: original!.id, category: "groceries", status: "pending" }]);
      expect((await f.repo.notesOf([original!.id])).get(original!.id)).toBe("lounas");
      expect(await f.repo.foreignRowsOf([accountKey(f.chk)])).toHaveLength(0);
    }
    const another = { ...ebRow("other", "2026-10-08", "8.00", "DBIT", "KAHVILA"), remittance_information: ["MUU OSTOS"], reference_number: "other" };
    f.feed.rows = [{ ...p, status: "BOOK", transaction_amount: { amount: "8.00", currency: "EURO" } }, another];
    expect((await syncUser(f.s, f.adminId, "manual")).status).toBe("partial");
    expect(await f.repo.transactionsOfAccount(f.chk.id)).toMatchObject([{ id: original!.id, category: "groceries", status: "pending" }]);
    expect(await f.repo.foreignRowsOf([accountKey(f.chk)])).toHaveLength(0);
    f.feed.rows = [{ ...p, status: "BOOK" }];
    expect((await syncUser(f.s, f.adminId, "manual")).status).toBe("ok");
    const [booked] = await f.repo.transactionsOfAccount(f.chk.id);
    expect(booked).toMatchObject({ category: "groceries", status: "booked" });
    expect((await f.repo.notesOf([booked!.id])).get(booked!.id)).toBe("lounas");
  });

  it("leaves the earlier rows, including pending ones, and the next fetch brings what was missed", async () => {
    const f = await connectedFeed();
    f.feed.rows = [ebRow("a", "2026-10-01", "10.00", "DBIT", "KAUPPA A"), ebRow("p", "2026-10-08", "8.50", "DBIT", "KAHVILA", "PDNG")];
    expect((await syncUser(f.s, f.adminId, "manual")).status).toBe("ok");
    const before = await f.stored();
    expect(before).toHaveLength(2);

    // the bank has two more rows and the second page fails
    f.feed.pageSize = 1;
    f.feed.rows.push(ebRow("b", "2026-10-05", "20.00", "DBIT", "KAUPPA B"), ebRow("c", "2026-10-07", "30.00", "DBIT", "KAUPPA C"));
    f.feed.failAtPage = 2;
    const failed = await syncUser(f.s, f.adminId, "manual");
    // the card account was fetched, the checking account was not
    expect(failed.status).toBe("partial");
    expect(failed.messages.join(" ")).toContain("ei vastannut oikein");
    expect(await f.stored()).toEqual(before);

    f.feed.failAtPage = 0;
    expect((await syncUser(f.s, f.adminId, "manual")).status).toBe("ok");
    expect(await f.stored()).toHaveLength(4);
    // the retry starts from the same day, not after the failed attempt
    expect(f.feed.fromDates.at(-1)).toBe(f.feed.fromDates.at(-2));
  });

  it("a page limit hit is a failed fetch, not a short one", async () => {
    const f = await connectedFeed();
    f.feed.rows = [ebRow("a", "2026-10-01", "10.00", "DBIT", "KAUPPA A")];
    await syncUser(f.s, f.adminId, "manual");
    f.feed.endless = true;
    f.feed.rows.push(ebRow("b", "2026-10-05", "20.00", "DBIT", "KAUPPA B"));
    const cut = await syncUser(f.s, f.adminId, "manual");
    expect(cut.status).toBe("partial");
    expect(await f.stored()).toHaveLength(1);
  });

  it("an overlapping fetch adds only the new rows and a pending row that got booked is not doubled", async () => {
    const f = await connectedFeed();
    f.feed.rows = [ebRow("a", "2026-10-01", "10.00", "DBIT", "KAUPPA A"), ebRow("p", "2026-10-08", "8.50", "DBIT", "ESPRESSO HOUSE", "PDNG")];
    await syncUser(f.s, f.adminId, "manual");
    f.feed.rows = [ebRow("a", "2026-10-01", "10.00", "DBIT", "KAUPPA A"), ebRow("q", "2026-10-09", "8.50", "DBIT", "ESPRESSO HOUSE"), ebRow("d", "2026-10-09", "5.00", "CRDT", "MUMMO")];
    const r = await syncUser(f.s, f.adminId, "manual");
    expect(r).toMatchObject({ status: "ok", inserted: 2 });
    expect(await f.stored()).toEqual(["2026-10-01 booked -1000 Kauppa A", "2026-10-09 booked -850 Espresso House", "2026-10-09 booked 500 Mummo"]);
    // the window starts ten days before the newest booked row
    expect(f.feed.fromDates.at(-1)).toBe("2026-09-21");
    await reprocess(f.repo, f.s.settings);
  });
});

describe("the bank code of a fetched row", () => {
  type Code = { code?: string; sub_code?: string; description?: string };
  const coded = (ref: string, date: string, euros: string, dir: "CRDT" | "DBIT", name: string, code?: Code) => ({
    ...ebRow(ref, date, euros, dir, name),
    remittance_information: ["TILISIIRTO"],
    ...(code ? { bank_transaction_code: code } : {}),
  });
  const SALARY: Code = { code: "PMNT", sub_code: "RCDT-SALA" };

  it("bank code: a fetch stores it with the row, the rules read it, and the next fetch of the same rows writes nothing", async () => {
    const f = await connectedFeed();
    f.feed.rows = [
      coded("pay", "2026-10-01", "2500.00", "CRDT", "HUS-YHTYMÄ", SALARY),
      coded("atm", "2026-10-02", "60.00", "DBIT", "K-MARKET KAMPPI", { code: "PMNT-CCRD-CWDL" }),
      coded("txt", "2026-10-03", "12.00", "DBIT", "KAUPPA A", { description: "Korttiosto" }),
      coded("non", "2026-10-04", "2500.00", "CRDT", "HUS-YHTYMÄ"),
    ];
    expect(await syncUser(f.s, f.adminId, "manual")).toMatchObject({ status: "ok", inserted: 4 });
    const read = async () => (await f.repo.allTransactions()).map((t) => `${t.bookingDate} ${t.bankTxnCode} ${t.category}`);
    const first = await read();
    // pay from an employer a merchant rule knows is pay and cash from a shop's till is cash; the same pay without a code stays the merchant's
    expect(first).toEqual(["2026-10-01 PMNT-RCDT-SALA salary", "2026-10-02 PMNT-CCRD-CWDL cash", "2026-10-03 null shopping", "2026-10-04 null health"]);
    const version = await f.s.settings.get(`data_version:${f.adminId}`);
    expect(await syncUser(f.s, f.adminId, "manual")).toMatchObject({ status: "ok", inserted: 0 });
    expect(await read()).toEqual(first);
    // no row was written: the user's data version did not move
    expect(await f.s.settings.get(`data_version:${f.adminId}`)).toBe(version);
  });

  it("bank code: a row stored without one is written once when the bank sends it again with its code", async () => {
    const { fetchBank, repo } = await withAccount();
    const pay = (code?: Code) => mapTransaction({ ...coded("pay", "2026-10-01", "2500.00", "CRDT", "HUS-YHTYMÄ", code), status: "BOOK" })!;
    const codes = async () => (await repo.allTransactions()).map((t) => t.bankTxnCode);
    expect(await fetchBank([pay()])).toMatchObject({ inserted: 1, changed: 1 });
    expect(await codes()).toEqual([null]);
    expect(await fetchBank([pay(SALARY)])).toMatchObject({ inserted: 0, updated: 1, changed: 1 });
    expect(await codes()).toEqual(["PMNT-RCDT-SALA"]);
    expect(await fetchBank([pay(SALARY)])).toMatchObject({ inserted: 0, updated: 1, changed: 0 });
    // a code that changes is a change of the row, like any other field of the bank's
    expect(await fetchBank([pay({ code: "PMNT", sub_code: "RCDT-ESCT" })])).toMatchObject({ changed: 1 });
    expect(await codes()).toEqual(["PMNT-RCDT-ESCT"]);
  });
});

describe("the name of a merchant resolved across a longer history", () => {
  it("a short overlap with a different word order keeps the name, its rule and each row's own category", async () => {
    const { fetchBank, repo, s } = await withAccount();
    const payments = Array.from({ length: 7 }, (_, i) =>
      raw(addDays("2026-10-01", i), -3, i < 5 ? "ESIMERKKI AINO AILA" : "AINO AILA ESIMERKKI", { externalId: String(i) }));
    await fetchBank(payments);
    const before = await repo.transactionsOfAccount("chk");
    const name = before[0]!.merchant;
    expect(new Set(before.map((t) => t.merchant)).size).toBe(1);
    await repo.setMerchantRule(name, "shopping");
    await repo.setUserCategory(before.at(-1)!.id, "pets");
    await reprocess(repo, s.settings);
    const snapshot = async () => (await repo.transactionsOfAccount("chk")).map((t) => [t.id, t.merchant, t.category, t.categorySource]);
    const original = await snapshot();
    expect(original.filter((r) => r[2] === "shopping")).toHaveLength(6);
    expect(original.filter((r) => r[2] === "pets")).toHaveLength(1);
    for (const window of [payments.slice(-3), payments.slice(-1), [...payments].reverse()]) {
      expect(await fetchBank(window)).toMatchObject({ inserted: 0, changed: 0 });
      await reprocess(repo, s.settings);
      expect(await snapshot()).toEqual(original);
    }
  });

  it("applies the earlier merchant rule to a new row when the short window has a tie", async () => {
    const { fetchBank, repo, s } = await withAccount();
    const payments = Array.from({ length: 7 }, (_, i) =>
      raw(addDays("2026-10-01", i), -3, i < 5 ? "ESIMERKKI AINO AILA" : "AINO AILA ESIMERKKI", { externalId: String(i) }));
    await fetchBank(payments);
    const name = (await repo.transactionsOfAccount("chk"))[0]!.merchant;
    await repo.setMerchantRule(name, "transfer");
    const next = raw("2026-10-08", -3, "AINO AILA ESIMERKKI", { externalId: "new" });
    await fetchBank([payments.at(-1)!, next]);
    await reprocess(repo, s.settings);
    expect((await repo.transactionsOfAccount("chk")).find((t) => t.bookingDate === next.bookingDate))
      .toMatchObject({ merchant: name, category: "transfer", isTransfer: true });
  });

  it("keeps the established name when a new booking comes with its hold in the other word order", async () => {
    const { fetchBank, repo, s } = await withAccount();
    await fetchBank([raw("2026-10-01", -3, "ESIMERKKI AINO AILA", { externalId: "old" })]);
    const name = (await repo.transactionsOfAccount("chk"))[0]!.merchant;
    await repo.setMerchantRule(name, "transfer");
    const paid = raw("2026-10-08", -3, "AINO AILA ESIMERKKI", { externalId: "new" });
    expect(await fetchBank([paid, { ...paid, externalId: "hold", status: "pending" }])).toMatchObject({ replaced: 1 });
    await reprocess(repo, s.settings);
    expect((await repo.transactionsOfAccount("chk")).filter((r) => r.merchant === name && r.isTransfer)).toHaveLength(2);
  });

  it("updates a card envelope from fresh evidence, including a correction on its own row", async () => {
    const { fetchBank, repo } = await withAccount();
    const envelope = raw("2026-10-04", -20, "USD USA SAN FRANCISCO", { externalId: "x" });
    // The correction below changes both seller and amount. A payment reference identifies it.
    const paid = raw("2026-10-04", -20, "USD IRL DUBLIN EXAMPLECO", { externalId: "y", reference: "payment" });
    await fetchBank([envelope]);
    const id = (await repo.transactionsOfAccount("chk"))[0]!.id;
    const name = async () => (await repo.transactionsOfAccount("chk")).find((r) => r.id === id)!.merchant;
    await fetchBank([envelope, paid]);
    expect(await name()).toBe("Exampleco");
    await fetchBank([envelope, { ...paid, counterparty: "USD IRL DUBLIN TESTKAUPPA" }]);
    expect(await name()).toBe("Testkauppa");
    await fetchBank([envelope, { ...paid, amountCents: -4000 }]);
    expect(await name()).not.toBe("Testkauppa");
    expect(await name()).not.toBe("Exampleco");
    await fetchBank([{ ...envelope, amountCents: -4000 }, { ...paid, externalId: "z", amountCents: -4000 }]);
    expect(await name()).toBe("Exampleco");
    await fetchBank([{ ...envelope, amountCents: -4000, counterparty: "USD IRL DUBLIN TESTKAUPPA" }]);
    expect(await name()).toBe("Testkauppa");
  });

  it("still reads a corrected counterparty and a newly supplied payment text", async () => {
    const { fetchBank, repo } = await withAccount();
    const row = raw("2026-10-02", -14, "KAUPPA A", { externalId: "id" });
    await fetchBank([row]);
    await fetchBank([{ ...row, counterparty: "KAUPPA B" }]);
    expect((await repo.transactionsOfAccount("chk"))[0]!.merchant).toBe("Kauppa B");
    await fetchBank([{ ...row, counterparty: null, description: "KIOSKI" }]);
    expect((await repo.transactionsOfAccount("chk"))[0]!.merchant).not.toBe("Kauppa B");
  });
});

describe("rows in another currency", () => {
  const inCurrency = (currency: string, row: ReturnType<typeof ebRow>) => ({ ...row, transaction_amount: { currency, amount: row.transaction_amount.amount } });

  it("a fetch keeps them apart from the euro rows, and says nothing of rows it kept", async () => {
    const f = await connectedFeed();
    f.feed.rows = [
      ebRow("a", "2026-10-01", "10.00", "DBIT", "KAUPPA A"),
      inCurrency("SEK", ebRow("b", "2026-10-02", "500.00", "DBIT", "ICA STOCKHOLM")),
      inCurrency("SEK", ebRow("c", "2026-10-03", "80.00", "DBIT", "SJ AB")),
      inCurrency("USD", ebRow("d", "2026-10-04", "20.00", "DBIT", "AMAZON")),
    ];
    const r = await syncUser(f.s, f.adminId, "manual");
    expect(r).toMatchObject({ status: "ok", fetched: 1, inserted: 1, messages: [] });
    expect(await f.stored()).toEqual(["2026-10-01 booked -1000 Kauppa A"]);
    expect((await f.repo.foreignRowsOf([accountKey(f.chk)])).map((x) => `${x.currency} ${x.amountMinor}/${x.scale}`).sort()).toEqual(["SEK -50000/2", "SEK -8000/2", "USD -2000/2"]);
    // the same rows on the next run: still one euro row, no message
    expect((await syncUser(f.s, f.adminId, "manual")).messages).toEqual([]);
    expect(await f.stored()).toHaveLength(1);
  });

  it("counts a pending row in another currency in the note and does not keep it", async () => {
    const f = await connectedFeed();
    f.feed.rows = [ebRow("a", "2026-10-01", "10.00", "DBIT", "KAUPPA A"), inCurrency("NOK", ebRow("b", "2026-10-02", "99.00", "DBIT", "KIWI OSLO", "PDNG"))];
    expect((await syncUser(f.s, f.adminId, "manual")).messages).toEqual(["Käyttötili: ohitettu 1 rivi, jonka valuutta ei ole EUR (NOK)."]);
    expect(await f.repo.foreignRowsOf([accountKey(f.chk)])).toEqual([]);
  });
});

describe("an account entirely in another currency", () => {
  it("is asked for the whole history once, not on every run", async () => {
    const f = await connectedFeed();
    const sek = (ref: string, date: string) => ({ ...ebRow(ref, date, "500.00", "DBIT", "ICA STOCKHOLM"), transaction_amount: { currency: "SEK", amount: "500.00" } });
    // the first fetch, when the bank was linked, asked for the longest history
    expect(f.feed.fromDates[0]).toBe(addDays(f.s.today(), -f.s.instance.current.historyDays));
    f.feed.rows = [sek("a", "2026-10-01"), sek("b", "2026-10-02")];
    for (let run = 0; run < 2; run++) {
      expect((await syncUser(f.s, f.adminId, "manual")).messages).toEqual([]);
      // no euro row is stored, so the window comes from the last fetch: ten days before it
      expect(f.feed.fromDates.at(-1)).toBe(addDays(f.s.today(), -10));
    }
    expect(await f.stored()).toEqual([]);
    expect(await f.repo.foreignRowsOf([accountKey(f.chk)])).toHaveLength(2);
  });
});

describe("a card text of only currency, country and city", () => {
  it("takes the merchant of the same card's row of the same day and sum, also from an earlier import", async () => {
    const { fetchBank, rows } = await withAccount();
    await fetchBank([raw("2026-10-05", -20, null, { externalId: "a", description: "USD IRL DUBLIN EXAMPLECO" })]);
    await fetchBank([raw("2026-10-05", -20, null, { externalId: "b", description: "USD USA SAN FRANCISCO" }), raw("2026-10-06", -3, null, { externalId: "c", description: "USD USA SAN FRANCISCO" })]);
    expect(await rows()).toEqual([
      "2026-10-05 booked -2000 Exampleco enablebanking",
      "2026-10-05 booked -2000 Exampleco enablebanking",
      "2026-10-06 booked -300 Usd Usa San Francisco enablebanking",
    ]);
  });
});
