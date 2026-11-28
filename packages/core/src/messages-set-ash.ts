/**
 * The catalogue of Asetukset: ash.
 * Decision: the household reads the settings in its own language.
 * Same shape as the tables of `messages.ts`: the Finnish table gives the codes and the English one must have the same codes and holes.
 */
export const FI_SET_ASH = {
  "set.ash.sharing_the_account": "Tilin jakaminen",
  "set.ash.who_sees_what": "Kuka näkee mitä",
  "set.ash.read_only_owner": "jaettu sinulle, vain luku (omistaja {name})",
  "set.ash.visible_to": "Näkyy käyttäjälle {name}",
} as const;
