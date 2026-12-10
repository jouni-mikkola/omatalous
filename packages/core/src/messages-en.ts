/**
 * The English catalogue, kept out of messages.ts so that the browser can load it only for a member who reads English
 * (apps/web/src/language.ts). The server and the tests import it for its side effect: it installs the table.
 * Decision: an English reader sees English from the first paint and a Finnish reader never downloads it.
 */
import { EN_ALERTS } from "./english/alerts.ts";
import { EN_OPTIMISE } from "./english/optimise.ts";
import { EN_INCOME } from "./english/income.ts";
import { EN_SHEETS } from "./english/sheets.ts";
import { EN_BILLS } from "./english/bills.ts";
import { EN_BANK_FILE } from "./english/bank-file.ts";
import { EN_CARD_FILE } from "./english/card-file.ts";
import { EN_OVERVIEW } from "./english/overview.ts";
import { EN_REPORTS_1 } from "./english/reports-1.ts";
import { EN_REPORTS_2 } from "./english/reports-2.ts";
import { EN_REPORTS_3 } from "./english/reports-3.ts";
import { EN_REPORTS_4 } from "./english/reports-4.ts";
import { EN_REPORTS_5 } from "./english/reports-5.ts";
import { EN_SET_BANK_APP } from "./english/set-bank-app.ts";
import { EN_SET_SECURITY } from "./english/set-security.ts";
import { EN_SET_CONNECTIONS } from "./english/set-connections.ts";
import { EN_SET_MEMBERS } from "./english/set-members.ts";
import { EN_SET_IMPORT } from "./english/set-import.ts";
import { EN_SET_ACCOUNTS } from "./english/set-accounts.ts";
import { EN_SET_FACTOR } from "./english/set-factor.ts";
import { EN_SET_SPLIT } from "./english/set-split.ts";
import { EN_SET_BANK_KEY } from "./english/set-bank-key.ts";
import { EN_SET_LOANS } from "./english/set-loans.ts";
import { EN_SET_LOAN_INTAKE } from "./english/set-loan-intake.ts";
import { EN_SET_WIZARD } from "./english/set-wizard.ts";
import { EN_SET_START } from "./english/set-start.ts";
import { EN_SET_RECONCILE } from "./english/set-reconcile.ts";
import { EN_SET_SYNC } from "./english/set-sync.ts";
import { EN_SET_USE_TS } from "./english/set-use-ts.ts";
import { EN_SET_ACUSE } from "./english/set-acuse.ts";
import { EN_SET_ADDON } from "./english/set-addon.ts";
import { EN_SET_IFORM } from "./english/set-iform.ts";
import { EN_SET_STATUS } from "./english/set-status.ts";
import { EN_SET_OPS } from "./english/set-ops.ts";
import { EN_SET_ASH } from "./english/set-ash.ts";
import { EN_SET_BANKS } from "./english/set-banks.ts";
import { EN_SET_BAPP } from "./english/set-bapp.ts";
import { EN_SET_BRT } from "./english/set-brt.ts";
import { EN_SET_CV } from "./english/set-cv.ts";
import { EN_SET_DPAGE } from "./english/set-dpage.ts";
import { EN_SET_DX } from "./english/set-dx.ts";
import { EN_SET_FR } from "./english/set-fr.ts";
import { EN_SET_MT } from "./english/set-mt.ts";
import { EN_SET_REC } from "./english/set-rec.ts";
import { EN_SET_RR } from "./english/set-rr.ts";
import { EN_SET_SV } from "./english/set-sv.ts";
import { EN_SET_TABS } from "./english/set-tabs.ts";
import { EN_SET_RI } from "./english/set-ri.ts";
import { EN_SET_RV } from "./english/set-rv.ts";
import { EN_SET_RC } from "./english/set-rc.ts";
import { EN_RULES } from "./english/rules.ts";
import { EN_SHELL } from "./english/shell.ts";
import { EN_TABLES } from "./english/tables.ts";
import { EN_TRANSACTIONS } from "./english/transactions.ts";
import { type BaseCodes, installEnglish } from "./messages.ts";

