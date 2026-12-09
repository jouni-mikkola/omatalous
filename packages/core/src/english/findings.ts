/** The English table of the panel headlines; the Finnish one it must match is in ../messages-findings.ts. */
import type { FI_FINDINGS } from "../messages-findings.ts";

export const EN_FINDINGS: Record<keyof typeof FI_FINDINGS, string> = {
  "finding.payday_enough": "The money lasts until payday {date}",
  "finding.payday_tight": "The money only just lasts until payday {date}",
  "finding.payday_short": "{missing} short before payday {date}",
  "finding.pace_more": "{month} has started {sum} dearer than the month before",
  "finding.pace_less": "{month} has started {sum} cheaper than the month before",
  "finding.category_one_buy": "One purchase took {share} of the month's spending",
  "finding.category_top": "{label} takes {share} of the month's spending",
  "finding.month_priciest_large": "{month} was the dearest month: {sum} went on large purchases",
  "finding.month_priciest": "{month} was the dearest month: spending {sum}",
  "finding.month_cheapest": "{month} was the cheapest month: spending {sum}",
  "finding.usual_deficit": "Even in a usual month spending exceeds income: {sum} a month",
  "finding.usual_surplus": "In a usual month {sum} is left over",
  "finding.coming_range": "After the bills, the coming months leave {range}",
  "finding.spend_debt": "{share} of spending is debt service",
  "finding.spend_group": "{label} takes {share} of spending",
  "finding.categories_top_three": "The three largest rows take {share} of spending",
  "finding.bills_none_paid": "None of this month's bills is paid yet: {left} to pay",
  "finding.bills_some_paid": "{paid} of this month's bills is paid, {left} still to pay",
  "finding.bills_all_paid": "This month's bills are paid: {paid}",
  "finding.bills_short_months": "Bills exceed pay in {count} months, {sum} in all",
  "finding.fixed_share": "Fixed costs take {share} of income",
  "finding.reserve": "Set aside {sum} a month for the bills that come seldom",
};
