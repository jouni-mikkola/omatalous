import { WEB_EXTENSIONS } from "./extensions.ts";
import { pageOfPeriod } from "./period.ts";
import { DRILL_PARAM, tableId, writeTableState } from "./table-state.ts";
import { t } from "./text.ts";

export interface Route {
  /** The page id in the address (`#/<id>`). */
  page: string;
  params: URLSearchParams;
  /** The part after a second `#` (`#/settings/security#securityLog`): a spot on the page to scroll to. */
  anchor?: string;
}

/** The Säännöt card (Tapahtumat > Säännöt); an address that ends in it opens that view. */
export const RULES_ANCHOR = "saannot";

/** The cards of Asetukset that an address can name, as anchors on the page. */
export const SETTINGS_ANCHOR = {
  login: "kirjautuminen",
  password: "salasana",
  securityLog: "turvallisuusloki",
  notices: "turvallisuusilmoitukset",
  quality: "laatu",
  accounts: "tilit",
  exampleData: "esimerkkitiedot",
  /** Verovuoden rivit were a section of Raportit: an address that names it opens the card on Tiedot (`redirectRoute`). */
  taxYear: "verovuosi",
  /** The loans were a card of Asetukset: an address that names it opens the loans in Raportit (`loansRoute`). */
  loans: "lainat",
  bankApp: "pankkisovellus",
  statement: "tiliote",
  server: "palvelin",
  maintenance: "yllapito",
  addOn: "lisaosa",
} as const;

/**
 * The five targets of Asetukset, in the order the reader sees them. Each is a route of its own (`#/settings/<id>`); an
 * `admin` target is not offered to a member and its address opens the first target instead.
 */
export const SETTINGS_TARGETS = [
  { id: "banks", get label() { return t("set.tab.banks"); } },
  { id: "members", get label() { return t("set.tab.members"); }, admin: true },
  { id: "security", get label() { return t("set.tab.security"); } },
  { id: "data", get label() { return t("set.tab.data"); } },
  { id: "server", get label() { return t("set.tab.server"); }, admin: true },
] as const satisfies readonly { id: string; label: string; admin?: true }[];

/**
 * The target of an add-on module (docs/MODULES.md), after the five: the module's own cards (extensions.ts `settingsCard`)
 * and, for an admin, the card of the add-on's code, version and state. It is offered only while a module is loaded in
 * the page (`addOnTargetOffered`); without one the code card is on Palvelin ja ylläpito.
 */
export const ADD_ON_TARGET = { id: "addon", get label() { return t("set.tab.addon"); } } as const;

export type SettingsTarget = (typeof SETTINGS_TARGETS)[number]["id"] | typeof ADD_ON_TARGET.id;

/** The target a member lands on, and an address of Asetukset with nothing to say where. */
const FIRST_TARGET: SettingsTarget = "banks";

const ADD_ON_PAGE = `settings/${ADD_ON_TARGET.id}`;

/** Whether a user of this role is offered the add-on target: a module is loaded, and it has a card there for them (an admin always has the code card). */
export function addOnTargetOffered(role: "admin" | "member"): boolean {
  return WEB_EXTENSIONS.length > 0 && (role === "admin" || WEB_EXTENSIONS.some((e) => e.settingsCard));
}

/** The targets a user of this role is offered. */
export function settingsTargets(role: "admin" | "member"): readonly { readonly id: SettingsTarget; readonly label: string }[] {
  const shared = SETTINGS_TARGETS.filter((t) => role === "admin" || !("admin" in t));
  return addOnTargetOffered(role) ? [...shared, ADD_ON_TARGET] : shared;
}

/** The target a card is on, by its anchor. A loaded add-on module's cards and the add-on's own card are on its target (`targetOfCard`). */
const CARD_TARGET: Record<string, SettingsTarget> = {
  pankkiyhteydet: "banks",
  [SETTINGS_ANCHOR.bankApp]: "banks",
  [SETTINGS_ANCHOR.statement]: "banks",
  [SETTINGS_ANCHOR.accounts]: "banks",
  [SETTINGS_ANCHOR.exampleData]: "data",
  [SETTINGS_ANCHOR.taxYear]: "data",
  "tilien-kayttajat": "banks",
  "jasenet-ilman-tunnusta": "members",
  "tilien-jakaminen": "banks",
  [SETTINGS_ANCHOR.password]: "security",
  [SETTINGS_ANCHOR.login]: "security",
  [SETTINGS_ANCHOR.securityLog]: "security",
  [SETTINGS_ANCHOR.notices]: "security",
  palvelutunnukset: "security",
  [SETTINGS_ANCHOR.quality]: "data",
  [SETTINGS_ANCHOR.server]: "server",
  etakaytto: "server",
  [SETTINGS_ANCHOR.maintenance]: "server",
  [SETTINGS_ANCHOR.addOn]: "server",
};

