/** A personal export has the payment ids, but neither a bank response nor its private reference index. */
import { describe, expect, it } from "vitest";
import { foldCsvAccounts } from "../src/connectors/fold-accounts.ts";
import { ingestTransactions } from "../src/services/ingest.ts";
import { exportOf, importFile } from "./data-import-kit.ts";
import { setupApp } from "./helpers.ts";
import { raw, withAccount } from "./ingest-kit.ts";

const part = (euros: number, ref: string, day = "2026-10-08") =>
  raw(day, -euros, "ESIMERKKI", { externalId: "shared", reference: ref, description: "Osto " + ref });
const payments = [part(3, "a"), part(7, "b"), part(9, "c")];
const account = { id: "linked", connectionId: null, provider: "enablebanking", externalId: "v", identity: null, name: "Käyttötili", iban: "FI2112345600000785", currency: "EUR", type: "checking" } as const;

async function restore(order: "same" | "before" | "after", data = payments) {
  const a = await withAccount();
  await a.fetchBank(data);
  const old = await a.repo.transactionsOfAccount("chk");
  for (const row of old) await a.repo.setNote(row.id, "note " + row.reference, "2026-10-08T11:00:00Z");
  const file = await exportOf(a.admin);
  const b = await setupApp();
  const repo = b.s.finance(b.adminId);
  if (order === "before") await repo.upsertAccount(account);
  await importFile(b.admin, file);
  if (order === "after") {
    await repo.upsertAccount(account);
    expect(await foldCsvAccounts(repo)).toBe(1);
  }
  const id = order === "same" ? "chk" : account.id;
  const rows = () => repo.transactionsOfAccount(id);
  const read = async () => {
    const current = await rows();
    const notes = await repo.notesOf(current.map((r) => r.id));
    return current.map((r) => [r.id, r.bookingDate, r.amountCents, r.reference, notes.get(r.id)]);
  };
  const expected = await read();
  expect(expected).toHaveLength(data.length);
  expect(expected.map((r) => r[4]).sort()).toEqual(data.map((r) => "note " + r.reference).sort());
  return {
    ...b, expected, rows, read, repo,
    fetch: (entries: typeof data) => ingestTransactions(repo, id, entries, "enablebanking"),
    known: async () => (await b.db.all("SELECT id FROM transactions WHERE bank_reference_key IS NOT NULL AND user_id = ?", [b.adminId])).length,
  };
}

