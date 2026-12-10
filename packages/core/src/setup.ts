/**
 * Aloitus: the questions a new household is asked once its first accounts and rows are in, each with the answer the
 * data proposes. Nothing here is stored: a question is closed by its own answer (the use of an account said, a loan
 * saved) and set aside by a mark on `setupSubject` ("Myöhemmin"). The page asks them one at a time and comes back to
 * the first open one.
 */
import { type LoanProposal, readOf } from "./loan-detect.ts";
import type { AccountType, AccountUse, IsoDate, LoanKind, UserMark } from "./types.ts";

const SETUP = "question:setup:";
const SUBJECT = /^question:setup:(account|income|loan|transfer):([^\p{Cc}]{1,180})$/u;

/** The steps of Aloitus, in the order they are asked. */
export const SETUP_STEPS = ["account", "income", "loan", "transfer"] as const;
export type SetupStep = (typeof SETUP_STEPS)[number];

/** The subject of "Myöhemmin" on one question: the account's id, the key of the lender's series, or the id of the question of Tarkistettavat. The mark is `dismissed`. */
export const setupSubject = (step: SetupStep, id: string): string => `${SETUP}${step}:${id}`;

/** The step and id a "Myöhemmin" subject names, or null for any other subject. */
export function parseSetupSubject(subject: string): { step: SetupStep; id: string } | null {
  const [, step, id] = SUBJECT.exec(subject) ?? [];
  return step === undefined || id === undefined ? null : { step: step as SetupStep, id };
}

/** Whose an account is, as the three buttons say it: the viewer's alone, used with others, or not the viewer's at all. */
export type SetupUse = "own" | "joint" | "other";

/** `open`: asked. `later`: set aside with Myöhemmin. `done`: answered. */
type SetupState = "open" | "later" | "done";

export interface SetupAccount {
  id: string;
  name: string;
  bank: string | null;
  digits: string | null;
  type: AccountType;
  balanceCents: number | null;
  /** What the data proposes, or what the household said once `state` is `done`. */
  use: SetupUse;
  /** Who uses the account now, said or derived: the people a joint account is between and how it is cut. */
  current: AccountUse;
  state: SetupState;
}

export interface SetupLoan {
  /** The key of the lender's payment series: a loan saved from the question is linked by it. */
  key: string;
  name: string;
  kind: LoanKind;
  /** The rows do not tell what kind of credit it is. */
  kindUnknown: boolean;
  /** The base instalment the payment field is filled with (`baseInstalment`), null when the rows show none. */
  baseCents: number | null;
  /** What the payments tell of the loan (`LoanProposal.euribor`, `LoanProposal.estimate`). Absent where they tell none. */
  euribor?: LoanProposal["euribor"];
  estimate?: LoanProposal["estimate"];
  /** A month of payments, the viewer's part, null when the rows tell no monthly payment; and the day of the newest one. */
  monthlyCents: number | null;
  lastDate: IsoDate;
  state: Exclude<SetupState, "done">;
}

/**
 * A question of Tarkistettavat that Aloitus asks in its own order: a payer whose money has no role (the income step), money
 * moved between accounts nothing has paired (the transfers step). `item` is the queue's own item, answered as it is there.
 */
export interface SetupAsked<T> {
  id: string;
  state: Exclude<SetupState, "done">;
  item: T;
}

/** The questions of Tarkistettavat that Aloitus asks too, as the queue gives them. */
export interface SetupQueue<T> {
  income: readonly T[];
  transfers: readonly T[];
}

export interface SetupQuestions<T = never> {
  accounts: SetupAccount[];
  income: SetupAsked<T>[];
  loans: SetupLoan[];
  transfers: SetupAsked<T>[];
  /** The loans saved already: the answered ones of the loans step. */
  savedLoans: number;
  /** The questions still asked, the ones set aside left out. */
  open: number;
}

/** An account as Aloitus reads one: the viewer's own, with the use the server worked out. */
export interface SetupAccountInput {
  id: string;
  name: string;
  bank?: string | null;
  digits: string | null;
  type: AccountType;
  balanceCents: number | null;
  use: AccountUse;
}

/** The button a use selects for the viewer: who has a part of the account. */
export function setupUseOf(use: AccountUse, viewerId: string): SetupUse {
  const users = use.users.filter((u) => u.weight > 0);
  if (!users.some((u) => u.userId === viewerId)) return "other";
  return users.length === 1 ? "own" : "joint";
}

/**
 * The questions of Aloitus for one viewer. An account is answered once a member said its use; a loan account the bank
 * types as one has no use to ask. A lender is asked while the rows propose it and nobody saved it, an instalment plan
 * of a payment service left out: its end is asked elsewhere.
 */
export function setupQuestions<T extends { id: string } = never>(
  viewerId: string,
  accounts: readonly SetupAccountInput[],
  proposals: readonly Pick<LoanProposal, "key" | "payee" | "kind" | "kindUnknown" | "baseCents" | "monthlyCents" | "lastDate" | "plan" | "euribor" | "estimate">[],
  savedLoans: number,
  marks: readonly Pick<UserMark, "subject" | "mark">[],
  queue: SetupQueue<T> = { income: [], transfers: [] },
): SetupQuestions<T> {
  const later = new Set(marks.filter((m) => m.mark === "dismissed" && m.subject.startsWith(SETUP)).map((m) => m.subject));
  const stateOf = (step: SetupStep, id: string): "open" | "later" => (later.has(setupSubject(step, id)) ? "later" : "open");
  const asked = accounts
    .filter((a) => a.type !== "loan")
    .map((a): SetupAccount => ({
      id: a.id,
      name: a.name,
      bank: a.bank ?? null,
      digits: a.digits,
      type: a.type,
      balanceCents: a.balanceCents,
      use: setupUseOf(a.use, viewerId),
      current: a.use,
      state: a.use.source === "said" ? "done" : stateOf("account", a.id),
    }));
  const loans = proposals
    .filter((p) => !p.plan)
    .map((p): SetupLoan => ({ key: p.key, name: p.payee, kind: p.kind, kindUnknown: p.kindUnknown === true, baseCents: p.baseCents, ...readOf(p), monthlyCents: p.monthlyCents, lastDate: p.lastDate, state: stateOf("loan", p.key) }));
  const queued = (step: SetupStep, items: readonly T[]): SetupAsked<T>[] => items.map((item) => ({ id: item.id, state: stateOf(step, item.id), item }));
  const [income, transfers] = [queued("income", queue.income), queued("transfer", queue.transfers)];
  const open = [asked, income, loans, transfers].reduce((n, list) => n + list.filter((x) => x.state === "open").length, 0);
  return { accounts: asked, income, loans, transfers, savedLoans, open };
}

/**
 * The accounts that came after Aloitus was gone through: asked still, in a household that has answered or set aside
 * another account's question. Tarkistettavat shows them as one item that opens Aloitus. A household that never opened
 * Aloitus has none: its accounts are asked there when it does.
 */
export function newSetupAccounts(accounts: readonly Pick<SetupAccount, "name" | "state">[]): string[] {
  return accounts.some((a) => a.state !== "open") ? accounts.filter((a) => a.state === "open").map((a) => a.name) : [];
}
