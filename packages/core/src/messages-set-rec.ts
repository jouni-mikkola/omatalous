/**
 * The catalogue of Asetukset: rec.
 * Decision: the household reads the settings in its own language.
 * Same shape as the tables of `messages.ts`: the Finnish table gives the codes and the English one must have the same codes and holes.
 */
export const FI_SET_REC = {
  "set.rec.matches_2": "täsmää",
  "set.rec.cannot_check_yet": "Saldoa ei voi vielä tarkistaa: {reason}",
  "set.rec.chain_rows_one": "{count} tapahtuma",
  "set.rec.chain_rows_many": "{count} tapahtumaa",
  "set.rec.chain_matches": "saldo täsmää joka tapahtuman jälkeen",
  "set.rec.chain_break": "{day}: tapahtuma puuttuu tai on kahdesti",
  "set.rec.chain_break_diff": "{day}: tapahtuma puuttuu tai on kahdesti, ero {amount}",
} as const;
