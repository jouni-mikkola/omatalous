/**
 * @banking/core: pure domain logic, no I/O. Runs on Node and in the browser.
 *
 *   merchant / categorize / transfers / pipeline   raw bank rows to enriched transactions
 *   industry                                       trade register industry code to category
 *   recurring                                      subscriptions, bills, habits, income
 *   commitments                                    fixed costs, subscriptions and expected bills
 *   analysis/*                                     money flows, context, dashboard, alerts
 *   reports/*                                      report registry (one file per report)
 */
export * from "./types.ts";
export * from "./account-use.ts";
export * from "./shared.ts";
export { holdersIn, nameOf, samePerson, userNameOf } from "./person-names.ts";
export { isEarnedIncome, isPayCategory } from "./analysis/income.ts";
export { MIN_PAYS } from "./analysis/pay-estimate.ts";
// what an add-on module tells of a row's money a level under its category (the server's extensions.ts)
export type { RowParts as CategoryRowParts } from "./analysis/row-parts.ts";
export * from "./bank-csv.ts";
export * from "./bank-camt.ts";
export * from "./card-file.ts";
export * from "./csv.ts";
export * from "./locale.ts";
export * from "./messages.ts";
export * from "./password-strength.ts";
export * from "./dates.ts";
export * from "./bank-barcode.ts";
export * from "./list-limits.ts";
export * from "./day-bins.ts";
export * from "./stats.ts";
export * from "./categories.ts";
export * from "./transaction-parts.ts";
export * from "./category-names.ts";

export * from "./merchant.ts";
export * from "./merchant-family.ts";
export * from "./merchant-variants.ts";
export { type QuestionRoute, type QuestionWords, resolveQuestion } from "./question-box.ts";
export * from "./card-envelope.ts";
export * from "./foreign-rows.ts";
export * from "./reconcile.ts";
export * from "./balance-chain.ts";
export * from "./local-origin.ts";
export * from "./consent-round.ts";
export * from "./bank-freshness.ts";
export * from "./connection-health.ts";
export * from "./categorize.ts";
export * from "./categorize-direction.ts";
export * from "./categorize-patterns.ts";
export * from "./categorize-own-rule.ts";
export * from "./rule-key.ts";
export * from "./industry.ts";
export { householdWords, nameMayBePerson } from "./payee-guard.ts";
export { type GuessCandidate, payeeGuesser } from "./payee-guess.ts";
export { companyForms } from "./wording.ts";
export * from "./transfers.ts";
export * from "./pairing.ts";
export * from "./pairing-legs.ts";
export * from "./recurring.ts";

export * from "./commitments.ts";
export * from "./loans.ts";
export { loanPaymentAfter, loanRateLine, loanSchedule, loanWhatIf } from "./loan-schedule.ts";
export * from "./household-debts.ts";
export { debtCost } from "./debt-cost.ts";
export { type InterestPaid, loanInterestPaid } from "./loan-interest-paid.ts";
export { debtPath } from "./loan-path.ts";
export { debtQuality, type QualityGroup, type QualityShare } from "./debt-quality.ts";
export { consolidationCost } from "./debt-plan.ts";
export { debtsOf } from "./analysis/card-settled.ts";
export { cardLimitCents, debtPayments, debtsWithoutBalance } from "./holdings.ts";
export { buildHousing, MORTGAGE_QUESTION } from "./housing.ts";
export * from "./loan-detect.ts";
export { endedCredits } from "./ended-credit.ts";
export { cardGaps, openCardRows, unconnectedCards, unlinkedCardLoans, unlinkedCreditLoans } from "./unconnected-cards.ts";
export * from "./loan-intake/index.ts";
export { applyLeases, cardSeriesKeys, carSeriesKeys, lenderMerchants, mortgageSeriesKeys, studentLenderMerchants } from "./declared-loans.ts";
export * from "./plan-answer.ts";
export * from "./bill-answer.ts";
export * from "./unresolved-answer.ts";
export * from "./lease.ts";
export * from "./lease-lines.ts";
export * from "./loan-terms-answer.ts";
export * from "./loan-terms-list.ts";
export * from "./setup.ts";
export { euriborRateBp } from "./loan-schedule.ts";
export * from "./loan-terms-infer.ts";
export * from "./loan-estimate.ts";
export * from "./pipeline.ts";
export * from "./payer-role.ts";
export * from "./returns.ts";
export { isUnnamedMobilePay } from "./mobilepay.ts";
export { isOwnMoneyService } from "./wording-moves.ts";
export { billPayWay, type PayWay, payWayOf } from "./pay-way.ts";
export { type CardRowText, cardRowText, homeCountryOf, regionOf } from "./card-row.ts";
export { type OwnAccountElsewhere, ownAccountsElsewhere } from "./analysis/own-elsewhere.ts";
export * from "./analysis/flows.ts";
export * from "./analysis/bridge-view.ts";
export * from "./analysis/debt-split.ts";
export * from "./analysis/printed.ts";
export { isCardBill } from "./analysis/card-bills.ts";
export * from "./analysis/period.ts";
export { dayHeat } from "./analysis/day-heat.ts";
export * from "./analysis/format.ts";
export * from "./analysis/context.ts";
export * from "./analysis/statement-explain.ts";

export * from "./analysis/usual.ts";
export * from "./thresholds.ts";
export * from "./analysis/alerts.ts";
export * from "./analysis/subscription-alerts.ts";
export { type MoneyBack, moneyBackOf } from "./analysis/money-back.ts";
export * from "./analysis/fees.ts";
export { openPriceRises } from "./analysis/price-rises.ts";
export { newCharges } from "./analysis/new-charges.ts";
export { type MerchantPage, merchantPage } from "./analysis/merchant.ts";

export * from "./analysis/dashboard.ts";
export * from "./analysis/dashboard-entries.ts";
export { categoryTints } from "./analysis/category-totals.ts";
export * from "./analysis/spending-goal.ts";
export { GOAL_CATEGORIES } from "./analysis/category-goals.ts";

export { type ComingPeriod, comingList } from "./analysis/coming.ts";
export { cashAhead } from "./analysis/ahead.ts";
export { billsBeforePayday, type BillsBeforePayday } from "./analysis/bills-before-payday.ts";
export { openingMonth, periodAnchor, upcomingElsewhereCents, upcomingGroups } from "./analysis/ahead-groups.ts";
export { buildQuestions, QUESTION_PAYEE } from "./analysis/questions.ts";
export { type HouseholdMember, memberMoney, memberOfRow } from "./analysis/member-money.ts";
export * from "./analysis/change.ts";
export * from "./reports/index.ts";
export * from "./insights/index.ts";
export { unknownBillsIn } from "./unknown-sums.ts";
export { taxYearCsv } from "./sheet-csv.ts";
export * from "./card-holder.ts";
export * from "./money-trace.ts";
export * from "./money-trace-answers.ts";
export { isCashDeposit } from "./money-trace-cash.ts";
export * from "./money-trace-rows.ts";
export * from "./standing-cut.ts";
export * from "./settlement.ts";
export * from "./settlement-agreements.ts";
export { CLOSE_DAYS, monthLast } from "./settlement-ledger.ts";
