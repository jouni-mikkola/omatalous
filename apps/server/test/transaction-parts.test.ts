/**
 * A row split between categories (ADR 0032): the parts are the user's own, bounded where they are saved, and a sync
 * never writes them. Read as rows by core `expandParts` (packages/core/test/transaction-parts.test.ts).
 */
import { describe, expect, it } from "vitest";
import { NotFound, UserError } from "../src/platform/errors.ts";
import { clearSplit, splitTransaction } from "../src/services/transaction-parts.ts";
import { transactionsView } from "../src/services/transactions-view.ts";
import { setupApp } from "./helpers.ts";

const row = (id: string, amountCents: number, category: string, extra: { isTransfer?: boolean; status?: "booked" | "pending" } = {}) => ({
  id,
  accountId: "chk",
  bookingDate: "2026-09-20",
  valueDate: null,
  amountCents,
  currency: "EUR",
  status: extra.status ?? ("booked" as const),
  counterparty: null,
  counterpartyIban: null,
  description: null,
  reference: null,
  mcc: null,
  merchant: "Esimerkkikauppa",
  category,
  categorySource: "user" as const,
  isTransfer: extra.isTransfer ?? false,
  source: "test",
  raw: null,
});

async function withRows() {
  const app = await setupApp();
  const repo = app.s.finance(app.adminId);
  await repo.upsertAccount({ id: "chk", connectionId: null, provider: "csv", externalId: null, identity: null, name: "chk", iban: null, currency: "EUR", type: "checking" });
  await repo.batch(
    repo.upsertStatements(
      [row("shop", -10_000, "groceries"), row("bill", -5_000, "loans"), row("pay", 200_000, "income"), row("wait", -3_000, "groceries", { status: "pending" })],
      "2026-10-09T10:00:00Z",
    ),
  );
  return { ...app, repo };
}

const refusal = (p: Promise<unknown>) => p.then(() => null, (e: unknown) => (e instanceof UserError || e instanceof NotFound ? e.message : String(e)));

