/**
 * Finnish bank and company wording that more than one module matches on. It lives here so a new form or a new
 * payment name is added once. Texts are matched folded (see `fold` in merchant.ts), so everything is upper case
 * and has no Ä, Å, Ö or Ü.
 */
import { alternation, alternatives } from "./wordlists.ts";

/** Finnish words with Ä or Ö that a bank writes with AE and OE (merchant-display.ts reads them back). */
export const ASCII_FINNISH_WORDS = alternatives("ASCII_FINNISH_WORDS");


/**
 * The texts that mark a MobilePay, Pivo or Vipps payment, as a regex alternation. Callers add what they need around
 * it ("SIIRTO HENKILOLLE" for money out, "SIIRTO HENKILOLTA" for money in) and the word boundaries that suit them.
 * Vipps and MobilePay are one app since 2022, and a row of the new brand may say only Vipps.
 */
export const MOBILEPAY_WORDS = alternation("MOBILEPAY_WORDS");

/**
 * What MobilePay puts before a name when the bank books the payment as a card purchase ("MOB.PAY*STORYTEL OY 7Q2K9X
 * HELSINKI"). merchant.ts strips it like a card processor's prefix, so a service is one merchant however it was paid.
 * The name behind it is a company's or a person's (PERSON_PAYMENT_PREFIX). The prefix stays out of MOBILEPAY_WORDS, so
 * the category rules do not read such a row as money to a person.
 */
export const MOBILEPAY_SHOP_PREFIX = String.raw`MOB\.? ?PAY`;

/**
 * The prefixes of processors that also carry money to people, as a regex alternation: MobilePay's and PayPal's
 * ("PAYPAL *MATTIMEIKALAINEN" is a private recipient, written as one word). The name behind one is a business's only
 * when the name says so itself (industry.ts). A card terminal's prefix (SUMUP, ZETTLE) stands before a seller.
 */
export const PERSON_PAYMENT_PREFIX = String.raw`${MOBILEPAY_SHOP_PREFIX}|PAYPAL|PP`;
/** A bank's own words for a payment between people, sent by phone number, as a regex alternation. They name nobody: the payee beside them does (categorize-people.ts). */
export const PERSON_PAYMENT_WORDS = alternation("PERSON_PAYMENT_WORDS");
/** The words of an invoice in a message, as a regex alternation: with the endings a sole trader writes (LASKUTUS, LASKUNRO, FAKTURA), "E-LASKU" and "E-INVOICE" after the hyphen, and INV by itself. */
export const INVOICE_WORDS = alternation("INVOICE_WORDS");

const BUSINESS_PAYMENT =
  /(?<![\p{L}\p{N}])(?:KORTTIOSTO|KORTTIMAKSU|KORTKOP|CARD PURCHASE|OSTOPVM|E-LASKU|E-INVOICE|SUORAMAKSU|VERKKOMAKSU)(?![\p{L}\p{N}])|(?<!X)X{2,}\d{2,4}|(?<!\*)\*{2,}\d{2,4}/u;
/** Whether a folded text has what banks put on card purchases and e-invoices, never on a transfer to a person. A mask is tried from the first X or * of a run only, so a long run is read once, not once per place in it. */
export const isBusinessPaymentText = (folded: string) => BUSINESS_PAYMENT.test(folded);

/**
 * The names of ways to pay, as a regex alternation. A bank prints one where a payee's name would stand, and the
 * cleaning makes it the merchant ("Siirto", "Viitemaksu"). Such a name is nobody's, so it is never looked up.
 * A hyphen, a full stop or a space inside a name is one separator: a payer key writes "E-LASKU" as "E LASKU" and
 * "MOB.PAY" as "MOB PAY", and they are still the names of ways to pay. The card terminal's MobilePay prefix is one too.
 */
