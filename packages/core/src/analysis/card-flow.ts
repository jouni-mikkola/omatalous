/**
 * Decision: whether a card's debt is growing or shrinking, and what moves it: purchases, payments, interest and fees.
 *
 * What the rows of one connected card account did to its debt in the last `CARD_FLOW_DAYS` days, or since its first
 * row when that is later (the history before the link is not on the account). Read from the card's own rows only, so
 * it is the same money the debt total already holds: nothing is counted twice and nothing is added to spending.
 * - bought: the card's rows that are no transfer, net of refunds (interest and fees are in `costCents` and left out);
 * - drawn: money moved off the card to an account (a transfer leg out), which raises the debt;
 * - paid: money paid in to the card (a transfer leg in);
 * - cost: interest and fees booked on the card, positive;
 * - change: bought + drawn + cost - paid, positive when the debt grew.
 */
import { CARD_FLOW_DAYS } from "../thresholds.ts";
import type { IsoDate } from "../types.ts";
import type { AnalysisContext } from "./context.ts";

export interface CardFlow {
  /** The first day counted: the window's first day, or the card's first row when that is later. */
  from: IsoDate;
  /** Days from `from` to today, both counted. */
  days: number;
  boughtCents: number;
  drawnCents: number;
  paidCents: number;
  costCents: number;
  changeCents: number;
}

/** Null when the card has no booked row in the window. */
export function cardFlow(ctx: AnalysisContext, cardId: string): CardFlow | null {
  const first = ctx.todayDay - CARD_FLOW_DAYS + 1;
  const rows = ctx.txs.filter((t) => t.accountId === cardId && t.status === "booked" && t.day >= first && t.day <= ctx.todayDay);
  if (!rows.length) return null;
  let bought = 0;
  let drawn = 0;
  let paid = 0;
  let cost = 0;
  for (const t of rows) {
    if (t.isTransfer) {
      if (t.amountCents > 0) paid += t.amountCents;
      else drawn -= t.amountCents;
    } else if (t.category === "interest" || t.category === "fees") cost -= t.amountCents;
    else bought -= t.amountCents;
  }
  const start = rows.reduce((a, t) => (t.day < a.day ? t : a));
  return { from: start.bookingDate, days: ctx.todayDay - start.day + 1, boughtCents: bought, drawnCents: drawn, paidCents: paid, costCents: cost, changeCents: bought + drawn + cost - paid };
}

/** The flows of the cards that have one, added once; null when none has. */
export interface CardDebtFlow extends Omit<CardFlow, "from" | "days"> {
  /** The shortest span of the cards counted: a card linked later has fewer days, and the sum reads as its least. */
  days: number;
  cards: number;
}

export function sumCardFlows(flows: readonly (CardFlow | null)[]): CardDebtFlow | null {
  const found = flows.filter((f): f is CardFlow => f !== null);
  if (!found.length) return null;
  const sum = (pick: (f: CardFlow) => number) => found.reduce((a, f) => a + pick(f), 0);
  return {
    days: Math.min(...found.map((f) => f.days)),
    cards: found.length,
    boughtCents: sum((f) => f.boughtCents),
    drawnCents: sum((f) => f.drawnCents),
    paidCents: sum((f) => f.paidCents),
    costCents: sum((f) => f.costCents),
    changeCents: sum((f) => f.changeCents),
  };
}
