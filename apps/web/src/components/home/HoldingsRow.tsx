// Decision: what the household has and owes today, and whether it is ahead
import { answerMoney, signedMoney } from "../../format.ts";
import { hashOf } from "../../routes.ts";
import { t } from "../../text.ts";
import type { DashboardData } from "../../types.ts";
import { type TileItem, Tiles } from "../Tiles.tsx";

const balancesHref = hashOf({ page: "balances", params: new URLSearchParams() });

/** Varat ja velat in one row: the sums of `holdings` as the answer gives them, each a link to the page. A sum the answer does not know is left out. */
export function HoldingsRow({ holdings }: { holdings: DashboardData["holdings"] }) {
  const { accountsCents, cardsCents, loansCents, netCents } = holdings;
  const items: TileItem[] = [
    ...(accountsCents !== null ? [{ label: t("holdings.accounts"), figure: answerMoney(accountsCents) }] : []),
    ...(cardsCents !== null ? [{ label: t("home.econ_cards_owed"), figure: answerMoney(cardsCents) }] : []),
    ...(loansCents !== null ? [{ label: t("home.econ_loans_owed"), figure: answerMoney(loansCents) }] : []),
    ...(netCents !== null ? [{ label: t("home.econ_net_worth"), figure: signedMoney(netCents), tone: netCents < 0 ? ("bad" as const) : ("good" as const) }] : []),
  ];
  if (items.length === 0) return null;
  return (
    <section className="card home-econ" aria-labelledby="home-holdings-h">
      <h2 id="home-holdings-h">{t("holdings.title")}</h2>
      <Tiles items={items} />
      <a className="home-econ-link" href={balancesHref}>
        {t("nav.balances")}
      </a>
    </section>
  );
}
