// Decision: whether the household spends more than it earns, and from which income it comes and which rows of the year go against the tax return
import "../../../styles/report-income.css";
import type { ReportPage } from "../types.ts";
import { section as Income } from "../sections/Income.tsx";
import { section as MoneyFlow } from "../sections/MoneyFlow.tsx";
import { CashflowLead, section as Months } from "../sections/Months.tsx";
import { section as TaxYear } from "../sections/TaxYear.tsx";
import { t } from "../../../text.ts";

export const page: ReportPage = {
  id: "tulot",
  get title() {
    return t("rpt.page_income");
  },
  Lead: CashflowLead,
  fold: true,
  sections: [Months, Income, MoneyFlow, TaxYear],
};
