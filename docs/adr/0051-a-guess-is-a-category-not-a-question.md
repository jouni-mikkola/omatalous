# 0051 A web purchase nothing names is guessed, not asked about

Status: accepted.

## Context

Tarkistettavat asked the household about every payee no rule knew. Most of those were ordinary web purchases: a card
row from another country, a shop behind a payment service, a name that is a domain. A person who reads the row knows
what it is at once, and nobody answers a list of such questions. Unanswered, the money stayed in Muut menot.

## Decision

- A brand any household may meet has a row in `merchant-knowledge.json` and gives its category for certain (source
  `rule`). The table holds nothing of one household. The Finnish brands stay in the lexicon and the built-in rules.
- A row that only looks like a web purchase gets the app's best guess, a category with the new source `guess`. The
  shapes are read from the row alone (`merchant-knowledge.ts`): a web shop's payment service with a shop named behind
  it, a card account's row from another country than Finland, the shop platform's mark before the name, a domain as
  the name.
- Money in is read the same way (`moneyInKnowledge`), as a guess: from a public agency it is money paid back
  (Hyvitykset), and with no payer and a street address as its text it is cash put in at a deposit machine
  (Käteisnostot). An agency's pay to its own staff that no pay word marks is guessed as paid back too, and is changed
  on the row.
- One person is asked about once. Money from a person is a payer's question; a payment to a person who has sent the
  household money is Maksut yksityishenkilöille as a guess (`people-guess.ts`), unless it is about the same sum in
  three months or more, which may be rent and is asked about.
- A guess counts as its category in every figure. The row carries the tag "arvattu", its reason says it was guessed,
  and the household changes it with the row's own category picker. A category set by hand, a rule and a trade
  register entry all come before a guess, and the register is still asked about a guessed merchant.
- A guess is never asked about. Tarkistettavat asks about a payee only when nothing filed it and it comes back or is
  large (`ASK_PAYEE_PAYMENTS`, `ASK_PAYEE_CENTS`).
- No model runs in the app and no bank row leaves the machine. A larger table can be made elsewhere and shipped as the
  same JSON file.

## Consequences

- A purchase paid by card on a trip abroad that no rule knows is guessed as Vaatteet ja ostokset too. It is marked as a
  guess and changed on the row.
- The share of spending that is filed grows, and the part of it that is a guess is told beside it (`filedShare`).
- Stored data gains a value of `category_source`. An older version reads the row as filed and shows no reason for it.
