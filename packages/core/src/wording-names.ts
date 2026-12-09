/**
 * Company forms and the shape of a person's name: industry.ts never sends a person's name to the trade register, and
 * to categorize.ts it is no shop's. Part of the bank dialect (ADR 0008), folded upper case as wording.ts.
 */
import { COMPANY_FORMS, type FormUse } from "./wordlists.ts";

/**
 * What a company form is used for. The lists differ on purpose: a short form such as AS or SR is also a word of a
 * person's name, so a payee is not a business only because of it.
 *   strip:  dropped from a trade register name to get the bare company name
 *   payee:  a payee that starts or ends with it is a business, so its name may go to the register
 */
export type { FormUse };

const FORMS = COMPANY_FORMS;

/** The company forms one use trusts. */
export function companyForms(use: FormUse): ReadonlySet<string> {
  return new Set(Object.keys(FORMS).filter((form) => FORMS[form]!.includes(use)));
}

// ── a person's name: industry.ts never sends one to the trade register, and to categorize.ts it is no shop's ──

/**
 * The forms that make a payee a business. SA, SE and AS are left out: they are too often part of a person's name.
 * So is ASA, which the first name Åsa folds to.
 */
const PAYEE_FORMS = companyForms("payee");
/** Company forms that a first name or a surname also begins with (Kyllikki, Ryhänen, Abel, Ayla, Oskari). */
const FORMS_A_NAME_BEGINS_WITH = new Set(["KY", "RY", "AB", "AY", "OSK"]);

/**
 * A text without the characters nobody sees: a soft hyphen or a zero-width space of a copied page, a direction mark,
 * a control character, a loose accent, the blank of braille. Left in, one splits a word, and "HEN" + soft hyphen +
 * "RY" would end in a company form. Every reader of a name's words below drops them first, and industry.ts does
 * before it cleans a bank's text. A tab and a line break stay: they stand between words.
 */
export const dropUnseen = (text: string): string => text.replace(/(?![\t\n\r])[\p{C}\p{M}\u2800]/gu, "");

/**
 * A company form as the first or last word of a folded name. Words are runs of letters of any script, so "AY" is not
 * a word in "AYŞE" nor "SA" in "SAŠA". A name the bank may have cut at its field length ends anywhere: from `cutFrom`
 * words on, a last word that a person's name can begin with does not count ("VIRTANEN LIISA KY" from Kyllikki).
 * The default takes the name as whole.
 */
export function hasPayeeForm(folded: string, cutFrom = Number.POSITIVE_INFINITY): boolean {
  return formAtAnEnd(dropUnseen(folded), cutFrom, false);
}

/**
 * `nameInFront` reads a first word that a name begins with as a name: "OSK. MEIKALAINEN" is Oskari, "AB MEIKALAINEN"
 * two initials, and Ky and Ay are first names. The register lookup asks so (isPersonShaped). The category rules do
 * not: there a form in front is a company's.
 */
function formAtAnEnd(folded: string, cutFrom: number, nameInFront: boolean): boolean {
  const parts = folded.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  if (!parts.length) return false;
  const first = parts[0]!;
  const last = parts[parts.length - 1]!;
  const cutName = parts.length >= cutFrom && FORMS_A_NAME_BEGINS_WITH.has(last);
  const inFront = PAYEE_FORMS.has(first) && !(nameInFront && FORMS_A_NAME_BEGINS_WITH.has(first));
  return inFront || (PAYEE_FORMS.has(last) && !cutName);
}

/**
 * Words that say a name is a business or an organisation, alone or as the end of a compound (AUTOLIIKE, KUKKAKAUPPA).
 * None of them is a first name or a surname. The trades the category rules know (KAHVILA, APTEEKKI) are not repeated
 * here: a name with one has a category, and only names without a category are looked up.
 */
