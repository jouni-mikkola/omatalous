// Decision: where a typed question lands: the payee, the category, the month or the page the household asks about.
import { daysInMonth } from "./dates.ts";

/** The address a question resolves to: a page and the parameters that page reads. */
export interface QuestionRoute {
  page: string;
  params: Record<string, string>;
}

/** What the question is matched against: the household's payee names (largest first), its categories and the pages of an add-on module. */
export interface QuestionWords {
  merchants: readonly string[];
  categories: readonly { id: string; label: string; kind?: string }[];
  /** The pages the add-on module brings, by page id and the label of its tab. */
  pages?: readonly { id: string; label: string }[];
}

/** Letters as the bank and a hurried typist write them: lower case, no diacritics, doubled consonants once (the Finnish consonant gradation: kauppa, kaupassa). */
const fold = (word: string): string =>
  word
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/([bcdfghjklmnpqrstvwxz])\1/g, "$1");

/** The words of a text; a hyphen stays inside a word ("K-Citymarket"). */
const wordsOf = (text: string): string[] => text.split(/[^\p{L}\p{N}-]+/u).map((w) => w.replace(/^-+|-+$/g, "")).filter((w) => w !== "");

/** The longest case ending a word may carry after its stem: "citymarket" + "issa". */
const MAX_ENDING = 5;

/** Whether two words differ by at most one letter added, dropped or changed. */
function oneSlip(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return a.slice(i + 1) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i) || a.slice(i) === b.slice(i + 1);
}

/** Whether a typed word is `stem` in some case ("elisalle" is "elisa") or with one slip of the keys ("citymarke"). Both are folded. */
function isForm(typed: string, stem: string): boolean {
  if (stem.length < 3) return typed === stem;
  if (typed.startsWith(stem) && typed.length - stem.length <= MAX_ENDING) return true;
  if (stem.length < 5) return false;
  if (oneSlip(typed, stem)) return true;
  // a slip in a word that also carries an ending needs a stem long enough not to be another word's start
  return stem.length >= 7 && [stem.length - 1, stem.length, stem.length + 1].some((length) => typed.length - length <= MAX_ENDING && oneSlip(typed.slice(0, length), stem));
}

/** The twelve months by their names and the short forms that cannot be taken for another word. */
const MONTH_STEMS = [
  ["tammikuu", "tammi"],
  ["helmikuu", "helmi"],
  ["maaliskuu", "maalis"],
  ["huhtikuu", "huhti"],
  ["toukokuu", "touko"],
  ["kesakuu"],
  ["heinakuu"],
  ["elokuu"],
  ["syyskuu"],
  ["lokakuu"],
  ["marraskuu", "marras"],
  ["joulukuu", "joulu"],
].map((names) => names.map(fold));

/** The month (1 to 12) a word names, in any case ("marraskuussa", "marras", "marrakuu"), or 0. */
const monthOfWord = (word: string): number => MONTH_STEMS.findIndex((names) => names.some((stem) => isForm(word, stem))) + 1;

/** Words that only make a question a question. */
const FILLER = new Set(["mita", "mika", "mista", "paljon", "paljonko", "montako", "kuinka", "kulutin", "kulutan", "maksoin", "olen", "on", "ovat", "oli", "nayta", "avaa", "hae", "kaikki", "ja", "minun", "omat", "oma", "ostot"]);

const at = (page: string, params: Record<string, string> = {}): QuestionRoute => ({ page, params });
const YEAR_CARDS = at("reports", { story: "1" });

interface Page {
  words: readonly string[];
  route: QuestionRoute;
}

/** The pages a word names by itself. Each word is a stem; the case endings are matched. */
const PAGES: readonly Page[] = [
  { words: ["raportit", "raportti", "raportteja"], route: at("reports") },
  { words: ["tulot", "tulo", "tuloja"], route: at("reports", { q: "tulot" }) },
  { words: ["menot", "menoja", "kulutus", "kulut"], route: at("reports", { q: "menot" }) },
  { words: ["erittely", "erittel"], route: at("reports", { q: "erittely" }) },
  { words: ["verovuosi", "veroilmoitus"], route: at("reports", { q: "verovuosi" }) },
  { words: ["yhteiset", "yhteinen"], route: at("reports", { q: "yhteiset" }) },
  { words: ["vuosi", "vuosikatsaus", "wrapped"], route: YEAR_CARDS },
  { words: ["lasku", "laskuja", "laskujen", "erapaiva", "kalenteri"], route: at("bills") },
  { words: ["laina", "lainoj", "vela", "velka", "velko", "saldo", "varat", "tilit", "tilien", "luotto"], route: at("balances") },
  { words: ["yhteenveto", "etusivu"], route: at("overview") },
  { words: ["tarkistettavat", "tarkista", "kysymykset"], route: at("review") },
  { words: ["kauppiaat", "kauppias", "ostopaikat", "saajat", "maksunsaajat"], route: at("transactions", { view: "merchants" }) },
  { words: ["saannot", "saanto"], route: at("transactions", { view: "rules" }) },
  { words: ["tapahtumat", "tapahtuma", "tilitapahtumat"], route: at("transactions") },
  { words: ["asetukset", "asetus"], route: at("settings/banks") },
  { words: ["pankit", "pankki", "pankkiyhteys", "pankkiyhteydet"], route: at("settings/banks") },
  { words: ["turvallisuus", "salasana", "kirjautuminen"], route: at("settings/security") },
  { words: ["vienti", "tuonti"], route: at("settings/data") },
].map((p) => ({ ...p, words: p.words.map(fold) }));

