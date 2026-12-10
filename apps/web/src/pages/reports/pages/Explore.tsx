// Decision: which category and which payee made a month's spending
import type { ReportPage } from "../types.ts";
import { section as Explorer } from "../sections/Explorer.tsx";
import { t } from "../../../text.ts";

export const page: ReportPage = {
  id: "erittely",
  get title() {
    return t("rpt.page_explore");
  },
  sections: [Explorer],
};
