// The shapes of the bill calendar's answer that Laskut reads
import type { ReportsData } from "../../types.ts";

export type Calendar = ReportsData["billCalendar"];
export type CalMonth = Calendar["months"][number];
export type CalBill = CalMonth["rows"][number];
