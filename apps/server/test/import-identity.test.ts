/** A file can overlap a linked account without every identical purchase being the same payment. */
import { describe, expect, it } from "vitest";
import { stableId } from "../src/platform/ids.ts";
import { bankReferenceKey } from "../src/services/bank-occurrences.ts";
import { ingestTransactions } from "../src/services/ingest.ts";
import { exportOf, importFile } from "./data-import-kit.ts";
import { setupApp } from "./helpers.ts";
import { raw, withAccount } from "./ingest-kit.ts";

const sale = (key: string, field = "entry_reference", cents = -700) =>
  raw("2026-10-08", cents / 100, "ESIMERKKI", { externalId: key, description: "Osto", reference: "ref", raw: { [field]: key } });

async function exporting(rows: ReturnType<typeof sale>[]) {
  const t = await withAccount();
  await t.fetchBank(rows);
  const a = { id: stableId("chk|booked|x|file-entry|0") };
  await t.repo.setNote(a.id, "note", "2026-10-09T10:00:00Z");
  await t.repo.setUserCategory(a.id, "groceries");
  const file = await exportOf(t.admin);
  expect(JSON.stringify(file)).not.toContain("file-entry");
  expect(JSON.stringify(file)).not.toContain("bank_reference_key");
  return file;
}

async function receiving(account: string, rows: ReturnType<typeof sale>[]) {
  const t = await setupApp();
  const repo = t.s.finance(t.adminId);
  await repo.upsertAccount({ id: account, connectionId: null, provider: "enablebanking", externalId: "linked", identity: null, name: "Käyttötili", iban: "FI2112345600000785", currency: "EUR", type: "checking" });
  const fetch = (data: typeof rows) => ingestTransactions(repo, account, data, "enablebanking");
  await fetch(rows);
  return { ...t, repo, fetch, rows: () => repo.transactionsOfAccount(account) };
}

