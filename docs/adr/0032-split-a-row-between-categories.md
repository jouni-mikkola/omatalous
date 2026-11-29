# 0032 A bank row can be split between categories, and each part lands in one flow

Status: proposed. Nothing is built before it is accepted.

## Context

One shop payment of 100 € can hold 80 € of food and 20 € of home goods. The app puts one row in one category, so the
whole 100 € counts as food. The household wants to say where the money went, and the figures should follow.

Two rules stand in the way. Every money movement lands in exactly one flow (`docs/MONEY_FLOWS.md`), and every report
sums rows. A split must not let a euro fall out of a flow or count twice. A figure keeps one definition (ADR 0004), so
no report may learn to read splits by itself.

## Decision

The first step is a split the household makes by hand, in the row's detail. A split made by a program from
itemised data may come later and uses the same storage.

**Storage.** A new table `transaction_parts(user_id, transaction_id, seq, amount_cents, category)`, primary key
`(user_id, transaction_id, seq)`. The migration is additive. The bank's row is not changed: its amount, date, merchant
and account stay as the bank gave them.

- The parts of a row add up to the row's amount to the cent, with the sign of the row. The route refuses a split that
  does not, and a part of 0 €. A split has two parts or more.
- A part is user-owned like `category_source = 'user'`. A sync never writes, replaces or deletes a part. If a sync
  changes the amount of the row (a pending row that settles for another sum), the parts no longer add up. The row is
  then read whole again and Tarkistettavat asks for the split to be made anew. The parts are kept until the household
  answers.
- Parts are read through `FinanceRepo`, always with `user_id = ?`. Deleting a row deletes its parts.
- A change of parts calls `reprocess(repo, settings)`, which bumps the user's data version.

**Flows.** Only a consumption row can be split, and each part must take a consumption category. A transfer, a debt, a
saved or an income row cannot be split, and a part cannot move money to another flow. So `debtSplit`, loans, card
bills and the transfer rules never see a part. Every part is in exactly one flow, the flow of its category, which is
the one the whole row had. The flows of a split row add up to the row's amount.

**Reading.** Core expands a row that has parts into one synthetic row per part: same date, merchant and account, the
part's amount and category, and the id `<transaction id>:<seq>`. The expansion is made in one place, where the
analysis context is built, before `categorize` and the flow functions run. After it there are only rows. Every
report, flow, the usual figure (`analysis/usual.ts`), commitments, the series of bills and subscriptions and the day
and month totals read parts, and none counts the whole row. No figure has code for splits.

- A part keeps the row's merchant, so a recurring bill of one payee is still one series.
- Lista shows the row once, with "2 osaa", and its parts when opened. The totals of the list count the parts. A
  filter by category matches a row that has a part in that category and shows that part's amount.
- CSV export writes the parts as rows, with the bank row's id in a column that also marks a part, so the sum of the
  file is the sum of the accounts.
- An account's balance reads the bank's row and is not affected.

**Test.** A scenario in `packages/core/test/flows.test.ts`: for rows with and without splits, the flows add up to the
rows, and the parts of each row add up to its amount.

## Weighed and left

- A second category column on the row. It fits two parts at most and gives the flows no place for more.
- Replacing the bank's row by its parts. A sync would rewrite them and the bank's own row would be lost.
- Splitting transfers and debt rows. A part would change a flow, and the card bill, loan and savings rules assume one
  flow per row.

## Consequences

A migration and a table. `PUT` and `DELETE` of a split on the transaction's route, bounded as the loan route is, since
core trusts the amounts. Service tokens stay shut until a read of splits is added to `READABLE`. A count of rows
counts parts. A split changes the usual level of a category as any change of a category does. `docs/MONEY_FLOWS.md`
gets a line that a split row is read as its parts.
