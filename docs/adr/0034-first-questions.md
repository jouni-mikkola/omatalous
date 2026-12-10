# 0034 Aloitus asks what the data cannot tell, and stores nothing of its own

Status: accepted.

## Context

A new household connects a bank and gets figures at once, but some of them rest on guesses: whose each account is,
which lenders are loans and what they owe. Each of these already has a place where it is answered (Asetukset > Tilit,
Tarkistettavat, Varat ja velat), and a new user does not know to go there. The answers change the figures the most in
the first days, when the user looks at them the most.

## Decision

One page, Aloitus (`#/setup`), asks these questions one to a screen, each with the answer the data proposes.

- The questions are worked out from the data for each request (`setupQuestions` in `packages/core/src/setup.ts`,
  `GET /api/setup`). There is no table and no migration.
- Every answer goes through the route of its own source, so there is no second model: an account's use is
  `PUT /api/accounts/:id/use` and `/split` (ADR 0017), a loan is `POST /api/loans` linked to the lender's series.
- A question is closed by its answer: an account once a member said its use, a lender once its loan is saved or it is
  marked as no loan. Myöhemmin is a mark, `question:setup:<account|income|loan|transfer>:<id>`, and leaves the
  question listed.
- Income and transfers are not worked out a second time: the steps Tulot and Siirrot show the items of the queue of
  Tarkistettavat (`payer`; `moved_off` and `split`) with the queue's own choices, in Aloitus's order. An answer there
  is an answer in Tarkistettavat and the other way round.
- An account that comes after Aloitus was gone through (another account's question is answered or set aside, core
  `newSetupAccounts`) is one item of Tarkistettavat, kind `setup`, that opens Aloitus. A new lender is the queue's
  own loan item already. A household that never opened Aloitus gets no such item.
- The page opens at the first question still asked, so closing it and coming back continues where it stopped. Every
  answer can be changed on the same screen (Edellinen) and in Asetukset.
- It opens by itself once: when the first fetch of the household's first bank ends while the app is open. After
  that it is a link in Asetukset > Pankit ja tilit. It is never a dialog over another page.
- A screen is a name, its figures and the buttons or fields of the answer. No sentence explains it. The proposal is
  framed and the answer given is filled.
- A lender is typed once: what is owed and on which day, the rate, and the instalment filled with the base the rows
  show (`baseInstalment`). The typed instalment is saved as a fixed instalment, so the balance follows the booked
  payments from that day (`loan-tracked.ts`).

## Consequences

- The questions cost a request of their own, made only by the page.
- A household that skips the page has the figures it had: nothing reads whether the page was seen.
- Varat ja velat types a lender with the same fields (`LenderFields`): the lenders with no balance are rows of the
  section Lainat, and its head no longer sends anyone to Tarkistettavat for them. Tarkistettavat still asks of a
  lender in its own item, through the same route.
- `GET /api/setup` reads the queue of Tarkistettavat as well, so it costs what that page costs.
