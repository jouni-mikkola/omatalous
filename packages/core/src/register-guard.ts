import { fold } from "./merchant.ts";
import { payeeText } from "./payee-guard.ts";
import { isGamblingIntermediary, isGamblingMcc, isGamblingOperator, isGamblingWord } from "./wording-gambling.ts";
import type { BusinessRowFields } from "./industry.ts";

/**
 * A row whose merchant is never asked about: a sign of gambling (its code, or an operator or a word in its texts), or a
 * payee that is a payment service such as Trustly. The service is not the business, and the name it carries in the text
 * may be an operator's. A service named only in the message of a shop's own row is none. Kept out of the barrel of
 * core, which the web bundle lists name by name.
 */
export const keepsFromRegister = (t: BusinessRowFields & { merchant: string }) =>
  isGamblingMcc(t.mcc) ||
  isGamblingIntermediary(fold(payeeText(t))) ||
  [t.merchant, t.counterparty, t.description].some((s) => !!s && (isGamblingOperator(fold(s)) || isGamblingWord(fold(s))));
