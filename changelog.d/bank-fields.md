section: Fetching and importing
- A bank row keeps four more things when the bank sends them: the day of the purchase, the account's balance after the row, the bank's own type of the row (e-lasku, Itsepalvelu, Korttiosto) and the last four digits of the card that paid. A row opened in Tapahtumat shows them.
- Tilit checks an account's rows against the bank's running balance where the bank sends one. A day with a missing or doubled row reads "Ei täsmää pankin saldoon" with the day, and the member gets a notice.
- The balances of example data that was removed no longer stay in the database.
upgrade: Migration 0039 runs on the first start, after the usual copy. The rows fetched before get the new fields from the bank's stored answer on that start.
