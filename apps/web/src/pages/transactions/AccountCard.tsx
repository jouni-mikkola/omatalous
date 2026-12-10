/**
 * The account the filters name, above the sums, as the page of a card or an account opens in a bank's app: the card's face
 * or the account's name with its mark, the one figure that matters large (what is left to use, or the balance) and under
 * it the used credit against the limit and the next bill. Decision: where does this account stand while the household
 * reads its rows. Every figure is a field of the dashboard answer, the one Yhteenveto reads (`holdings`, and the card's
 * bill in `ahead.upcoming`); nothing is added up here, and what the answer lacks is left out.
 */
import { cardName } from "@banking/core";
import { query } from "../../api.ts";
import { AccountMark, cardBankOf } from "../../components/BankLogo.tsx";
import { Figure } from "../../components/Figure.tsx";
import { date, lastFourMask, money, moneyIn } from "../../format.ts";
import { useApi } from "../../hooks.ts";
import { periodRange } from "../../period.ts";
import { t } from "../../text.ts";
import type { DashboardData, Meta, Scope } from "../../types.ts";
import { CardFace } from "../reports/holdings/CardFace.tsx";
import { CreditArc } from "../reports/holdings/CreditArc.tsx";
import "../../styles/statement.css";
import "../../styles/balances-page.css";
import "../../styles/holdings.css";

export function AccountCard({ accountId, meta, scope }: { accountId: string; meta: Meta; scope: Scope }) {
  // the same request as Yhteenveto's, so its answer is reused when the reader comes from there
  const { data } = useApi<DashboardData>(`/api/dashboard${query({ ...periodRange("month", meta.anchor), scope })}`, true);
  const account = data?.holdings.accounts.find((a) => a.id === accountId);
  const card = data?.holdings.cards.find((c) => c.id === accountId);
  const found = account ?? card;
  if (!found) return null;
  const name = card ? cardName(card.name) : found.name;
  const bank = cardBankOf(found.name, found.bank, meta.bank?.banks ?? []);
  const bill = card ? data?.ahead?.upcoming.find((r) => r.source === "card" && r.cardId === card.id && r.cents !== null) : undefined;
  const over = card?.overCents != null && card.overCents > 0;
  const showsFree = card !== undefined && card.freeCents !== null && !over;
  const kicker = card ? (showsFree ? t("figure.free") : over ? t("holdings.over") : t("holdings.used")) : account?.balanceAt ? t("holdings.balance_on", { date: date(account.balanceAt, meta.today) }) : t("tx.account_balance");
  const shown = account
    ? account.foreign
      ? moneyIn(account.foreign.cents, account.foreign.currency)
      : account.balanceCents === null
        ? "–"
        : money(account.balanceCents)
    : card && (showsFree ? money(card.freeCents!) : over ? money(card.overCents!) : card.usedCents === null ? "–" : money(card.usedCents));
  return (
    <section className="card tx-account" aria-label={name}>
      {card ? (
        <CardFace card={{ name, mask: card.mask }} bank={bank} />
      ) : (
        <div className="tx-account-id">
          <AccountMark name={found.name} institution={found.bank} banks={meta.bank?.banks ?? []} size="s" />
          <p className="tx-account-name">
            {name}
            {found.mask && <span className="tx-account-mask">{` ${lastFourMask(found.mask.trim().slice(-4))}`}</span>}
          </p>
        </div>
      )}
      <div className="tx-account-main">
        <p className="kicker">{kicker}</p>
        <p className="tx-account-big">
          <Figure text={shown || "–"} size="l" />
        </p>
        {card && card.usedCents !== null && card.limitCents !== null && (
          <div className="tx-account-credit">
            <CreditArc usedCents={card.usedCents} limitCents={card.limitCents} />
            <p className="tx-account-line">{t("tx.account_used_of", { used: money(card.usedCents), limit: money(card.limitCents) })}</p>
          </div>
        )}
        {bill && <p className="tx-account-line">{t("tx.account_next_bill", { date: date(bill.date, meta.today), sum: money(Math.abs(bill.cents!)) })}</p>}
      </div>
    </section>
  );
}
