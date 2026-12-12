// Decision: which debt to pay down first, and whether the payments hold when the reference rate moves
import { belowWhole, cardLimitCents, inCostOrder, type LoanRow, type LoansReport, type MaybeTwice, type RateScenario } from "@banking/core";
import { Fragment, lazy, type ReactNode, Suspense } from "react";
import { changesLoan, hasWhatIf, intervalLabel, KIND_LABEL, referenceName } from "../../../components/loans/labels.ts";
import { type Column, Table } from "../../../components/table/Table.tsx";
import { Figure } from "../../../components/Figure.tsx";
import { FigurePanel } from "../../../components/FigurePanel.tsx";
import { FigureRow } from "../holdings/FigureRow.tsx";
import { QuestionChart, ReportPanel } from "../../../charts/forms/parts.tsx";
import { ACCOUNT_TYPE_LABEL, date, money, monthLongIn, percent, plainNumber } from "../../../format.ts";
import { sameDebtTwice } from "../parts.tsx";
import { typedByText } from "../../../part.ts";
import { LOAN_TERMS_HASH, loanEditHash, loanHash, LOANS_REPORT_ANCHOR } from "../../../routes.ts";
import { dearWord } from "../holdings/holding-rows.ts";
import { type LenderRow, LenderRows } from "../holdings/LenderRows.tsx";
import type { ReportSection, SectionProps } from "../types.ts";
import "../../../styles/statement.css";
import "../../../styles/loans.css";

const DebtPath = lazy(async () => ({ default: (await import("../../../charts/forms/DebtPath.tsx")).DebtPath }));
const DebtPathTable = lazy(async () => ({ default: (await import("../../../charts/forms/DebtPath.tsx")).DebtPathTable }));
// the plan, the what-if and the edit form load when the loans are shown or a loan's row is opened
const LoanDrill = lazy(async () => ({ default: (await import("../../../components/loans/LoanDrill.tsx")).LoanDrill }));
const PlanDrill = lazy(async () => ({ default: (await import("../../../components/loans/LoanDrill.tsx")).PlanDrill }));
const LoanChanges = lazy(async () => ({ default: (await import("../../../components/loans/LoanChanges.tsx")).LoanChanges }));
import { Notice } from "../../../components/ui/Notice.tsx";
import { figureName, t, tn } from "../../../text.ts";
import { showsHead } from "../../../components/net-label.ts";
/** A figure the loan has no value for: nothing is due, nothing was drawn, or the household has not told it. */
const DASH = "–";

interface LoanFigureProps {
  label: string;
  /** Null when the figure is not known: a dash. */
  value: string | null;
  sub?: string | null;
  /** Labelled values the figure is made of, each a row of its own under it. */
  parts?: readonly (readonly [label: string, value: string])[];
}

