// Decision: how much of the household's life is paid with credit or savings, and from which kind of income the money of the period came
import "../../../styles/report-income.css";
import type { ReportPage } from "../types.ts";
import { section as Income } from "../sections/Income.tsx";
import { section as MoneyFlow } from "../sections/MoneyFlow.tsx";
import { t } from "../../../text.ts";

export const page: ReportPage = {
  id: "kaytto",
  get title() {
    return t("rpt.page_flow");
  },
  sections: [MoneyFlow, Income],
};
