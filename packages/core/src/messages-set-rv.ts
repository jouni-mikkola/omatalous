/**
 * The catalogue of Asetukset: rv.
 * Decision: the household reads the settings in its own language.
 * Same shape as the tables of `messages.ts`: the Finnish table gives the codes and the English one must have the same codes and holes.
 */
export const FI_SET_RV = {
  "set.rv.this_batch_of_questions_is": "Tältä kerralta riittää",
  "set.rv.the_rest_are_waiting": "Loput odottavat",
  "set.rv.nothing_to_ask": "Ei kysyttävää",
  "set.rv.go_to_summary": "Yhteenvetoon",
  "set.rv.latest_transactions_name": "Viimeisimmät tapahtumat: {name}",
  "set.rv.do_not_ask_about_this": "Älä kysy tästä enää",
  "set.rv.skip_ask_later": "Ohita",
  "set.rv.newest_of": "{shown} uusinta {total} tapahtumasta",
  "set.rv.answer_covers_names": "Vastaus koskee myös nimiä: {names}.",
  "set.rv.hide_rows": "Piilota tapahtumat: {name}",
  "set.rv.show_rows": "Näytä tapahtumat: {name}",
  "set.rv.small_questions": "Pienet kysymykset ({n})",
  "set.rv.small_question": "Pieni kysymys",
  "set.rv.place": "Kysymys {position} / {of}",
  "set.rv.groups": "Kysymykset ryhmittäin",
  "set.rv.all_groups": "Kaikki ryhmät",
  "set.rv.group_a_year": "12 kk: {sum}",
  "set.rv.group_debts": "Velat",
  "set.rv.group_merchants": "Kauppiaat",
  "set.rv.group_payers": "Maksajat",
  "set.rv.group_banks": "Pankkiyhteydet",
  "set.rv.group_bills": "Laskut",
  "set.rv.group_other": "Muut kysymykset",
  "set.rv.group_small": "Pienet kysymykset",
} as const;