const PAYMENT_METHOD_WORDS = `SIIRTO|PIKASIIRTO|TILISIIRTO|OMA SIIRTO|MAKSU|VIITEMAKSU|VERKKOMAKSU|SUORAMAKSU|KORTTIMAKSU|KORTTIOSTO|KORTKOP|OVERFORING|VERKKOPANKKI|MOBIILIPANKKI|LASKU|E-LASKU|${MOBILEPAY_WORDS}`.replace(/[ -]/g, "[ .-]?") + `|${MOBILEPAY_SHOP_PREFIX}`;
const PAYMENT_METHOD_NAME = new RegExp(`^(?:${PAYMENT_METHOD_WORDS})(?:[ .-]+(?:${PAYMENT_METHOD_WORDS}))*$`);
/** A folded name made only of the names of ways to pay: "SIIRTO", "MAKSU SIIRTO", "E LASKU". */
export const isPaymentMethodName = (folded: string) => PAYMENT_METHOD_NAME.test(folded.trim());

export { SWEDISH_BANK_FEE_WORDS, SWEDISH_SALARY_FIELD } from "./wording-swedish.ts";
export { companyForms, dropUnseen, type FormUse, hasBusinessWord, hasPayeeForm, isPersonShaped, namesBusiness } from "./wording-names.ts";
export { isCardCode, isCashWithdrawalCode, isOwnTransferCode, isSalaryCode } from "./wording-codes.ts";
/** Landlords that rent homes, as a regex alternation: the housing rule of categorize.ts and `isRent` read it. */
export const LANDLORD_WORDS = alternation("LANDLORD_WORDS");
const RENT = new RegExp(`(?<![A-Z])(?:VUOKRA[A-Z]*|${LANDLORD_WORDS})(?![A-Z])`);
export const CAR_PLACE_WORDS = alternation("CAR_PLACE_WORDS");
/** A housing company's vastike, a parking place (`CAR_PLACE_WORDS`, a row of its own in Asuminen) or a storage unit: no home's rent, even when the text says VUOKRA. */
const NOT_RENT = new RegExp(String.raw`(?<![A-Z])(?:[A-Z]*VASTIKE|AS OY|AS\. OY|ASOY|ASUNTO OY|ASUNTO-OSAKEYHTIO|${CAR_PLACE_WORDS}|PARKKI[A-Z]*|PYSAKOINTI[A-Z]*|[A-Z]*VARASTO[A-Z]*|[A-Z]*STORAGE|SHURGARD)(?![A-Z])`);
const BESIDE_RENT = new RegExp(String.raw`(?<![A-Z])(?:(?:${CAR_PLACE_WORDS}) ?(?:JA|\+|&)|(?:JA|\+|&) ?(?:${CAR_PLACE_WORDS}))(?![A-Z])`);
/** A home's rent in a folded payee or payment text: a landlord or the word for rent. A car place joined to it ("Vuokra ja autopaikka") is on the rent's bill. */
export const isRent = (folded: string): boolean => RENT.test(folded) && !NOT_RENT.test(folded.replace(BESIDE_RENT, " "));

const MAINTENANCE_PAYMENT = new RegExp(`(?<![A-Z])(?:${alternation("MAINTENANCE_PAYMENT_WORDS")})(?![A-Z])`);
/** A folded payment text that says the payment is child or spousal maintenance. */
export const isMaintenanceText = (folded: string): boolean => MAINTENANCE_PAYMENT.test(folded);

// ── lists the analysis and Optimoi read, each behind a named predicate (ADR 0008) ──
// A predicate keeps the matching its reader had (whole words, a substring, a whole name). Where a rule of
// categorize.ts reads the same list, it interpolates the same constant.

/** Whole words of a list, also next to "+", "'" and ".". `numbered`: a bank glues a document's number on ("MATKALASKU123456"), so only a letter ends the word. */
export const words = (list: string, numbered = false) => new RegExp(String.raw`(?<![A-Z0-9])(?:${list})(?![A-Z${numbered ? "" : "0-9"}])`);

