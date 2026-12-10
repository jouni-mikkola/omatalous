// Decision: which account to move money from, which card owes most and how each moved in the last 90 days, and how far each loan has been paid
import { cardName } from "@banking/core";
import { Fragment, type ReactNode } from "react";
import { Figure } from "../../../components/Figure.tsx";
import { date, lastFourMask, money, percent, signedMoney } from "../../../format.ts";
import { partText, typedByText } from "../../../part.ts";
import { loanHash } from "../../../routes.ts";
import { t } from "../../../text.ts";
import type { DashboardData, Meta, ReportsData } from "../../../types.ts";
import { ACCOUNT_TYPES, accountRows, cardMasks, dearWord, figure, maskedNames } from "./holding-rows.ts";
import { Tick } from "./Tick.tsx";
import "../../../styles/balances-page.css";
import "../../../styles/holdings.css";

type Answer = DashboardData["holdings"];

/** Which group of rows a pick on the chart leaves: the accounts (money held), the cards (debt), or all of them. */
export type HoldingSide = "cash" | "debt" | null;

/** One row's change over the last 90 days: good when what is held grew or what is owed shrank, as the server gives it. Nothing where it is not known. */
function Change({ cents, owed }: { cents: number | null | undefined; owed: boolean }) {
  if (cents === null || cents === undefined) return <span className="bal-change" />;
  const worse = owed ? cents > 0 : cents < 0;
  // the column head names the change where there is a column; on a phone the row names it itself
  return (
    <span className="bal-change" data-tone={cents === 0 ? undefined : worse ? "bad" : "good"}>
      {signedMoney(cents)}
      <span className="bal-change-word"> {t(owed ? "holdings.change_90_debt" : "holdings.change_90")}</span>
    </span>
  );
}

function PanelHead({ title, sum, owed = false }: { title: string; sum?: string; owed?: boolean }) {
  return (
    <header className="bal-panel-head">
      <h3 className="kicker">{title}</h3>
      <span className="kicker bal-change">{t(owed ? "holdings.change_90_debt" : "holdings.change_90")}</span>
      <span className="bal-head-sum">{sum && <Figure text={sum} size="s" />}</span>
    </header>
  );
}

function Panel({ children }: { children: ReactNode }) {
  return <section className="bal-panel">{children}</section>;
}

function Accounts({ holdings, meta, changes, whole }: { holdings: Answer; meta: Meta; changes: Map<string, number | null>; whole: boolean }) {
  const { accounts } = holdings;
  const masks = maskedNames(accounts);
  const types = ACCOUNT_TYPES.map((type) => ({ type, rows: accounts.filter((a) => a.type === type) })).filter((g) => g.rows.length > 0);
  // the bank is named only when the accounts are at more than one: one name for every row says nothing
  const banks = new Set(accounts.map((a) => a.bank));
  return (
    <Panel>
      <PanelHead title={t("holdings.accounts")} {...(holdings.accountsCents !== null ? { sum: money(holdings.accountsCents) } : {})} />
      <ul className="bal-rows">
        {types.map((g) => (
          <Fragment key={g.type}>
            {types.length > 1 && (
              <li className="bal-group">
                <h4 className="kicker">{t(`holdings.${g.type}`)}</h4>
                {g.rows.length > 1 && <span className="bal-group-sum">{figure(holdings.typeCents[g.type])}</span>}
              </li>
            )}
            {g.rows.map((a) => {
              // an account cut by who paid has no share to name, and its row says it is the viewer's part
              const part = partText(a.part, "account", meta.accounts.find((m) => m.id === a.id)?.traced, whole);
              const mask = masks.get(a.id);
              const sub = [banks.size > 1 ? a.bank : null, a.loanPayment ? t("holdings.loan_account") : null, part, a.balanceAt ? t("holdings.balance_on", { date: date(a.balanceAt, meta.today) }) : null].filter(Boolean).join(" · ");
              return (
                <li key={a.id} className="bal-account">
                  <div className="bal-account-name">
                    <a href={accountRows(a.id, meta.today)} title={mask ? `${a.name} ${lastFourMask(mask)}` : a.name}>
                      {a.name}
                    </a>
                    {mask && <span className="muted"> {lastFourMask(mask)}</span>}
                    {sub && <p className="bal-sub">{sub}</p>}
                  </div>
                  <Change cents={changes.get(a.id)} owed={false} />
                  <span className="bal-account-sum">
                    <Tick state={a.reconcile} />
                    <Figure text={figure(a.balanceCents, a.foreign)} size="m" />
                  </span>
                </li>
              );
            })}
          </Fragment>
        ))}
      </ul>
    </Panel>
  );
}

