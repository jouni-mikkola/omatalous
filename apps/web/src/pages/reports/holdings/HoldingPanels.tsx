// Decision: which account to move money from, how much of each card is used and when its bill falls, and how far each loan has been paid
import { cardName } from "@banking/core";
import { Fragment } from "react";
import { query } from "../../../api.ts";
import { AccountMark, cardBankOf } from "../../../components/BankLogo.tsx";
import { Figure } from "../../../components/Figure.tsx";
import { css } from "../../../css.ts";
import { date, money, percent } from "../../../format.ts";
import { useApi } from "../../../hooks.ts";
import { partText, typedByText } from "../../../part.ts";
import { periodRange } from "../../../period.ts";
import { loanHash } from "../../../routes.ts";
import { t } from "../../../text.ts";
import type { DashboardData, Meta, Scope } from "../../../types.ts";
import { CardFace } from "./CardFace.tsx";
import { CreditArc } from "./CreditArc.tsx";
import { ACCOUNT_TYPES, accountRows, cardFlowLines, dearWord, figure, maskedNames } from "./holding-rows.ts";
import { Tick } from "./Tick.tsx";
import "../../../styles/balances-page.css";
import "../../../styles/holdings.css";

type Answer = DashboardData["holdings"];

/** The share of a whole as a bar; `percent` is a whole percent of the answer's and no figure is made here. */
function ShareBar({ percent: share }: { percent: number }) {
  return (
    <span className="bal-share" aria-hidden="true">
      <span ref={css({ "inline-size": `${share}%` })} />
    </span>
  );
}

function PanelHead({ title, sum }: { title: string; sum?: string }) {
  return (
    <header className="bal-panel-head">
      <h3 className="kicker">{title}</h3>
      {sum && <Figure text={sum} size="s" />}
    </header>
  );
}

function Accounts({ holdings, meta }: { holdings: Answer; meta: Meta }) {
  const { accounts, accountShares } = holdings;
  const masks = maskedNames(accounts);
  const types = ACCOUNT_TYPES.map((type) => ({ type, rows: accounts.filter((a) => a.type === type) })).filter((g) => g.rows.length > 0);
  const banks = meta.bank?.banks ?? [];
  return (
    <section className="card bal-panel">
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
              const part = partText(a.part, "account", meta.accounts.find((m) => m.id === a.id)?.traced);
              const share = accountShares?.[accounts.indexOf(a)] ?? null;
              const mask = masks.get(a.id);
              return (
                <li key={a.id} className="bal-account">
                  <AccountMark name={a.name} institution={a.bank} banks={banks} />
                  <div className="bal-account-name">
                    <a href={accountRows(a.id, meta.today)} title={mask ? `${a.name} ·· ${mask}` : a.name}>
                      {a.name}
                    </a>
                    {mask && <span className="muted"> ·· {mask}</span>}
                    <p className="bal-sub">
                      {[a.bank, a.loanPayment ? t("holdings.loan_account") : null, part, a.balanceAt ? t("holdings.balance_on", { date: date(a.balanceAt, meta.today) }) : null].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  <span className="bal-account-sum">
                    <Tick state={a.reconcile} />
                    <Figure text={figure(a.balanceCents, a.foreign)} size="m" />
                  </span>
                  {share !== null && <ShareBar percent={share} />}
                </li>
              );
            })}
          </Fragment>
        ))}
      </ul>
    </section>
  );
}

