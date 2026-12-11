/**
 * The patterns of the user's own category rules: plain words, matched whole after fold(). Every member's rules run in
 * the same server process, so a user pattern is never run as a regex.
 */
import { fold } from "./merchant.ts";
import { shopBase } from "./merchant-family.ts";

/** "/…/" with optional flags: how older versions stored a regex rule. */
const USER_REGEX = /^\/(.+)\/([a-z]*)$/;

/**
 * The phrases of a "/regex/" rule saved by an older version, when the regex
 * is only words: "/^kahvila\s/" → ["KAHVILA"], "/wolt|foodora/" → ["WOLT",
 * "FOODORA"]. Anchors and \b are dropped (phrases match whole words anyway),
 * \s and \s+ become a space and escaped punctuation its own character. Null
 * when anything else is left (".", "+", "(", "[", "\d" …): such a rule never
 * matches, so no user pattern runs as a regex.
 */
function legacyPhrases(source: string): string[] | null {
  // null stands for ^, $ or \b, which may only sit at the ends of a phrase
  const alternatives: (string | null)[][] = [[]];
  for (let i = 0; i < source.length; i++) {
    const alt = alternatives[alternatives.length - 1]!;
    const c = source[i]!;
    if (c === "\\") {
      const next = source[++i];
      if (next === "s") {
        alt.push(" ");
        if (source[i + 1] === "+") i++;
      } else if (next === "b") alt.push(null);
      // \d, \w, \B, a backreference …
      else if (next === undefined || /[\p{L}\p{N}_]/u.test(next)) return null;
      else alt.push(next);
    } else if (c === "|") alternatives.push([]);
    else if (c === "^" || c === "$") alt.push(null);
    else if (".*+?{}()[]".includes(c)) return null;
    else alt.push(c);
  }
  const phrases: string[] = [];
  for (const alt of alternatives) {
    let lo = 0;
    let hi = alt.length;
    while (lo < hi && alt[lo] === null) lo++;
    while (hi > lo && alt[hi - 1] === null) hi--;
    const parts = alt.slice(lo, hi);
    if (parts.includes(null)) return null;
    // an empty alternative would match every text: leave it out
    const phrase = fold(parts.join("").trim());
    if (phrase) phrases.push(phrase);
  }
  return phrases.length ? phrases : null;
}

/**
 * Folded phrases a user pattern looks for, or null when it can never match.
 * "Lidl|Prisma" is either word. A trailing "*" ("K-Market*") is kept on the
 * phrase and means the text only has to start with it.
 */
export function userPhrases(pattern: string): string[] | null {
  const regex = USER_REGEX.exec(pattern.trim());
  if (regex) return legacyPhrases(regex[1]!);
  const phrases = pattern.split("|").flatMap((alt) => {
    const words = fold(alt.replace(/\*+\s*$/, "").trim());
    if (!words) return [];
    return [/\*\s*$/.test(alt) ? `${words}*` : words];
  });
  return phrases.length ? phrases : null;
}

/** Why a new user pattern cannot be saved, or null. Rules are plain words; regexes are no longer accepted. */
export function patternProblem(pattern: string): string | null {
  if (USER_REGEX.test(pattern.trim())) return "Kirjoita pelkkä sana tai kauppiaan nimi ilman vinoviivoja.";
  return userPhrases(pattern) ? null : "Kirjoita sana tai kauppiaan nimi.";
}

/** Whether a saved pattern can match anything: plain text, or an old regex rule that is only words. */
export function isUsablePattern(pattern: string): boolean {
  return userPhrases(pattern) !== null;
}

/** Escapes regex syntax only: with the `u` flag an escaped "-" or letter is an error. */
const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

/**
 * A phrase as whole words. The boundary goes only on a side that ends in a
 * letter or digit, so "PAYPAL *" finds "PAYPAL *SPOTIFY" and "K-" finds
 * "K-MARKET". Letters of every script count: "JOS" is not a word in "JOSÉ".
 * A trailing "*" drops the boundary at the end: "K-MARKET*" finds "K-MARKETIT".
 */
function phraseRegex(phrase: string): RegExp {
  const prefix = phrase.endsWith("*");
  const text = prefix ? phrase.slice(0, -1).trimEnd() : phrase;
  const start = /^[\p{L}\p{N}]/u.test(text) ? String.raw`(?<![\p{L}\p{N}])` : "";
  const end = !prefix && /[\p{L}\p{N}]$/u.test(text) ? String.raw`(?![\p{L}\p{N}])` : "";
  return new RegExp(start + escapeRegex(text) + end, "u");
}

/**
 * User pattern: plain text that matches as whole words after fold(), so
 * case and the dots of ä, å, ö do not matter ("VR" finds "VR LÄHIJUNA" but
 * not "EVRY OY").
 */
export function compilePattern(pattern: string): (text: string) => boolean {
  const phrases = userPhrases(pattern);
  if (!phrases) return () => false;
  const res = phrases.map(phraseRegex);
  return (text) => res.some((re) => re.test(text));
}

/**
 * A merchant_exact pattern: the whole merchant name, compared after fold(), and the same shop written with a place, a
 * company form or a store number after it (`shopBase`; not its bare name), unless that spelling has a rule of its own (`named`, the
 * household's other merchant_exact names): an answer given to one spelling is never taken from it.
 */
export function exactPattern(pattern: string, named: ReadonlySet<string> = new Set()): (text: string) => boolean {
  const name = fold(pattern.trim()).replace(/\s+/g, " ");
  const base = shopBase(name);
  return (text) => {
    const spelled = text.trim().replace(/\s+/g, " ");
    if (name === "") return false;
    // the base begins every spelling of the shop: the cheap test first. The bare base is a name of its own, which an
    // upgrade that joins spellings leaves with the rows it chose it for ("Veikkaus Oy" does not take "Veikkaus")
    return spelled === name || (base !== null && spelled !== base && spelled.startsWith(base) && !named.has(spelled) && shopBase(spelled) === base);
  };
}