describe("the parts of a split row", () => {
  it("saves two parts or more that add up to the row, replaces them and clears them", async () => {
    const { s, adminId, repo } = await withRows();
    const answer = await splitTransaction(s, adminId, "shop", [{ amountCents: -8_000, category: "groceries" }, { amountCents: -2_000, category: "home" }]);
    expect(answer.parts).toEqual([
      { transactionId: "shop", seq: 0, amountCents: -8_000, category: "groceries" },
      { transactionId: "shop", seq: 1, amountCents: -2_000, category: "home" },
    ]);
    await splitTransaction(s, adminId, "shop", [{ amountCents: -4_000, category: "groceries" }, { amountCents: -3_000, category: "home" }, { amountCents: -3_000, category: "shopping" }]);
    expect((await repo.transactionPartsOf("shop")).map((p) => p.amountCents)).toEqual([-4_000, -3_000, -3_000]);
    // the bank's row is as it was
    expect(await repo.getTransaction("shop")).toMatchObject({ amountCents: -10_000, category: "groceries" });
    await clearSplit(s, adminId, "shop");
    expect(await repo.allTransactionParts()).toEqual([]);
  });

  it("is listed as the one row with its parts, and the list's sums count the parts", async () => {
    const { s, adminId } = await withRows();
    const before = await transactionsView(s, adminId, {});
    await splitTransaction(s, adminId, "shop", [{ amountCents: -8_000, category: "groceries" }, { amountCents: -2_000, category: "home" }]);
    const after = await transactionsView(s, adminId, {});
    expect(after.items.filter((t) => t.id === "shop")).toHaveLength(1);
    expect(after.items.find((t) => t.id === "shop")).toMatchObject({ split: [{ amountCents: -8_000, category: "groceries" }, { amountCents: -2_000, category: "home" }] });
    expect(after.outCents).not.toBeNull();
    expect(after.outCents).toBe(before.outCents);
  });

  it("is found by the category of a part, and the sums count that part, not the row's own category", async () => {
    const { s, adminId } = await withRows();
    await splitTransaction(s, adminId, "shop", [{ amountCents: -8_000, category: "groceries" }, { amountCents: -2_000, category: "home" }]);
    const home = await transactionsView(s, adminId, { category: "home" });
    expect(home.items.map((t) => t.id)).toEqual(["shop"]);
    expect(home.outCents).toBe(2_000);
    expect((await transactionsView(s, adminId, { category: "groceries" })).items.map((t) => t.id)).toContain("shop");
    expect((await transactionsView(s, adminId, { category: "shopping" })).items).toEqual([]);
  });

  it("refuses parts that do not add up, one part, a part of 0 or money in, a category outside spending, and a row that is not spending", async () => {
    const { s, adminId, repo } = await withRows();
    const two = (a: number, b: number, category = "home") => [{ amountCents: a, category: "groceries" }, { amountCents: b, category }];
    expect(await refusal(splitTransaction(s, adminId, "shop", two(-8_000, -2_001)))).toBe("Osien summan pitää olla rivin summa.");
    expect(await refusal(splitTransaction(s, adminId, "shop", [{ amountCents: -10_000, category: "groceries" }]))).toBe("Jaossa pitää olla vähintään kaksi osaa.");
    expect(await refusal(splitTransaction(s, adminId, "shop", two(-10_000, 0)))).toBe("Osan summan pitää olla meno eikä nolla.");
    expect(await refusal(splitTransaction(s, adminId, "shop", two(-12_000, 2_000)))).toBe("Osan summan pitää olla meno eikä nolla.");
    expect(await refusal(splitTransaction(s, adminId, "shop", two(-8_000, -2_000, "savings")))).toBe("Jokaisen osan pitää olla kulutuskategoriassa.");
    expect(await refusal(splitTransaction(s, adminId, "bill", two(-2_500, -2_500)))).toBe("Vain kulutusrivin voi jakaa osiin.");
    expect(await refusal(splitTransaction(s, adminId, "pay", [{ amountCents: -100_000, category: "home" }, { amountCents: 300_000, category: "groceries" }]))).toBe("Vain kulutusrivin voi jakaa osiin.");
    expect(await refusal(splitTransaction(s, adminId, "wait", two(-2_000, -1_000)))).toBe("Vain kulutusrivin voi jakaa osiin.");
    expect(await refusal(splitTransaction(s, adminId, "nobody", two(-8_000, -2_000)))).toBe("Tapahtumaa ei löydy.");
    expect(await repo.allTransactionParts()).toEqual([]);
  });

  it("belongs to the user: another member's row is a row nobody has, and its parts are not read through the repo", async () => {
    const { s, adminId, repo, member } = await withRows();
    const eero = await member("eero");
    await splitTransaction(s, adminId, "shop", [{ amountCents: -8_000, category: "groceries" }, { amountCents: -2_000, category: "home" }]);
    expect(await refusal(splitTransaction(s, eero.id, "shop", [{ amountCents: -8_000, category: "groceries" }, { amountCents: -2_000, category: "home" }]))).toBe("Tapahtumaa ei löydy.");
    expect(await refusal(clearSplit(s, eero.id, "shop"))).toBe("Tapahtumaa ei löydy.");
    expect(await s.finance(eero.id).allTransactionParts()).toEqual([]);
    expect(await repo.allTransactionParts()).toHaveLength(2);
  });

  it("is kept by a sync that fetches the row again, and goes with the row when it is deleted", async () => {
    const { s, adminId, repo, db } = await withRows();
    await splitTransaction(s, adminId, "shop", [{ amountCents: -8_000, category: "groceries" }, { amountCents: -2_000, category: "home" }]);
    // the bank settles the booked row for another sum: the parts stay until the household answers
    await repo.batch(repo.upsertStatements([row("shop", -10_500, "groceries")], "2026-10-10T10:00:00Z"));
    expect(await repo.allTransactionParts()).toHaveLength(2);
    await repo.batch([repo.deletePendingStatement("chk")]);
    expect((await repo.allTransactionParts()).map((p) => p.transactionId)).toEqual(["shop", "shop"]);
    expect(await db.first("SELECT COUNT(*) AS n FROM transaction_parts")).toEqual({ n: 2 });
  });
});
