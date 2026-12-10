/**
 * What a card account's row says of itself in its text: "Osto <country> <place> <shop>", the same after "Hyvitys" (a
 * refund) and "Siirto kortilta" (money the card sent on), and in front of them the sum in the currency it was paid in
 * ("USD 20,00 Osto USA …"). The country is ISO 3166-1 alpha-3 as the card schemes write it.
 *
 * Decision: which purchases were made abroad and what was paid in the other currency, so the household can tell a
 * foreign charge from a home one and see the sum it agreed to.
 *
 * The leading word and a real country code prove the shape (as the merchant's name reads it, merchant.ts). Any other
 * text, and a bank that writes its card rows another way, gives null: the row says less and nothing is guessed.
 */
import { COUNTRY_CODES, isCurrencyCode } from "./card-text.ts";
import { CARD_ROW_WORDS } from "./wording-codes.ts";

type CardRowKind = "purchase" | "refund" | "sent";

export interface CardRowText {
  kind: CardRowKind;
  /** ISO 3166-1 alpha-3. */
  country: string;
  /** The sum in the currency of the purchase, when the row was paid in another currency than the account's. */
  original: { currency: string; amount: number } | null;
}

const KINDS: Record<string, CardRowKind> = { OSTO: "purchase", HYVITYS: "refund", "SIIRTO KORTILTA": "sent" };
/** Groups: the currency, its sum ("1 234,56", "20.00", "1500"), the leading word, the country. Something must follow the country. */
const SHAPE = new RegExp(`^(?:([A-Z]{3})\\s+(\\d{1,3}(?:[  ]\\d{3})*|\\d+)(?:[.,](\\d{1,3}))?\\s+)?(${CARD_ROW_WORDS})\\s+([A-Z]{3})\\s+\\S`);

/** The row's own word of itself, read from the text a card account names its payee with; null for any other text. */
export function cardRowText(text: string | null | undefined): CardRowText | null {
  const m = SHAPE.exec((text ?? "").trim().toUpperCase());
  if (!m || !COUNTRY_CODES.has(m[5]!)) return null;
  if (m[1] !== undefined && !isCurrencyCode(m[1])) return null;
  const amount = m[1] === undefined ? null : Number(`${m[2]!.replace(/\D/g, "")}.${m[3] ?? "0"}`);
  return { kind: KINDS[m[4]!]!, country: m[5]!, original: amount !== null && Number.isFinite(amount) && amount > 0 ? { currency: m[1]!, amount } : null };
}

/**
 * The country a card is at home in: the one most of its rows name, when more than half of at least `MIN_ROWS` do. A
 * card with fewer rows, or with no country over half, has no home, and none of its rows is said to be abroad.
 */
const REGIONS: Readonly<Record<string, string>> = Object.fromEntries(
  (
    "AUS AU,AUT AT,BEL BE,BGR BG,BRA BR,CAN CA,CHE CH,CHN CN,CYP CY,CZE CZ,DEU DE,DNK DK,ESP ES,EST EE,FIN FI,FRA FR,GBR GB,GRC GR,HKG HK,HRV HR," +
    "HUN HU,IND IN,IRL IE,ISL IS,ISR IL,ITA IT,JPN JP,KOR KR,LTU LT,LUX LU,LVA LV,MEX MX,MLT MT,NLD NL,NOR NO,NZL NZ,POL PL,PRT PT,ROU RO,SGP SG," +
    "SVK SK,SVN SI,SWE SE,THA TH,TUR TR,UKR UA,USA US,ZAF ZA,ARE AE"
  )
    .split(",")
    .map((pair) => pair.split(" ")),
);
/**
 * The two-letter code (ISO 3166-1 alpha-2) of a country a card row names by three letters, for the countries card
 * purchases come from most. A reader's own language names a country by the two letters; null for any other code.
 */
export const regionOf = (alpha3: string): string | null => REGIONS[alpha3] ?? null;

const MIN_ROWS = 5;
export function homeCountryOf(countries: readonly string[]): string | null {
  if (countries.length < MIN_ROWS) return null;
  const counts = new Map<string, number>();
  for (const c of countries) counts.set(c, (counts.get(c) ?? 0) + 1);
  const [top, n] = [...counts].sort((a, b) => b[1] - a[1])[0]!;
  return n * 2 > countries.length ? top : null;
}
