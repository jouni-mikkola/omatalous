/**
 * Aloitus: the questions a new household is asked, one to a screen, each with the answer the data proposes (core
 * `setupQuestions`, GET /api/setup). An answer goes through its own source's route: the use of an account
 * (PUT /api/accounts/:id/use and /split), a loan (POST /api/loans), and a payer or a transfer as Tarkistettavat answers
 * it (the queue's own item and its choices). Myöhemmin sets a question aside with a mark, and the page opens at the
 * first question still asked.
 */
import { type AccountUse, type Loan, type SetupAccount, type SetupAsked, type SetupLoan, type SetupQuestions, type SetupStep, type SetupUse, setupSubject } from "@banking/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, loanCalls } from "../api.ts";
import { LenderFields } from "../components/loans/LenderFields.tsx";
import { Button } from "../components/ui/Button.tsx";
import { Notice } from "../components/ui/Notice.tsx";
import { date, money } from "../format.ts";
import { navigate, useApi } from "../hooks.ts";
import { t } from "../text.ts";
import type { LoansAnswer, Meta } from "../types.ts";
import { Choices } from "./ReviewChoices.tsx";
import { eyebrow, figureOf, nameOf, questionOf, type ReviewItem } from "./review-items.ts";
import { resultLine } from "./ReviewLoanChoices.tsx";
import "../styles/review.css";
import "../styles/setup.css";

type Said = { userId: string | null; weight: number };
type Split = "equal" | "source";
/** A screen: a question by its step and id, or the end. */
type Screen = { step: SetupStep; id: string } | { step: "end" };
type Questions = SetupQuestions<ReviewItem>;

const STEP_LABEL = { account: () => t("set.start.step_account"), income: () => t("set.start.step_income"), loan: () => t("set.start.step_loan"), transfer: () => t("set.start.step_transfer") } satisfies Record<SetupStep, () => string>;

const USES: readonly SetupUse[] = ["own", "joint", "other"];
const USE_LABEL = { own: () => t("set.start.own"), joint: () => t("set.start.joint"), other: () => t("set.start.other") } satisfies Record<SetupUse, () => string>;

/** The people a joint account is between: its users now when there are two or more, else the viewer and the other members, else the viewer and the holders who are no member. */
function jointPeople(current: AccountUse, meta: Pick<Meta, "user" | "members">): { userId: string | null; label: string }[] {
  const now = current.users.filter((u) => u.weight > 0).map((u) => ({ userId: u.userId, label: u.userId === meta.user.id ? meta.user.displayName : u.label }));
  if (now.length >= 2) return now;
  const members = [{ userId: meta.user.id as string | null, label: meta.user.displayName }, ...meta.members.filter((m) => m.id !== meta.user.id).map((m) => ({ userId: m.id as string | null, label: m.displayName }))];
  return members.length >= 2 ? members : [...members, { userId: null, label: t("set.start.other_holder") }];
}

/** What a button sends as the users of the account. */
function usersFor(use: SetupUse, current: AccountUse, meta: Pick<Meta, "user" | "members">): Said[] {
  if (use === "own") return [{ userId: meta.user.id, weight: 1 }];
  if (use === "other") return [{ userId: null, weight: 1 }];
  return jointPeople(current, meta).map((p) => ({ userId: p.userId, weight: 1 }));
}

/** The questions by step, each with the id its screen and its mark name it by. */
const asked = (q: Questions): { step: SetupStep; id: string; state: string }[] => [
  ...q.accounts.map((a) => ({ step: "account" as const, id: a.id, state: a.state })),
  ...q.income.map((i) => ({ step: "income" as const, id: i.id, state: i.state })),
  ...q.loans.map((l) => ({ step: "loan" as const, id: l.key, state: l.state })),
  ...q.transfers.map((x) => ({ step: "transfer" as const, id: x.id, state: x.state })),
];

/** The screens in the order they are asked: the accounts, the payers, the lenders, the transfers, the end. */
const screensOf = (q: Questions): Screen[] => [...asked(q).map(({ step, id }): Screen => ({ step, id })), { step: "end" }];