/** The addresses of the targets only an admin is offered. */
const ADMIN_ONLY_PAGES: readonly string[] = SETTINGS_TARGETS.filter((t) => "admin" in t).map((t) => `settings/${t.id}`);

/** The anchor of an account's own row (part.ts `partAnchor`) opens Pankit ja tilit. */
const ACCOUNT_ROW_PREFIX = "tili-";

/** The address of a target, and of a card on it (`#/settings/security#salasana`). */
export function settingsHash(target: SettingsTarget, anchor?: string, params: URLSearchParams = new URLSearchParams()): string {
  return hashOf({ page: `settings/${target}`, params, ...(anchor ? { anchor } : {}) });
}

/** Where a bank is connected: Pankkiyhteydet opens its bank list. */
export const CONNECT_BANK_HASH = hashOf({ page: `settings/${FIRST_TARGET}`, params: new URLSearchParams({ add: "1" }) });

/** Where a debt's missing balance is typed: Tarkistettavat opens at Täydennä lainat (the item `loan-terms` of the server). */
export const LOAN_TERMS_HASH = hashOf({ page: "review", params: new URLSearchParams({ item: "loan-terms" }) });

/** Where one debt's missing balance is typed: Tarkistettavat opens at that debt's own question (`debtId` of an unsaved debt, the `loan-terms:<debt>` item). */
export const loanTermsHash = (debtId: string): string => hashOf({ page: "review", params: new URLSearchParams({ item: `loan-terms:${debtId}` }) });

/** The address of a card of Asetukset by its anchor: the card's target is looked up, so a link names only the card. */
export function settingsCardHash(anchor: string, params?: URLSearchParams): string {
  return settingsHash(targetOfCard(anchor) ?? FIRST_TARGET, anchor, params);
}

function targetOfCard(anchor: string | undefined): SettingsTarget | undefined {
  if (!anchor) return undefined;
  if (WEB_EXTENSIONS.some((e) => e.settingsAnchor === anchor)) return ADD_ON_TARGET.id;
  if (anchor === SETTINGS_ANCHOR.addOn && WEB_EXTENSIONS.length > 0) return ADD_ON_TARGET.id;
  return CARD_TARGET[anchor] ?? (anchor.startsWith(ACCOUNT_ROW_PREFIX) ? "banks" : undefined);
}

/**
 * The route as the role may open it: an admin's target is the first target for a member, and its cards are not there to
 * name. The add-on target that is not offered opens the add-on's card on Palvelin ja ylläpito for an admin. The
 * add-on's card is an admin's on any target, so a member's address keeps its target and drops that anchor.
 */
function opened(route: Route, role: "admin" | "member"): Route {
  if (route.page === ADD_ON_PAGE && !addOnTargetOffered(role)) {
    return role === "admin" ? { page: "settings/server", params: route.params, anchor: SETTINGS_ANCHOR.addOn } : { page: `settings/${FIRST_TARGET}`, params: route.params };
  }
  if (role === "member" && route.anchor === SETTINGS_ANCHOR.addOn) return opened({ page: route.page, params: route.params }, role);
  if (role === "admin" || !ADMIN_ONLY_PAGES.includes(route.page)) return route;
  return { page: `settings/${FIRST_TARGET}`, params: route.params };
}

/**
 * Where an address of the merchants or the rules from another time opens: the Kauppiaat view of Tapahtumat
 * (`?view=merchants`), the rules in its Säännöt view (`?view=rules`). The merchants were a page of their own
 * (`#/categories`, `?tab=rules`, `#/rules`), the rules were for a while a card of Asetukset > Talous
 * (`#/settings/household#saannot`) and then under the merchants (`#/transactions?view=merchants#saannot`).
 */
function merchantsView(route: Route): Route {
  const params = new URLSearchParams(route.params);
  params.delete("tab");
  const rules = route.page !== "categories" || route.params.get("tab") === "rules";
  params.set("view", rules ? "rules" : "merchants");
  return { page: "transactions", params };
}

/** The card of Varat ja velat that tells the loans, as the anchor of its section. */
export const LOANS_REPORT_ANCHOR = "lainat";

/**
 * The parameters of the address that opens a saved loan's editor (`loansRoute` with `edit`): that loan's editor opens
 * with that account chosen. Kept here, apart from the loan form, so the entry does not load the form.
 */
