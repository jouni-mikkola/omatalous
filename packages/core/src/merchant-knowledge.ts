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
 *
 * Money in that nothing recognised is read the same way, from the row alone:
 * - from a public agency (a name ending in "virasto", or one of `agencies`) it is money paid back, a fee or a tax:
 *   Hyvitykset as a guess, since an agency also pays its own staff. Pay, benefits and tax refunds that say what they
 *   are have rules of their own before this step;
 * - with no payer and a text that is a street address ("40100 ESIMERKKIKATU 5 KAUPUNKI") it is cash put in at a
 *   deposit machine, which the bank names by where it stands: a guess, under Käteisnostot, where it lowers the cash taken out.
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

/** A public agency as the payer: any office by its name's ending, and the ones named otherwise. */
const AGENCY = words(String.raw`[A-Z-]*VIRASTO|${raw.agencies.map(spell).join("|")}`);
/** The text of a deposit machine's row: a postcode, a street with its number, and the town. */
const MACHINE_ADDRESS = /^\d{5} [A-Z][A-Z -]*? \d+(?: ?[A-Z])?(?: \d+)? [A-Z][A-Z-]+$/;
/** Käteisnostot: cash put back in lowers what was taken out. */
const CASH = "cash";
/** Hyvitykset. */
const PAID_BACK = "reimbursements";

type Row = Pick<Transaction, "merchant" | "counterparty" | "counterpartyIban" | "description">;

/** What money in that nothing recognised is, read from the row alone, or null. */
export function moneyInKnowledge(row: Row): string | null {
  if (AGENCY.test(fold(row.counterparty ?? row.merchant))) return PAID_BACK;
  if (!row.counterparty?.trim() && !row.counterpartyIban && MACHINE_ADDRESS.test(fold(row.description ?? "").trim())) return CASH;
  return null;
}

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
 * Files the rows of money out that nothing recognised: a known brand for certain, a web purchase as a guess, and the
 * money in that nothing recognised by `moneyInKnowledge`. Only a
 * row still at its default is read, so what the household or an earlier step settled stays. Changes `next` in place;
 * each row is read from itself alone, so a run of one merchant's rows (`enrichIsland`) agrees with the full run.
 */
export function applyMerchantKnowledge(next: readonly Transaction[]): void {
  for (const t of next) {
    if (t.categorySource === "default" && t.category === "income" && !t.isTransfer && t.amountCents > 0) {
      const known = moneyInKnowledge(t);
      if (known) Object.assign(t, { category: known, categorySource: "guess" });
      continue;
    }
    if (t.categorySource !== "default" || t.category !== "other" || t.isTransfer || t.amountCents >= 0) continue;
    const brand = knownBrand(t);
    if (brand) Object.assign(t, { category: brand, categorySource: "rule" });
    else {
      const guess = webPurchaseGuess(t);
      if (guess) Object.assign(t, { category: guess, categorySource: "guess" });
    }
  }
}