/** Words, besides the label, by which a category is asked for. */
const CATEGORY_WORDS: Record<string, readonly string[]> = {
  housing: ["vuokra", "vastike", "asuminen"],
  utilities: ["sahko", "vesi", "lampo", "kaukolampo"],
  home: ["elektroniikka", "huonekalu"],
  groceries: ["ruokakauppa", "ruoka", "ruoan", "ruokaostokset", "kauppa"],
  restaurants: ["ravintola", "kahvila", "lounas"],
  food_delivery: ["kotiinkuljetus", "ruokatilaus"],
  alcohol: ["alko", "alkoholi"],
  transport: ["joukkoliikenne", "taksi", "bussi", "juna", "matkakortti"],
  car: ["auto", "polttoaine", "bensa", "bensiini", "pysakointi", "huoltoasema"],
  telecom: ["puhelin", "netti", "liittyma", "puhelinlasku"],
  subscriptions: ["tilaus", "suoratoisto", "streaming"],
  health: ["terveys", "apteekki", "laakari", "hammaslaakari"],
  fitness: ["liikunta", "kuntosali", "urheilu"],
  personal_care: ["kampaamo", "kauneus", "parturi"],
  shopping: ["vaatteet", "vaate", "ostokset", "kengat"],
  kids: ["lapset", "lapsi", "paivakoti"],
  pets: ["lemmikit", "lemmikki"],
  entertainment: ["harrastus", "harrastukset", "elokuva", "viihde"],
  travel: ["matka", "matkat", "matkustus", "loma", "hotelli", "lento"],
  gambling: ["rahapelit", "peli", "veikkaus"],
  gifts_donations: ["lahjoitus", "lahja"],
  education: ["koulutus", "opiskelu", "kurssi"],
  insurance: ["vakuutus"],
  taxes: ["vero"],
  public_fees: ["sakko", "viranomaismaksu"],
  memberships: ["jasenmaksu"],
  fees: ["pankkikulut", "pankkikulu"],
  cash: ["kateinen", "kateisnosto"],
  salary: ["palkka"],
  benefits: ["etuus", "elake", "kela"],
  tax_refund: ["veronpalautus"],
  sales: ["myynti", "myyntitulot"],
  mortgage: ["asuntolaina", "kotilaina"],
  car_loan: ["autolaina"],
  student_loan: ["opintolaina"],
  interest: ["korko"],
  savings: ["saasto"],
  investments: ["sijoitus", "osake", "rahasto"],
};

interface Span {
  from: string;
  to: string;
}

const pad = (n: number): string => String(n).padStart(2, "0");
const monthSpan = (year: number, month: number): Span => ({ from: `${year}-${pad(month)}-01`, to: `${year}-${pad(month)}-${pad(daysInMonth(`${year}-${pad(month)}`))}` });
const yearSpan = (year: number): Span => ({ from: `${year}-01-01`, to: `${year}-12-31` });
const spanParams = (span: Span | null): Record<string, string> => (span ? { from: span.from, to: span.to } : {});

// the words are written as `fold` leaves them (no doubled consonants, no diacritics)
const BEFORE = new Set(["viime", "edelinen", "edelisena", "edelisesa"]);
const NOW = new Set(["tana", "tasa", "tala", "kuluvana", "kuluvasa"]);
const MONTH_WORD = /^kuu(sa|sta|n|lta|ksi)?$|^kuukau/;
const YEAR_WORD = /^vuo(na|den|delta|desta|teen)$/;

/**
 * The time a question names: a year ("2026"), a month in any case with or without a year, "tänä vuonna", "viime
 * vuonna", "tässä kuussa", "viime kuussa". A month with no year is its latest one that has begun. `kept` are the
 * indexes of the words that are not time.
 */