describe.each(["chk", "linked"])("import alongside account %s", (account) => {
  it.each(["entry_reference", "transaction_id"])("keeps a second payment when %s differs, including after a repeat", async (field) => {
    const a = sale("file-entry", field);
    const b = sale("local-entry", field);
    const file = await exporting([a]);
    const t = await receiving(account, [b]);
    const existing = (await t.rows())[0]!.id;
    const verify = async () => {
      const now = await t.rows();
      expect(now).toHaveLength(2);
      expect(now.reduce((sum, r) => sum + r.amountCents, 0)).toBe(-1400);
      const added = now.find((r) => r.id !== existing)!;
      expect(added).toMatchObject({ category: "groceries", categorySource: "user" });
      expect([...(await t.repo.notesOf([existing, added.id])).entries()]).toEqual([[added.id, "note"]]);
    };
    await importFile(t.admin, file);
    await verify();
    await importFile(t.admin, file);
    await verify();
    await t.fetch([b, a]);
    await verify();
  });

  it("checks a local bank key created before the origin fields existed", async () => {
    const file = await exporting([sale("file-entry")]);
    const t = await receiving(account, [sale("local-entry")]);
    await t.db.run("UPDATE transactions SET import_account_id = NULL, import_ordinal = NULL");
    await importFile(t.admin, file);
    await importFile(t.admin, file);
    expect(await t.rows()).toHaveLength(2);
  });

  it("keeps a second payment from an older file written before the origin fields", async () => {
    const file = await exporting([sale("file-entry")]);
    delete file.transactions[0].import_account_id;
    const t = await receiving(account, [sale("local-entry")]);
    await importFile(t.admin, file);
    await importFile(t.admin, file);
    expect(await t.rows()).toHaveLength(2);
  });

  it("matches an older transfer across a change of account id and a blank primary bank field", async () => {
    const a = sale("file-entry", "transaction_id");
    const file = await exporting([a]);
    delete file.transactions[0].import_account_id;
    const t = await receiving(account, [sale("local-entry"), { ...a, raw: { entry_reference: "  ", transaction_id: a.externalId } }]);
    await importFile(t.admin, file);
    expect(await t.rows()).toHaveLength(2);
    const original = stableId(account + "|booked|x|file-entry|0");
    expect((await t.repo.notesOf([original])).get(original)).toBe("note");
  });

  it("keeps notes on their original occurrences regardless of file order", async () => {
    const a = sale("file-entry");
    const file = await exporting([a, a]);
    file.transactions.sort((x: { import_ordinal?: number }, y: { import_ordinal?: number }) => (y.import_ordinal ?? 0) - (x.import_ordinal ?? 0));
    const t = await receiving(account, [a, a]);
    await importFile(t.admin, file);
    expect(await t.rows()).toHaveLength(2);
    const original = stableId(account + "|booked|x|file-entry|0");
    expect((await t.repo.notesOf([original])).get(original)).toBe("note");
  });

  it("uses the proved payment before a neighbour with the same fields", async () => {
    const a = sale("file-entry");
    const b = sale("local-entry");
    const file = await exporting([a]);
    const t = await receiving(account, [b, a]);
    const ids = await t.rows();
    const original = ids.find((r) => r.id === stableId(account + "|booked|x|file-entry|0"))!;
    await importFile(t.admin, file);
    expect(await t.rows()).toHaveLength(2);
    expect([...(await t.repo.notesOf(ids.map((r) => r.id))).entries()]).toEqual([[original.id, "note"]]);
  });

  it("retains a one-to-one fallback for an earlier transfer with no raw response", async () => {
    const a = sale("file-entry");
    const file = await exporting([a]);
    const t = await receiving(account, [{ ...a, raw: undefined }]);
    await importFile(t.admin, file);
    await importFile(t.admin, file);
    expect(await t.rows()).toHaveLength(1);
  });

  it("recognises repeated bank ids already present before the ordinal column", async () => {
    const a = sale("file-entry");
    const file = await exporting([a, a, a]);
    for (const r of file.transactions) delete r.import_ordinal;
    const t = await receiving(account, [a, a, a]);
    await t.db.run("UPDATE transactions SET import_ordinal = NULL");
    await importFile(t.admin, file);
    expect(await t.rows()).toHaveLength(3);
    const original = stableId(account + "|booked|x|file-entry|0");
    expect((await t.repo.notesOf([original])).get(original)).toBe("note");
  });

  it("matches the bank payment before an older row with identical content", async () => {
    const a = sale("file-entry");
    const file = await exporting([a]);
    const legacy = { ...file.transactions[0], id: "unrelated-row", source: "csv", import_account_id: undefined };
    file.transactions.unshift(legacy);
    const t = await receiving(account, [a]);
    await importFile(t.admin, file);
    expect(await t.rows()).toHaveLength(2);
    const original = stableId(account + "|booked|x|file-entry|0");
    expect((await t.repo.notesOf([original])).get(original)).toBe("note");
  });

  it("does not merge two occurrences of the same reference into one", async () => {
    const a = sale("file-entry");
    const file = await exporting([a, a]);
    const t = await receiving(account, [a]);
    await importFile(t.admin, file);
    await importFile(t.admin, file);
    expect(await t.rows()).toHaveLength(2);
    expect((await t.fetch([a, a])).inserted).toBe(0);
    expect(await t.rows()).toHaveLength(2);
  });
});

const payment = (ref: string, extra: Partial<ReturnType<typeof sale>> = {}) => ({ ...sale("shared"), description: "Osto " + ref, reference: ref, ...extra });
const buyA = payment("a", { amountCents: -300 });
const buyB = payment("b");
const cardA = payment("c", { payingCard: "1234" });
const cardB = payment("c", { payingCard: "5678" });
const dayA = payment("d", { purchaseDate: "2026-10-04" });
const dayB = payment("d", { purchaseDate: "2026-10-06" });

