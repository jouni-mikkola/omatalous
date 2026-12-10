/**
 * Two clean-ups of a cleaned merchant name (normalizeMerchant in merchant.ts). The name is also the grouping key, so
 * they change the name and the key: names that now agree merge on upgrade (services/upgrade.ts).
 */
import { ASCII_FINNISH_WORDS } from "./wording.ts";

/**
 * Finnish words by the way a bank writes them without Ä and Ö ("JYVAESKYLAE"), as [that spelling, the proper one]. Only
 * words of the list ASCII_FINNISH_WORDS are here: a rule on the letters (every AE and OE) would change "NOEL", "JOE" and
 * "AERO", which are written so.
 */
const ASCII_SPELLED = new Map(ASCII_FINNISH_WORDS.map((word) => [word.replace(/Ä/g, "AE").replace(/Ö/g, "OE"), word] as const));

/** An upper-case word in its proper Finnish spelling when it is a listed word written with AE and OE; else the word. */
export const properSpelling = (word: string): string => ASCII_SPELLED.get(word) ?? word;

/**
 * A domain in front of a name that repeats the domain's own name ("HELP.UBER.COM UBER EATS") is no part of the name. The
 * domain goes only when the text after it begins with one of its labels, so "WWW.SHOP.FI KAMPPI" and a name that is a
 * domain alone ("BOOKING.COM") stay.
 */
export function withoutDomainPrefix(text: string): string {
  const m = /^((?:[A-Z0-9-]+\.){2,})[A-Z]{2,}\s+(\S.*)$/.exec(text);
  if (!m) return text;
  const labels = m[1]!.split(".").filter((label) => label.length >= 3);
  const rest = m[2]!;
  return labels.some((label) => rest === label || rest.startsWith(`${label} `)) ? rest : text;
}

/** A word that is a web address ("WWW.TJ-KATSASTUS.FI") is its name: no "www." in front and no ".fi" at the end. */
export function withoutWebAddress(word: string): string {
  const bare = word.replace(/^WWW\./i, "").replace(/\.FI$/i, "");
  return bare === "" ? word : bare;
}

/** "Alv" (VAT) at the end of a name tells how the price was written, not who the seller is. */
export const isVatWord = (word: string): boolean => /^ALV$/i.test(word);

const BRANCH_START = new Set(["SUOMEN", "SIVULIIKE", "SIVULIIK", "SIVU", "FILIAL"]);
const BRANCH_TAIL = new Set([...BRANCH_START, "I"]);

/**
 * The words of a name (upper case) without the bank's branch in Finland at the end ("RESURS BANK AB SUOMEN", "SVEA
 * BANK AB FILIAL I FINLAND") and the company form before it, which the branch makes plain.
 */
export function withoutBranch(words: readonly string[], isForm: (word: string) => boolean): string[] {
  const at = words.findIndex((w, i) => i > 0 && BRANCH_START.has(w));
  const branch = at > 0 && words.slice(at).every((w) => BRANCH_TAIL.has(w));
  const kept = branch ? words.slice(0, at) : [...words];
  const last = kept.length - 1;
  if (branch && last > 0 && isForm(kept[last]!)) kept.pop();
  return kept;
}

/** Two people on one payee text ("MIKKOLA JARKKO SAKARI/MIKKOLA MIA SUSANNA"): the first one, since the surname twice names no one. Else the text. */
export function firstOfTwoPeople(text: string, isPerson: (name: string) => boolean): string {
  const parts = text.split("/").map((part) => part.trim());
  return parts.length === 2 && parts.every((part) => part.includes(" ") && isPerson(part)) ? parts[0]! : text;
}

/** A cash machine's row says its street address where a payee would stand, led by the machine's number: "Käteisnosto". */
export const CASH_MACHINE_NAME = "Käteisnosto";

/** The Finnish "ja" (and) between the words of a name is lower case ("Liikenne- ja Viestintävirasto"). */
export const lowerAnd = (name: string): string => name.replace(/(?<=\S )Ja(?= \S)/g, "ja");