function LoanFigure({ label, value, sub, parts }: LoanFigureProps) {
  return (
    <div>
      <dt>{label}</dt>
      <dd className={value === null ? "unknown" : undefined}>
        {value === null ? DASH : value}
        {sub && <small>{sub}</small>}
        {parts && parts.length > 0 && (
          <dl className="loan-parts">
            {parts.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        )}
      </dd>
    </div>
  );
}

function payment(l: LoanRow): Pick<LoanFigureProps, "value" | "sub" | "parts"> {
  const p = l.payment;
  if (p.cents === null) {
    // the amortisation of an equal principal loan is known also when the interest on top of it is not
    if (p.unknown !== null) return { value: null, parts: p.amortisationCents !== null ? [[t("rpt.ln_repay"), money(p.amortisationCents)]] : [] };
    // nothing is due: a bullet pays at the end, any other loan owes nothing
    return l.repayment === "bullet" && (l.balance.cents ?? 0) > 0 ? { value: t("rpt.ln_bullet"), sub: t("rpt.ln_bullet_sub") } : { value: DASH };
  }
  const monthly = p.intervalMonths === 1;
  return {
    value: monthly ? t("rpt.ln_per_month", { amount: money(p.cents) }) : money(p.cents),
    sub: p.intervalMonths === null || monthly ? null : intervalLabel(p.intervalMonths).toLowerCase(),
    parts: p.interestCents !== null && p.amortisationCents !== null ? [[t("rpt.ln_interest"), money(p.interestCents)], [t("rpt.ln_repay"), money(p.amortisationCents)]] : [],
  };
}

/** The date of the last payment. A debt that owed nothing to begin with has none. */
function lastPayment(l: LoanRow): string | null {
  if (l.payoff.date) return date(l.payoff.date);
  if (l.payoff.never) return t("rpt.ln_no_paydown");
  return l.payoff.unknown ? null : DASH;
}

/**
 * One move of the reference rate, as far as it went: the payment and the interest of 12 months after it. Only a figure
 * the move has is named, so a loan without a plan tells its interest alone, and a move with no figure is no line (null).
 */
function scenario(s: RateScenario): string | null {
  const moved = Math.abs(s.movedBp ?? s.shiftBp);
  const points = moved === 100 ? t("rpt.ln_pp_one") : t("rpt.ln_pp_n", { n: plainNumber(moved / 100) });
  const figures = [
    ...(s.paymentCents !== null ? [t("rpt.ln_fig_payment", { amount: money(s.paymentCents) })] : []),
    ...(s.interestCents !== null ? [t("rpt.ln_fig_interest", { amount: money(s.interestCents, false) })] : []),
  ];
  return figures.length ? t(s.shiftBp < 0 ? "rpt.ln_rate_down" : "rpt.ln_rate_up", { points, figures: figures.join(", ") }) : null;
}

/** The word of each group of `quality`. */
const QUALITY_LABEL: Record<LoansReport["quality"][number]["group"], () => string> = {
  dear: () => t("rpt.ln_quality_dear"),
  wearing: () => t("rpt.ln_quality_wearing"),
  cheap: () => t("rpt.ln_quality_cheap"),
  unknown: () => t("rpt.ln_quality_unknown"),
};

/** A word under a loan's name unless it only repeats the name: "Asuntolaina" under the name "Asuntolaina". */
const unlessName = (word: string, name: string) => (word.trim().toLowerCase() === name.trim().toLowerCase() ? null : word);

/** What a debt's row says under its name: what kind of debt it is, the lender, and whose it is. */
function about(l: LoanRow): string {
  const card = l.accountType === "credit_card";
  const kind = l.accountType
    ? card
      ? null
      : [t("rpt.ln_connected"), unlessName(ACCOUNT_TYPE_LABEL[l.accountType] ?? l.accountType, l.name)].filter(Boolean).join(" · ")
    : [unlessName(KIND_LABEL[l.kind], l.name), l.lender].filter(Boolean).join(" · ");
  return [kind, typedByText(l.typedBy)].filter(Boolean).join(" · ");
}

/**
 * What the row of a debt does not show: the balance as told, the payment and its parts, the last payment unless the
 * what-if shows it, the viewer's share, a card's limit and a move of the reference rate. `limitCents`: the limit of a
 * connected card, when it has one to tell.
 */
function LoanFacts({ l, limitCents, whatIf }: { l: LoanRow; limitCents: number | null; whatIf: boolean }) {
  const card = l.accountType === "credit_card";
  const moves = l.scenarios.map(scenario).filter((line): line is string => line !== null);
  const figures: LoanFigureProps[] = [
    // a balance no plan moved forward is the one that was told, with its day
    ...(!card && l.balance.cents !== null && l.balance.unknown ? [{ label: t("rpt.ln_debt"), value: money(l.balance.cents), sub: t("rpt.ln_left_on", { date: date(l.balanceDate) }) }] : []),
    ...(card ? (limitCents !== null ? [{ label: t("rpt.ln_limit"), value: money(limitCents) }] : []) : [{ label: t("rpt.ln_payment"), ...payment(l) }, ...(whatIf ? [] : [{ label: t("rpt.ln_last_due"), value: lastPayment(l) }])]),
    // a rate that is known and that no what-if line below tells: the nominal rate and the reference it follows
    ...(!whatIf && l.rateBp !== null ? [{ label: t("rpt.ln_rate"), value: percent(l.rateBp / 10_000, 2), sub: l.reference ? referenceName(l.reference) : null }] : []),
    ...(belowWhole(l.part) ? [{ label: t("rpt.ln_your_share"), value: percent((l.part.to - l.part.from) / l.part.of) }] : []),
  ];
  return (
    <>
      {figures.length > 0 && (
        <dl className="loan-figures">
          {figures.map((f) => (
            <LoanFigure key={f.label} {...f} />
          ))}
        </dl>
      )}
      {moves.length > 0 && <p className="loan-scenario">{moves.join(" ")}</p>}
    </>
  );
}

/** A debt of the list: a saved loan or connected debt, or one nobody told the balance of. */
type Entry = { id: string; loan: LoanRow; unsaved?: undefined } | { id: string; unsaved: LoansReport["unsaved"][number]; loan?: undefined };

const Unknown = ({ children = DASH }: { children?: ReactNode }) => <span className="loan-unknown">{children}</span>;

/** Core's rate of the debt, the plan's own, fees in, and the class word of a dear debt: a debt core cannot cost is said to be unknown, never shown as 0 %. */
function rateCell(l: LoanRow) {
  const rateMilli = l.cost?.rateMilli ?? null;
  if (rateMilli === null) return <Unknown>{t("bills.after_unknown")}</Unknown>;
  const word = dearWord(l.cost?.costClass ?? null);
  return (
    <>
      {percent(rateMilli / 100_000, 2)}
      {word && <strong className="loan-class">{word}</strong>}
    </>
  );
}

/** A debt with no balance keeps its row in the table of the debts and says so in the value cell. */
const hasBalance = (e: Entry): boolean => e.loan !== undefined && e.loan.balance.cents !== null;

/** The columns of the debts. `rates` and `costs`: some debt has that figure; a column that would hold only dashes is left out. */
const columns = (rates: boolean, costs: boolean): Column<Entry>[] => [
  {
    key: "name",
    label: t("rpt.ln_col_debt"),
    kind: "text",
    rowHead: true,
    cell: (e) => {
      const sub = e.loan ? about(e.loan) : [e.unsaved.card ? t("set.ri.credit_card") : e.unsaved.kindUnknown ? t("set.ri.credit_kind_not_known") : null].filter(Boolean).join(" · ");
      return (
        <>
          <span className="loan-name">{e.loan ? e.loan.name : e.unsaved.name}</span>
          {sub && <small className="loan-about">{sub}</small>}
        </>
      );
    },
  },
  {
    key: "balance",
    label: t("rpt.ln_col_balance"),
    kind: "money",
    main: true,
    cell: (e) => (e.loan && e.loan.balance.cents !== null ? money(e.loan.balance.cents, false) : <Unknown />),
  },
  ...(rates ? [{ key: "rate", label: t("rpt.ln_col_rate"), kind: "share", cell: (e) => (e.loan ? rateCell(e.loan) : <Unknown>{t("bills.after_unknown")}</Unknown>) } satisfies Column<Entry>] : []),
  ...(costs ? [{ key: "cost", label: t("rpt.ln_cost12"), kind: "money", cell: (e) => (e.loan?.cost?.next12 ? money(e.loan.cost.next12.cents, false) : <Unknown />) } satisfies Column<Entry>] : []),
];

/** "A", "A ja B", "A, B ja C" */
const listed = (names: readonly string[], last: string) => (names.length === 1 ? names[0]! : `${names.slice(0, -1).join(", ")} ${last} ${names.at(-1)}`);
const and = () => t("rpt.ln_and");
const or = () => t("rpt.ln_or");

/** The two sides of a debt that may be there twice: any one of the saved loans, and every account beside them. */
const sides = (twin: MaybeTwice) =>
  t("rpt.ln_sides", {
    loans: listed(twin.loans.map((l) => l.name), or()),
    accounts: t(twin.accounts.length === 1 ? "rpt.ln_acct_one" : "rpt.ln_acct_many", { names: listed(twin.accounts.map((a) => a.name), and()) }),
  });

/** A link that ends a sentence: it opens a loan's editor in its row of Lainat. */
interface Offer {
  label: string;
  href: string;
}

/**
 * What the household can do about a debt that may be twice: link a saved loan to one of its own accounts, one link for
 * each loan beside each account. An account of another member is not offered, since only its owner's loan links to it,
 * and neither is a loan another member typed in (`typists`, by loan id): its editor opens for its typist alone.
 */
function offers(twin: MaybeTwice, own: ReadonlySet<string>, typists: ReadonlyMap<string, string>): Offer[] {
  return twin.loans
    .filter((l) => !typists.has(l.id))
    .flatMap((l) =>
      twin.accounts
        .filter((a) => own.has(a.id))
        .map((a) => ({ label: t("rpt.ln_link", { loan: l.name, account: a.name }), href: loanEditHash(l.id, a.id) })),
    );
}

/** Who typed in the saved loans of a set when none of them is the viewer's own: only they can remove one. Nobody when the viewer has a loan in it. */
const removers = (twin: MaybeTwice, typists: ReadonlyMap<string, string>): string[] => (twin.loans.every((l) => typists.has(l.id)) ? [...new Set(twin.loans.map((l) => typists.get(l.id)!))] : []);

/**
 * A debt that may be in the total twice, and what takes the second one out: the link of the loan to the account, which
 * counts the pair once. With no account of the household's own to link to, removing the saved loan does it: the viewer
 * removes their own, and `others` names who can when every saved loan of the set is another member's.
 */
function twice(twin: MaybeTwice, linkable: boolean, others: readonly string[]): string {
  const remove = others.length ? t("rpt.ln_remove_others", { names: listed(others, or()) }) : t("rpt.ln_remove_own");
  const fix = linkable ? t("rpt.ln_fix_link") : t("rpt.ln_fix_remove", { remove });
  return t("rpt.ln_twice", { same: sameDebtTwice(), sides: sides(twin), fix });
}

/**
 * A debt that may be twice in the accounts less the debts alone: an account below zero beside a saved credit line. The
 * debt total holds it once, and removing the saved loan would take it out of that total, so the sentence tells what
 * the figure would be and advises no step. The figure is the net one at the head of the page, named as it is there.
 */
function overdraftTwice(): string {
  return t("rpt.ln_overdraft", { label: figureName("netWorth") });
}

/** A set of saved loans is one entry of its list, so its ids are a key no other sentence has. */
const idsOf = (twin: MaybeTwice) => twin.loans.map((l) => l.id).join(" ");

interface Note {
  key?: string;
  text: string;
  warn?: boolean;
  /** Links that end the sentence. */
  offers?: Offer[];
}

/** A debt that may be in a figure twice. `less`: the page tells the accounts less the debts, as it does for today. `own`: the ids of the viewer's own accounts. */
function notes(r: LoansReport, less: boolean, own: ReadonlySet<string>): Note[] {
  const typists = new Map(r.loans.flatMap((l): [string, string][] => (l.typedBy ? [[l.id, l.typedBy]] : [])));
  return [
    ...r.maybeTwice.map((twin) => {
      const links = offers(twin, own, typists);
      return { key: `twice ${idsOf(twin)}`, text: twice(twin, links.length > 0, removers(twin, typists)), warn: true, offers: links };
    }),
    ...(less && r.overdraftTwice.length > 0 ? [{ key: "overdraft", text: overdraftTwice(), warn: true }] : []),
  ];
}

/** "maaliskuussa 2041": the month a date falls in, in the inessive (every month's name ends in -kuu). */
const inMonth = (day: string) => monthLongIn(day.slice(0, 7));

/** The answer under the path: when the last loan is paid, what is still to pay, and what a rise of the reference rate adds. */
function pathAnswer(path: NonNullable<LoansReport["path"]>): string {
  const up = path.moves.find((m) => m.shiftBp > 0);
  return [
    path.payoff && t("rpt.ln_path_last", { month: inMonth(path.payoff) }),
    t("rpt.ln_path_now", { debt: money(path.balanceCents[0]!, false), interest: money(path.interestCents[0]!, false) }),
    up && t("rpt.ln_path_up", { amount: money(up.extraCents, false) }),
  ]
    .filter(Boolean)
    .join(" ");
}

/**
 * Whether Lainat lists the household's debts: it saved a loan, or a loan or card it has not told the balance of is
 * paid. The loans panel of Varat ja velat is left out then, so no loan is listed twice or none; the cards panel stays,
 * as the card face is the one place a card is drawn.
 */
export const listsLoans = (r: Pick<LoansReport, "saved" | "unsaved">): boolean => r.saved > 0 || r.unsaved.length > 0;

function Loans({ ctx }: SectionProps) {
  const r = ctx.data.loans;
  const { path } = r;
  const b = ctx.data.balances;
  // the accounts less the debts are told for today only, as the debts are: a range that ends before today has no point for them
  const last = b.months.length - 1;
  const less = last >= 0 && b.months[last] === ctx.running;
  const m = r.monthly;
  // the known payments of every debt listed, with how many have no figure; with none known a dash, never 0.
  // Only bullets owe: there is no payment to add up, and a zero would hide the interest they pay
  const monthly =
    m.cents !== null
      ? m.unknown > 0
        ? t("rpt.ln_payments_atleast", { amount: money(m.cents, false) })
        : money(m.cents, false)
      : m.unknown > 0
        ? DASH
        : r.payments.bullets > 0
          ? t("rpt.ln_no_payments")
          : money(0, false);
  const lines = notes(r, less, new Set(ctx.meta.accounts.map((a) => a.id)));
  // the limit of a connected card is the account's own: a card at a part shows the viewer's part of what is used, and no limit beside it
  const limitOf = (l: LoanRow) => (l.accountType === "credit_card" && !belowWhole(l.part) ? cardLimitCents(ctx.meta.accounts.find((a) => `account:${a.id}` === l.id)?.creditLimitCents) : null);
  // the server's order, dearest first: the web never sorts the debts
  const entries: Entry[] = [...inCostOrder(r.loans).map((loan): Entry => ({ id: loan.id, loan })), ...r.unsaved.map((unsaved, i): Entry => ({ id: `unsaved ${i}`, unsaved }))];
  // where "Täydennä lainat" leads: the list when it still asks about an unsaved debt (not `asked`) or a connected card's
  // unknown rate (the list keeps asking it), else the drill of the first saved loan the viewer can change whose cost has a
  // missing fact (its own form asks for it), else nowhere
  // a lender typed in this section's own rows is not sent to the list
  const listAsks = r.unsaved.some((u) => !u.asked && (u.key === undefined || u.kind === undefined)) || r.loans.some((l) => l.id.startsWith("account:") && l.accountType === "credit_card" && l.cost?.unknown === "rate");
  const ownUnknown = r.loans.find((l) => changesLoan(l) && l.cost?.unknown != null);
  const fillHref = listAsks ? LOAN_TERMS_HASH : ownUnknown ? loanHash(ownUnknown.id) : null;
  // a lender the rows show is typed here, in its own row of fields (the form of Aloitus); every other debt is a row of the table, with no balance said so
  const lenders: LenderRow[] = r.unsaved.flatMap((u) => (u.key !== undefined && u.kind !== undefined ? [{ key: u.key, name: u.name, kind: u.kind, kindUnknown: u.kindUnknown === true, baseCents: u.baseCents ?? null, monthlyCents: u.monthlyCents, ...(u.euribor ? { euribor: u.euribor } : {}), ...(u.estimate ? { estimate: u.estimate } : {}) }] : []));
  const typedHere = (e: Entry): boolean => e.unsaved?.key !== undefined && e.unsaved.kind !== undefined;
  const tabled = entries.filter((e) => hasBalance(e) || !typedHere(e));
  // a column is shown when a debt has its figure: one of dashes alone says nothing
  const rates = tabled.some((e) => (e.loan?.cost?.rateMilli ?? null) !== null);
  const costs = r.cost12.cents !== null || tabled.some((e) => e.loan?.cost?.next12 != null);
  // the debts the household has not told the balance of: one link to where they are typed, in the head of the page's tiles when that asks already
  const asking = r.unsaved.filter((u) => !u.asked && (u.key === undefined || u.kind === undefined)).length;
  const addBalances = asking > 0;
  // each debt's payment, the figure of Maksut kuukaudessa opens them; a card has none to tell, and a lender typed in its own row tells it there
  const payments = entries.flatMap((e) => (e.loan ? (e.loan.accountType === "credit_card" ? [] : [{ id: e.id, name: e.loan.name, value: payment(e.loan).value === null ? DASH : [payment(e.loan).value, payment(e.loan).sub].filter(Boolean).join(" ") }]) : e.unsaved.card || typedHere(e) ? [] : [{ id: e.id, name: e.unsaved.name, value: e.unsaved.monthlyCents === null ? DASH : t("rpt.ln_per_month", { amount: money(e.unsaved.monthlyCents, false) }) }]));
  const paymentRows = (
    <dl className="st-rows">
      {payments.map((p) => (
        <FigureRow key={p.id} label={p.name}>
          {p.value}
        </FigureRow>
      ))}
    </dl>
  );
  return (
    // the one link to what the cost waits for stands in the head, so it is there also when no debt has a cost to show a column for
    <ReportPanel id={section.id} title={section.title} actions={addBalances ? <a className="btn-link" href={LOAN_TERMS_HASH}>{tn(asking, "holdings.add_balances_one", "holdings.add_balances_many")}</a> : r.cost12.cents === null && fillHref !== null ? <a className="btn-link" href={fillHref}>{t("rpt.ln_fill")}</a> : undefined}>
      {/* the figures of the section: the payments of a month (with no loan saved there is no sum to add up, only the rows of the unsaved debts), the cost of the next twelve months, and the debts' total when the head of the page is not shown */}
      {(r.loans.length > 0 || payments.length > 0) && (
        <div className="kv">
          <div>
            <div className="k">{t("rpt.ln_payments_month")}</div>
            <div className="v">
              {payments.length === 0 ? (
                <Figure text={monthly} size="m" />
              ) : r.loans.length > 0 ? (
                <FigurePanel label={t("rpt.ln_payments_month")} figure={<Figure text={monthly} size="m" />}>
                  {paymentRows}
                </FigurePanel>
              ) : (
                paymentRows
              )}
            </div>
          </div>
          {r.loans.length > 0 && costs && (
            <div>
              <div className="k">{t("rpt.ln_cost12")}</div>
              <div className="v">{r.cost12.cents === null ? <Unknown /> : <Figure text={money(r.cost12.cents, false)} size="m" />}</div>
            </div>
          )}
          {r.loans.length > 0 && !showsHead(b) && (
            <div>
              <div className="k">{t(r.unsaved.length > 0 ? "holdings.debts_known" : "holdings.debts_total")}</div>
              <div className="v">{r.totalKnown ? <Figure text={money(r.total.cents, false)} size="m" /> : <Unknown />}</div>
            </div>
          )}
        </div>
      )}
      {/* what the debts cost and bought, the groups core's (`quality`), dearest first: which to pay first and which to leave to run */}
      {r.loans.length > 0 && r.quality.length > 0 && (
        <>
          <h3 className="loan-plan-head">{t("rpt.ln_quality_head")}</h3>
          <dl className="st-rows">
            {r.quality.map((g) => (
              <Fragment key={g.group}>
                <FigureRow label={`${QUALITY_LABEL[g.group]()} (${g.ids.length})`} bad={g.group === "dear"}>
                  {g.balanceCents === null ? DASH : money(g.balanceCents, false)}
                </FigureRow>
                <FigureRow label={t("rpt.ln_cost12")}>{g.costCents === null ? DASH : money(g.costCents, false)}</FigureRow>
              </Fragment>
            ))}
          </dl>
          {r.quality.length > 1 && <p className="loan-wi-status">{t("rpt.ln_quality_first")}</p>}
        </>
      )}
      {lines.length > 0 && (
        <ul className="loans-notes">
          {lines.map((n) => {
            const body = (
              <>
                {n.text}
                {n.offers?.map((o) => (
                  <Fragment key={o.href}>
                    {" "}
                    <a href={o.href}>{o.label}</a>
                  </Fragment>
                ))}
              </>
            );
            return n.warn ? (
              <Notice key={n.key ?? n.text} as="li" tone="warning">
                {body}
              </Notice>
            ) : (
              <li key={n.key ?? n.text}>{body}</li>
            );
          })}
        </ul>
      )}
      {path && path.tops[0]! > 0 && (
        <QuestionChart
          id="lainat-polku"
          question={t("rpt.ln_q_path")}
          answer={pathAnswer(path)}
          table={
            <Suspense fallback={null}>
              <DebtPathTable path={path} />
            </Suspense>
          }
        >
          <Suspense fallback={null}>
            <DebtPath path={path} />
          </Suspense>
        </QuestionChart>
      )}
      {path && path.tops[0]! > 0 && <hr className="qc-rule" />}
      <Suspense fallback={null}>
        <PlanDrill plan={r.plan} basis={r.consolidation} loans={r.loans} today={ctx.meta.today} />
      </Suspense>
      {tabled.length > 0 && (
      <Table<Entry>
        caption={t("rpt.ln_caption")}
        className="loan-table"
        rows={tabled}
        rowKey={(e) => e.id}
        columns={columns(rates, costs)}
        drill={(e) =>
          e.loan ? (
            <>
              <LoanFacts l={e.loan} limitCents={limitOf(e.loan)} whatIf={hasWhatIf(e.loan)} />
              <Suspense fallback={null}>
                <LoanDrill l={e.loan} today={ctx.meta.today} whatIf={hasWhatIf(e.loan)} />
                {changesLoan(e.loan) && <LoanChanges id={e.loan.id} meta={ctx.meta} say={ctx.sayLoan} />}
              </Suspense>
            </>
          ) : null
        }
        drillLabel={(e) => (e.loan ? e.loan.name : e.unsaved.name)}
        toolbar={false}
        csv={false}
      />
      )}
      <LenderRows lenders={lenders} today={ctx.meta.today} onSaved={() => ctx.reload?.()} />
    </ReportPanel>
  );
}

export const section: ReportSection = {
  id: LOANS_REPORT_ANCHOR,
  get title() {
    return t("rpt.sec_loans");
  },
  // right under Saldot: what is owed after what is held
  order: 115,
  page: "balances",
  reports: ["loans", "balances"],
  // balances is read for the running month only: whether the page tells the accounts less the debts
  ofToday: ["balances"],
  // a household with no saved loan and no unsaved one sees what it saw: its connected debts are in Saldot
  visible: (ctx) => listsLoans(ctx.data.loans),
  Component: Loans,
};