export const LOAN_LINK_PARAM = { loan: "linkLoan", account: "linkAccount" } as const;

/**
 * Where the loans are kept: Varat ja velat. With `loan` that loan's row of Lainat is open, whose drill edits
 * and removes it; `edit` opens its editor too, with `account` chosen for the link when it is one the loan can take.
 */
export function loansRoute(open?: { loan: string; edit?: boolean; account?: string | null }): Route {
  const params = new URLSearchParams();
  if (!open) return { page: "balances", params };
  params.set(DRILL_PARAM, writeTableState(undefined, tableId(t("rpt.ln_caption")), open.loan)!);
  if (open.edit) params.set(LOAN_LINK_PARAM.loan, open.loan);
  if (open.edit && open.account) params.set(LOAN_LINK_PARAM.account, open.account);
  return { page: "balances", params, anchor: LOANS_REPORT_ANCHOR };
}

/** The list of loans on Varat ja velat: the page scrolled to Lainat, for a link from the same page's head. */
export const LOANS_LIST_HASH = hashOf({ page: "balances", params: new URLSearchParams(), anchor: LOANS_REPORT_ANCHOR });

/** The address of a loan's row in Varat ja velat, open. */
export const loanHash = (loan: string): string => hashOf(loansRoute({ loan }));

/** The address that opens the editor of a saved loan, with `account` chosen for its link. */
export const loanEditHash = (loan: string, account?: string): string => hashOf(loansRoute({ loan, edit: true, account }));

/** The parameters with `patch` laid over them: a value that is empty or undefined removes its parameter. The one way an address is built from another. */
export function withParams(base: URLSearchParams, patch: Record<string, string | undefined>): URLSearchParams {
  const next = new URLSearchParams(base);
  for (const [key, value] of Object.entries(patch)) {
    if (value) next.set(key, value);
    else next.delete(key);
  }
  return next;
}

/** `#/page?a=b#anchor` for a route. */
export function hashOf(route: Route): string {
  const q = route.params.toString();
  return `#/${route.page}${q ? `?${q}` : ""}${route.anchor ? `#${route.anchor}` : ""}`;
}

