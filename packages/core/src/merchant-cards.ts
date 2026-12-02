/**
 * Card issuers and card names: the part of merchant naming that the card bills and the card accounts read. Folded
 * upper case as merchant.ts.
 */

/** What a bank adds after its name: the legal forms of its own country ("AB", "ASA"), "Filial i Finland". Never a Finnish Oy. */
const ISSUER_SUFFIX = String.raw`(?:\s+(?:ASA|AB|PUBL|GROUP|SWEDEN|SVERIGE|NORGE|NORWAY))*(?:\s+FILIAL(?:\s+I(?:\s+FINLAND)?)?)?`;
/**
 * The card issuers under one display name each, as [the whole folded name, name]. The whole name and not a word of it:
 * "NORWEGIAN" and "KOMPLETT" alone are an airline and a shop, so only the bank's own forms stand here. "MORROW" alone
 * is the issuer, as it writes itself (Komplett Bank became Morrow Bank in 2023), but only with the bank's own forms
 * behind it: "MORROW OY" is another company. "RE:MEMBER" is Entercard's own card brand (CARD_BRAND_WORDS reads it as a
 * card already), and it too takes no Finnish form.
 */
const ISSUER_NAMES: ReadonlyArray<readonly [RegExp, string]> = (
  [
    [String.raw`MORROW(?:\s+BANK)?|KOMPLETT\s+BANK`, "Morrow Bank"],
    [String.raw`SEB\s+KORT(?:\s+BANK)?`, "SEB Kort"],
    [String.raw`BANK\s+NORWEGIAN|NORWEGIAN\s+BANK`, "Bank Norwegian"],
    [String.raw`RESURS\s+BANK`, "Resurs Bank"],
    [String.raw`ENTERCARD|RE[ :]?MEMBER`, "Entercard"],
  ] as const
).map(([pattern, name]) => [new RegExp(`^(?:${pattern})${ISSUER_SUFFIX}$`), name] as const);
/** The one name of the card issuer a folded merchant name is written as, whatever its legal suffix or word order; else null. */
export function cardIssuerName(folded: string): string | null {
  const name = folded.trim().replace(/\s+/g, " ");
  return ISSUER_NAMES.find(([pattern]) => pattern.test(name))?.[1] ?? null;
}
/** The words a bank puts in brackets after a card's name to tell its type, in the lower case they are compared in. */
const CARD_TYPES = ["credit", "debit", "credit card", "debit card", "luotto", "luottokortti", "debetti", "kredit"];
const TYPE_IN_BRACKETS = new RegExp(String.raw`\s*\(\s*(?:${CARD_TYPES.join("|")})\s*\)`, "gi");

/**
 * The bank's name for a card without the type it adds in brackets ("Nordea Gold (credit)" gives "Nordea Gold"). Only a
 * bracket that holds nothing but a type word goes: the owner's name of a shared card, "(Eero)", stays, and so does a name
 * that would be left empty.
 */
export function cardName(name: string): string {
  const plain = name.replace(TYPE_IN_BRACKETS, "").replace(/\s+/g, " ").trim();
  return plain || name.trim();
}

const CARD_WORD = /(?<![A-Z])(?:KORT|KORTTI|CARD|EUROCARD|MASTERCARD|VISA)(?![A-Z])/;
const ACCOUNT_ISSUERS: ReadonlyArray<readonly [(text: string) => boolean, string]> = [
  [(t) => /(?<![A-Z])(?:MORROW|KOMPLETT)(?![A-Z])/.test(t), "Morrow Bank"],
  // SEB is a bank too: only with a card word (SEB KORT, SEB EUROCARD) is it the card issuer
  [(t) => /(?<![A-Z])SEB(?![A-Z])/.test(t) && CARD_WORD.test(t), "SEB Kort"],
  [(t) => /(?<![A-Z])NORWEGIAN(?![A-Z])/.test(t), "Bank Norwegian"],
  [(t) => /(?<![A-Z])RESURS(?![A-Z])/.test(t), "Resurs Bank"],
  [(t) => /(?<![A-Z])(?:ENTERCARD|RE[ :]?MEMBER)(?![A-Z])/.test(t), "Entercard"],
];
/**
 * The issuer a card account belongs to, from the folded text of its bank and its names together: the plain words count
 * here ("KOMPLETT", "NORWEGIAN"), since a card account is no shop. The list's name, or null.
 */
export function cardIssuerOfAccountText(folded: string): string | null {
  return ACCOUNT_ISSUERS.find(([test]) => test(folded))?.[1] ?? null;
}
