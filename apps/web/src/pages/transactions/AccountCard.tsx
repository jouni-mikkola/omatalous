/**
 * The account the filters name, above the sums, as a bank's account page opens: its logo, name and last digits, and its
 * balance (a card's used credit and limit). Decision: where does this account stand while the household reads its rows.
 * Every figure is a field of `holdings` in the dashboard answer, the one Yhteenveto reads; nothing is added up here.
 */
import { cardName } from "@banking/core";
import { query } from "../../api.ts";
import { BankLogo, cardBankOf } from "../../components/BankLogo.tsx";
import { date, money, moneyIn } from "../../format.ts";
import { useApi } from "../../hooks.ts";
import { periodRange } from "../../period.ts";
import { t } from "../../text.ts";
import type { DashboardData, Meta, Scope } from "../../types.ts";

export function AccountCard({ accountId, meta, scope }: { accountId: string; meta: Meta; scope: Scope }) {
  // the same request as Yhteenveto's, so its answer is reused when the reader comes from there
  const { data } = useApi<DashboardData>(`/api/dashboard${query({ ...periodRange("month", meta.today), scope })}`, true);
  const account = data?.holdings.accounts.find((a) => a.id === accountId);
  const card = data?.holdings.cards.find((c) => c.id === accountId);
  const found = account ?? card;
  if (!found) return null;
  const name = card ? cardName(card.name) : found.name;
  const bank = cardBankOf(found.name, found.bank, meta.bank?.banks ?? []);
  const last = found.mask?.trim().slice(-4);
  const over = card?.overCents != null && card.overCents > 0;
  return (
    <section className="tx-account" aria-label={name}>
      <div className="tx-account-head">
        {bank?.src ? <BankLogo src={bank.src} name={bank.bank} size="sm" decorative /> : bank?.bank && <span className="muted">{bank.bank}</span>}
        <span className="tx-account-name">{name}</span>
        {last && <span className="muted">{`•••• ${last}`}</span>}
      </div>
      <dl className="tx-account-figures">
        {account && (
          <div>
            <dt>{account.balanceAt ? t("holdings.balance_on", { date: date(account.balanceAt, meta.today) }) : t("tx.account_balance")}</dt>
            <dd>{account.foreign ? moneyIn(account.foreign.cents, account.foreign.currency) : account.balanceCents === null ? "–" : money(account.balanceCents)}</dd>
          </div>
        )}
        {card && (
          <>
            <div>
              <dt>{t("holdings.used")}</dt>
              <dd>{card.usedCents === null ? "–" : money(card.usedCents)}</dd>
            </div>
            {card.limitCents !== null && (
              <div>
                <dt>{t("holdings.limit")}</dt>
                <dd>{money(card.limitCents)}</dd>
              </div>
            )}
            {card.limitCents !== null && !over && card.freeCents !== null && (
              <div>
                <dt>{t("holdings.free")}</dt>
                <dd>{money(card.freeCents)}</dd>
              </div>
            )}
            {over && (
              <div>
                <dt>{t("holdings.over")}</dt>
                <dd>{money(card.overCents!)}</dd>
              </div>
            )}
          </>
        )}
      </dl>
    </section>
  );
}