function Cards({ holdings, meta, scope }: { holdings: Answer; meta: Meta; scope: Scope }) {
  const { cards, cardsCents } = holdings;
  // the card bills of the front page's own answer, the one the account view reads too
  const { data } = useApi<DashboardData>(`/api/dashboard${query({ ...periodRange("month", meta.today), scope })}`, true);
  const banks = meta.bank?.banks ?? [];
  return (
    <section className="card bal-panel">
      <PanelHead title={t("holdings.cards")} {...(cards.length > 1 && cardsCents !== null ? { sum: money(cardsCents) } : {})} />
      <ul className="bal-rows">
        {cards.map((c) => {
          const over = c.overCents !== null && c.overCents > 0;
          const href = accountRows(c.id, meta.today);
          const bill = data?.ahead?.upcoming.find((r) => r.source === "card" && r.cardId === c.id && r.cents !== null);
          const name = cardName(c.name);
          const lines = [dearWord(c.costClass), partText(c.part, "debt"), c.balanceAt ? t("holdings.balance_on", { date: date(c.balanceAt, meta.today) }) : null].filter(Boolean);
          return (
            <li key={c.id} className="bal-card">
              <CardFace card={{ name, mask: c.mask }} bank={cardBankOf(c.name, c.bank, banks)} href={href} />
              <div className="bal-card-body">
                <p className="kicker">{over ? t("holdings.over") : t("holdings.used")}</p>
                <div className="bal-card-figure">
                  <span className={over ? "bal-bad" : undefined}>
                    <Tick state={c.reconcile} />
                    <Figure text={over ? figure(c.overCents) : figure(c.usedCents)} size="m" />
                  </span>
                  <CreditArc usedCents={c.usedCents} limitCents={c.limitCents} />
                </div>
                {c.limitCents !== null && (
                  <p className="bal-sub">
                    {t("tx.account_used_of", { used: figure(c.usedCents), limit: money(c.limitCents) })}
                    {!over && c.freeCents !== null && ` · ${t("holdings.free")} ${money(c.freeCents)}`}
                  </p>
                )}
                {bill && <p className="bal-bill">{t("tx.account_next_bill", { date: date(bill.date, meta.today), sum: money(Math.abs(bill.cents!)) })}</p>}
                {lines.length > 0 && <p className="bal-sub">{lines.join(" · ")}</p>}
                {cardFlowLines(c.flow).map((line) => (
                  <p key={line} className="bal-sub">
                    {line}
                  </p>
                ))}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Loans({ holdings, today }: { holdings: Answer; today: string }) {
  const { loans, loansCents } = holdings;
  return (
    <section className="card bal-panel">
      <PanelHead title={t("holdings.loans")} {...(loans.length > 1 && loansCents !== null ? { sum: money(loansCents) } : {})} />
      <ul className="bal-rows">
        {loans.map((l) => {
          const lines = [l.lender, dearWord(l.costClass), l.paidOff ? t("holdings.paid_off") : null, l.part && partText(l.part, "debt"), l.typedBy && typedByText(l.typedBy)].filter(Boolean);
          return (
            <li key={l.id} className="bal-loan">
              <div className="bal-loan-head">
                <a className="bal-loan-name" href={loanHash(l.id)}>
                  {l.name}
                </a>
                {!l.paidOff && <Figure text={figure(l.leftCents)} size="m" />}
              </div>
              {l.paidPercent !== null && !l.paidOff && (
                <>
                  <ShareBar percent={l.paidPercent} />
                  <p className="bal-sub">{t("holdings.paid_percent", { percent: percent(l.paidPercent / 100) })}</p>
                </>
              )}
              <p className="bal-sub">
                {[l.monthlyPaymentCents !== null ? `${t("holdings.monthly")} ${money(l.monthlyPaymentCents)}` : null, l.endDate && !l.paidOff ? t("holdings.ends", { date: date(l.endDate, today) }) : null, ...lines].filter(Boolean).join(" · ")}
              </p>
              {l.maybeTwice && <p className="bal-sub">{t("holdings.twice_see", { twice: t("holdings.twice") })}</p>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/**
 * The accounts, the credit cards and the loans of `holdings` as panels side by side, each with the sum of its group in
 * its head: every figure is the answer's own, shown as given. A group with nothing in it is left out. The name of an
 * account, a card or a loan is a link: to the account's rows in Tapahtumat, to the loan in Lainat. `loansListed`: the
 * report Lainat lists the loans (and the debts that lack a balance) under the panels, so no loan is listed twice.
 */
export function HoldingPanels({ holdings, meta, scope, loansListed }: { holdings: Answer; meta: Meta; scope: Scope; loansListed: boolean }) {
  const { accounts, cards } = holdings;
  const loans = loansListed ? [] : holdings.loans;
  if (accounts.length + cards.length + loans.length === 0) return null;
  return (
    <div className="bal-grid">
      {accounts.length > 0 && <Accounts holdings={holdings} meta={meta} />}
      {cards.length > 0 && <Cards holdings={holdings} meta={meta} scope={scope} />}
      {loans.length > 0 && <Loans holdings={holdings} today={meta.today} />}
    </div>
  );
}