describe.each(["chk", "linked"])("overlapping history with reused bank keys, account %s", (account) => {
  it.each([
    { title: "order", fileRows: [buyA, buyB], local: [buyB, buyA], order: [1, 0] },
    { title: "subset", fileRows: [buyB], local: [buyA, buyB], order: [1] },
    { title: "cards", fileRows: [cardA, cardB], local: [cardB, cardA], order: [1, 0] },
    { title: "purchase days", fileRows: [dayA, dayB], local: [dayB, dayA], order: [1, 0] },
    { title: "changed price", fileRows: [buyA], local: [{ ...buyA, amountCents: -350 }], order: [0] },
    { title: "corrected description", fileRows: [{ ...buyA, description: "O s t o  A" }], local: [buyA], order: [0] },
  ])("matches $title by payment evidence and keeps the local amounts", async ({ fileRows, local, order }) => {
    const a = await withAccount();
    await a.fetchBank(fileRows);
    for (let n = 0; n < fileRows.length; n++) await a.repo.setNote(stableId("chk|booked|x|shared|" + n), "note " + n, "2026-10-09T10:00:00Z");
    const file = await exportOf(a.admin);
    const t = await receiving(account, local);
    for (let pass = 0; pass < 2; pass++) {
      await importFile(t.admin, file);
      const now = await t.rows();
      expect(now).toHaveLength(local.length);
      expect(now.reduce((sum, r) => sum + r.amountCents, 0)).toEqual(local.reduce((sum, r) => sum + r.amountCents, 0));
      const notes = await t.repo.notesOf(now.map((r) => r.id));
      for (const [n, pos] of order.entries()) expect(notes.get(stableId(account + "|booked|x|shared|" + pos))).toBe("note " + n);
    }
  });

  it.each([
    { title: "different payment", row: buyB, existing: buyA },
    { title: "debit and refund", row: buyA, existing: { ...buyA, amountCents: 300 } },
    { title: "another booking date", row: buyA, existing: { ...buyA, bookingDate: "2026-10-09" } },
    { title: "another card", row: cardA, existing: cardB },
    { title: "another purchase day", row: dayA, existing: dayB },
  ])("retains a second first occurrence for $title", async ({ row, existing }) => {
    const a = await withAccount();
    await a.fetchBank([row]);
    await a.repo.setNote(stableId("chk|booked|x|shared|0"), "new", "2026-10-09T10:00:00Z");
    const file = await exportOf(a.admin);
    const t = await receiving(account, [existing]);
    const old = (await t.rows())[0]!.id;
    for (let pass = 0; pass < 2; pass++) {
      await importFile(t.admin, file);
      const now = await t.rows();
      expect(now).toHaveLength(2);
      const added = now.find((r) => r.id !== old)!;
      expect([...(await t.repo.notesOf([old, added.id])).entries()]).toEqual([[added.id, "new"]]);
      expect((await t.fetch([existing, row])).inserted).toBe(0);
    }
  });
});

