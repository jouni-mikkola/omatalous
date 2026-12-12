/**
 * The way to the add-on without a code (Asetukset > Palvelin ja ylläpito > Lisäosa, docs/MODULES.md "Access by request").
 * Decision: whether the household asks for the add-on. One button makes the request; the text it shows is sent to the
 * add-on's supplier, and an approved install fetches the add-on itself.
 */
import { useState } from "react";
import { Button } from "../../components/ui/Button.tsx";
import { t } from "../../text.ts";
import { CopyValue } from "./CopyValue.tsx";
import type { AddOnView } from "./addon-line.ts";

export function AddOnRequest({ view, busy, onRequest }: { view: AddOnView; busy: boolean; onRequest: (label: string) => void }) {
  const [label, setLabel] = useState("");
  if (view.state === "requested") {
    return (
      <div className="setup-form">
        <p>{t("set.addon.request_send")}</p>
        <p>
          <CopyValue value={view.request} label={t("set.addon.request_noun")} />
        </p>
      </div>
    );
  }
  if (view.state !== "none") return null;
  return (
    <form
      className="setup-form"
      onSubmit={(e) => {
        e.preventDefault();
        onRequest(label.trim());
      }}
    >
      <p>{t("set.addon.request_intro")}</p>
      <label>
        <span className="field-label">{t("set.addon.request_label")}</span>
        <input name="addon-request-label" maxLength={40} autoComplete="off" value={label} onChange={(e) => setLabel(e.target.value)} />
      </label>
      <div className="form-row">
        <Button variant="primary" type="submit" busy={busy} disabled={busy}>
          {busy ? t("set.addon.requesting") : t("set.addon.request")}
        </Button>
      </div>
    </form>
  );
}
