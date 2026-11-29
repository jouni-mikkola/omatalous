/**
 * The user's note on a row (transaction_notes): set, cleared, kept apart per user, searched, and carried to the row
 * that takes over when a pending row is booked or an account is merged into another.
 */
import type { RawTransaction } from "@banking/core";
import { describe, expect, it } from "vitest";
import { ingestTransactions } from "../src/services/ingest.ts";
import { setupApp } from "./helpers.ts";

const NOTED_AT = "2026-10-09T10:00:00.000Z";
const account = (id: string, name: string) =>
  ({ id, connectionId: null, provider: "csv", externalId: null, identity: null, name, bankName: name, holder: "Matti Meikalainen", iban: null, currency: "EUR", type: "checking" }) as never;

async function setup() {
  const app = await setupApp();
  const { db, s, adminId } = app;
  const eero = await app.member("eero", "Eero");
  await s.finance(adminId).upsertAccount(account("a-one", "Yksi"));
  await s.finance(adminId).upsertAccount(account("a-two", "Kaksi"));
  await s.finance(eero.id).upsertAccount(account("e-one", "Eeron"));
  const tx = (id: string, userId: string, accountId: string, o: { status?: string; counterparty?: string } = {}) =>
    db.run(
      `INSERT INTO transactions (id, user_id, account_id, booking_date, amount_cents, currency, status, counterparty, merchant, category, category_source, is_transfer, source, imported_at)
       VALUES (?, ?, ?, '2026-10-01', -850, 'EUR', ?, ?, ?, 'other', 'default', 0, 'csv', ?)`,
      [id, userId, accountId, o.status ?? "booked", o.counterparty ?? "KAHVILA", o.counterparty ?? "KAHVILA", NOTED_AT],
    );
  const notes = async () => (await db.all<{ transaction_id: string; note: string }>("SELECT transaction_id, note FROM transaction_notes ORDER BY transaction_id")).map((r) => `${r.transaction_id}:${r.note}`);
  return { ...app, eero, tx, notes };
}

describe("a note on a row", () => {
  it("is set, replaced and cleared, and only on a row of the user's own", async () => {
    const { s, adminId, eero, tx, notes } = await setup();
    await tx("t1", adminId, "a-one");
    await tx("e1", eero.id, "e-one");
    const repo = s.finance(adminId);
    expect(await repo.setNote("t1", "Varaus", NOTED_AT)).toBe(true);
    expect(await repo.setNote("t1", "Lahja", NOTED_AT)).toBe(true);
    expect(await notes()).toEqual(["t1:Lahja"]);
    // another member's row, and a row that is not there: refused, nothing written
    expect(await repo.setNote("e1", "Salainen", NOTED_AT)).toBe(false);
    expect(await repo.setNote("none", "X", NOTED_AT)).toBe(false);
    expect(await notes()).toEqual(["t1:Lahja"]);
    // another user's note on the same row id is not read, and clearing it does not touch the first
    expect([...(await s.finance(eero.id).notesOf(["t1"])).keys()]).toEqual([]);
    expect(await s.finance(eero.id).setNote("t1", null, NOTED_AT)).toBe(false);
    expect(await notes()).toEqual(["t1:Lahja"]);
    expect(await repo.setNote("t1", null, NOTED_AT)).toBe(true);
    expect(await notes()).toEqual([]);
  });

  it("is found by search, folded as the bank's text is, and carried in the list answer", async () => {
    const { adminId, tx, admin } = await setup();
    await tx("t1", adminId, "a-one");
    await tx("t2", adminId, "a-one", { counterparty: "TOINEN" });
    expect((await admin.call("PUT", "/api/transactions/t1/note", { note: "  Päiväkodin maksu  " })).body).toEqual({ note: "Päiväkodin maksu" });
    const found = (await admin.call("GET", "/api/transactions?q=paivakodin")).body;
    expect(found.items.map((t: { id: string; note?: string }) => [t.id, t.note])).toEqual([["t1", "Päiväkodin maksu"]]);
    expect((await admin.call("PUT", "/api/transactions/t1/note", { note: "x".repeat(201) })).status).toBe(400);
    expect((await admin.call("PUT", "/api/transactions/nope/note", { note: "x" })).status).toBe(404);
    expect((await admin.call("PUT", "/api/transactions/t1/note", { note: "  " })).body).toEqual({ note: null });
  });

  it("moves to the booked row that replaces its pending row", async () => {
    const { s, adminId, notes } = await setup();
    const repo = s.finance(adminId);
    const raw = (extra: Partial<RawTransaction>): RawTransaction => ({
      externalId: null, bookingDate: "2026-10-08", valueDate: null, amountCents: -850, currency: "EUR", status: "pending", counterparty: "ESPRESSO HOUSE", counterpartyIban: null, description: "KORTTIOSTO", reference: null, mcc: null, ...extra,
    });
    await ingestTransactions(repo, "a-one", [raw({})], "enablebanking");
    const [pending] = await repo.transactionsOfAccount("a-one");
    await repo.setNote(pending!.id, "Varaus", NOTED_AT);
    // the same pending row sent again is deleted and written again: the note stays
    await ingestTransactions(repo, "a-one", [raw({ description: "KORTTIOSTO 2" })], "enablebanking");
    expect(await notes()).toHaveLength(1);
    await ingestTransactions(repo, "a-one", [raw({ status: "booked", externalId: "b1", bookingDate: "2026-10-09" })], "enablebanking");
    const [booked] = await repo.transactionsOfAccount("a-one");
    expect(booked).toMatchObject({ status: "booked" });
    expect(await notes()).toEqual([`${booked!.id}:Varaus`]);
  });

  it("follows its row when an account is merged into another, renamed or a copy of a kept row", async () => {
    const { s, db, adminId, tx, notes } = await setup();
    const repo = s.finance(adminId);
    await tx("moved", adminId, "a-one");
    await tx("copy", adminId, "a-one");
    await tx("kept", adminId, "a-two");
    await tx("plain", adminId, "a-one");
    await repo.setNote("moved", "Siirretty", NOTED_AT);
    await repo.setNote("copy", "Kopion", NOTED_AT);
    await repo.setNote("plain", "Sama", NOTED_AT);
    const two = [{ amountCents: -500, category: "groceries" }, { amountCents: -350, category: "home" }];
    await repo.replaceTransactionParts("moved", two);
    await repo.replaceTransactionParts("copy", two);
    // "moved" gets a new id; "copy" is the file copy of "kept", which has no note of its own
    await repo.mergeAccountInto("a-one", "a-two", new Map([["moved", "moved-new"], ["copy", "kept"]]));
    expect(await notes()).toEqual(["kept:Kopion", "moved-new:Siirretty", "plain:Sama"]);
    const parts = (await db.all<{ transaction_id: string }>("SELECT transaction_id FROM transaction_parts ORDER BY transaction_id")).map((r) => r.transaction_id);
    expect(parts).toEqual(["kept", "kept", "moved-new", "moved-new"]);
  });
});