describe.each(["chk", "linked"])("gaps and successive transfers, account %s", (account) => {
  it.each([false, true])("preserves a payment after two file twins, older file %s", async (legacy) => {
    const a = await withAccount();
    const c = payment("c", { amountCents: -900 });
    await a.importCsv([buyA, buyB].map((r) => ({ ...r, externalId: null, raw: undefined })));
    expect((await a.fetchBank([buyA, buyB, c])).skipped).toBe(2);
    const fid = stableId("chk|booked|x|shared|2");
    await a.repo.setNote(fid, "note c", "2026-10-09T10:00:00Z");
    const file = await exportOf(a.admin);
    if (legacy) for (const row of file.transactions) {
      delete row.import_account_id;
      delete row.import_ordinal;
    }
    const t = await receiving(account, [{ ...c, amountCents: -950 }]);
    const old = (await t.rows())[0]!.id;
    for (let pass = 0; pass < 2; pass++) {
      await importFile(t.admin, file);
      const now = await t.rows();
      expect(now).toHaveLength(3);
      expect(now.reduce((sum, r) => sum + r.amountCents, 0)).toBe(-1950);
      expect((await t.repo.notesOf([old])).get(old)).toBe("note c");
    }
  });

  it("uses every sparse copy as evidence on the first fetch", async () => {
    const t = await receiving(account, []);
    const twins = [payment("x", { amountCents: -100 }), payment("y", { amountCents: -200 })];
    for (const purchase of [buyA, buyB]) {
      const a = await withAccount();
      await a.importCsv(twins.map((r) => ({ ...r, externalId: null, raw: undefined })));
      expect((await a.fetchBank([...twins, purchase])).skipped).toBe(2);
      await importFile(t.admin, await exportOf(a.admin));
    }
    expect(await t.rows()).toHaveLength(4);
    expect((await t.fetch([buyB])).inserted).toBe(0);
    expect((await t.fetch([buyA, buyB])).inserted).toBe(0);
    const now = await t.rows();
    expect(now).toHaveLength(4);
    expect(now.reduce((sum, r) => sum + r.amountCents, 0)).toBe(-1300);
  });

  it("does not claim another series with the same visible fields", async () => {
    const a = await withAccount();
    const b = await withAccount();
    const t = await receiving(account, []);
    const other = { ...buyB, externalId: "another", raw: { entry_reference: "another" } };
    await a.fetchBank([buyA, other]);
    await b.fetchBank([buyB]);
    for (const source of [a, b]) await importFile(t.admin, await exportOf(source.admin));
    expect(await t.rows()).toHaveLength(3);
    expect((await t.fetch([buyB])).inserted).toBe(0);
    expect((await t.fetch([buyB, other, buyA])).inserted).toBe(0);
    expect((await t.rows()).reduce((sum, r) => sum + r.amountCents, 0)).toBe(-1700);
  });

  it.each([false, true])("uses a newer file to connect an older file's separate positions (reverse %s)", async (reverse) => {
    const source = await withAccount();
    await source.fetchBank([buyA, buyB]);
    const old = await exportOf(source.admin);
    for (const row of old.transactions) {
      delete row.import_account_id;
      delete row.import_first_id;
      delete row.import_ordinal;
    }
    const recent = await withAccount();
    await recent.fetchBank(reverse ? [buyB, buyA] : [buyA, buyB]);
    const target = await receiving(account, []);
    await importFile(target.admin, old);
    await importFile(target.admin, await exportOf(recent.admin));
    expect(await target.rows()).toHaveLength(2);
    expect((await target.fetch([buyB, buyA])).inserted).toBe(0);
    expect((await target.rows()).reduce((sum, r) => sum + r.amountCents, 0)).toBe(-1000);
  });

  it.each([false, true])("limits gaps instead of the length of a legacy series, resumed %s", async (resumed) => {
    const all = Array.from({ length: 135 }, (_, n) => payment(String(n), { amountCents: -100 - n }));
    const source = await withAccount();
    await source.fetchBank(all);
    await source.db.run("UPDATE transactions SET bank_reference_key = NULL, import_account_id = NULL, import_ordinal = NULL, import_first_id = NULL WHERE import_ordinal >= ?", [resumed ? all.length - 1 : 0]);
    expect(await source.repo.fillBankReferences("enablebanking", bankReferenceKey)).toBe(resumed ? 1 : all.length);
    expect(await source.repo.fillBankReferences("enablebanking", bankReferenceKey)).toBe(0);
    const partial = await withAccount();
    await partial.fetchBank(all.slice(-1));
    const target = await receiving(account, []);
    await importFile(target.admin, await exportOf(partial.admin));
    await importFile(target.admin, await exportOf(source.admin));
    expect(await target.rows()).toHaveLength(all.length);
    expect((await target.fetch(all.toReversed())).inserted).toBe(0);
  });

  it.each([false, true])("never certifies the current account from a content match on upgrade (legacy columns %s)", async (noHistory) => {
    const source = await withAccount();
    await source.fetchBank([buyA, buyB]);
    const file = await exportOf(source.admin);
    for (const row of file.transactions) {
      delete row.import_account_id;
      delete row.import_first_id;
      delete row.import_ordinal;
    }
    const moved = await receiving("middle", []);
    await importFile(moved.admin, file);
    const previous = await receiving("other", []);
    await importFile(previous.admin, await exportOf(moved.admin));
    expect((await previous.fetch([buyB, buyA])).inserted).toBe(0);
    const fresh = [buyA, buyB].map((r) => ({ ...r, balanceAfterCents: 500 }));
    expect((await previous.fetch(fresh)).inserted).toBe(0);
    if (noHistory) await previous.db.run("UPDATE transactions SET bank_reference_key = NULL, import_account_hint = NULL");
    expect(await previous.repo.fillBankReferences("enablebanking", bankReferenceKey)).toBe(noHistory ? 2 : 0);
    expect(await previous.repo.fillBankReferences("enablebanking", bankReferenceKey)).toBe(0);
    const next = await exportOf(previous.admin);
    for (const row of next.transactions) {
      expect(row.import_account_id).toBeUndefined();
      expect(row.import_first_id).toBeUndefined();
    }
    const target = await receiving(account, []);
    await importFile(target.admin, next);
    expect((await target.fetch(fresh)).inserted).toBe(0);
    expect((await target.rows()).reduce((sum, r) => sum + r.amountCents, 0)).toBe(-1000);
  });

  it.each(["backfill", "same response", "new balance", "local match"])("exports a recovered series before another fetch (%s)", async (mode) => {
    const source = await withAccount();
    await source.fetchBank([buyA, buyB]);
    const onlyB = await withAccount();
    await onlyB.fetchBank([buyB]);
    let second;
    if (mode === "backfill") {
      await source.db.run("UPDATE transactions SET import_first_id = NULL");
      expect(await source.repo.fillBankReferences("enablebanking", bankReferenceKey)).toBe(2);
      expect(await source.repo.fillBankReferences("enablebanking", bankReferenceKey)).toBe(0);
      second = await exportOf(source.admin);
    } else {
      const legacy = await exportOf(source.admin);
      for (const row of legacy.transactions) {
        delete row.import_account_id;
        delete row.import_ordinal;
        delete row.import_first_id;
      }
      const restored = await receiving(account, mode === "local match" ? [buyA] : []);
      await importFile(restored.admin, legacy);
      if (mode !== "local match") {
        const response = [buyA, buyB].map((r) => mode === "new balance" ? { ...r, balanceAfterCents: 500 } : r);
        expect((await restored.fetch(response)).inserted).toBe(0);
      }
      second = await exportOf(restored.admin);
    }
    const b = second.transactions.find((r: { reference: string }) => r.reference === "b");
    expect(b).toMatchObject({ import_ordinal: 1, import_first_id: stableId("chk|booked|x|shared|0") });
    const target = await receiving(account, []);
    await importFile(target.admin, await exportOf(onlyB.admin));
    await importFile(target.admin, second);
    expect(await target.rows()).toHaveLength(2);
    expect((await target.fetch([buyB, buyA])).inserted).toBe(0);
    expect((await target.rows()).reduce((sum, r) => sum + r.amountCents, 0)).toBe(-1000);
  });

  it("accepts an earlier payment added in the second file", async () => {
    const a = await withAccount();
    const b = await withAccount();
    const t = await receiving(account, []);
    await a.fetchBank([buyB]);
    await b.fetchBank([buyA, buyB]);
    const files = [await exportOf(a.admin), await exportOf(b.admin)];
    for (let pass = 0; pass < 2; pass++) {
      for (const file of files) await importFile(t.admin, file);
      expect(await t.rows()).toHaveLength(2);
      expect((await t.fetch([buyB, buyA])).inserted).toBe(0);
    }
    expect((await t.rows()).reduce((sum, r) => sum + r.amountCents, 0)).toBe(-1000);
  });

  it.each(["separate", "reversed", "subset"])("uses the evidence across two files before linking the bank (%s)", async (mode) => {
    const a = await withAccount();
    const b = await withAccount();
    const t = await receiving(account, []);
    await a.fetchBank(mode === "separate" ? [buyA] : [buyA, buyB]);
    await b.fetchBank(mode === "reversed" ? [buyB, buyA] : [buyB]);
    await b.repo.setNote(stableId("chk|booked|x|shared|0"), "note b", "2026-10-09T10:00:00Z");
    const files = [await exportOf(a.admin), await exportOf(b.admin)];
    const verify = async () => {
      const now = await t.rows();
      expect(now).toHaveLength(2);
      expect(now.reduce((sum, r) => sum + r.amountCents, 0)).toBe(-1000);
      const second = now.find((r) => r.reference === "b")!;
      expect([...(await t.repo.notesOf(now.map((r) => r.id))).entries()]).toEqual([[second.id, "note b"]]);
    };
    for (let pass = 0; pass < 2; pass++) {
      for (const file of files) await importFile(t.admin, file);
      await verify();
      if (pass) expect((await t.fetch([buyB, buyA])).inserted).toBe(0);
    }
    await verify();
  });
});
