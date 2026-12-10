/**
 * What a person would know of a payment that no rule, card code, lexicon row or register entry filed.
 *
 * Decision: the household is not asked what an ordinary web purchase was. A brand any household meets
 * (merchant-knowledge.json) gives its category for certain (source "rule"). A row that only looks like a web purchase
 * gets the app's best guess (source "guess"): it counts as its category everywhere, the row says it was guessed, and the
 * household changes it on the row. A guess is never asked about.
 *
 * The shapes of a web purchase, each read from the row alone:
 * - paid through a service that web shops use (Paytrail, PayPal, Klarna; Paddle sells software subscriptions), with a
 *   shop named behind it;
 * - a card account's row ("Osto <country> <city> <name>") from another country than Finland;
 * - that row with the shop platform's "SP" in front of the name ("SP ESIMERKKI");
 * - a payee named by its domain ("ESIMERKKI.COM").
 * A payment service named alone, a service that holds the payer's money (lexicon `intermediary`), a person and a row
 * with a payee account and no service are not guessed. The lexicon's intermediaries are read from lexicon.ts.
 */
import { isIntermediaryPayee } from "./lexicon.ts";
import { cardAccountCountry, dropCardAccountPrefix, fold, serviceOf, UNKNOWN_MERCHANT } from "./merchant.ts";
import raw from "./merchant-knowledge.json" with { type: "json" };
import { serviceNamed } from "./payment-services.ts";
import type { Transaction } from "./types.ts";
import { words } from "./wording.ts";

const HOME_COUNTRY = "FIN";
/** The category of a web purchase nothing names. */
const WEB_PURCHASE = "shopping";

const spell = (name: string) => [...name].map((c) => (c === " " ? " +" : c === "-" ? "[- ]?" : c === "." ? String.raw`\.?` : c)).join("");
const BRANDS = raw.brands.map(({ category, names }) => ({
  category,
  exact: new Set(names.filter((n) => n.startsWith("=")).map((n) => n.slice(1))),
  re: words(names.filter((n) => !n.startsWith("=")).map(spell).join("|") || "(?!)"),
}));
const WEB_SERVICES = new Map(raw.webServices.flatMap(({ category, services }) => services.map((s) => [s, category] as const)));

/** The shop platform's mark before a shop's name in a card account's row: the word SP with a name after it. */
const PLATFORM_MARK = /(?<![A-Z0-9])SP +[A-Z0-9]/;
/** A name with a web domain's ending ("ESIMERKKI.COM", "ESIMERKKI.CO.UK"). */
const DOMAIN = new RegExp(String.raw`(?<![A-Z0-9.])[A-Z0-9][A-Z0-9-]+\.(?:${raw.domainEndings.map((e) => e.replace(".", String.raw`\.`)).join("|")})(?![A-Z0-9])`);

type Row = Pick<Transaction, "merchant" | "counterparty" | "counterpartyIban" | "description">;

/** The category of a brand of the table that the row's payee names, or null. */
export function knownBrand(row: Row): string | null {
  const merchant = fold(row.merchant).trim();
  const payee = fold([row.counterparty, row.merchant].filter(Boolean).join(" | "));
  return BRANDS.find((b) => b.exact.has(merchant) || b.re.test(payee))?.category ?? null;
}

/** The category guessed for a row that looks like a web purchase, or null. */
export function webPurchaseGuess(row: Row): string | null {
  if (row.merchant === UNKNOWN_MERCHANT || serviceNamed(row.merchant) || isIntermediaryPayee(row.merchant)) return null;
  const service = serviceOf(row.counterparty, row.description);
  const byService = service ? WEB_SERVICES.get(service) : undefined;
  if (byService) return byService;
  const text = fold(row.counterparty ?? "").trim();
  const country = cardAccountCountry(text);
  if (country && (country !== HOME_COUNTRY || PLATFORM_MARK.test(dropCardAccountPrefix(text)))) return WEB_PURCHASE;
  // a domain names a shop on a card's row and on a row with no payee account; a transfer's payee is read by other steps
  return (country || !row.counterpartyIban) && DOMAIN.test(text) ? WEB_PURCHASE : null;
}

/**
 * Files the rows of money out that nothing recognised: a known brand for certain, a web purchase as a guess. Only a
 * row still at its default is read, so what the household or an earlier step settled stays. Changes `next` in place;
 * each row is read from itself alone, so a run of one merchant's rows (`enrichIsland`) agrees with the full run.
 */
export function applyMerchantKnowledge(next: readonly Transaction[]): void {
  for (const t of next) {
    if (t.categorySource !== "default" || t.category !== "other" || t.isTransfer || t.amountCents >= 0) continue;
    const brand = knownBrand(t);
    if (brand) Object.assign(t, { category: brand, categorySource: "rule" });
    else {
      const guess = webPurchaseGuess(t);
      if (guess) Object.assign(t, { category: guess, categorySource: "guess" });
    }
  }
}