describe.each(["same", "before", "after"] as const)("a restored account, bank linked %s", (order) => {
  it("keeps every note and amount through a partial, reversed and repeated answer", async () => {
    const t = await restore(order);
    expect(await t.known()).toBe(0);
    for (const batch of [payments.slice(2), payments.toReversed(), payments.slice(1, 2), payments]) {
      const result = await t.fetch(batch);
      expect(await t.read()).toEqual(t.expected);
      expect(result).toMatchObject({ inserted: 0, updated: batch.length, changed: 0 });
    }
    expect(await t.known()).toBe(3);
  });

  it("does not overwrite a payment outside the date window when the id is reused", async () => {
    const data = [part(3, "a", "2026-09-10"), part(7, "b", "2026-09-11"), part(9, "c")];
    const t = await restore(order, data);
    expect(await t.fetch(data.slice(2))).toMatchObject({ inserted: 0 });
    expect(await t.read()).toEqual(t.expected);
    const fresh = part(8, "d", "2026-10-10");
    expect(await t.fetch([fresh])).toMatchObject({ inserted: 1 });
    expect(await t.fetch([fresh, ...data.toReversed()])).toMatchObject({ inserted: 0 });
    const now = await t.read();
    expect(now).toHaveLength(4);
    expect(now).toEqual(expect.arrayContaining(t.expected));
  });

  it("cannot give the only imported purchase to a new id for the same amount and reference", async () => {
    const original = payments[1]!;
    const t = await restore(order, [original]);
    const second = { ...original, externalId: "another" };
    expect(await t.fetch([second])).toMatchObject({ inserted: 1 });
    expect(await t.fetch([second, original])).toMatchObject({ inserted: 0 });
    const now = await t.read();
    expect(now).toHaveLength(2);
    expect(now).toEqual(expect.arrayContaining(t.expected));
    const keys = await t.db.all("SELECT DISTINCT bank_reference_key FROM transactions WHERE user_id = ?", [t.adminId]);
    expect(keys).toHaveLength(2);
  });

  it.each([true, false])("carries a restored hold when a booked price changes, with backfill %s", async (backfill) => {
    const held = { ...payments[1]!, status: "pending" as const };
    const t = await restore(order, [held]);
    await t.repo.setUserCategory(String(t.expected[0]![0]), "groceries");
    const final = [part(7.5, "b", "2026-10-09")];
    if (backfill) await ingestTransactions(t.repo, order === "same" ? "chk" : account.id, final, "enablebanking", { keepPending: true });
    await t.fetch(final);
    expect(await t.read()).toEqual([[expect.any(String), "2026-10-09", -750, "b", "note b"]]);
    expect((await t.rows())[0]).toMatchObject({ category: "groceries", categorySource: "user" });
  });

  it.each(["settled", "gone", "older", "backfill", "many"])("keeps a sparse hold when an earlier occurrence is %s", async (mode) => {
    const a = await withAccount();
    const held = { ...payments[1]!, status: "pending" as const };
    const position = mode === "many" ? 160 : 1;
    const earlier = Array.from({ length: position }, (_, i) => ({ ...part(i + 3, "a" + i), status: "pending" as const }));
    if (mode === "settled" || mode === "backfill") {
      await a.fetchBank([part(3, "a0"), ...earlier, held]);
    } else {
      await a.fetchBank([...earlier, held]);
      await a.fetchBank([held]);
    }
    const hold = (await a.repo.pendingRows("chk"))[0]!;
    expect(hold.reference).toBe("b");
    await a.repo.setUserCategory(hold.id, "groceries");
    await a.repo.setNote(hold.id, "hold", "2026-10-08T11:00:00Z");
    const file = await exportOf(a.admin);
    const saved = file.transactions.find((r: { id: string }) => r.id === hold.id);
    expect(saved.import_ordinal).toBe(position);
    if (mode === "older") {
      delete saved.import_ordinal;
      delete saved.import_account_id;
    }
    const b = await setupApp();
    const repo = b.s.finance(b.adminId);
    if (order === "before") await repo.upsertAccount(account);
    await importFile(b.admin, file);
    if (order === "after") {
      await repo.upsertAccount(account);
      await foldCsvAccounts(repo);
    }
    const id = order === "same" ? "chk" : account.id;
    const final = [part(7.5, "b", "2026-10-09")];
    if (mode === "backfill") await ingestTransactions(repo, id, final, "enablebanking", { keepPending: true });
    await ingestTransactions(repo, id, final, "enablebanking");
    expect(await repo.pendingRows(id)).toHaveLength(0);
    const now = await repo.transactionsOfAccount(id);
    expect(now).toHaveLength(file.transactions.length);
    const chosen = now.find((r) => r.reference === "b")!;
    expect(chosen).toMatchObject({ amountCents: -750, category: "groceries", categorySource: "user" });
    expect((await repo.notesOf([chosen.id])).get(chosen.id)).toBe("hold");
  });

  it.each([
    { price: 900, initial: "c", final: { reference: "c" } },
    { price: 950, initial: "c", final: { reference: "c" } },
    { price: 950, initial: null, final: { reference: "c" } },
    { price: 950, initial: "c", final: { reference: null } },
    { price: 950, initial: null, final: { reference: null, description: "Purchase", identityDescription: "Osto c" } },
    { price: 950, initial: "c", final: { reference: null, description: "Purchase", alternateDescription: "Osto c" } },
  ])("keeps a sparse occurrence after two file twins, $initial to $final at $price", async ({ price, initial, final }) => {
    const third = { ...payments[2]!, reference: initial };
    const a = await withAccount();
    await a.importCsv(payments.slice(0, 2).map((r) => ({ ...r, externalId: null })));
    expect(await a.fetchBank([...payments.slice(0, 2), third])).toMatchObject({ skipped: 2, inserted: 1 });
    const file = await exportOf(a.admin);
    const b = await setupApp();
    const repo = b.s.finance(b.adminId);
    if (order === "before") await repo.upsertAccount(account);
    await importFile(b.admin, file);
    if (order === "after") {
      await repo.upsertAccount(account);
      await foldCsvAccounts(repo);
    }
    const id = order === "same" ? "chk" : account.id;
    const before = await repo.transactionsOfAccount(id);
    expect(before).toHaveLength(3);
    const result = await ingestTransactions(repo, id, [{ ...third, ...final, amountCents: -price }], "enablebanking");
    expect(result.inserted).toBe(0);
    const now = await repo.transactionsOfAccount(id);
    expect(now.map((r) => r.id)).toEqual(before.map((r) => r.id));
    expect(now.reduce((sum, r) => sum + r.amountCents, 0)).toEqual(-1000 - price);
  });

  it.each([0, 1, 2])("uses consecutive narrow windows when file twin %i left a hole", async (twin) => {
    const data = [part(3, "a", "2026-10-03"), part(7, "b", "2026-10-07"), part(9, "c")];
    const a = await withAccount();
    await a.importCsv([{ ...data[twin]!, externalId: null }]);
    expect(await a.fetchBank(data)).toMatchObject({ skipped: 1, inserted: 2 });
    const file = await exportOf(a.admin);
    const b = await setupApp();
    const repo = b.s.finance(b.adminId);
    if (order === "before") await repo.upsertAccount(account);
    await importFile(b.admin, file);
    if (order === "after") {
      await repo.upsertAccount(account);
      await foldCsvAccounts(repo);
    }
    const id = order === "same" ? "chk" : account.id;
    for (const r of data.filter((_, n) => n !== twin)) {
      expect(await ingestTransactions(repo, id, [r], "enablebanking")).toMatchObject({ inserted: 0 });
    }
    const now = await repo.transactionsOfAccount(id);
    expect(now).toHaveLength(3);
    expect(now.reduce((sum, r) => sum + r.amountCents, 0)).toEqual(-1900);
  });

  it("keeps a second restore after the local account id changed", async () => {
    const t = await restore(order);
    await t.fetch(payments);
    const b = await setupApp();
    const repo = b.s.finance(b.adminId);
    await repo.upsertAccount({ ...account, id: "another" });
    await importFile(b.admin, await exportOf(t.admin));
    const result = await ingestTransactions(repo, "another", payments.toReversed(), "enablebanking");
    expect(result).toMatchObject({ inserted: 0, updated: 3 });
    expect(await repo.transactionsOfAccount("another")).toHaveLength(3);
  });

  it("preserves evidence when an unrelated pending change rewrites a transferred hold", async () => {
    const held = { ...payments[1]!, status: "pending" as const };
    const t = await restore(order, [held]);
    await t.repo.setUserCategory(String(t.expected[0]![0]), "groceries");
    const another = { ...part(4, "d"), externalId: "another" };
    await t.fetch([held, { ...another, status: "pending" }]);
    const b = await setupApp();
    const repo = b.s.finance(b.adminId);
    await repo.upsertAccount({ ...account, id: "again" });
    await importFile(b.admin, await exportOf(t.admin));
    await ingestTransactions(repo, "again", [part(7.5, "b", "2026-10-09"), another], "enablebanking");
    const now = await repo.transactionsOfAccount("again");
    expect(now).toHaveLength(2);
    const chosen = now.find((r) => r.reference === "b")!;
    expect(chosen).toMatchObject({ amountCents: -750, category: "groceries", categorySource: "user" });
    expect((await repo.notesOf([chosen.id])).get(chosen.id)).toBe("note b");
  });

  it("does not turn a missing origin in an earlier transfer into a verified one", async () => {
    const t = await restore(order);
    await t.db.run("UPDATE transactions SET import_account_id = NULL, import_payment_id = NULL");
    const b = await setupApp();
    const repo = b.s.finance(b.adminId);
    await repo.upsertAccount({ ...account, id: "new" });
    await importFile(b.admin, await exportOf(t.admin));
    expect(await ingestTransactions(repo, "new", payments, "enablebanking")).toMatchObject({ inserted: 0 });
    expect(await repo.transactionsOfAccount("new")).toHaveLength(3);
  });

  it("reconciles an older imported history lacking the original id columns", async () => {
    const t = await restore(order);
    await t.db.run("UPDATE transactions SET import_account_id = NULL, import_payment_id = NULL");
    await t.fetch(payments.slice(2));
    expect(await t.read()).toEqual(t.expected);
    await t.fetch(payments.toReversed());
    expect(await t.read()).toEqual(t.expected);
  });

  it("still counts a different bank id alongside identical amounts on a full answer", async () => {
    const t = await restore(order);
    const second = { ...payments[1]!, externalId: "other" };
    expect(await t.fetch([second, ...payments])).toMatchObject({ inserted: 1 });
    expect(await t.fetch([second])).toMatchObject({ inserted: 0 });
    const now = await t.read();
    expect(now).toHaveLength(4);
    expect(now).toEqual(expect.arrayContaining(t.expected));
  });

  it("can correct one price and still count two otherwise identical purchases", async () => {
    const t = await restore(order);
    const edited = { ...payments[2]!, amountCents: -950 };
    await t.fetch([edited]);
    const expected = t.expected.map(([id, date, amount, ref, note]) => [id, date, ref === "c" ? -950 : amount, ref, note]);
    expect(await t.read()).toEqual(expected);
    expect(await t.fetch([edited, edited])).toMatchObject({ inserted: 1 });
    expect(await t.fetch([edited, edited])).toMatchObject({ inserted: 0 });
    const now = await t.read();
    expect(now).toHaveLength(4);
    expect(now).toEqual(expect.arrayContaining(expected));
  });
});
