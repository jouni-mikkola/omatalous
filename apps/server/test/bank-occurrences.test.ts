import { addDays } from "@banking/core";
import { describe, expect, it } from "vitest";
import { ingestTransactions } from "../src/services/ingest.ts";
import { raw, withAccount } from "./ingest-kit.ts";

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
