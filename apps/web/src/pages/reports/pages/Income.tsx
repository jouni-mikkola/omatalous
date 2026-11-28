// Decision: whether the household spends more than it earns, and which rows of the year go against the tax return
import type { ReportPage } from "../types.ts";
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
  sections: [Months, MoneyFlow, TaxYear],
};
