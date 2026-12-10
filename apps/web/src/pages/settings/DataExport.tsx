import { useState } from "react";
import { apiDownload, saveFile } from "../../api.ts";
import { settingsCardHash, SETTINGS_ANCHOR } from "../../routes.ts";
import { Button } from "../../components/ui/Button.tsx";
import { Notice } from "../../components/ui/Notice.tsx";
import { t } from "../../text.ts";
/** Asetukset > Vienti ja tuonti: the user's own data and what is shared with them as one file; its format is docs/DATA_EXPORT.md. The file comes back in at Pankit ja tilit > Tuo tiedostosta, which the card links to. */
export function DataExport() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const download = async () => {
    setBusy(true);
    setError(null);
    try {
      const { blob, filename } = await apiDownload("/api/data/export", {});
      saveFile(blob, filename);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="card">
      <div className="card-head">
        <h2>{t("set.dx.data")}</h2>
        <div className="form-row flush">
          <Button disabled={busy} aria-busy={busy} onClick={() => void download()}>
            {t("set.dx.export_all_data")}
          </Button>
          <Button href={settingsCardHash(SETTINGS_ANCHOR.statement)}>{t("set.dx.import_link")}</Button>
        </div>
      </div>
      {error && <Notice tone="error">{error}</Notice>}
    </div>
  );
}
