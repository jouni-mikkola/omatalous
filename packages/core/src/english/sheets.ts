/** The English table of sheets; the Finnish one it must match is in ../messages-sheets.ts. */
import type { FI_SHEETS } from "../messages-sheets.ts";

export const EN_SHEETS: Record<keyof typeof FI_SHEETS, string> = {
  "sheet.print": "Print",
  "sheet.csv": "Download CSV",
  "sheet.section": "Part",
  "sheet.name": "Name",
  "sheet.date": "Date",
  "sheet.amount": "Amount",
  "sheet.total": "Total",
  "tax.empty": "No tax-year rows for {year}.",
  "tax.title": "Tax-year rows",
  "tax.intro": "Rows of the accounts for {year} that may relate to the tax return. The tax authority's guidance says what can be deducted.",
  "tax.income": "Pay, pensions and benefits by source",
  "tax.earned": "Pay, pensions and benefits received in the accounts",
  "tax.claims": "Expense reimbursements",
  "tax.other_income": "Other money in",
  "tax.data_from": "The data starts {date}, so earlier rows are missing.",
  "tax.interest": "Interest on loans and credit",
  "tax.loans": "Loan payments",
  "tax.category": "Category",
  "tax.count": "Rows",
  "tax.household": "Rows that may be related to the household credit",
  "tax.household_total": "Payments, not the amount of the deduction",
  "tax.refunds": "Tax refunds",
  "tax.residual": "Residual tax",
  "tax.csv_name": "tax-year",
};