function Cards({ holdings, meta, changes, whole }: { holdings: Answer; meta: Meta; changes: Map<string, number | null>; whole: boolean }) {
  const { cards, cardsCents } = holdings;
  const masks = cardMasks(cards);
  return (
    <Panel>
      <PanelHead owed title={t("holdings.cards")} {...(cards.length > 1 && cardsCents !== null ? { sum: money(cardsCents) } : {})} />
      <ul className="bal-rows">
        {cards.map((c) => {
          const over = c.overCents !== null && c.overCents > 0;
          const mask = masks.get(c.id);
          const sub = [
            c.limitCents !== null ? t("tx.account_used_of", { used: figure(c.usedCents), limit: money(c.limitCents) }) : null,
            dearWord(c.costClass),
            partText(c.part, "debt", false, whole),
          ].filter(Boolean).join(" · ");
          return (
            <li key={c.id} className="bal-card">
              <div className="bal-account-name">
                <a href={accountRows(c.id, meta.today)}>{cardName(c.name)}</a>
                {mask && <span className="muted"> {lastFourMask(mask)}</span>}
                {sub && <p className="bal-sub">{sub}</p>}
              </div>
              <Change cents={changes.get(c.id)} owed />
              <span className={over ? "bal-account-sum bal-bad" : "bal-account-sum"}>
                <Tick state={c.reconcile} />
                <Figure text={over ? figure(c.overCents) : figure(c.usedCents)} size="m" />
              </span>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

function Loans({ holdings, today, whole }: { holdings: Answer; today: string; whole: boolean }) {
  const { loans, loansCents } = holdings;
  return (
    <Panel>
      <PanelHead title={t("holdings.loans")} {...(loans.length > 1 && loansCents !== null ? { sum: money(loansCents) } : {})} />
      <ul className="bal-rows">
        {loans.map((l) => {
          const lines = [
            l.monthlyPaymentCents !== null ? `${t("holdings.monthly")} ${money(l.monthlyPaymentCents)}` : null,
            l.paidPercent !== null && !l.paidOff ? t("holdings.paid_percent", { percent: percent(l.paidPercent / 100) }) : null,
            l.endDate && !l.paidOff ? t("holdings.ends", { date: date(l.endDate, today) }) : null,
            l.lender,
            dearWord(l.costClass),
            l.paidOff ? t("holdings.paid_off") : null,
            l.part && partText(l.part, "debt", false, whole),
            l.typedBy && typedByText(l.typedBy),
          ].filter(Boolean);
          return (
            <li key={l.id} className="bal-loan">
              <div className="bal-account-name">
                <a href={loanHash(l.id)}>{l.name}</a>
                <p className="bal-sub">{lines.join(" · ")}</p>
                {l.maybeTwice && <p className="bal-sub">{t("holdings.twice_see", { twice: t("holdings.twice") })}</p>}
              </div>
              <span className="bal-change" />
              <span className="bal-account-sum">{!l.paidOff && <Figure text={figure(l.leftCents)} size="m" />}</span>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

/**
 * The accounts, the credit cards and the loans of `holdings` as hairline lists under the chart, each with the sum of its group in its
 * head and, per account and card, what the row moved in the last 90 days (`changes`, the server's `rowChanges`): every figure is the
 * answer's own, shown as given. A group with nothing in it is left out, and a pick of a side on the chart (`side`) leaves the other
 * side's lists out. The name of an account, a card or a loan is a link: to the account's rows in Tapahtumat, to the loan in Lainat.
 * `whole`: Koko talous, where every figure is the whole of a joint account or debt. `loansListed`: the report Lainat lists the loans (and the debts that lack a balance) under the lists, so no loan is listed twice.
 */
export function HoldingPanels({ holdings, meta, loansListed, changes, side = null, whole = false }: { holdings: Answer; meta: Meta; loansListed: boolean; changes: ReportsData["balances"]["rowChanges"]; side?: HoldingSide; whole?: boolean }) {
  const { accounts, cards } = holdings;
  const loans = loansListed ? [] : holdings.loans;
  if (accounts.length + cards.length + loans.length === 0) return null;
  const byId = new Map(changes.byAccount.map((c) => [c.accountId, c.cents]));
  return (
    <div className="bal-grid">
      {accounts.length > 0 && side !== "debt" && <Accounts holdings={holdings} meta={meta} changes={byId} whole={whole} />}
      {cards.length > 0 && side !== "cash" && <Cards holdings={holdings} meta={meta} changes={byId} whole={whole} />}
      {loans.length > 0 && side === null && <Loans holdings={holdings} today={meta.today} whole={whole} />}
    </div>
  );
}
