// Decision: what the month's money has gone on so far, which category grew and which to look at first
import { css } from "../../css.ts";
import { answerMoney, monthLong, percent } from "../../format.ts";
import { hashOf } from "../../routes.ts";
import { t } from "../../text.ts";
import type { DashboardData } from "../../types.ts";
import { Card } from "../ui/Card.tsx";

type Category = DashboardData["top"]["rows"][number];

const spendingHref = hashOf({ page: "reports", params: new URLSearchParams({ q: "menot" }) });

/** The change against the same days of last month as a chip: up is worse, down better. Nothing when the months do not compare. */
function Change({ c }: { c: Category }) {
  if (c.changeCents === null || c.change === null || c.change === "same") return null;
  if (c.change === "new") return <span className="delta delta-bad">{t("home.cat_new")}</span>;
  const more = c.change === "more";
  const sum = answerMoney(Math.abs(c.changeCents));
  return (
    <span className={`delta ${more ? "delta-bad" : "delta-good"}`} title={t(more ? "home.cat_more" : "home.cat_less", { sum })}>
      <span aria-hidden="true">{more ? "▲" : "▼"}</span> {sum}
      <span className="sr-only">{t(more ? "home.cat_more" : "home.cat_less", { sum })}</span>
    </span>
  );
}

/**
 * Menot kategorioittain: the month's spending so far as one bar of its categories' shares, then the largest categories
 * (`top`), each with its sum, its bar against last month's mark and the change as a chip, and a link to the spending
 * report. The shares are the categories' sums over `top.totalCents`.
 */
export function Categories({ data, today }: { data: DashboardData; today: string }) {
  const { rows, totalCents, otherCents } = data.top;
  if (rows.length === 0) return null;
  const title = t("home.categories_title", { month: monthLong(today.slice(0, 7)).replace(/ \d{4}$/, "") });
  const share = (cents: number) => (totalCents > 0 ? Math.max(0, cents) / totalCents : 0);
  return (
    <Card className="home-categories" title={title} action={<a href={spendingHref}>{t("home.categories_link")}</a>}>
      <div className="cat-share" aria-hidden="true">
        {rows.map((c, i) => (
          <span key={c.category} data-tint={i + 1} ref={css({ width: `${share(c.cents) * 100}%` })} title={`${c.label} ${percent(share(c.cents))}`} />
        ))}
        {otherCents > 0 && <span className="cat-share-rest" ref={css({ width: `${share(otherCents) * 100}%` })} />}
      </div>
      <ul className="cat-list">
        {rows.map((c, i) => (
          <li key={c.category} className="cat-row" data-tint={i + 1}>
            <span className="cat-name">
              <span className="cat-dot" />
              {c.label}
              <span className="cat-pct">{percent(share(c.cents))}</span>
            </span>
            <span className="cat-bar" aria-hidden="true">
              <span className="cat-bar-fill" ref={css({ width: `${c.barShare * 100}%` })} />
              {c.previousShare !== null && <span className="cat-bar-mark" ref={css({ left: `${c.previousShare * 100}%` })} />}
            </span>
            <span className="cat-sum num">{answerMoney(c.cents)}</span>
            <span className="cat-change">
              <Change c={c} />
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
