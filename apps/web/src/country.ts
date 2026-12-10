/**
 * A country's name in the reader's language from the three-letter code a card row carries (ISO 3166-1 alpha-3). The
 * browser names countries by their two-letter code, so the table pairs the two for the countries card purchases come
 * from most; a code outside it is shown as the bank wrote it.
 */
import { language } from "./format.ts";

const ALPHA2: Record<string, string> = Object.fromEntries(
  `AUS AU,AUT AT,BEL BE,BGR BG,BRA BR,CAN CA,CHE CH,CHN CN,CYP CY,CZE CZ,DEU DE,DNK DK,ESP ES,EST EE,FIN FI,FRA FR,GBR GB,GRC GR,HKG HK,HRV HR,
  HUN HU,IND IN,IRL IE,ISL IS,ISR IL,ITA IT,JPN JP,KOR KR,LTU LT,LUX LU,LVA LV,MEX MX,MLT MT,NLD NL,NOR NO,NZL NZ,POL PL,PRT PT,ROU RO,SGP SG,
  SVK SK,SVN SI,SWE SE,THA TH,TUR TR,UKR UA,USA US,ZAF ZA,ARE AE`
    .split(",")
    .map((pair) => pair.trim().split(" ")),
);

export function countryName(alpha3: string): string {
  const code = ALPHA2[alpha3];
  if (!code) return alpha3;
  try {
    return new Intl.DisplayNames([language()], { type: "region" }).of(code) ?? alpha3;
  } catch {
    return alpha3;
  }
}

/** A sum in another currency as the reader's language writes it ("20,00 USD"). */
export function foreignMoney(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat(language(), { style: "currency", currency, currencyDisplay: "code" }).format(amount);
  } catch {
    return `${amount} ${currency}`;
  }
}