const DEVICE_STORE_BILLING = words(alternation("DEVICE_STORE_BILLING_WORDS"));
const SECONDHAND_MARKETPLACE = words(alternation("SECONDHAND_MARKETPLACE_WORDS"));
/** Both lists as one alternation: the words of the rule that reads such a row as shopping. */
export const PAYMENT_SERVICE_PURCHASE_WORDS = `${alternation("DEVICE_STORE_BILLING_WORDS")}|${alternation("SECONDHAND_MARKETPLACE_WORDS")}`;
const DEVICE_PURCHASE_MIN_CENTS = 20000; // above 200 EUR an Apple charge is a device, not a plan
/** Money out at a payment service or a resale site that is a purchase: a charge of Apple above the bound is a device; any sum at a resale site. */
export const isPurchaseAtPaymentService = (text: string, amountCents: number): boolean =>
  amountCents < 0 && (SECONDHAND_MARKETPLACE.test(text) || (DEVICE_STORE_BILLING.test(text) && -amountCents > DEVICE_PURCHASE_MIN_CENTS));

/** The case endings Finnish puts after the name of a service or an institution: "Revolutista", "Wiselle", "Bunqiin", "Revolutin", "Revolutia". */
const CASE_ENDINGS = "ISTA|ISSA|ILLA|ILTA|ILLE|IIN|STA|SSA|LLA|LTA|LLE|KSI|IN|IA|N|A";

/** `words` for the names of services and institutions: a case ending may follow the word, and a longer different word still does not match. */
export const declinedWords = (list: string) => new RegExp(String.raw`(?<![A-Z0-9])(?:${list})(?:${CASE_ENDINGS})?(?![A-Z0-9])`);

/** Electricity sellers, as a regex alternation: the utilities rule of categorize.ts and `isElectricitySeller` read it. */
export const ELECTRICITY_SELLER_WORDS = alternation("ELECTRICITY_SELLER_WORDS");
/** Electricity network companies (DSOs), read the same way. */
export const ELECTRICITY_NETWORK_WORDS = alternation("ELECTRICITY_NETWORK_WORDS");

/** A card in a fee's folded text. */
export const isCardText = (folded: string) => /KORTTI|CARD|DEBIT|CREDIT|GOLD|PLATINUM/.test(folded);

/** Day care, as a regex alternation: the kids rule of categorize.ts reads it. */
export const DAYCARE_WORDS = alternation("DAYCARE_WORDS");

const MUNICIPALITY = /(?<![A-Z])(?:KAUPUNKI|KUNTA|STAD|KOMMUN)(?![A-Z])/;
/** A city or municipality as the payee, in a name or text folded with `fold`. */
export const isMunicipality = (folded: string) => MUNICIPALITY.test(folded);

/** A reminder fee, late interest or a collection cost, as a regex alternation (analysis/fees.ts). */
export const LATE_FEE_WORDS = alternation("LATE_FEE_WORDS");

/**
 * Payment services a purchase is paid through, at once or in parts, as a regex alternation: the instalment and
 * shopping rules of categorize.ts and `isLenderName` read it. Klarna Bank's every name holds KLARNA, and AfterPay is Riverty's old name.
 */
export const INSTALMENT_SERVICE_WORDS = alternation("INSTALMENT_SERVICE_WORDS");
/**
 * Resurs is an issuer by its whole name only: RESURS alone is also in an employer's name (Resurs Bemanning). It also
 * lends, so its fixed instalments stay loans (card-bills.ts).
 */
export const RESURS_WORDS = alternation("RESURS_WORDS");
const LENDERS = new RegExp(`${INSTALMENT_SERVICE_WORDS}|${RESURS_WORDS}`);
/** Payment services that sell instalment plans, in a folded name. */
export const isLenderName = (folded: string) => LENDERS.test(folded);