/** The first screen still asked, else the end. */
function firstOpen(q: Questions, screens: readonly Screen[]): number {
  const open = new Set(asked(q).filter((x) => x.state === "open").map((x) => `${x.step}:${x.id}`));
  const at = screens.findIndex((s) => s.step !== "end" && open.has(`${s.step}:${s.id}`));
  return at < 0 ? screens.length - 1 : at;
}

function Choice({ pressed, guess, busy, onClick, children }: { pressed: boolean; guess: boolean; busy: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <Button className={`review-choice setup-choice${guess ? " is-guess" : ""}`} aria-pressed={pressed} busy={busy} onClick={onClick}>
      {children}
    </Button>
  );
}

function AccountScreen({ account, meta, busy, onSend }: { account: SetupAccount; meta: Meta; busy: boolean; onSend: (send: () => Promise<unknown>) => void }) {
  const done = account.state === "done";
  // Yhteinen asks how the account is cut before it is saved
  const [joint, setJoint] = useState(false);
  const people = jointPeople(account.current, meta);
  const cut: Split | null = account.current.mode === "source" ? "source" : done && account.use === "joint" ? "equal" : null;
  const say = (use: SetupUse, split?: Split) =>
    onSend(async () => {
      await api(`/api/accounts/${encodeURIComponent(account.id)}/use`, { method: "PUT", body: { users: usersFor(use, account.current, meta) } });
      if (split === "source") await api(`/api/accounts/${encodeURIComponent(account.id)}/split`, { method: "PUT", body: { mode: "source" } });
    });
  return (
    <>
      <span className="review-kind">{[account.bank, account.digits].filter(Boolean).join(" · ") || t("set.start.step_account")}</span>
      <div className="review-who">
        <span className="review-name">{account.name}</span>
      </div>
      {account.balanceCents !== null && (
        <div className="review-figure">
          <span className="fig-l">{money(account.balanceCents)}</span>
          <span className="review-unit">{t("set.start.balance")}</span>
        </div>
      )}
      <h2 id="setup-q" className="review-q">
        {t("set.start.whose")}
      </h2>
      <div className="review-choices" role="group" aria-labelledby="setup-q">
        {USES.map((use) => (
          <Choice key={use} pressed={joint ? use === "joint" : done && account.use === use} guess={!done && !joint && account.use === use} busy={busy} onClick={() => (use === "joint" ? setJoint(true) : say(use))}>
            <span>{USE_LABEL[use]()}</span>
          </Choice>
        ))}
      </div>
      {(joint || (done && account.use === "joint")) && (
        <>
          <p className="setup-people">
            <span className="setup-label">{t("set.start.with")}</span> {people.map((p) => p.label).join(", ")}
          </p>
          <h3 id="setup-split" className="setup-sub">
            {t("set.start.split")}
          </h3>
          <div className="review-choices" role="group" aria-labelledby="setup-split">
            {(["equal", "source"] as const).map((split) => (
              <Choice key={split} pressed={done && !joint && cut === split} guess={!done && (cut ?? "equal") === split} busy={busy} onClick={() => say("joint", split)}>
                <span>{split === "equal" ? t("set.start.split_equal") : t("set.start.split_source")}</span>
              </Choice>
            ))}
          </div>
        </>
      )}
    </>
  );
}

