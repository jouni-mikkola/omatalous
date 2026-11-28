/** The values Enable Banking's registration form asks for, each with a copy button; the caller picks which and in what order. */
import { Copyable } from "./CopyValue.tsx";
import type { InstanceState } from "../../types.ts";
import { t } from "../../text.ts";

export const APP_NAME = "Omatalous";
export const appDescription = () => t("set.app.description");

type RegistrationField = "name" | "redirect" | "description" | "privacy" | "terms";

export function RegistrationValues({ app, fields }: { app: InstanceState["bankApp"]; fields: RegistrationField[] }) {
  return (
    <>
      {fields.map((field) => {
        switch (field) {
          case "name":
            return (
              <li key={field}>
                <span className="eb-label">Application name</span>: <Copyable value={APP_NAME} />
              </li>
            );
          case "redirect":
            return (
              <li key={field}>
                <span className="eb-label">Allowed redirect URLs</span>: <Copyable value={app.redirectUrl} />
                {app.redirectMode === "own" && <div className="small muted">{t("set.app.trust_certificate")}</div>}
              </li>
            );
          case "description":
            return (
              <li key={field}>
                <span className="eb-label">Application description</span>: <Copyable value={appDescription()} />
              </li>
            );
          case "privacy":
            return (
              <li key={field}>
                <span className="eb-label">Privacy URL</span>: <Copyable value={app.privacyUrl} />
              </li>
            );
          case "terms":
            return (
              <li key={field}>
                <span className="eb-label">Terms URL</span>: <Copyable value={app.termsUrl} />
              </li>
            );
        }
      })}
    </>
  );
}
