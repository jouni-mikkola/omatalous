/**
 * The business id (Y-tunnus) of a payee as a bank row gives it, and the register lookup by that id. Only the server
 * reads this file (`@banking/core/register-ids`), so the web bundle does not carry it.
 */
import { categoryForIndustry } from "./industry-codes.ts";
import { type BusinessRowFields, isLookupName, type IndustryMatch, type RegistryCompany } from "./industry.ts";
import { serviceOf } from "./merchant.ts";
import { mayBePerson, namesHousehold } from "./payee-guard.ts";
import { keepsFromRegister } from "./register-guard.ts";
import type { Transaction } from "./types.ts";

const WEIGHTS = [7, 9, 10, 5, 8, 4, 2];

/**
 * Only a value with the shape of a Finnish business id and a right check digit is kept, so a personal id, an account
 * number or any other text in the field never becomes one. The dashed form "0112038-9" is taken as it is. The forms
 * "01120389", "FI01120389" and an older six-digit id ("112038-9", read as "0112038-9") are taken only when `finnish`: the
 * bank's scheme or issuer says the id is Finnish, since an 8-digit code of another country passes the check one time
 * in eleven. Null for anything else.
 */
export function businessIdOf(value: unknown, finnish = false): string | null {
  if (typeof value !== "string") return null;
  const m = /^(?:FI)?(\d{6,7})-?(\d)$/i.exec(value.trim());
  if (!m || (!finnish && !/^\d{7}-\d$/.test(value.trim()))) return null;
  const digits = m[1]!.padStart(7, "0");
  const remainder = [...digits].reduce((sum, d, i) => sum + Number(d) * WEIGHTS[i]!, 0) % 11;
  if (remainder === 1) return null;
  const check = remainder === 0 ? 0 : 11 - remainder;
  return Number(m[2]) === check ? `${digits}-${m[2]}` : null;
}

/**
 * The answer for a merchant whose rows carry a business id: the company of that id among `companies`, found by the id
 * and not by its name. The category comes from its industry, else from its names (`byName`, as `matchCompany` takes it).
 */
export function matchBusinessId(businessId: string, companies: readonly RegistryCompany[], byName?: (name: string) => string | null): IndustryMatch {
  const company = companies.find((c) => c.businessId === businessId);
  const industry = company?.industry ?? null;
  const category = !company ? null : (industry ? categoryForIndustry(industry.code, industry.codeSet) : null) ?? company.names.map((n) => byName?.(n) ?? null).find((c) => c !== null) ?? null;
  return { status: company ? "found" : "none", businessId: company ? businessId : null, companyName: company?.names[0] ?? null, code: industry?.code ?? null, codeSet: industry?.codeSet ?? null, label: industry?.label ?? null, category };
}

/**
 * Merchants of the same rows as core `industryCandidates` reads whose rows carry the counterpart's business id, each
 * with that id: the register is asked for the id, and the id itself is the evidence that the payee is a business. The
 * merchant must still be a name `isLookupName` takes (so the answer is stored under a name the register cache keeps),
 * no word of the household's own names, and no row of it a gambling row or a row a person may be behind (`mayBePerson`,
 * as `industryCandidates` reads it). A row paid through a payment service or a collection agency is skipped: its id is
 * the service's. A merchant whose rows carry two ids is left out.
 */
export function businessIdLookups(
  txs: readonly (BusinessRowFields & Pick<Transaction, "amountCents" | "isTransfer" | "categorySource" | "merchant">)[],
  household: ReadonlySet<string>,
): Map<string, string> {
  const ids = new Map<string, string | null>();
  for (const t of txs) {
    if (t.amountCents >= 0 || t.isTransfer || !(t.categorySource === "default" || t.categorySource === "industry" || t.categorySource === "guess")) continue;
    if (!isLookupName(t.merchant)) continue;
    // a row that keeps its merchant from the register rules the merchant out; a row with no id says nothing
    if (keepsFromRegister(t) || mayBePerson(t, household, true)) ids.set(t.merchant, null);
    else if (t.counterpartyBusinessId && serviceOf(t.counterparty, t.description) === null) ids.set(t.merchant, ids.get(t.merchant) === undefined || ids.get(t.merchant) === t.counterpartyBusinessId ? t.counterpartyBusinessId : null);
  }
  return new Map([...ids].filter((e): e is [string, string] => e[1] !== null && !namesHousehold(e[0], household)));
}