function LoanScreen({ loan, saved, meta, answer, busy, onSend, onSaved }: { loan: SetupLoan | undefined; saved: string | undefined; meta: Meta; answer: LoansAnswer | null; busy: boolean; onSend: (send: () => Promise<unknown>) => void; onSaved: (loan: Loan) => void }) {
  if (!loan)
    return (
      <>
        <span className="review-kind">{t("set.start.step_loan")}</span>
        <h2 id="setup-q" className="review-q">
          {t("set.start.answered")}
        </h2>
        {saved && <p className="setup-people">{saved}</p>}
      </>
    );
  return (
    <>
      <span className="review-kind">{t("set.start.step_loan")}</span>
      <div className="review-who">
        <span className="review-name">{loan.name}</span>
      </div>
      <div className="review-figure">
        {loan.monthlyCents !== null && <span className="fig-l">{t("rpt.ln_per_month", { amount: money(loan.monthlyCents) })}</span>}
        <span className="review-unit">
          {t("set.start.last_payment")} {date(loan.lastDate, meta.today)}
        </span>
      </div>
      <h2 id="setup-q" className="review-q">
        {t("set.start.loan_q")}
      </h2>
      {answer && (
        <LenderFields key={loan.key} lender={loan} today={meta.today} answer={answer} onSaved={onSaved}>
          <Button busy={busy} onClick={() => onSend(() => loanCalls.notLoan(loan.key))}>
            {t("set.start.not_loan")}
          </Button>
        </LenderFields>
      )}
    </>
  );
}

/** A question of Tarkistettavat on its own screen: the queue's item with its name, figure and choices, answered as it is there. */
function QueueScreen({ step, asked, meta, busy, onSend, onReload, onNext }: { step: SetupStep; asked: SetupAsked<ReviewItem> | undefined; meta: Meta; busy: boolean; onSend: (send: () => Promise<unknown>) => void; onReload: () => void; onNext: () => void }) {
  if (!asked)
    return (
      <>
        <span className="review-kind">{STEP_LABEL[step]()}</span>
        <h2 id="setup-q" className="review-q">
          {t("set.start.answered")}
        </h2>
      </>
    );
  const { item } = asked;
  const figure = figureOf(item);
  return (
    <>
      <span className="review-kind">{eyebrow(item)}</span>
      <div className="review-who">
        <span className="review-name">{nameOf(item)}</span>
      </div>
      {figure.text && (
        <div className="review-figure">
          <span className="fig-l">{figure.text}</span>
          {figure.unit && <span className="review-unit">{figure.unit}</span>}
        </div>
      )}
      {figure.line && <p className="review-line">{figure.line}</p>}
      <h2 id="setup-q" className="review-q">
        {questionOf(item)}
      </h2>
      <Choices item={item} meta={meta} busy={busy} onAnswer={onSend} onHold={() => {}} onReload={onReload} onSkip={onNext} />
    </>
  );
}

