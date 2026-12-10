// Decision: which rows of one calendar year the household checks against the pre-filled tax return, and whether a refund or a residual tax is on the accounts
import type { ReportPage } from "../types.ts";
import { section as TaxYear } from "../sections/TaxYear.tsx";
import { t } from "../../../text.ts";

export const page: ReportPage = {
  id: "verovuosi",
  get title() {
    return t("rpt.page_tax");
  },
  sections: [TaxYear],
};
