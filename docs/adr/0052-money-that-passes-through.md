# 0052 Money that passes through is neither income nor spending

Status: accepted.

## Context

A household's account carries money that is not the household's. A friend pays a bill through it every month: the
same sum comes in from the friend and goes out to the seller. Somebody orders on the household's card and pays the
sum back the same day. Read row by row, the money in was income from a person and the money out was spending, so both
totals were too large by the same sum and the category of the purchase held a cost nobody in the household had.

The same reading by one row at a time went wrong in three more places. A purchase paid in instalments changed its
payee's name from the shop to the finance company and became two payees with two categories. The other holder of a
joint account moving her own money out of it was the user's saving. Verot held municipal invoices, office fees and
parking fines beside taxes.

## Decision

- **Välitetyt maksut** (`pass_through`) is a category of the kind `neutral`: in no income, no spending, no saving. Both
  rows of a pair get it (`pass-through.ts`), and the row keeps the bank's sum.
- A pair is one sum in from one outside party and the same sum out to another. Equal sums meet by chance, so each case
  asks for more. A run: one sender's sums meet the payments of one contract (the payee's account and reference, else
  the payee's name) to the cent in several months. One pair: only one row in and one row out have the sum within the
  days, and neither is a sum its party pays month after month; a round sum from a person must be of the same day, and
  money from a business must be of the same day, no whole euros, and go on to a person. The limits are in
  `pass-through.ts`.
- A holder of the household's accounts is no outside party: a partner's money and a purchase are never passed on.
  A row set by hand or by the household's own rule is not touched.
- Opposite sums between the household's own accounts stay the pairing's (`pairing.ts`, one owner). `pass-through.ts`
  compares sums of two outside parties only, and the repo rule that guards the pairing names it.
- **One contract is one payee** (`payee-contract.ts`): an invoice with a reference number to an account that another
  row names a lender for is a debt payment, whatever the bank calls the payee that month. A payment with no reference
  and a shop's own account stay the shop's.
- **A joint account's other holder** taking money out of it to an account of their own, with no reference number, is
  a transfer: no saving and no spending of the user's. Money that holder pays in stays money from a person, because
  whose money it was is the account's use and the question "Kenen rahaa?" to say (ADR 0017). Tarkistettavat does not
  ask who that person is: the bank names them as a holder.
- **Verot holds taxes only.** Viranomaismaksut ja sakot (`public_fees`) takes an office's fee and a municipality's
  invoice; a parking fine and the vehicle tax are costs of the car.
- A benefit wallet (Epassi, Smartum, Edenred) has one name, its category is by what the row says or Muut menot, and a
  wallet or a bank-transfer service named alone is no recurring series. A service that sends invoices of its own
  (Klarna, PayPal) can be one.

## Consequences

- Income and spending both fall by the sums passed through; the result of a month does not change.
- The stored rows change on the upgrade's reprocess; no migration is needed. An older version reads a category it
  does not know as spending under the category's id (`getCategory`) until its own reprocess files the rows again.
- The run of one merchant's rows (`enrichIsland`) cannot see the other party of a pair, so it leaves both
  cross-merchant steps to the full run when a change could reach beyond the merchant.
- A pass-through the app does not find (a round sum, days apart) stays income and spending. The household sets the
  category on the rows by hand.
