// Decision: what the money goes on and which category to trim first
import "../../../styles/report-spending.css";
import { answerMoney } from "../../../format.ts";
import type { ReportPage, SectionProps } from "../types.ts";
import { BentoFigure, Chip, Hero, type ShareItem, ShareBar } from "../Bento.tsx";
import { categorySpendPanel } from "../MenotPanels.tsx";
import { section as SpendingMonths } from "../sections/SpendingMonths.tsx";
import { section as CategoryParts } from "../sections/CategoryParts.tsx";
import { section as Targets } from "../sections/Targets.tsx";
import { section as YearOverYear } from "../sections/YearOverYear.tsx";
import { t } from "../../../text.ts";

/** The server's shares (`spendingMonths.shares`, whole percents that add up to 100) as the bar's parts, each in its category's colour; nothing is counted here. */
function categoryShares(ctx: SectionProps["ctx"]): { items: ShareItem[]; rest: number } {
  const shares = ctx.data.spendingMonths?.shares;
  if (!shares) return { items: [], rest: 0 };
  return { items: shares.leading.map((s) => ({ key: s.category, label: s.label, tint: s.tint, share: s.shareUnits / 100 })), rest: shares.restShareUnits / 100 };
}

/**
 * What the period's spending came to, as the dark panel of the page: the whole, the debt it paid (interest included), the
 * credit drawn (a link to its rows) and the bank and late fees as chips, and the largest categories as one bar of shares.
 * Every figure is the answer's.
 */
function SpendingLead({ ctx }: SectionProps) {
  const r = ctx.data.categories;
  if (!r || r.totalCents <= 0) return null;
  const shares = categoryShares(ctx);
  return (
    <Hero
      kicker={t("rpt.tile_spend")}
      figure={<BentoFigure text={answerMoney(r.totalCents)} panel={categorySpendPanel(ctx)} />}
      chips={
        <>
          {r.debtPaidCents > 0 && (
            <Chip>
              {t("rpt.tile_spend_debt")} {answerMoney(r.debtPaidCents)}
            </Chip>
          )}
          {r.creditDrawnCents > 0 && (
            <Chip tone="bad" href={`#/transactions?category=credit_draw&from=${ctx.range.from}&to=${ctx.range.to}`}>
              {t("rpt.tile_spend_credit")} {answerMoney(r.creditDrawnCents)}
            </Chip>
          )}
          {r.feesCents > 0 && (
            <Chip>
              {t("rpt.leaks")} {answerMoney(r.feesCents)}
            </Chip>
          )}
        </>
      }
    >
      {shares.items.length > 0 && <ShareBar items={shares.items} rest={shares.rest} restLabel={t("rpt.sm_share_rest")} onDark />}
    </Hero>
  );
}

export const page: ReportPage = {
  id: "menot",
  get title() {
    return t("rpt.page_spending");
  },
  Lead: SpendingLead,
  fold: true,
  sections: [SpendingMonths, Targets, CategoryParts, YearOverYear],
};
