/**
 * The catalogue of Asetukset: status.
 * Decision: the household reads the settings in its own language.
 * Same shape as the tables of `messages.ts`: the Finnish table gives the codes and the English one must have the same codes and holes.
 */
export const FI_SET_STATUS = {
  "set.status.disk": "Levy",
  "set.status.fine": "Palvelin toimii",
  "set.status.attention": "Palvelin tarvitsee huomiota",
  "set.status.enough": "riittää",
  "set.status.low": "niukalla",
  "set.status.full": "lopussa",
} as const;
