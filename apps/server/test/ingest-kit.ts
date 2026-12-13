import type { RawTransaction } from "@banking/core";
import { ingestTransactions } from "../src/services/ingest.ts";
import { setupApp } from "./helpers.ts";

export const raw = (bookingDate: string, euros: number, counterparty: string | null, extra: Partial<RawTransaction> = {}): RawTransaction => ({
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

export async function withAccount() {
  const t = await setupApp();
  const repo = t.s.finance(t.adminId);
  await repo.upsertAccount({ id: "chk", connectionId: null, provider: "enablebanking", externalId: "u", identity: null, name: "Käyttötili", iban: "FI2112345600000785", currency: "EUR", type: "checking" });
  const rows = async () => (await repo.transactionsOfAccount("chk")).map((r) => `${r.bookingDate} ${r.status} ${r.amountCents} ${r.merchant} ${r.source}`);
  const fetchBank = (rawRows: RawTransaction[]) => ingestTransactions(repo, "chk", rawRows, "enablebanking");
  const importCsv = (rawRows: RawTransaction[]) => ingestTransactions(repo, "chk", rawRows, "csv");
  return { ...t, repo, rows, fetchBank, importCsv };
}
