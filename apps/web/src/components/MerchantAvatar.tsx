/**
 * The mark of a payee or an account that has no logo: its initials on a neutral disc. The chart series colours belong to
 * categories alone, so a disc beside a category's dot never shares a hue with it. The disc sits on the plate the bank
 * logos and the chain marks use, at the same size, so the three line up in a column. Nothing is fetched and no logo set is bundled.
 */
import { companyForms, LOCALE } from "@banking/core";

const FORMS = companyForms("payee");

/**
 * Two letters of a name: the first letters of its first two words, or the first two of a single word. A word in
 * brackets ("Käyttötili (esimerkki)") and a company form ("K-Market Oy") are no part of the name.
 */
export function initialsOf(name: string): string {
  const words = name
    .replace(/\([^)]*\)|\[[^\]]*\]/gu, " ")
    .split(/[\s\-–/.,&]+/)
    .filter((w) => /\p{L}/u.test(w) && !FORMS.has(w.toLocaleUpperCase(LOCALE)));
  if (!words.length) return "?";
  const letter = (w: string) => [...w.replace(/[^\p{L}]/gu, "")];
  const [a = "", b = ""] = words;
  return (b ? [letter(a)[0] ?? "", letter(b)[0] ?? ""] : letter(a).slice(0, 2)).join("").toLocaleUpperCase(LOCALE) || "?";
}

/**
 * Decorative: the name stands beside the mark, so a screen reader skips it. `size` is the dense row (s), the line (m)
 * and the one a page is about (l).
 */
export function MerchantAvatar({ name, size = "m", wide = false }: { name: string; size?: "s" | "m" | "l"; /** The width of a bank logo's plate, so an account line starts its name at one place whatever mark it has. */ wide?: boolean }) {
  return (
    <span className={`mk-plate mk-${size}${wide ? " mk-wide" : ""}`} aria-hidden="true">
      <span className="mk-disc">{initialsOf(name)}</span>
    </span>
  );
}