export function Setup({ meta, onChange }: { meta: Meta; onChange: () => void }) {
  // asked anew each time the page opens, past the shared cache: the first screen is the first question open now
  const [q, setQ] = useState<Questions | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const ask = useCallback(() => {
    api<Questions>("/api/setup")
      .then((answer) => {
        setQ(answer);
        setFailed(null);
      })
      .catch((err: unknown) => setFailed(err instanceof Error ? err.message : String(err)));
  }, []);
  useEffect(ask, [ask]);
  const loans = useApi<LoansAnswer>("/api/loans");
  // the screens as the page opened: an answer takes no screen away, so Edellinen and the count stay where they were
  const [screens, setScreens] = useState<Screen[] | null>(null);
  const [at, setAt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState<Record<string, string>>({});
  const heading = useRef<HTMLDivElement>(null);
  if (q && screens === null) {
    const first = screensOf(q);
    setScreens(first);
    setAt(firstOpen(q, first));
  }
  useEffect(() => {
    heading.current?.focus();
  }, [at]);

  if (failed && !q) return <Notice tone="error">{failed}</Notice>;
  if (!q || !screens) return <div className="review" aria-busy="true" />;

  const screen = screens[at]!;
  const last = screens.length - 1;
  const go = (to: number) => {
    setProblem(null);
    setAt(Math.max(0, Math.min(last, to)));
  };
  const reload = () => {
    ask();
    loans.reload();
    onChange();
  };
  /** Sends an answer and moves on; a refusal stays on the screen with its reason. */
  const send = (request: () => Promise<unknown>) => {
    setBusy(true);
    setProblem(null);
    request()
      .then(() => {
        reload();
        go(at + 1);
      })
      .catch((err: unknown) => setProblem(err instanceof Error ? err.message : String(err)))
      .finally(() => setBusy(false));
  };
  const account = screen.step === "account" ? q.accounts.find((a) => a.id === screen.id) : undefined;
  const loan = screen.step === "loan" ? q.loans.find((l) => l.key === screen.id) : undefined;
  const queued = screen.step === "income" ? q.income.find((i) => i.id === screen.id) : screen.step === "transfer" ? q.transfers.find((x) => x.id === screen.id) : undefined;
  const later = screen.step !== "end" && (account ? account.state !== "done" : !!loan || !!queued);
  const accountsDone = q.accounts.filter((a) => a.state === "done").length;
  // a payer or a transfer answered leaves the queue: of the screens the page opened with, the ones the queue no longer has
  const still = new Set([...q.income, ...q.transfers].map((x) => x.id));
  const queueCount = (step: SetupStep) => {
    const own = screens.filter((s) => s.step === step) as { id: string }[];
    return { done: own.filter((s) => !still.has(s.id)).length, total: own.length };
  };
  const [incomeCount, transferCount] = [queueCount("income"), queueCount("transfer")];
  // the place within the step: the third account of six, the first lender of four
  const inStep = screens.filter((s) => s.step === screen.step);
  const place = t("set.start.place", { at: inStep.indexOf(screen) + 1, of: inStep.length });

  return (
    <div className="review setup">
      <section className="card review-item" aria-labelledby={screen.step === "end" ? "setup-end" : "setup-q"} aria-busy={busy || undefined}>
        <div className="review-track" ref={heading} tabIndex={-1}>
          <progress className="review-progress" value={at} max={last} aria-label={t("set.start.steps")} />
          <span className="review-count">{screen.step === "end" ? t("set.start.done") : `${STEP_LABEL[screen.step]()} ${place}`}</span>
        </div>
        {screen.step === "account" && account && <AccountScreen key={account.id} account={account} meta={meta} busy={busy} onSend={send} />}
        {screen.step === "loan" && (
          <LoanScreen
            loan={loan}
            saved={saved[screen.id]}
            meta={meta}
            answer={loans.data}
            busy={busy}
            onSend={send}
            onSaved={(made) => {
              setSaved((s) => ({ ...s, [screen.id]: `${made.lender ?? made.name}: ${resultLine(made, loans.data!.fixings, meta.today)}` }));
              reload();
            }}
          />
        )}
        {(screen.step === "income" || screen.step === "transfer") && <QueueScreen key={screen.id} step={screen.step} asked={queued} meta={meta} busy={busy} onSend={send} onReload={reload} onNext={() => go(at + 1)} />}
        {screen.step === "end" && (
          <>
            <h2 id="setup-end" className="review-q">
              {t("set.start.done")}
            </h2>
            <ul className="setup-counts">
              <li>{t("set.start.count_accounts", { done: accountsDone, total: q.accounts.length })}</li>
              {incomeCount.total > 0 && <li>{t("set.start.count_income", incomeCount)}</li>}
              <li>{t("set.start.count_loans", { done: q.savedLoans, total: q.savedLoans + q.loans.length })}</li>
              {transferCount.total > 0 && <li>{t("set.start.count_transfers", transferCount)}</li>}
            </ul>
          </>
        )}
        {problem && (
          <Notice tone="error" className="review-error" as="p">
            {problem}
          </Notice>
        )}
        <div className="setup-nav">
          <Button disabled={busy || at === 0} onClick={() => go(at - 1)}>
            {t("set.start.prev")}
          </Button>
          {later && (
            <Button busy={busy} onClick={() => send(() => api("/api/marks", { method: "PUT", body: { subject: setupSubject(screen.step as SetupStep, (screen as { id: string }).id), mark: "dismissed" } }))}>
              {t("set.start.later")}
            </Button>
          )}
          {screen.step === "end" ? (
            <Button variant="primary" onClick={() => navigate("overview")}>
              {t("set.start.to_overview")}
            </Button>
          ) : (
            <Button variant={later ? undefined : "primary"} disabled={busy} onClick={() => go(at + 1)}>
              {t("set.start.next")}
            </Button>
          )}
        </div>
      </section>
    </div>
  );
}
