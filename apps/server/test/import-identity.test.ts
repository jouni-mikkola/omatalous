/** A file can overlap a linked account without every identical purchase being the same payment. */
import { describe, expect, it } from "vitest";
import { stableId } from "../src/platform/ids.ts";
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
