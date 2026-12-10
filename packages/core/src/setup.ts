/**
 * Aloitus: the questions a new household is asked once its first accounts and rows are in, each with the answer the
 * data proposes. Nothing here is stored: a question is closed by its own answer (the use of an account said, a loan
 * saved) and set aside by a mark on `setupSubject` ("Myöhemmin"). The page asks them one at a time and comes back to
 * the first open one.
 */
import type { LoanProposal } from "./loan-detect.ts";
import type { AccountType, AccountUse, IsoDate, LoanKind, UserMark } from "./types.ts";

const SETUP = "question:setup:";
const SUBJECT = /^question:setup:(account|loan):([^\p{Cc}]{1,180})$/u;

/** The steps of Aloitus, in the order they are asked. */
export type SetupStep = "account" | "loan";

/** The subject of "Myöhemmin" on one question: the account's id or the key of the lender's series. The mark is `dismissed`. */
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
  /** A month of payments, the viewer's part, null when the rows tell no monthly payment; and the day of the newest one. */
  monthlyCents: number | null;
  lastDate: IsoDate;
  state: Exclude<SetupState, "done">;
}

export interface SetupQuestions {
  accounts: SetupAccount[];
  loans: SetupLoan[];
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
export function setupQuestions(
  viewerId: string,
  accounts: readonly SetupAccountInput[],
  proposals: readonly Pick<LoanProposal, "key" | "payee" | "kind" | "kindUnknown" | "baseCents" | "monthlyCents" | "lastDate" | "plan">[],
  savedLoans: number,
  marks: readonly Pick<UserMark, "subject" | "mark">[],
): SetupQuestions {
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
    .map((p): SetupLoan => ({ key: p.key, name: p.payee, kind: p.kind, kindUnknown: p.kindUnknown === true, baseCents: p.baseCents, monthlyCents: p.monthlyCents, lastDate: p.lastDate, state: stateOf("loan", p.key) }));
  return { accounts: asked, loans, savedLoans, open: asked.filter((a) => a.state === "open").length + loans.filter((l) => l.state === "open").length };
}
