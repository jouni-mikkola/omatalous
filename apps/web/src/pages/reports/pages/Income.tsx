// Decision: whether the household spends more than it earns, month after month, and what a month's money went to
import type { ReportPage } from "../types.ts";
import { section as Bonus } from "../sections/Bonus.tsx";
import { section as Months } from "../sections/Months.tsx";
import { t } from "../../../text.ts";

export const page: ReportPage = {
  id: "tulot",
  get title() {
    return t("rpt.page_income");
  },
  sections: [Months, Bonus],
};
