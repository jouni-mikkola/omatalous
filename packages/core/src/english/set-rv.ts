/** The English table of set-rv; the Finnish one it must match is in ../messages-set-rv.ts. */
import type { FI_SET_RV } from "../messages-set-rv.ts";

export const EN_SET_RV: Record<keyof typeof FI_SET_RV, string> = {
  "set.rv.this_batch_of_questions_is": "That is enough for now",
  "set.rv.the_rest_are_waiting": "The rest are waiting",
  "set.rv.nothing_to_ask": "Nothing to ask",
  "set.rv.go_to_summary": "Go to summary",
  "set.rv.latest_transactions_name": "Latest transactions: {name}",
  "set.rv.do_not_ask_about_this": "Do not ask about this again",
  "set.rv.skip_ask_later": "Skip",
  "set.rv.newest_of": "The newest {shown} of {total} transactions",
  "set.rv.answer_covers_names": "The answer also covers the names: {names}.",
  "set.rv.hide_rows": "Hide transactions: {name}",
  "set.rv.show_rows": "Show transactions: {name}",
  "set.rv.small_questions": "Small questions ({n})",
  "set.rv.small_question": "Small question",
  "set.rv.place": "Question {position} / {of}",
  "set.rv.groups": "Questions by group",
  "set.rv.all_groups": "All groups",
  "set.rv.group_a_year": "12 mo: {sum}",
  "set.rv.group_debts": "Debts",
  "set.rv.group_merchants": "Merchants",
  "set.rv.group_payers": "Payers",
  "set.rv.group_banks": "Bank connections",
  "set.rv.group_bills": "Bills",
  "set.rv.group_other": "Other questions",
  "set.rv.group_small": "Small questions",
};