/**
 * Card issuers whose bills come as plain e-invoices, as regex alternations. Their names stand here once: the card
 * bill, credit_draw and loans rules of categorize.ts and `isCardIssuerText` (card-bills.ts) all read these.
 * The banks among them also lend and take deposits, so their name alone tells no card: with a card word it is a card
 * bill, with a connected card of theirs too (card-bills.ts), and otherwise a credit of a kind the household is asked
 * (`isCreditIssuerText`). Komplett Bank has been Morrow Bank since 2023.
 */
export const CARD_ISSUER_BANK_WORDS = alternation("CARD_ISSUER_BANK_WORDS");
/**
 * Names that stand for a card and nothing else: their name alone is a card's bill. SEB Kort issues Eurocard and the
 * co-branded cards and lends no other way. A text of theirs that names a loan or a savings account is still that.
 */
export const CARD_BRAND_WORDS = alternation("CARD_BRAND_WORDS");
/**
 * Nordea's finance company lends for cars, runs flexible credits and issues the bank's cards: its name with a card word is
 * a card bill, alone a loan in one sum and a credit of unknown kind in sums that change (`isCreditIssuerText`).
 */
export const NORDEA_FINANCE_WORDS = alternation("NORDEA_FINANCE_WORDS");
/** A bank that lends mortgages (a text of Nordea's finance company is not one). The list is data: wordlists.json. */
const MORTGAGE_BANK = words(String.raw`(?!${NORDEA_FINANCE_WORDS})(?:${alternation("MORTGAGE_BANK_WORDS")})`);
export const isMortgageBankText = (folded: string) => MORTGAGE_BANK.test(folded);
/** Nordea's cards by name. They name a card and no issuer, so `isCardIssuerText` does not read them. */
export const NORDEA_CARD_WORDS = alternation("NORDEA_CARD_WORDS");
export const CARD_ISSUER_WORDS = `${NORDEA_FINANCE_WORDS}|${CARD_ISSUER_BANK_WORDS}|${CARD_BRAND_WORDS}|${RESURS_WORDS}`;
const CARD_ISSUER = words(CARD_ISSUER_WORDS);

export const isCardIssuerText = (folded: string) => CARD_ISSUER.test(folded);
const CARD_ISSUER_BANK = words(CARD_ISSUER_BANK_WORDS);
/** A card issuer that is a bank (`CARD_ISSUER_BANK_WORDS`) by its name. */
export const isCardIssuerBankText = (folded: string) => CARD_ISSUER_BANK.test(folded);
const CREDIT_ISSUER = words(`${CARD_ISSUER_BANK_WORDS}|${RESURS_WORDS}|${NORDEA_FINANCE_WORDS}`);
/**
 * A lender that issues cards and lends otherwise too (credit lines, flexible car credits, loans): a payment that names
 * it and no loan or card, in sums that change, is a credit of unknown kind.
 */
export const isCreditIssuerText = (folded: string) => CREDIT_ISSUER.test(folded);
/** A word for a card beside an issuer's name ("MORROW KORTTI LASKU"), and no loan. KORT alone is a word of an issuer's own name. */
const ISSUER_CARD_WORD = words(String.raw`[A-Z]*KORTTI[A-Z]*|KORTIN|CARD|MASTERCARD|VISA`);
export const namesIssuerCard = (folded: string) => ISSUER_CARD_WORD.test(folded) && !/LAINA/.test(folded);
const SAVINGS_ACCOUNT = words(String.raw`SAASTOTILI[A-Z]*|SAASTO(?:ON|T)?|[A-Z]*TALLETUS[A-Z]*|SAVINGS(?: ACCOUNT)?`);
/** A savings account or a deposit in a folded text. At an issuer that is a bank such a row is saving, in either direction. */
export const isSavingsAccountText = (folded: string) => SAVINGS_ACCOUNT.test(folded);
/** Words that name a loan, as a regex alternation: the loans rule of categorize.ts and `isLoanText` read it. */
export const LOAN_WORDS = alternation("LOAN_WORDS");
// SOPIMUS alone is a loan's only at an issuer, where isLoanText is asked: to the category rules it is any contract
const LOAN_TEXT = words(`${LOAN_WORDS}|SOPIMUS`);
/** Texts that name a loan: such a payment stays a loan whatever its amount. */
export const isLoanText = (folded: string) => LOAN_TEXT.test(folded) || isCreditText(folded);

