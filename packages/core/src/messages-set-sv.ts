/**
 * The catalogue of Asetukset: sv.
 * Decision: the household reads the settings in its own language.
 * Same shape as the tables of `messages.ts`: the Finnish table gives the codes and the English one must have the same codes and holes.
 */
export const FI_SET_SV = {
  "set.sv.server": "Palvelin",
  "set.sv.save": "Tallenna",
  "set.sv.software": "Ohjelmiston tiedot",
  "set.sv.other_names": "Sovellus aukeaa myös näillä nimillä: {names}.",
  "set.sv.add_name": "Sovellus aukeaa osoitteellaan, nimellä localhost ja IP-osoitteella. Lisää muu nimi asetustiedoston <code>.env</code> riville <code>ALLOWED_HOSTS</code> pilkulla erotettuna ja käynnistä sovellus uudelleen.",
  "set.sv.add_name_windows": "Sovellus aukeaa osoitteellaan, nimellä localhost ja IP-osoitteella. Lisää muu nimi tiedoston <code>C:\\ProgramData\\Omatalous\\omatalous.env</code> riville <code>ALLOWED_HOSTS</code> pilkulla erotettuna ja käynnistä tietokone uudelleen.",
} as const;
