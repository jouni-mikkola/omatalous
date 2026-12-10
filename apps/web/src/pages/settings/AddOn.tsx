/**
 * The Lisäosa card (admin only, docs/MODULES.md): on Asetukset > Lisäosa while a module is loaded, on Palvelin ja
 * ylläpito before (AddOnPage.tsx, ServerPage.tsx).
 * Decision: whether the household connects an add-on module, and whether it keeps it. One field takes the code; the
 * server seals it and never sends it back, so the card shows only where the add-on stands, once, in its head. While the
 * server holds a code the field and Tallenna koodi are not drawn: the card then only removes the add-on. Tarkista päivitys
 * looks for a newer release at once, with no password, and says which version it found and whether a restart brings it in.
 */
import { type FormEvent, useContext, useState } from "react";
import { api } from "../../api.ts";
import { FoldCard } from "../../components/ui/FoldCard.tsx";
import { Button } from "../../components/ui/Button.tsx";
import { Notice } from "../../components/ui/Notice.tsx";
import { useApi } from "../../hooks.ts";
import { SETTINGS_ANCHOR } from "../../routes.ts";
import { SessionContext } from "../../shell-context.ts";
import "../../styles/settings.css";
import { t } from "../../text.ts";
import { addOnLine, type AddOnView } from "./addon-line.ts";
import { AddOnRequest } from "./AddOnRequest.tsx";
import { useReportLoaded } from "./use-settings-page.ts";

type Busy = "save" | "remove" | "check" | "request" | null;

/** `checked` of POST /api/modules/check: the version the check installed, null when it installed none (services/modules.ts). */
export type FoundVersion = { version: string; restart: boolean } | null;

/** Whether the server holds a code, which a check needs. */
const canCheck = (view: AddOnView) => view.state !== "none" && !(view.state === "connected" && view.noCode);

/** Tarkista päivitys and what the last check found. `found` is undefined until a check has been made on this page. */
export function AddOnCheck({ view, busy, found, onCheck }: { view: AddOnView; busy: Busy; found: FoundVersion | undefined; onCheck: () => void }) {
  if (!canCheck(view)) return null;
  return (
    <div className="form-row">
      <Button onClick={onCheck} busy={busy === "check"} disabled={busy !== null}>
        {busy === "check" ? t("set.addon.checking") : t("set.addon.check")}
      </Button>
      {found !== undefined && (
        <Notice tone="info" role="status">
          {found === null ? t("set.addon.found_none") : found.restart ? t("set.addon.found_restart", { version: found.version }) : t("set.addon.found_running", { version: found.version })}
        </Notice>
      )}
    </div>
  );
}

/** The fields and buttons. A module that runs with no code stored (noCode) still takes one; a connected or downloaded one has its code. */
export function AddOnForm({ view, busy, error, onSend }: { view: AddOnView; busy: Busy; error: string | null; onSend: (what: "save" | "remove", code: string, password: string) => Promise<boolean> }) {
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  // the password field is the signed-in user's own: a form with a password and no username field is what the browser warns of
  const username = useContext(SessionContext)?.user.username ?? "";
  const holdsCode = view.state === "pending" || (view.state === "connected" && !view.noCode);
  const send = async (what: "save" | "remove") => {
    if (await onSend(what, code.trim(), password)) {
      setCode("");
      setPassword("");
    }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!holdsCode) void send("save");
  };
  return (
    <form className="setup-form" onSubmit={submit} noValidate>
      <input type="text" name="username" autoComplete="username" value={username} readOnly hidden />
      {!holdsCode && (
        <label>
          <span className="field-label">{t("set.addon.code")}</span>
          <input name="addon-code" type="password" autoComplete="off" spellCheck={false} maxLength={1024} value={code} onChange={(e) => setCode(e.target.value)} />
        </label>
      )}
      <label>
        <span className="field-label">{t("set.addon.password")}</span>
        <input name="addon-password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
      </label>
      {error && <Notice tone="error">{error}</Notice>}
      <div className="form-row">
        {!holdsCode && (
          <Button variant="primary" type="submit" busy={busy === "save"} disabled={!code.trim() || !password || busy !== null}>
            {busy === "save" ? t("set.addon.saving") : t("set.addon.save")}
          </Button>
        )}
        {view.state !== "none" && (
          <Button onClick={() => void send("remove")} busy={busy === "remove"} disabled={busy !== null}>
            {busy === "remove" ? t("set.addon.removing") : view.state === "requested" ? t("set.addon.cancel_request") : t("set.addon.remove")}
          </Button>
        )}
      </div>
    </form>
  );
}

export function AddOn({ onLoaded }: { onLoaded?: (failed?: boolean) => void } = {}) {
  const loaded = useApi<AddOnView>("/api/modules");
  const [state, setState] = useState<AddOnView | null>(null);
  const view = state ?? loaded.data;
  // the target draws its cards once this one has its lines (use-settings-page.ts)
  useReportLoaded(!!view || loaded.error !== null, onLoaded, loaded.error !== null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [found, setFound] = useState<FoundVersion | undefined>(undefined);

  const check = async () => {
    if (busy) return;
    setBusy("check");
    setError(null);
    try {
      const r = await api<{ view: AddOnView; checked: FoundVersion }>("/api/modules/check", { method: "POST" });
      setState(r.view);
      setFound(r.checked);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const request = async (label: string) => {
    if (busy) return;
    setBusy("request");
    setError(null);
    try {
      setState(await api<AddOnView>("/api/modules/request", { method: "POST", body: label ? { label } : {} }));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  };

  /** Whether the call went through, so that the fields are emptied only then. */
  const send = async (what: "save" | "remove", code: string, password: string): Promise<boolean> => {
    if (busy) return false;
    if (what === "remove" && !password) {
      setError(t("set.addon.remove_needs_password"));
      return false;
    }
    setBusy(what);
    setError(null);
    setFound(undefined);
    try {
      setState(
        what === "save"
          ? await api<AddOnView>("/api/modules/code", { method: "PUT", body: { code, password } })
          : await api<AddOnView>("/api/modules/code", { method: "DELETE", body: { password } }),
      );
      return true;
    } catch (err) {
      setError((err as Error).message);
      return false;
    } finally {
      setBusy(null);
    }
  };

  return (
    <FoldCard id={SETTINGS_ANCHOR.addOn} title={t("set.addon.title")} sub={view ? addOnLine(view) : undefined} folded={!view || view.state === "none"}>
      {loaded.error && <Notice tone="warning">{loaded.error}</Notice>}
      {view && <AddOnCheck view={view} busy={busy} found={found} onCheck={() => void check()} />}
      {view && <AddOnRequest view={view} busy={busy === "request"} onRequest={(label) => void request(label)} />}
      {view && <AddOnForm view={view} busy={busy} error={error} onSend={send} />}
    </FoldCard>
  );
}
