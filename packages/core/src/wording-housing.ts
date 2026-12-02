/**
 * What a home's payment is called (Asuminen on the first page, `housing.ts`): the names a housing company, a landlord
 * and a utility give it. Part of the bank dialect (ADR 0008), folded upper case as wording.ts.
 */
import { homeKindOf, isHeatWaterOrWaste } from "./payees.ts";
import { CAR_PLACE_WORDS, ELECTRICITY_NETWORK_WORDS, ELECTRICITY_SELLER_WORDS, isHousingCompanyName, isRent, words } from "./wording.ts";

const ELECTRICITY_SELLER = new RegExp(`${ELECTRICITY_SELLER_WORDS}|SAHKO`);
const NETWORK_COMPANY = new RegExp(`SAHKOVERKKO|VERKKO|VERKOT|SIIRTO|${ELECTRICITY_NETWORK_WORDS}`);
/** A folded payee name that sells electricity: a seller or the word for electricity. */
const isElectricitySeller = (name: string) => ELECTRICITY_SELLER.test(name);
/** A folded payee name that bills the network only. Read before the sellers, so "Helen Sähköverkko" is a network. */
const isNetworkCompany = (name: string) => NETWORK_COMPANY.test(name);
/** A cooperative distributes and sells to its members on one bill. */
const isElectricityCooperative = (name: string) => /SAHKOOSUUSKUNTA/.test(name);

/** A word of the list in a payment's payee or text, with the endings the list gives. A bank glues a number on ("HOITOVASTIKE10"). */
const says = (list: string) => {
  const re = words(list, true);
  return (all: string) => re.test(all);
};
const VASTIKE = "VASTIKK?E[A-Z]*";
/** Water as a word of its own, or in a utility's name and bill: VESIKATTO is a roof. */
const WATER = says("VESI(?:(?:HUOLTO|LAITOS|OSUUSKUNTA|LASKU|ENNAKKO)[A-Z]*)?");
const WATER_CHARGE = says("[A-Z]*VESIMAKSU[A-Z]*");
const ANY_VASTIKE = says(`[A-Z]*${VASTIKE}`);
/** As the electricity area reads a bill (`billKind`): in its own category only, none that names heat, water or waste, a network before a seller. */
const power = (all: string, payee: string, utility: boolean): "grid" | "seller" | null =>
  !utility || isHeatWaterOrWaste(all) ? null : isElectricityCooperative(payee) ? "seller" : isNetworkCompany(payee) ? "grid" : isElectricitySeller(payee) ? "seller" : null;
/** The names a housing company, a landlord and a utility give a home's payments: the id, the Finnish and what tells it. The first that holds wins. */
const HOME_CHARGES = [
  ["financing", "Rahoitusvastike", says(`RAHOITUS${VASTIKE}|LAINAOSUU[A-Z]*|YHTIOLAINA[A-Z]*`)],
  ["capital", "Pääomavastike", says(`PAAOMA${VASTIKE}`)],
  ["maintenance", "Hoitovastike", says(`HOITO${VASTIKE}`)],
  ["occupancy", "Käyttövastike", says(`KAYTTO${VASTIKE}|ASUMISOIKEU[A-Z]*`)],
  // water billed by the house is a charge of living there, whatever word the payment has for it; it and the car place give way to a bill of rent or vastike
  ["water_charge", "Vesimaksu", (all, payee) => WATER_CHARGE(all) || (WATER(all) && (isHousingCompanyName(payee) || isRent(payee)))],
  ["parking", "Autopaikka", says(CAR_PLACE_WORDS)],
  ["rent", "Vuokra", isRent],
  ["charge", "Vastike", (all, payee) => ANY_VASTIKE(all) || isHousingCompanyName(payee)],
  // the payee list (payees.ts) names heat and waste before the sellers: Fortum's waste company sells no electricity
  ["waste", "Jätehuolto", (all, payee) => homeKindOf(all, payee) === "waste"],
  ["grid", "Sähkönsiirto", (...row) => power(...row) === "grid"],
  ["electricity", "Sähkö", (all, payee, utility) => power(all, payee, utility) === "seller" || (utility && homeKindOf(all, payee) === "electricity")],
  ["district_heat", "Kaukolämpö", (all, payee) => homeKindOf(all, payee) === "district_heat"],
  ["water", "Vesi", (all, payee) => WATER(all) || homeKindOf(all, payee) === "water"],
] as const satisfies readonly (readonly [string, string, (all: string, payee: string, utility: boolean) => boolean])[];

/**
 * What a payment for a home is, from its folded payee and its folded text: the id and the Finnish name, or null when
 * the words name nothing and the payee stands alone. `utility`: the payment is in the category of electricity, water
 * and heat, where a payee's name tells a seller from a network.
 */
export function housingCharge(foldedPayee: string, foldedText: string, utility: boolean): { kind: (typeof HOME_CHARGES)[number][0]; label: string } | null {
  const billed = ANY_VASTIKE(foldedText) || isRent(foldedText);
  const found = HOME_CHARGES.find(([kind, , holds]) => !(billed && (kind === "water_charge" || kind === "parking")) && holds(`${foldedPayee} ${foldedText}`, foldedPayee, utility));
  return found ? { kind: found[0], label: found[1] } : null;
}