/** Refund words, as a regex alternation: `REIMBURSEMENT_WORDS` and `isRefundText` read it. */
export const REFUND_WORDS = alternation("REFUND_WORDS");
const REFUND_TEXT = new RegExp(`(?<![A-Z0-9])(?:${REFUND_WORDS})[A-Z]*(?![A-Z0-9])`);
export const isRefundText = (folded: string) => REFUND_TEXT.test(folded);
/**
 * A cost claim an employer pays back (a travel claim, an expense report) in a folded text, Finnish, Swedish and English,
 * as a regex alternation. Such a row is a reimbursement, and the income report holds it apart from the other refunds.
 */
const EXPENSE_CLAIM_WORDS = String.raw`MATKALASKU|KULULASKU|KULUKORVAUS|MATKAKORVAUS|MATKAKULU[A-Z]*|KILOMETRIKORVAUS|KOKOPAIVARAHA|OSAPAIVARAHA|ULKOMAANPAIVARAHA|RESERAKNING|RESEERSATTNING|KOSTNADSERSATTNING|TRAVEL EXPENSES?|TRAVEL CLAIM|EXPENSE CLAIM|EXPENSE REPORT`;
// a payroll system glues the claim's days or number on: only a letter ends the word
const EXPENSE_CLAIM_TEXT = words(EXPENSE_CLAIM_WORDS, true);
export const isExpenseClaimText = (folded: string): boolean => EXPENSE_CLAIM_TEXT.test(folded);
/** Money back for a cost the household paid. The reimbursements rule of categorize.ts reads the words, and its salary code steps aside for them: an employer pays a travel claim in the payroll batch. */
export const REIMBURSEMENT_WORDS = `VAKUUTUSKORVAUS|KORVAUS|${EXPENSE_CLAIM_WORDS}|${REFUND_WORDS}`;
const REIMBURSEMENT_TEXT = words(REIMBURSEMENT_WORDS, true);
export const isReimbursementText = (folded: string) => REIMBURSEMENT_TEXT.test(folded);

const BANK_FEE_COMPOUND = words(String.raw`[A-Z]{4,}(?:MAKSU|PALKKIO|AVGIFT)`);
/** A payment text of one compound that ends in a fee word (PANKKIPALVELUMAKSU, HALLINNOINTIPALKKIO, KONTOAVGIFT): each bank names its fees its own way. */
export const isBankFeeText = (folded: string): boolean => BANK_FEE_COMPOUND.test(folded);

/** Residual tax and the other taxes paid to the same office, as regex alternations: taxes in categorize.ts reads both. */
export const RESIDUAL_TAX_WORDS = alternation("RESIDUAL_TAX_WORDS");
export const OTHER_TAX_WORDS = alternation("OTHER_TAX_WORDS");
/** Who a tax is paid to, the fees and fines of public offices, a municipality as the payee and a parking fine, as regex alternations for the rules of categorize.ts: only the first is a tax. */
export const TAX_PAYEE_WORDS = alternation("TAX_PAYEE_WORDS");
export const PUBLIC_FEE_WORDS = alternation("PUBLIC_FEE_WORDS");
export const MUNICIPALITY_PAYEE_WORDS = alternation("MUNICIPALITY_PAYEE_WORDS");
export const PARKING_FINE_WORDS = alternation("PARKING_FINE_WORDS");
const RESIDUAL_TAX = new RegExp(`(?<![A-Z])(?:${RESIDUAL_TAX_WORDS})(?![A-Z])`);
const OTHER_TAX = new RegExp(`(?<![A-Z])(?:${OTHER_TAX_WORDS})(?![A-Z])`);
export const isResidualTaxText = (folded: string) => RESIDUAL_TAX.test(folded);
/** Property tax, car tax and prepayments go to the same payee and are not residual tax. */
export const isOtherTaxText = (folded: string) => OTHER_TAX.test(folded);