function readTime(folded: readonly string[], today: string): { span: Span | null; yearOnly: boolean; kept: number[] } {
  const thisYear = Number(today.slice(0, 4));
  const thisMonth = Number(today.slice(5, 7));
  let year: number | null = null;
  let month = 0;
  let relative: Span | null = null;
  const kept: number[] = [];
  for (let i = 0; i < folded.length; i++) {
    const word = folded[i]!;
    const next = folded[i + 1] ?? "";
    if (/^(19|20)\d\d$/.test(word)) year = Number(word);
    else if (monthOfWord(word) > 0) month = monthOfWord(word);
    else if ((BEFORE.has(word) || NOW.has(word)) && MONTH_WORD.test(next)) {
      const base = BEFORE.has(word) ? (thisMonth === 1 ? monthSpan(thisYear - 1, 12) : monthSpan(thisYear, thisMonth - 1)) : monthSpan(thisYear, thisMonth);
      relative = base;
      i++;
    } else if ((BEFORE.has(word) || NOW.has(word)) && YEAR_WORD.test(next)) {
      year = BEFORE.has(word) ? thisYear - 1 : thisYear;
      i++;
    } else if (!MONTH_WORD.test(word) && !YEAR_WORD.test(word)) kept.push(i);
  }
  if (relative) return { span: relative, yearOnly: false, kept };
  if (month > 0) return { span: monthSpan(year ?? (month > thisMonth ? thisYear - 1 : thisYear), month), yearOnly: false, kept };
  return { span: year === null ? null : yearSpan(year), yearOnly: year !== null, kept };
}

/** How well a name answers the typed words: null unless each typed word is one of the name's words; else the name's words left over (fewer is closer). */
function nameFit(typed: readonly string[], name: string): number | null {
  const free = fold(name).split(/[^\p{L}\p{N}]+/u).filter((w) => w !== "");
  for (const word of typed) {
    const hit = free.findIndex((w) => isForm(word, w));
    if (hit < 0) return null;
    free.splice(hit, 1);
  }
  return free.length;
}

/** The page of the module whose tab label the typed words name, by the label without its last letter. */
function addOnPageOf(typed: readonly string[], pages: QuestionWords["pages"] = []): string | null {
  return typed.length === 1 ? (pages.find((p) => fold(p.label).length >= 5 && isForm(typed[0]!, fold(p.label).slice(0, -1)))?.id ?? null) : null;
}

function categoryOf(typed: readonly string[], categories: QuestionWords["categories"]): string | null {
  const phrase = typed.join(" ");
  for (const category of categories) {
    // the question has lost its filler ("ja"), so the label does too
    const label = fold(category.label).split(/[\s-]+/).filter((w) => !FILLER.has(w)).join(" ");
    if (phrase === label) return category.id;
    if (typed.length === 1 && (CATEGORY_WORDS[category.id] ?? []).some((w) => isForm(typed[0]!, fold(w)))) return category.id;
    if (typed.length === 1 && !label.includes(" ") && isForm(typed[0]!, label)) return category.id;
  }
  return null;
}

/**
 * Where a typed question opens. The question is read as words, with no language model and nothing sent anywhere:
 * first the time it names (a year, a month), then the page it names (Laskut, Tulot), the category (Ruokakauppa) or the
 * payee (K-Citymarket, in any case) it asks about. A payee or a category with a time opens Tapahtumat for that period;
 * "suurin ostos" and the current year alone open the cards of the year. Anything else is a text search in Tapahtumat.
 */
export function resolveQuestion(text: string, known: QuestionWords, today: string): QuestionRoute {
  const original = wordsOf(text);
  const { span, yearOnly, kept } = readTime(original.map(fold), today);
  const asked = kept.filter((i) => !FILLER.has(fold(original[i]!)));
  const typed = asked.flatMap((i) => fold(original[i]!).split("-").filter((w) => w !== ""));
  if (typed.some((w) => isForm(w, "suurin") || isForm(w, "suurim")) && typed.some((w) => isForm(w, "osto"))) return YEAR_CARDS;
  if (typed.length === 0) return span === null ? at("transactions") : yearOnly && span.from.startsWith(today.slice(0, 4)) ? YEAR_CARDS : at("transactions", spanParams(span));
  const page = PAGES.find((p) => typed.every((w) => p.words.some((stem) => isForm(w, stem))));
  if (page) {
    // income and spending of a named period are the rows of that period
    if (span && page.route.params.q === "tulot") return at("transactions", { kind: "income", ...spanParams(span) });
    if (span && page.route.params.q === "menot") return at("transactions", spanParams(span));
    return page.route;
  }
  const addOn = addOnPageOf(typed, known.pages);
  if (addOn) return at(addOn);
  const category = categoryOf(typed, known.categories);
  // the list of an income category opens on the income strip: the spending one has nothing to show for it
  if (category) return at("transactions", { category, ...(known.categories.find((c) => c.id === category)?.kind === "income" ? { kind: "income" } : {}), ...spanParams(span) });
  let best: { name: string; fit: number } | null = null;
  let tied = false;
  if (typed.some((w) => w.length >= 3)) {
    for (const name of known.merchants) {
      const fit = nameFit(typed, name);
      if (fit === null) continue;
      if (best === null || fit < best.fit) [best, tied] = [{ name, fit }, false];
      else if (fit === best.fit) tied = true;
    }
  }
  // several payees fit alike ("nordea"): the text search lists them all, a filter on one would hide the others
  if (best && !tied) return at("transactions", { merchant: best.name, ...spanParams(span) });
  return at("transactions", { q: asked.map((i) => original[i]).join(" "), ...spanParams(span) });
}
