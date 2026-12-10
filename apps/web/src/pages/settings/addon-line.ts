/** The status line of the Lisäosa card (AddOn.tsx), from GET /api/modules (apps/server services/modules.ts). */
import { t } from "../../text.ts";

export type AddOnView =
  | { state: "none" }
  | { state: "connected"; id: string; version: string; label?: string; noCode?: true }
  | { state: "pending"; id: string; version: string }
  | { state: "waiting" }
  | { state: "requested"; request: string }
  | { state: "refused"; reason: string }
  | { state: "checking" };

/** The server's reason is English for its log; the card says which of five things went wrong. */
function whyText(reason: string): string {
  if (/signature|signer/.test(reason)) return t("set.addon.why_signature");
  if (/migration of the module failed at start/.test(reason)) return t("set.addon.why_migration");
  if (/code does not open/.test(reason)) return t("set.addon.why_code");
  if (/release service|redirect|https|list of releases|too large$/.test(reason)) return t("set.addon.why_fetch");
  return t("set.addon.why_content");
}

export function addOnLine(v: AddOnView): string {
  switch (v.state) {
    case "none":
      return t("set.addon.state_none");
    case "connected":
      // a module that runs with no code stored: no check looks for its next release until the code is entered
      if (v.noCode) return v.label ? t("set.addon.state_no_code_named", { label: v.label, version: v.version }) : t("set.addon.state_no_code", { version: v.version });
      return v.label ? t("set.addon.state_connected_named", { label: v.label, version: v.version }) : t("set.addon.state_connected", { version: v.version });
    case "pending":
      return t("set.addon.state_pending", { version: v.version });
    case "waiting":
      return t("set.addon.state_waiting");
    case "requested":
      return t("set.addon.state_requested");
    case "refused":
      return t("set.addon.state_refused", { why: whyText(v.reason) });
    case "checking":
      return t("set.addon.state_checking");
  }
}