/** Earnings pension companies, as a regex alternation: the benefits rule of categorize.ts reads it as words. */
export const PENSION_PAYER_WORDS = alternation("PENSION_PAYER_WORDS");
const PENSION_PAYER = new RegExp(`^(?:${PENSION_PAYER_WORDS})$`);
/** A payer's whole folded name: Elo and Ilmarinen are also surnames, and elo is a month. */
export const isPensionPayerName = (name: string) => PENSION_PAYER.test(name);

const ESSENTIAL_SERVICES = /ICLOUD|GOOGLE ?ONE|ONEDRIVE|MICROSOFT|OFFICE ?365|DROPBOX|F-?SECURE|NORTON|MCAFEE|1PASSWORD|BITWARDEN|LASTPASS/;
/** Storage and security keep the phone and the files working, in a folded name. */
export const isEssentialService = (folded: string) => ESSENTIAL_SERVICES.test(folded);

// cleaning and yard work are almost all labour; renovation and repair invoices carry materials too
const CLEANING_WORK = words(String.raw`SIIVOUS|SIIVOUSPALVELU[A-Z]*|SIIVOUSLIIKE|KOTISIIVOUS|SIIVOOJA|IKKUNANPESU[A-Z]*|PIHATYO[A-Z]*|PIHAPALVELU[A-Z]*|PIHANHOITO|LUMITYO[A-Z]*|LUMENAURAUS|PUUNKAATO`);
const BUILDING_WORK = words(String.raw`[A-Z]*REMONTTI(?:PALVELU[A-Z]*|TYO[A-Z]*|URAKOINTI)?|REMONTOINTI|MAALAUSPALVELU[A-Z]*|MAALAUSLIIKE|MAALARI[A-Z]*|SAHKO(?:ASENN|ASENT|TYO|URAKOINTI)[A-Z]*|LVI|PUTKI(?:ASENNUS|TYO|LIIKE)[A-Z]*|KOTITALKKARI|HUOLTOMIES`);
export const isCleaningWorkText = (folded: string) => CLEANING_WORK.test(folded);
export const isBuildingWorkText = (folded: string) => BUILDING_WORK.test(folded);

/**
 * The finance companies of car makers, as a regex alternation. One list for both readers (ADR 0008): the loans rule of
 * categorize.ts through `FINANCE_LENDER_WORDS`, and `isCarFinanceText` for Optimoi and for the kind of a proposed loan.
 */
const CAR_FINANCIER_WORDS = alternation("CAR_FINANCIER_WORDS");

// what a car row was for: street parking is the apps the permit comparison counts; finance is a financier or a loan that names the car
export const FITNESS_VENUE_WORDS = alternation("FITNESS_VENUE_WORDS");
export const PARKING_SERVICE_WORDS = alternation("PARKING_SERVICE_WORDS");
const PARKING_WORDS = words(String.raw`AIMO|${PARKING_SERVICE_WORDS}|${PARKING_FINE_WORDS}`);
const CHARGING_WORDS = words(String.raw`K-LATAUS|VIRTA|PLUGIT|RECHARGE|IONITY|SUPERCHARGER|[A-Z]*LATAUS`);
const INSPECTION_WORDS = words(String.raw`[A-Z-]*KATSASTUS[A-Z]*`);
const SERVICE_WORDS = words(String.raw`RENGAS[A-Z]*|RENKAAT|AUTOHUOLTO|AUTOKORJAAMO|KORJAAMO|AUTOMAALAAMO|AUTOPALVELU|MEKONOMEN|EUROMASTER|VIANOR`);
const FUEL_WORDS = words(String.raw`NESTE|ST1|ABC|SHELL|TEBOIL|SEO|GULF`);
const CAR_INSURANCE_WORDS = words(String.raw`LIIKENNEVAKUUTUS|AUTOVAKUUTUS|AJONEUVOVAKUUTUS|KASKO[A-Z]*`);
const VEHICLE_TAX_WORDS = words(String.raw`AJONEUVOVERO|TRAFICOM|LIIKENNE-? JA VIESTINTAVIRASTO`);
const CAR_FINANCE_WORDS = words(String.raw`AUTO|AUTON|AUTOLAINA|AUTORAHOITUS|AUTO-OSAMAKSU|AUTOSOPIMUS|SANTANDER|${CAR_FINANCIER_WORDS}`);
export const isParkingText = (folded: string) => PARKING_WORDS.test(folded);
export const isChargingText = (folded: string) => CHARGING_WORDS.test(folded);
export const isInspectionText = (folded: string) => INSPECTION_WORDS.test(folded);
export const isCarServiceText = (folded: string) => SERVICE_WORDS.test(folded);
export const isFuelText = (folded: string) => FUEL_WORDS.test(folded);
export const isCarInsuranceText = (folded: string) => CAR_INSURANCE_WORDS.test(folded);
export const isVehicleTaxText = (folded: string) => VEHICLE_TAX_WORDS.test(folded);
export const isCarFinanceText = (folded: string) => CAR_FINANCE_WORDS.test(folded);