const EN: Record<BaseCodes, string> = {
  // the app's own answers
  "app.error": "We could not show the page. Try again.",
  "app.too_large": "The request is too large.",
  "app.not_found": "Not found",
  "app.bad_request": "Invalid request. Reload the page.",
  "app.bad_host": "This is not the address of this server. Open the page with the address set in Settings.",
  "app.unreachable": "Cannot reach the server. Try again in a moment.",
  "app.server_status": "The server did not answer correctly. Try again in a moment.",
  "app.request_failed": "We could not make the request. Try again.",
  "app.admin_only": "For the administrator only.",
  // sign-in
  "auth.bad_login": "Wrong username or password.",
  "auth.too_many": "Too many attempts. Try again in {minutes} minutes.",
  "auth.busy": "The server is busy. Try again in a moment.",
  "auth.half_expired": "The sign-in expired. Sign in again.",
  "auth.bad_code": "The code is wrong.",
  "auth.login_required": "Sign in.",
  "auth.change_password_first": "Change the temporary password first.",
  "auth.new_password_missing": "Enter a new password.",
  "auth.password_wrong": "The password is wrong.",
  "auth.current_password_wrong": "The current password is wrong.",
  "auth.first_password_not_due": "Your password is not a temporary one.",
  "auth.first_password_expired": "It has been over 10 minutes since you signed in. Sign in again with the temporary password.",
  "auth.use_first_password": "Set the first password on the page that opens after signing in.",
  "auth.password_unchanged": "The new password cannot be the same as the old one.",
  "auth.setup_done": "The app is already set up.",
  "auth.setup_code_expired": "The setup code has expired. Run ./scripts/install.sh in the install folder for a new link.",
  "auth.setup_code_wrong": "Wrong setup code. If the code is in the .env file (SETUP_CODE), type it as written there. Otherwise run ./scripts/install.sh in the install folder for a new link.",
  "auth.setup_code_expired_windows": "The setup code has expired. Run the Omatalous installer again for a new link. Your data stays.",
  "auth.setup_code_wrong_windows": "Wrong setup code. Run the Omatalous installer again for a new link. Your data stays.",
  "auth.username_shape": "A username needs 3–32 characters (a–z, 0–9, . _ -).",
  "auth.username_taken": "The username is already taken.",
  "auth.token_bad": "The service token is not valid.",
  "auth.token_read_only": "A service token can only read.",
  "auth.device_token_bad": "The device token is not valid.",
  "auth.device_token_scope": "A device token does not reach this.",
  "auth.token_too_many": "Too many attempts. Try again later.",
  "pw.too_short": "The password needs at least {min} characters.",
  "pw.too_long": "The password is too long.",
  "pw.common": "The password is too common: it is one of the first ones tried.",
  "pw.few_chars": "The password has too few different characters.",
  "pw.repeated": "The password is one short piece repeated.",
  "pw.sequence": "The password is only a run of keys on the keyboard, letters or digits.",
  // users
  "user.missing": "The user was not found.",
  "user.last_admin_role": "You cannot remove the administrator role from the last administrator.",
  "user.delete_self": "You cannot delete your own account.",
  "user.delete_last_admin": "The last administrator cannot be deleted.",
  // validation
  "check.address": "Enter the address like https://talous.oma.fi (no path).",
  "check.timezone": "Unknown time zone.",
  "check.sync_count": "Choose at most {max} fetch times.",
  "check.sync_hour": "A fetch time is a whole hour, 0–23.",
  "check.history_days": "The history is {min}–{max} days long.",
  "check.flag": "The value must be on or off.",
  "check.date_range": "Invalid period.",
  "check.date": "Invalid date.",
  "check.body_shape": "The request body has the wrong shape.",
  "check.field": "Unknown field: {name}",
  "check.field_bad": "Invalid field.",
  "check.report": "Unknown report.",
  "check.number": "Invalid number.",
  "check.language": "Unknown language.",
  "check.json": "The request body is not valid JSON.",
};

installEnglish({ ...EN, ...EN_SHELL, ...EN_OVERVIEW, ...EN_BILLS, ...EN_TRANSACTIONS, ...EN_TABLES, ...EN_SHEETS, ...EN_REPORTS_1, ...EN_REPORTS_2, ...EN_REPORTS_3, ...EN_REPORTS_4, ...EN_REPORTS_5, ...EN_ALERTS, ...EN_OPTIMISE, ...EN_INCOME, ...EN_CARD_FILE, ...EN_SET_BANK_APP, ...EN_SET_SECURITY, ...EN_SET_CONNECTIONS, ...EN_SET_MEMBERS, ...EN_SET_IMPORT, ...EN_SET_ACCOUNTS, ...EN_SET_FACTOR, ...EN_SET_LOAN_INTAKE, ...EN_SET_SPLIT, ...EN_SET_BANK_KEY, ...EN_SET_LOANS, ...EN_SET_WIZARD, ...EN_SET_START, ...EN_SET_RECONCILE, ...EN_SET_SYNC, ...EN_SET_USE_TS, ...EN_SET_ACUSE, ...EN_SET_ADDON, ...EN_SET_IFORM, ...EN_SET_STATUS, ...EN_SET_OPS, ...EN_SET_ASH, ...EN_SET_BANKS, ...EN_SET_BAPP, ...EN_SET_BRT, ...EN_SET_CV, ...EN_SET_DPAGE, ...EN_SET_DX, ...EN_SET_FR, ...EN_SET_MT, ...EN_SET_REC, ...EN_SET_RR, ...EN_SET_SV, ...EN_SET_TABS, ...EN_SET_RI, ...EN_SET_RV, ...EN_SET_RC, ...EN_RULES, ...EN_BANK_FILE });