const BUSINESS_NAME = new RegExp(
  String.raw`(?<![\p{L}\p{N}])(?:\p{L}*(?:KAUPPA|PUOTI|MYYMALA|LIIKE|TUKKU|PALVELU|PALVELUT|HUOLTO|TOIMISTO|KESKUS|KERHO|YHDISTYS|SAATIO|SEURAKUNTA|OSUUSKUNTA|KONSULTOINTI|URAKOINTI|KULJETUS|RAKENNUS|TEKNIIKKA|TARVIKE|VUOKRAUS|GRILLI)|SHOP|BUTIK|STUDIO|CLUB|GROUP|CONSULTING|SOLUTIONS|FINLAND|NORDIC|INTERNATIONAL)(?![\p{L}\p{N}])`,
  "u",
);
/** A folded name that says it is a business: "AUTOLIIKE ESIMERKKI", "ZORRO KAUPPA". */
export const hasBusinessWord = (folded: string) => BUSINESS_NAME.test(folded);

/**
 * One word of a person's name: letters, with hyphens and apostrophes ("ANNA-LIISA", "O'BRIEN"), an initial or an
 * abbreviation with its full stop ("J.", "OSK."). A word the bank cut may end anywhere ("MEIKAL", "ANNA-"). A digit
 * glued to the letters is a slip of the hand ("MEIKALAINEN2"), so the word still counts: a shop named "KIOSKI24
 * ESIMERKKI" is the cost. A number alone is no word (spacedParts).
 */
const NAME_WORD = /^[\p{L}\p{N}][\p{L}\p{N}'-]*\.?$/u;
/** A web address is one word: "ESIMERKKI.FI" is no first name and surname. */
const WEB_ADDRESS = /^\p{L}[\p{L}\p{N}-]{2,}\.(?:FI|COM|NET|ORG|EU|IO)$/u;

/** The parts of a folded name between spaces. A part without a letter is no word of a name: a number, "&". */
const spacedParts = (folded: string): string[] => folded.split(/[\s,;/]+/).filter((part) => /\p{L}/u.test(part));
/** The words of a name. A full stop between letters parts two words: "M.MEIKALAINEN", "MATTI.MEIKALAINEN", "J.R.R.". */
const nameWords = (parts: readonly string[]): string[] => parts.flatMap((part) => (WEB_ADDRESS.test(part) ? [part] : part.split(/(?<=\p{L}\.)(?=\p{L})/u)));

/**
 * Whether a folded name has the shape of a person's name: two to four words of letters with no company form and no
 * business word. Surname first or last looks the same, and so does a name the bank cut at its field length
 * ("MATTI JUHANI MEIKAL"; `cutFrom` says where it may have done so, see hasPayeeForm). A company form in front that
 * a name begins with is a word of the name ("OSK. MEIKALAINEN"). The shape cannot tell a person from a shop named
 * like one ("Pikku Ilona"), and a sole trader's own name is a person's: such names are not looked up either.
 */
export function isPersonShaped(folded: string, cutFrom = Number.POSITIVE_INFINITY): boolean {
  const name = dropUnseen(folded);
  // a joint payer "A/B": each side is a person's name
  const sides = name.split("/");
  if (sides.length === 2 && sides.every((side) => side.trim() && isPersonShaped(side, cutFrom))) return true;
  const parts = spacedParts(name);
  const words = nameWords(parts);
  // initials are words of their own, so the lower limit counts words and the upper one the parts between spaces
  return words.length >= 2 && parts.length <= 4 && words.every((word) => NAME_WORD.test(word)) && !formAtAnEnd(name, cutFrom, true) && !hasBusinessWord(name);
}

/**
 * Whether a folded name says it is a business and names no person beside that: it has a company form or a business
 * word, and fewer than two name words stand on either side of every such word. Two name words together may be a
 * person: a club's invoice names the child ("ESIMERKIN TANSSIKERHO VILLE MEIKALAINEN"), a sole trader's the owner
 * ("MATTI MEIKALAINEN KULJETUS"). One name word on each side is a business's: a town and an owner stand so
 * ("ESIMERKIN AUTOHUOLTO KALLIO"), and nobody writes a person's two names around a business word.
 */
export function namesBusiness(folded: string): boolean {
  const marks = nameWords(spacedParts(dropUnseen(folded))).map((word) => PAYEE_FORMS.has(word.replace(/\.$/, "")) || hasBusinessWord(word));
  const first = marks.indexOf(true);
  if (first < 0) return false;
  const nameWordsIn = (from: number, to: number) => marks.slice(from, to).filter((mark) => !mark).length;
  return nameWordsIn(0, marks.lastIndexOf(true)) < 2 && nameWordsIn(first + 1, marks.length) < 2;
}
