/**
 * What kind of debt each debt is, by what it costs and what it bought. Decision: the household decides which debt to pay
 * down first and which to leave to run. The cost decides (`debt-cost.ts`): a debt whose yearly cost is in the dear
 * classes is dear whatever it is called. The kind only places what the cost leaves: a car loan buys something that loses
 * its value, and a debt whose cost nobody knows is placed by its kind, a consumer credit, card or instalment plan being
 * the kinds that are dear by habit. A mortgage or student loan with no cost known is not guessed at.
 */
import type { DebtCost } from "./debt-cost.ts";
import type { LoanFigure } from "./loans.ts";
import type { LoanKind } from "./types.ts";

/** In the order a household would pay them down: dear first, cheap last, what is not known after them. */
const QUALITY_GROUPS = ["dear", "wearing", "cheap", "unknown"] as const;
export type QualityGroup = (typeof QUALITY_GROUPS)[number];

/** The kinds whose cost is taken as dear while nothing tells their own. */
const DEAR_BY_KIND: ReadonlySet<LoanKind> = new Set(["consumer", "credit_line", "card", "instalment"]);

/** What a debt needs to be placed: its kind, balance and cost, as the rows of the loans report hold them. */
export interface QualityInput {
  id: string;
  kind: LoanKind;
  balance: LoanFigure;
  cost: DebtCost | null;
}

export interface QualityShare {
  group: QualityGroup;
  /** The debts of the group, in the order given. */
  ids: string[];
  /** What the group owes; null when a debt of it has no balance. */
  balanceCents: number | null;
  /** Interest and fees of the next 12 months; null when a debt of it has none (`DebtCost.next12`). */
  costCents: number | null;
}

/** The group of one debt. */
function qualityOf(debt: Pick<QualityInput, "kind" | "cost">): QualityGroup {
  const costClass = debt.cost?.costClass ?? null;
  if (costClass === "dear" || costClass === "very_dear") return "dear";
  if (debt.kind === "car") return "wearing";
  if (costClass === "free" || costClass === "cheap") return "cheap";
  return DEAR_BY_KIND.has(debt.kind) ? "dear" : "unknown";
}

/** The groups that have a debt, in `QUALITY_GROUPS` order. A debt that owes nothing is in none. */
export function debtQuality(debts: readonly QualityInput[]): QualityShare[] {
  const owing = debts.filter((d) => d.balance.cents !== 0);
  const sum = (figures: (number | null)[]) => (figures.some((c) => c === null) ? null : figures.reduce<number>((a, c) => a + c!, 0));
  return QUALITY_GROUPS.flatMap((group) => {
    const members = owing.filter((d) => qualityOf(d) === group);
    if (members.length === 0) return [];
    return [{ group, ids: members.map((d) => d.id), balanceCents: sum(members.map((d) => d.balance.cents)), costCents: sum(members.map((d) => d.cost?.next12?.cents ?? null)) }];
  });
}
