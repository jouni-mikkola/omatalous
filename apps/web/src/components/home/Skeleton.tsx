import { t } from "../../text.ts";
/**
 * The loading frame of Yhteenveto: the cards of the month's tiles, the coming payments, the categories, the latest rows and the months
 * at their final size, with grey bars where the text stands (the same classes as the finished blocks give them their
 * place, home.css), so nothing moves when the answer lands.
 */
export function HomeSkeleton() {
  return (
    <div className="page-grid front home-skeleton" role="status" aria-live="polite" aria-busy="true">
      <section className="sk-tiles" aria-hidden="true">
        {[0, 1, 2, 3].map((n) => (
          <span key={n} className="sk-bar sk-tile" />
        ))}
      </section>
      <section className="card front-rail" aria-hidden="true">
        <span className="sk-bar sk-line" />
        <span className="sk-bar sk-rows" />
      </section>
      <section className="card home-coming" aria-hidden="true">
        <span className="sk-bar sk-line" />
        <span className="sk-bar sk-rows sk-tall" />
      </section>
      <section className="card home-categories" aria-hidden="true">
        <span className="sk-bar sk-line" />
        <span className="sk-bar sk-rows" />
      </section>
      <section className="card home-latest" aria-hidden="true">
        <span className="sk-bar sk-line" />
        <span className="sk-bar sk-rows" />
      </section>
      <section className="card home-months" aria-hidden="true">
        <span className="sk-bar sk-line" />
        <span className="sk-bar sk-rows" />
      </section>
      <span className="sr-only">{t("load.loading")}</span>
    </div>
  );
}
