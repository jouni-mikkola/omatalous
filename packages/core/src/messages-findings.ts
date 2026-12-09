/**
 * The headlines of the panels (`panel-findings.ts`): one sentence per finding. A hole is the name of a value without its kind,
 * and the figure the panel lights is the hole its finding names as its accent.
 * Decision: a panel's headline tells the one thing its figures say, in the words of the household's own money.
 */
export const FI_FINDINGS = {
  "finding.payday_enough": "Raha riittää palkkapäivään {date} asti",
  "finding.payday_tight": "Raha riittää palkkapäivään {date} niukasti",
  "finding.payday_short": "Palkkapäivään {date} puuttuu {missing}",
  "finding.pace_more": "{month} on alkanut {sum} kalliimmin kuin edellinen kuukausi",
  "finding.pace_less": "{month} on alkanut {sum} edullisemmin kuin edellinen kuukausi",
  "finding.category_one_buy": "Yksi osto vei {share} kuun menoista",
  "finding.category_top": "{label} vie {share} kuun menoista",
  "finding.month_priciest_large": "{month} oli kallein kuukausi: {sum} meni isoihin hankintoihin",
  "finding.month_priciest": "{month} oli kallein kuukausi: menoja {sum}",
  "finding.month_cheapest": "{month} oli halvin kuukausi: menoja {sum}",
  "finding.usual_deficit": "Tavallisenakin kuukautena menot ovat tuloja suuremmat: {sum} kuussa",
  "finding.usual_surplus": "Tavallisena kuukautena jää {sum} käteen",
  "finding.coming_range": "Seuraavina kuukausina laskujen jälkeen jää {range}",
  "finding.spend_debt": "{share} menoista on velanhoitoa",
  "finding.spend_group": "{label} vie {share} menoista",
  "finding.categories_top_three": "Kolme suurinta riviä vie {share} menoista",
  "finding.bills_none_paid": "Tämän kuun laskuista ei ole maksettu vielä mitään: maksettavana {left}",
  "finding.bills_some_paid": "Tämän kuun laskuista on maksettu {paid}, maksettavana vielä {left}",
  "finding.bills_all_paid": "Tämän kuun laskut on maksettu: {paid}",
  "finding.bills_short_months": "Laskut ylittävät palkat {count} kuukautena, yhteensä {sum}",
  "finding.fixed_share": "Kiinteät menot vievät {share} tuloista",
  "finding.reserve": "Harvoin tulevat laskut kannattaa varata {sum} kuussa",
} as const;
