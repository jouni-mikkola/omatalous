section: Money and reports
- A bank row that carries the payee's business id (Y-tunnus) is a business row, and its merchant is looked up in the trade register by the id instead of the name.
upgrade: Migration 0040 adds a column for the id and the first start fills it from the stored rows.
