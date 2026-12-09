import { t } from "../../text.ts";
/**
 * The loading frame of Yhteenveto: the picture's panel, the figures and the list at their final size, with grey bars where
 * the text stands, so nothing moves when the answer lands.
 */
export function HomeSkeleton() {
  return (
    <div className="page-grid front home-skeleton" role="status" aria-live="polite" aria-busy="true">
      <section className="panel panel-ink timeline sk-timeline" aria-hidden="true">
        <span className="sk-bar sk-line" />
        <span className="sk-bar sk-chart" />
      </section>
      <section className="numbers" aria-hidden="true">
        <span className="sk-bar sk-line" />
      </section>
      <section className="home-coming" aria-hidden="true">
        <span className="sk-bar sk-rows" />
      </section>
      <span className="sr-only">{t("load.loading")}</span>
    </div>
  );
}