// ── lenders and the words for credit (the loan and credit rules of categorize.ts interpolate each list) ──

/**
 * Consumer lenders and loan brokers whose every payment is a loan's, as a regex alternation: the loans rule of
 * categorize.ts has read these names since before the lists below. A bank that takes anyone's deposits is left out: a
 * row of Bigbank is debt only when its text has a credit word, since a deposit there names nothing but the bank.
 */
export const CONSUMER_LENDER_WORDS = alternation("CONSUMER_LENDER_WORDS");

/**
 * The finance companies of banks and car makers, as a regex alternation. OP's car finance is OP Yrityspankki and
 * Pohjola Rahoitus; Pohjola Vakuutus is the insurer. Such a company also leases cars and sells bonds, so the rule that
 * reads this list asks `isNoCreditText` first.
 */
export const FINANCE_LENDER_WORDS = String.raw`OP[- ]?RAHOITUS|OP[- ]?AUTORAHOITUS|OP YRITYSPANKKI|POHJOLA RAHOITUS|${CAR_FINANCIER_WORDS}`;

// The loans a household takes, by what the word says the loan is for. A closed list: any word that ends in LAINA
// would also be a bond (JOUKKOLAINA), a housing company's loan (YHTIOLAINA), a library's KAUKOLAINA and the name Elaina.
const HOUSEHOLD_LOANS = alternation("HOUSEHOLD_LOANS");
/**
 * Credit named by a compound, as a regex alternation. The loans rule reads LUOTTO, LAINA and LYHENNYS as whole words
 * and from the start of a word, which misses JOUSTOLUOTTO, AUTOLAINAN and LUOTONLYHENNYS. A word that only begins with
 * one of them (LUOTTOKORTTI, LAINAAMO) is no credit, and a card's credit is its bill.
 */
export const CREDIT_WORDS = String.raw`(?!KORTTI)[A-Z]+LUOTTO|(?:${HOUSEHOLD_LOANS})LAINAN?|LUOTONLYHENNYS|VELANLYHENNYS|AUTORAHOITUS|PIKAVIPPI`;
const CREDIT = words(CREDIT_WORDS);
/** A folded text that names credit by one of `CREDIT_WORDS`. */
const isCreditText = (folded: string) => CREDIT.test(folded);

