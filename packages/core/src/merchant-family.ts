import { fold, serviceOf } from "./merchant.ts";
import { PLACES, PLACE_SET } from "./merchant-places.ts";
import { companyForms, hasBusinessWord, isPersonShaped } from "./wording.ts";

/**
 * First words of merchants that sell several kinds of goods (marketplaces, payment services, electronics and
 * department chains): one purchase there says nothing of the merchant's others, so an answer is never offered to its
 * namesakes or its variants. Folded, as `fold` writes names.
 */
export const MIXED_MERCHANT_WORDS: ReadonlySet<string> = new Set(["AMAZON", "PAYPAL", "KLARNA", "EBAY", "ALIEXPRESS", "TEMU", "ETSY", "WISH", "TORI", "HUUTO.NET", "APPLE.COM", "APPLE", "GOOGLE", "VERKKOKAUPPA.COM", "GIGANTTI", "POWER", "STOCKMANN", "SUMUP", "IZETTLE", "ZETTLE", "STRIPE", "MOBILEPAY", "NETS"]);

const FORMS = companyForms("strip");
/** A bank cuts the text at about this many characters; a place word cut short stands only in a text this long. */
const CUT_AT = 14;
/** A text this long may end in the stump of a word the bank cut: two to four letters after a whole word of six or more. */
const CUT_STUMP_AT = 15;
const MIN_BASE_WORD = 6;
const MIN_CUT_PLACE = 4;
const MIN_PLACE_LEAD = 5;
const MIN_BASE_LETTERS = 4;

/** A place that has two words ("ISO OMENA") is one suffix. */
const TWO_WORD_PLACES = new Set(PLACES.filter((p) => p.includes(" ")));

/** A word a bank puts after a shop's name: a place, a company form, a store number, or a place or a stump of a word cut at the text's end. */
function isSuffix(word: string, before: string, last: boolean, textLength: number): boolean {
  if (PLACE_SET.has(word) || FORMS.has(word) || /^#?\d{1,5}$/.test(word)) return true;
  if (!last) return false;
  if (textLength >= CUT_AT && word.length >= MIN_CUT_PLACE && PLACES.some((p) => p.length > word.length && p.startsWith(word))) return true;
  return textLength >= CUT_STUMP_AT && /^\p{L}{2,4}$/u.test(word) && before.replace(/[^\p{L}]/gu, "").length >= MIN_BASE_WORD;
}

/** A name that begins with a town's name ("Jyvaskylan Pet"): the town is no shop, and what follows is the shop. */
const startsWithTown = (word: string): boolean => [...PLACE_SET].some((p) => p.length >= MIN_PLACE_LEAD && !p.includes(" ") && word.startsWith(p));

/**
 * The name of a shop without what a bank adds after it: a place, a district, a company form, a store number or a place
 * cut at the card text's end, or the stump of a word cut there ("Rusta Jyvaskyla Kel"). "Rusta Jyvaskyla", "Rusta Oy" and "Rusta Espoo 12" are all "RUSTA". Null for a name that
 * has no such shop name: nothing is left of it, a person's name, a payment service's word first, a merchant that sells
 * many kinds of goods (`MIXED_MERCHANT_WORDS`), a trade word alone ("Kahvila Espoo" is no chain) or a base with fewer than four letters. Two names with the same
 * base are one shop (`sameShop`); a name that merely starts with the same word (another trade word, a surname) is not.
 */
export function shopBase(name: string): string | null {
  let base = BASES.get(name);
  if (base === undefined) {
    // a household's names are few; the cache is dropped when a long history has made it large
    if (BASES.size > 20_000) BASES.clear();
    BASES.set(name, (base = baseOf(name)));
  }
  return base;
}
const BASES = new Map<string, string | null>();

function baseOf(name: string): string | null {
  const folded = fold(name).trim().replace(/\s+/g, " ");
  const words = folded.split(" ").filter(Boolean);
  if (!words.length || serviceOf(name, null) !== null) return null;
  let end = words.length;
  while (end > 1) {
    const two = end > 2 && TWO_WORD_PLACES.has(`${words[end - 2]} ${words[end - 1]}`);
    if (two) end -= 2;
    else if (isSuffix(words[end - 1]!, words[end - 2]!, end === words.length, folded.length)) end -= 1;
    else break;
  }
  const base = words.slice(0, end).join(" ");
  if (base.replace(/[^\p{L}]/gu, "").length < MIN_BASE_LETTERS || MIXED_MERCHANT_WORDS.has(words[0]!) || startsWithTown(words[0]!) || isPersonShaped(base) || (words.length > 1 && end === 1 && hasBusinessWord(base))) return null;
  return base;
}

/** Whether two names are one shop written differently: the same base (`shopBase`). A name is the same shop as itself only through its base. */
export function sameShop(a: string, b: string): boolean {
  const base = shopBase(a);
  return base !== null && base === shopBase(b);
}