/** The route a `location.hash` names. Everything after a second `#` is the anchor, never part of a parameter. */
export function parseHash(hash: string): Route {
  const rest = hash.replace(/^#\/?/, "");
  const cut = rest.indexOf("#");
  const [path = "", search = ""] = (cut < 0 ? rest : rest.slice(0, cut)).split("?");
  const anchor = cut < 0 ? "" : rest.slice(cut + 1);
  return { page: path || "overview", params: new URLSearchParams(search), ...(anchor ? { anchor } : {}) };
}

/**
 * Where an address that is not a page's own opens, or null when it is. The router rewrites the address with
 * `replaceState`, so Back does not return to it. A period belongs to one page: a Raportit period on the month page, or
 * a month on Raportit, opens the page that offers it. Asetukset has five targets and the add-on target, each a route of
 * its own (`#/settings/security`): the bare `#/settings` (the return from a bank comes there with `connected` or
 * `error`, and `?add=1` opens the bank list) and an address that names no target open the first target with their
 * parameters, and a member's address of an admin's target opens the first target. An address that names a card on
 * another target (`#/settings/household#salasana`, from the time the cards were on three targets, or
 * `#/settings/household#<card of a module>` from before the add-on target) opens the target that has the card.
 *
 * Old addresses that are still rewritten: the merchants and the rules (`#/categories`, `#/rules`, the rules card that
 * was on Asetukset), which are the Kauppiaat and Säännöt views of Tapahtumat (`merchantsView`; so is any address of Tapahtumat that ends in `#saannot`); the bare `#/settings#<card>` of
 * 1.0.0, which opens the target that has the card; Lisää (`#/more`), which opens Yhteenveto; Toistuvat
 * (`#/recurring`), which became Laskut (`#/bills`); Kuukausi of Raportit (`#/reports?q=kuukausi`, `#/reports#kuukausi`,
 * `#/reports?month=`), which opens Yhteenveto; and the technical page and Ylläpito of Asetukset (`?section=technical`,
 * `?section=maintenance`), which open the server target for an admin and the first target for a member; and the reports
 * Kiinteät menot (`#/reports?q=kiinteat`), which opens Laskut, and Velat and Varat ja velat (`?q=velat`, `?q=saldot`), which open Varat ja velat (`#/balances`); and
 * Asetukset > Talous with its card of the loans (`#/settings/household`, `#lainat`), which opens Varat ja velat; and
 * Verovuoden rivit of Raportit (`#/reports?q=tulot#verovuosi`), which opens its card on Asetukset > Tiedot.
 */
export function redirectRoute(route: Route, role: "admin" | "member" = "member"): Route | null {
  const section = route.page === "settings" ? route.params.get("section") : null;
  if (section === "security") {
    // the address a notice of 1.0.0 gave the security log: the log for an admin, the member's own sign-in otherwise
    const params = new URLSearchParams(route.params);
    params.delete("section");
    return { page: "settings/security", params, ...(role === "admin" ? { anchor: SETTINGS_ANCHOR.securityLog } : {}) };
  }
  if (section === "technical" || section === "maintenance") {
    const params = new URLSearchParams(route.params);
    params.delete("section");
    return opened({ page: "settings/server", params, ...(section === "maintenance" ? { anchor: SETTINGS_ANCHOR.maintenance } : {}) }, role);
  }
  if (route.page === "transactions" && route.anchor === RULES_ANCHOR) return merchantsView({ ...route, page: "rules" });
  if (route.page === "categories" || route.page === "rules" || ((route.page === "settings" || route.page.startsWith("settings/")) && route.anchor === RULES_ANCHOR)) return merchantsView(route);
  // an address that names a card on another target (a link from before the card moved) opens the card's own target
  const home = route.page === "settings" || route.page.startsWith("settings/") ? targetOfCard(route.anchor) : undefined;
  if (home && route.page !== `settings/${home}`) return opened({ page: `settings/${home}`, params: route.params, anchor: route.anchor! }, role);
  // the loans were Asetukset > Talous (`#/settings/household`, its card `#lainat`) and are kept in Varat ja velat; a link to
  // one loan's editor (`linkLoan`, `linkAccount`) opens that loan's row with its editor
  if (route.page === "settings/household" || ((route.page === "settings" || route.page.startsWith("settings/")) && route.anchor === SETTINGS_ANCHOR.loans)) {
    const loan = route.params.get(LOAN_LINK_PARAM.loan);
    return loansRoute(loan ? { loan, edit: true, account: route.params.get(LOAN_LINK_PARAM.account) } : undefined);
  }
  // the add-on target while no module is loaded, or with nothing there for a member
  if (route.page === ADD_ON_PAGE && !addOnTargetOffered(role)) return opened(route, role);
  // the bare address, and one under settings/ that names no target (typed by hand), open the first target
  if (route.page === "settings" || (route.page.startsWith("settings/") && route.page !== ADD_ON_PAGE && !SETTINGS_TARGETS.some((t) => route.page === `settings/${t.id}`))) return { page: `settings/${FIRST_TARGET}`, params: route.params };
  if (ADMIN_ONLY_PAGES.includes(route.page) && role !== "admin") return opened(route, role);
  // the Lisää screen (phone) is gone: its two links are a tab and the user menu
  if (route.page === "more") return { page: "overview", params: route.params };
  if (route.page === "recurring") return { page: "bills", params: route.params, ...(route.anchor ? { anchor: route.anchor } : {}) };
  // Kuukausi of Raportit repeated Yhteenveto and is gone: its question, its section and its month open Yhteenveto
  if (route.page === "reports" && (route.params.get("q") === "kuukausi" || route.anchor === "kuukausi" || route.params.has("month"))) {
    return { page: "overview", params: withParams(route.params, { q: undefined, month: undefined, period: undefined, compare: undefined }) };
  }
  // Verovuoden rivit are an export and stand on Asetukset > Tiedot
  if (route.page === "reports" && route.anchor === SETTINGS_ANCHOR.taxYear) return { page: "settings/data", params: new URLSearchParams(), anchor: SETTINGS_ANCHOR.taxYear };
  // Kiinteät menot of Raportit is gone: Laskut lists the fixed bills. Velat and Varat ja velat (`q=velat`, `q=saldot`) are a page of the header, Varat ja velat
  if (route.page === "reports" && route.params.get("q") === "kiinteat") return { page: "bills", params: withParams(route.params, { q: undefined, period: undefined, compare: undefined }) };
  if (route.page === "reports" && (route.params.get("q") === "velat" || route.params.get("q") === "saldot" || route.anchor === "lainat" || route.anchor === "saldot")) {
    return { page: "balances", params: withParams(route.params, { q: undefined, period: undefined, compare: undefined }), ...(route.anchor ? { anchor: route.anchor } : {}) };
  }
  const period = route.params.get("period");
  if (period && (route.page === "overview" || route.page === "reports")) {
    const home = pageOfPeriod(period);
    if (home && home !== route.page) return { page: home, params: route.params, ...(route.anchor ? { anchor: route.anchor } : {}) };
  }
  return null;
}
