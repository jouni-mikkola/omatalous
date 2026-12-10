/**
 * What a request reads next to the cached context (`requestInputs` in analysis.ts), and what is worked out of it and
 * kept beside the context for the next request.
 */
import { createHash } from "node:crypto";
import type { AnalysisContext, BalanceInput, LoanProposal, UserInputs } from "@banking/core";
import { loanProposals } from "@banking/core";
import { memoOn } from "./context-memo.ts";

/**
 * The balances and the member's inputs. `stamp` is one digest of both: the key a memo (`memoOn`) takes in their place, so
 * a request that asks many memos serialises the marks, bills and loans once (the fixings by identity, not by content).
 */
export interface RequestInputs {
  balances: BalanceInput[];
  inputs: UserInputs;
  stamp: string;
}

/** The fixings are one shared object until they change (`ReferenceRatesRepo.all`), so a number per object stands for their 91 kB. */
const fixingsIds = new WeakMap<object, number>();
let fixingsSeen = 0;
const fixingsId = (fixings: object | undefined): number | null => {
  if (!fixings) return null;
  let id = fixingsIds.get(fixings);
  if (id === undefined) fixingsIds.set(fixings, (id = ++fixingsSeen));
  return id;
};

export const stampOf = (balances: readonly BalanceInput[], inputs: UserInputs): string =>
  createHash("sha256").update(JSON.stringify([balances, { ...inputs, fixings: fixingsId(inputs.fixings) }])).digest("base64");

/** The proposals of a context and the inputs a request read already, kept beside the context for the next request that asks the same. */
export function proposalsOf(ctx: AnalysisContext, { inputs, stamp }: Pick<RequestInputs, "inputs" | "stamp">): LoanProposal[] {
  return memoOn(ctx, "loan-proposals", stamp, () => loanProposals(ctx, inputs));
}
