/**
 * The count of debts that keep the net figure at the head of the holdings block of Raportit from showing.
 */
import type { DashboardData } from "../types.ts";

type Answer = DashboardData["holdings"];

/** How many debts the debt total cannot hold: loans and cards nobody saved or connected, and a lender's few payments. */
export const lackingDebts = (holdings: Pick<Answer, "unsavedLoans" | "unsavedFewPayments">): number => (holdings.unsavedLoans?.count ?? 0) + (holdings.unsavedFewPayments ?? 0);

/** How many debts have no balance: the lacking ones above and the saved loans or loan accounts whose balance is not known on the day. A paid-off loan is none. */
export const debtsWithoutBalance = (holdings: Pick<Answer, "unsavedLoans" | "unsavedFewPayments" | "loans">): number =>
  lackingDebts(holdings) + holdings.loans.filter((l) => l.leftCents === null && !l.paidOff).length;

type Balances = { accounts: readonly unknown[]; holdings: Pick<Answer, "accountsCents" | "unsavedLoans" | "unsavedFewPayments"> };

/** The row of figures at the head of Varat ja velat is shown: the viewer has an account and the accounts have a total. */
export const showsHead = (balances: Balances): boolean => balances.accounts.length > 0 && balances.holdings.accountsCents !== null;
