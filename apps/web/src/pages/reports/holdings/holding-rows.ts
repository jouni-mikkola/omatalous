/**
 * The choices Holdings and HoldingPanels make about their rows: which accounts and which cards need their number to be told apart, how a
 * card is named and which tone its picture has, and the figure and address of a row. The name of the figure the block sums up is `components/net-label.ts`.
 * No sum is made here: every total is core's.
 */
import { cardName } from "@banking/core";
import { query } from "../../../api.ts";
import { answerMoney, money, moneyIn } from "../../../format.ts";
import { t } from "../../../text.ts";
import type { DashboardData } from "../../../types.ts";

type Answer = DashboardData["holdings"];

/** The types an account has, in the order the groups of the accounts stand. */
export const ACCOUNT_TYPES = ["checking", "savings", "other"] as const;

/** A figure of the answer, or the dash for one the bank did not give. */
export const figure = (cents: number | null, foreign?: { currency: string; cents: number } | null): string =>
  foreign ? moneyIn(foreign.cents, foreign.currency) : cents === null ? "–" : money(cents);

/** What a card's own rows did to its debt (`flow` of the answer, `cardFlow` for the cards together): one line for the change and one for what made it, the money told by core. Empty without a flow. */
export function cardFlowLines(flow: Omit<NonNullable<Answer["cardFlow"]>, "cards"> | null): string[] {
  if (!flow) return [];
  const { changeCents: change, days } = flow;
  const head = change > 0 ? t("holdings.flow_grew", { sum: answerMoney(change), days }) : change < 0 ? t("holdings.flow_shrank", { sum: answerMoney(-change), days }) : t("holdings.flow_flat", { days });
  const parts = [t("holdings.flow_bought", { sum: answerMoney(flow.boughtCents) }), t("holdings.flow_paid", { sum: answerMoney(flow.paidCents) })];
  if (flow.drawnCents > 0) parts.push(t("holdings.flow_drawn", { sum: answerMoney(flow.drawnCents) }));
  if (flow.costCents > 0) parts.push(t("holdings.flow_cost", { sum: answerMoney(flow.costCents) }));
  return [head, parts.join(" · ")];
}

/** An account's rows in Tapahtumat for the running month, as a bank's account page opens; the reader can change the period there. */
export const accountRows = (id: string, today: string): string => `#/transactions${query({ accountId: id, from: `${today.slice(0, 7)}-01`, to: today })}`;

/**
 * The accounts that share their name with another, by the last four characters of their number: account id to mask.
 * Names are compared without case and extra spaces. An account with a name of its own, or without a number, is not in it.
 */
export function maskedNames(accounts: readonly Pick<Answer["accounts"][number], "id" | "name" | "mask">[]): Map<string, string> {
  const key = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();
  const count = new Map<string, number>();
  for (const a of accounts) count.set(key(a.name), (count.get(key(a.name)) ?? 0) + 1);
  return new Map(accounts.flatMap((a) => (a.mask && (count.get(key(a.name)) ?? 0) > 1 ? [[a.id, a.mask] as const] : [])));
}

/** The look of a card's picture on Yhteenveto: one of five tones. */
export type CardTone = "gold" | "platinum" | "black" | "silver" | "plain";

/** The stems of a card's name that give a tone, in the order they are tried: black before platinum before gold. */
const TONE_STEMS: readonly (readonly [Exclude<CardTone, "plain">, readonly string[]])[] = [
  ["black", ["black", "musta", "elite", "infinite"]],
  ["platinum", ["platinum", "platina"]],
  ["gold", ["gold", "kulta"]],
  ["silver", ["silver", "hopea"]],
];

/**
 * The tone of a card's picture, from the card's own name: the bank sends no card class, so the name is all there is to read.
 * A word counts when it starts with a stem, so a compound such as "kultakortti" is found too, and so is "Goldman".
 * Black is tried first, then platinum, gold and silver; any other name is plain.
 */
export function cardTone(name: string): CardTone {
  const words = name.toLowerCase().match(/\p{L}+/gu) ?? [];
  return TONE_STEMS.find(([, stems]) => words.some((w) => stems.some((s) => w.startsWith(s))))?.[0] ?? "plain";
}

/**
 * The cards that share their name (as `cardName` gives it), by the last four characters of the number the bank gave
 * ("•••• 1234" gives "1234"): card id to mask, as `maskedNames` makes it for accounts.
 */
export function cardMasks(cards: readonly Pick<Answer["cards"][number], "id" | "name" | "mask">[]): Map<string, string> {
  return maskedNames(cards.map((c) => ({ id: c.id, name: cardName(c.name), mask: c.mask?.slice(-4) ?? null })));
}

/** The word of a debt that is dear: only Kallis and Erittäin kallis are told, a cheaper class or a cost core cannot tell says nothing. */
export function dearWord(costClass: Answer["loans"][number]["costClass"]): string | null {
  if (costClass === "dear") return t("holdings.class_dear");
  return costClass === "very_dear" ? t("holdings.class_very_dear") : null;
}

/** The words under a tick beside a balance: the line of Asetukset > Tilit, with "ei täsmää" where the rows differ; none where it cannot be told. */
export function reconcileTitle(state: "ok" | "diff" | "unknown"): string | null {
  if (state === "unknown") return null;
  return state === "ok" ? t("holdings.reconciles") : t("holdings.not_reconciles");
}
