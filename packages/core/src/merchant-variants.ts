import { fold, serviceOf, UNKNOWN_MERCHANT } from "./merchant.ts";
import { isPersonShaped } from "./wording.ts";

type Named = { id: string; merchant: string };

/** A bank cuts a payee's text at this many characters, so a name of fewer characters is whole. */
const CUT_AT = 14;
/** The shortest piece of a name a cut word may be. */
const MIN_CUT_WORD = 2;

/** The words of a name as the grouping compares them: folded, AE and OE as A and O, a hyphen at the end of a word gone ("Liikenne- Ja"). */
const keyWords = (name: string): string[] =>
  fold(name)
    .replace(/AE/g, "A")
    .replace(/OE/g, "O")
    .replace(/-+(?=\s|$)/g, "")
    .split(/\s+/)
    .filter(Boolean);

/** Whether `a`'s words are words of `b` in any order, its last word possibly cut short by the bank: a person's name written in another order or cut at a word. */
function containedIn(a: readonly string[], aLength: number, b: readonly string[]): boolean {
  const rest = [...b];
  for (const [i, word] of a.entries()) {
    let at = rest.indexOf(word);
    if (at < 0 && i === a.length - 1 && aLength >= CUT_AT && word.length >= MIN_CUT_WORD) at = rest.findIndex((w) => w.startsWith(word));
    if (at < 0) return false;
    rest.splice(at, 1);
  }
  return true;
}

/** The same words in the same order, the last of `a` cut short ("Jyvaskylan Kaupun" of "Jyvaskylan Kaupunki"). */
function cutOf(a: readonly string[], aLength: number, b: readonly string[]): boolean {
  const last = a.length - 1;
  return (
    a.length >= 2 && a.length === b.length && aLength >= CUT_AT && a[last]!.length >= MIN_CUT_WORD && b[last]!.length > a[last]!.length && b[last]!.startsWith(a[last]!) && a.slice(0, last).every((w, i) => w === b[i])
  );
}

/**
 * The names that are one merchant written differently, as row id to the one name they share; a row that keeps its name is
 * not in it. `rows` carry the merchant `normalizeMerchant` gave them.
 *
 * Spellings that differ only in Ä and Ö (written AE, OE or A, O) and a hyphen at the end of a word are one name, the
 * one with the letters of the language, else the one with most rows. A name that the bank cut at 14 characters or more is
 * the fuller name of the same household that begins with it. A person's name is the fuller name that holds all its words
 * in any order ("Mikkola Jouni Sakari" holds "Jouni Mikkola"); a name with a payment service's word in front ("Mobilepay
 * Matti Meikalainen") is another merchant than the person. A name with two fuller names that do not agree is left as it is.
 * `history`: the names of the household's stored rows outside `rows`, with their row counts, so a new row meets a name
 * written in another month. `established`: names already in use before this fetch. Between equally full names, keep
 * their word order even if the answer repeats the other spelling in a pending and a booked row.
 */
export function mergeMerchantVariants(rows: readonly Named[], history: ReadonlyMap<string, number> = new Map(), established = history): Map<string, string> {
  const counts = new Map<string, number>();
  for (const r of rows) if (r.merchant !== UNKNOWN_MERCHANT) counts.set(r.merchant, (counts.get(r.merchant) ?? 0) + 1);
  for (const [name, count] of history) if (name !== UNKNOWN_MERCHANT) counts.set(name, (counts.get(name) ?? 0) + count);

  // one spelling for the names of the same words
  const bySpelling = new Map<string, string[]>();
  for (const name of counts.keys()) {
    const key = keyWords(name).join(" ");
    const group = bySpelling.get(key);
    if (group) group.push(name);
    else bySpelling.set(key, [name]);
  }
  const target = new Map<string, string>();
  const hasLetters = (name: string) => /[ÄÖÅ]/i.test(name);
  for (const group of bySpelling.values()) {
    const best = group.reduce((a, b) => (hasLetters(a) !== hasLetters(b) ? (hasLetters(a) ? a : b) : counts.get(a)! !== counts.get(b)! ? (counts.get(a)! > counts.get(b)! ? a : b) : a < b ? a : b));
    for (const name of group) if (name !== best) target.set(name, best);
  }

  // fuller names: from the names that remain, A goes to the one B that holds it and outranks it
  const names = [...counts.keys()].filter((name) => !target.has(name));
  const info = new Map(names.map((name) => [name, { words: keyWords(name), person: isPersonShaped(fold(name)) && serviceOf(name, null) === null }]));
  const rank = (name: string) => [info.get(name)!.words.length, name.length, Number(established.has(name)), counts.get(name)!] as const;
  const outranks = (b: string, a: string) => {
    const [rb, ra] = [rank(b), rank(a)];
    for (const [i, v] of rb.entries()) if (v !== ra[i]) return v > ra[i]!;
    return b < a;
  };
  const holds = (b: string, a: string) => {
    const [ia, ib] = [info.get(a)!, info.get(b)!];
    return cutOf(ia.words, a.length, ib.words) || (ib.person && ia.words.length >= 2 && ia.words.length <= ib.words.length && containedIn(ia.words, a.length, ib.words));
  };
  for (const a of names) {
    const fuller = names.filter((b) => b !== a && holds(b, a) && outranks(b, a));
    if (!fuller.length) continue;
    const top = fuller.reduce((x, y) => (outranks(y, x) ? y : x));
    // two fuller names that do not agree: not known which one it is
    if (fuller.every((b) => b === top || holds(top, b))) target.set(a, top);
  }

  const settle = (name: string): string => {
    let at = name;
    for (let i = 0; i < 4 && target.has(at); i++) at = target.get(at)!;
    return at;
  };
  const out = new Map<string, string>();
  for (const r of rows) {
    const to = settle(r.merchant);
    if (to !== r.merchant) out.set(r.id, to);
  }
  return out;
}
