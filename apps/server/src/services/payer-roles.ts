/**
 * What money from a payer is, said by a member on the first page. An answer is the member's own: it moves the rows that
 * member sees (their own accounts and the shared or joint ones visible to them), in their own view, and no other member's.
 * Every answer, change and restore reprocesses that member, so the past months move with it. Rows of the household scope
 * are read by core but never written here.
 */
import { isPersonName, PAYER_ROLES, type PayerRole, payerKeyOf, payerKeysOf, payerRoleOf, rolesOfPayer } from "@banking/core";
import { UserError } from "../platform/errors.ts";
import type { Services } from "./context.ts";
import { reprocess } from "./enrich.ts";

/** `iban:<IBAN>` or `name:<folded words>`, as core `payerKeyOf` writes them. */
const PAYER_KEY = /^(iban:[A-Z0-9]{5,34}|name:[^\p{Cc}]{1,200})$/u;

interface PayerAnswer {
  key: string;
  /** Null takes the member's own answer back: the payer is proposed again. */
  role: PayerRole | null;
}

/** Refuses a key that is not a payer's and a role that is not one of the six. */
export function parsePayerAnswer(value: { key: unknown; role: unknown }): PayerAnswer {
  const { key, role } = value;
  if (typeof key !== "string" || !PAYER_KEY.test(key)) throw new UserError("Virheellinen maksaja.");
  if (role !== null && !(PAYER_ROLES as readonly unknown[]).includes(role)) throw new UserError("Virheellinen vastaus.");
  return { key, role: role as PayerRole | null };
}

/** Sets, changes or takes back the member's own answer, then moves that member's rows. */
export async function answerPayer(s: Services, userId: string, answer: PayerAnswer): Promise<void> {
  const repo = s.finance(userId);
  if (answer.role === null) {
    // the member's own answer row goes whether or not rows of the payer remain: it is the only way out of a stuck answer
    await repo.clearPayerRole(answer.key);
  } else {
    // a payer the member's own rows have: a key from nowhere is stored under nothing
    const { ctx } = await s.analysis.get(s, userId, "own");
    // the key a question carries is the merged one (`payerKeysOf`): one person's rows, and a pooled account's rows by name
    const keyOf = payerKeysOf(ctx.txs.filter((t) => t.amountCents > 0), ctx.pooled);
    if (!ctx.txs.some((t) => t.amountCents > 0 && (keyOf(t) === answer.key || payerKeyOf(t) === answer.key))) throw new UserError("Maksajaa ei löydy.");
    await repo.setPayerRole(answer.key, answer.role, s.now().toISOString());
  }
  await reprocess(repo, s.settings);
}

/** One answer of the member's, as the list of standing answers shows it. */
interface PayerAnswerItem {
  key: string;
  /** The payer as its rows write it. */
  name: string;
  role: PayerRole;
  /** The answers offered for this payer: own money only for a person. */
  options: readonly PayerRole[];
  /** The payments the answer moved: rows of the payer the run read as it said. */
  count: number;
  /** The run read the payer as a member of the household by its rows; nobody answered. Answering it changes the role. */
  automatic?: true;
}

/** The member's own answers, largest first, and the payers the run read as members of the household with no answer. A household row is never listed: it is not the member's to change. */
export async function payerAnswers(s: Services, userId: string): Promise<PayerAnswerItem[]> {
  const roles = await s.finance(userId).payerRoles();
  const own = roles.filter((r) => r.scope === "member" && r.userId === userId);
  const { ctx } = await s.analysis.get(s, userId, "own");
  const keyOf = payerKeysOf(ctx.txs.filter((t) => t.amountCents > 0), ctx.pooled);
  const automatic = new Map<string, { name: string; count: number }>();
  for (const t of ctx.txs) {
    const key = t.categorySource === "payer" && t.category === "transfer" ? keyOf(t) : null;
    if (!key || payerRoleOf(roles, t, userId)) continue;
    const item = automatic.get(key) ?? { name: t.counterparty || key.slice(key.indexOf(":") + 1), count: 0 };
    automatic.set(key, { ...item, count: item.count + 1 });
  }
  const readByRows = [...automatic].map(([key, a]): PayerAnswerItem => ({ key, name: a.name, role: "household", options: rolesOfPayer(isPersonName(a.name)), count: a.count, automatic: true }));
  const items = own.map((answer): PayerAnswerItem => {
    const reached = ctx.txs.filter((t) => payerRoleOf([answer], t, userId) !== null);
    const written = (reached.find((t) => payerKeyOf(t) === answer.counterpartyKey) ?? reached[0])?.counterparty;
    const name = written || answer.counterpartyKey.slice(answer.counterpartyKey.indexOf(":") + 1);
    return {
      key: answer.counterpartyKey,
      name,
      role: answer.role,
      options: rolesOfPayer(isPersonName(name)),
      count: reached.filter((t) => t.categorySource === "payer").length,
    };
  });
  return [...items, ...readByRows].sort((a, b) => b.count - a.count || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}