const LEASE = /LEASING/;
/** A lease in a folded text (YKSITYISLEASING, HUOLTOLEASING): rent for a car, with no loan to pay off. */
export const isLeaseText = (folded: string) => LEASE.test(folded);
const LEASE_HINT = words(alternation("LEASE_HINT_WORDS"));
/** A folded text that suggests a lease of goods (an optician's glasses, equipment) rather than a loan: Tarkistettavat offers Leasing first. */
export const isLeaseHintText = (folded: string) => LEASE_HINT.test(folded);
// a bond or a capital loan: there the household is the lender
const BOND = /INDEKSILAINA|DEBENTUUR|PAAOMALAINA|JOUKKOLAINA|JOUKKOVELKAKIRJA|VAIHTOVELKAKIRJA|VALTIONLAINA|OBLIGAATIO/;
/** A folded text that the words and lenders above do not make a loan: a lease, a bond or a capital loan. */
export const isNoCreditText = (folded: string) => LEASE.test(folded) || BOND.test(folded);

const HOUSING_COMPANY = words(String.raw`AS OY|AS\. OY|ASOY|ASUNTO OY|ASUNTO-OSAKEYHTIO|KIINTEISTO OY|KOY|BOSTADS AB|BOSTADSAKTIEBOLAG(?:ET)?|FASTIGHETS AB`);
/**
 * A housing company, in a payee's folded name. A household borrows nothing from one: a charge with RAHOITUSVASTIKE,
 * YHTIOLAINA or LAINAOSUUS pays the company's own loan. The credit compounds leave its rows the category they had,
 * and its series is never a loan to propose (docs/MONEY_FLOWS.md).
 */
export const isHousingCompanyName = (foldedPayee: string) => HOUSING_COMPANY.test(foldedPayee);

const NAMED_LAINA = /(?<![A-Z])LAINA(?![A-Z])/;
/** A payee whose folded name has Laina as a word of its own. It is a first name too, so the name tells of no loan. */
export const isNamedLaina = (foldedPayee: string) => NAMED_LAINA.test(foldedPayee);

// OSISSA and ERASSA: "maksa osissa", "kolmessa erässä". Anyday sells nothing but a purchase split in four.
const INSTALMENT_PLAN = words(String.raw`[A-Z]*OSAMAKSU[A-Z]*|ERAMAKSU[A-Z]*|MAKSUERA[A-Z]*|KUUKAUSIERA[A-Z]*|OSISSA|ERASSA|ERA \d+ ?/ ?\d+|RAHOITUS|FINANCING|DELBETALNING|PART PAYMENT|ANYDAY`);
/**
 * A row of a payment service (`INSTALMENT_SERVICE_WORDS`) that pays a purchase in parts, in a folded text. A row
 * without such a word is a purchase paid at once, as far as its text tells.
 */
export const isInstalmentPlanText = (folded: string) => INSTALMENT_PLAN.test(folded);

/**
 * Services where a household lends to people or companies, as a regex alternation: the investments rules of
 * categorize.ts read it. Money back from one is the loan given coming home, with its interest in the same payment.
 * Bondora and Fixura are left out: they also lend to households here, and a row without a text does not say which.
 * Tessin is named in full, since a hotel carries the short name.
 */
export const PEER_LENDING_WORDS = alternation("PEER_LENDING_WORDS");
const LOAN_OR_CREDIT = /LAINA|LUOTTO|LUOTON/;
/**
 * A loan or a credit named in any form (LAINAN, LUOTON, JOUSTOLUOTTO), in a folded text. Fellow Finance lent to
 * households too, so money in with such a word is left to the loan rules and stays borrowed.
 */
export const namesLoanOrCredit = (folded: string) => LOAN_OR_CREDIT.test(folded);

/**
 * Insurance by its word or by an insurer's name, as a regex source: the insurance rule of categorize.ts builds its
 * regex from it. Finnish compounds (KOTIVAKUUTUS, VAHINKOVAKUUTUS) need a plain substring match.
 */
export const INSURER_WORDS = alternation("INSURER_WORDS");
const INSURANCE = new RegExp(`${INSURER_WORDS}|LAINATURVA`);
/**
 * An insurance or an insurer in a folded text. An insurer lends nothing, whatever word its instalments carry, and a
 * loan's payment protection (LAINATURVA) is a premium: it pays no loan off.
 */
export const isInsuranceText = (folded: string) => INSURANCE.test(folded);
