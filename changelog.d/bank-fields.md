section: Fetching and importing
- A bank row keeps four more things when the bank sends them: the day of the purchase, the account's balance after the row, the bank's own type of the row (e-lasku, Itsepalvelu, Korttiosto) and the last four digits of the card that paid. A row opened in Tapahtumat shows them.
- Tilit checks an account's rows against the bank's running balance where the bank sends one. A day with a missing or doubled row reads "Ei täsmää pankin saldoon" with the day, and the member gets a notice.
- Tilit lists the cards that pay from an account, each with the day it was last used. A card opens its purchases in Tapahtumat, across the accounts it pays from.
- A card purchase made abroad shows its country (Ostomaa) and the sum in the currency of the purchase, when the bank's row says them.
- Laskut marks a bill "Maksetaan itse" when the bank's rows say its payments are made by hand in the bank and not by e-lasku or direct debit.
- Tilit lists "Omat tilit, joita ei ole yhdistetty": an account in the member's own name that repeated transfers go to or come from and that no bank connection holds, with a link to connect the bank.
- The balances of example data that was removed no longer stay in the database.
upgrade: Migration 0039 runs on the first start, after the usual copy. The rows fetched before get the new fields from the bank's stored answer on that start.
