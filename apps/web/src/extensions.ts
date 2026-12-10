/**
 * What an add-on module adds to the web app, the web half of the server's extensions.ts (docs/MODULES.md). Empty unless
 * the server loaded a module and the page names it; `module-host.ts` then fills it before the first render.
 */
import type { ComponentType, ReactNode } from "react";
import type { Scope, TransactionItem } from "./types.ts";

/** What a year card is asked for: the year shown on Vuosi and the days it covers (the running year ends today). */
export interface YearCardInput {
  readonly year: string;
  readonly from: string;
  readonly to: string;
  readonly scope: Scope;
}

/** One card an extension adds to Vuosi: a figure and a picture, drawn like the card of the year itself. */
export interface YearCard {
  /** Unique within the extension. */
  readonly id: string;
  /** The place among the cards of extensions: lower first, then by extension id and card id. */
  readonly order: number;
  readonly tone: "ink" | "sand" | "teal" | "lime";
  readonly kicker: string;
  readonly hero: string;
  readonly line: string;
  readonly chart: ReactNode;
}

export interface WebExtension {
  /** The server extension's id: its route prefix and its page id. */
  readonly id: string;
  /** A card of Asetukset > Lisäosa, the target a loaded module brings, above the add-on's own card (AddOnPage.tsx). */
  readonly settingsCard?: ComponentType;
  /** The anchor of that card, so an address that names it opens Lisäosa. */
  readonly settingsAnchor?: string;
  /** A page of its own at `/<id>`, its nav entry after the shared ones. */
  readonly page?: { readonly label: string; readonly component: ComponentType<{ params: URLSearchParams }> };
  /** Labels of its security events in Asetukset > Turvallisuus. */
  readonly securityLabels?: Readonly<Record<string, string>>;
  /** Under a row of Tapahtumat: what the server extension adds to the row; nothing for a row it adds nothing to. */
  readonly rowPart?: ComponentType<{ row: TransactionItem }>;
  /** On a row's line in Tapahtumat, beside its tags: a mark that keeps the row one line high. */
  readonly rowMark?: ComponentType<{ row: TransactionItem }>;
  /** After the cards of the year on Vuosi: the cards it has for that year, none when it has nothing to say. A failure leaves its cards out. */
  readonly yearCards?: (input: YearCardInput) => Promise<readonly YearCard[]>;
}

export const WEB_EXTENSIONS: WebExtension[] = [];

let addOnFailed = false;

/** The page of a signed-in member named an add-on module and its files did not load: the shell says so once. */
export function markAddOnFailed(failed = true): void {
  addOnFailed = failed;
}

export function addOnLoadFailed(): boolean {
  return addOnFailed;
}

/**
 * A signed-in answer (the sign-in, the code of a second factor, or the state of a page that another tab signed in) says an
 * add-on module is loaded on the server and this page has none: the page was served before the sign-in and so does not
 * name the module (its files go to a signed-in user only).
 */
export function addOnAwaitsSignIn(answer: { addOn?: boolean }): boolean {
  return answer.addOn === true && WEB_EXTENSIONS.length === 0;
}

const RELOADED = "omatalous-addon-reload";

/**
 * Reloads the page to load the module a signed-in answer names, once per browser session: when the module is still
 * missing after that reload (its files failed, or the page came from a cache), the shell says so once and nothing
 * reloads again. A page that has the module forgets the mark, so a later sign-in can reload again. Returns true when it
 * started a reload.
 */
export function reloadForAddOn(answer: { addOn?: boolean }, reload: () => void = () => location.reload()): boolean {
  if (!addOnAwaitsSignIn(answer)) {
    // best effort: the module is there, so a storage that cannot forget the mark is no failure
    try {
      if (answer.addOn === true) sessionStorage.removeItem(RELOADED);
    } catch {
      // nothing to report
    }
    return false;
  }
  try {
    if (sessionStorage.getItem(RELOADED) === null) {
      sessionStorage.setItem(RELOADED, "1");
      reload();
      return true;
    }
  } catch {
    // a browser with no session storage cannot count: it does not reload
  }
  markAddOnFailed();
  return false;
}

/** The cards the extensions add to Vuosi, in the order of their `order`. An extension that fails adds none and the others still show. */
export async function yearCardsOf(input: YearCardInput, extensions: readonly WebExtension[] = WEB_EXTENSIONS): Promise<{ extensionId: string; card: YearCard }[]> {
  const lists = await Promise.all(
    extensions.map(async (e) => {
      try {
        return ((await e.yearCards?.(input)) ?? []).map((card) => ({ extensionId: e.id, card }));
      } catch {
        return [];
      }
    }),
  );
  return lists.flat().sort((a, b) => a.card.order - b.card.order || a.extensionId.localeCompare(b.extensionId) || a.card.id.localeCompare(b.card.id));
}

/** The extensions with a page, in the order they were added. */
export function extensionPages(extensions: readonly WebExtension[] = WEB_EXTENSIONS): WebExtension[] {
  return extensions.filter((e) => e.page);
}
