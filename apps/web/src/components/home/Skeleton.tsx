import { t } from "../../text.ts";
/**
 * The loading frame of Yhteenveto: the panels of the page at their final size, with grey bars where the text stands (the
 * same classes as the finished blocks give them their place, home.css), so nothing moves when the answer lands.
 */
export function HomeSkeleton() {
  return (
    <div className="page-grid front home-skeleton" role="status" aria-live="polite" aria-busy="true">
      <section className="card home-hero-sk" aria-hidden="true">
        <span className="sk-bar sk-line" />
        <span className="sk-bar sk-rows sk-tall" />
      </section>
      {[
        ["front-col-main", ["home-month", "home-categories", "home-months", "home-latest"]],
        ["front-col-side", ["home-coming", "front-holdings", "home-average", "home-coming-months"]],
      ].map(([column, names]) => (
        <div key={column as string} className={`front-col ${column as string}`}>
          {(names as string[]).map((name) => (
            <section key={name} className={`card ${name}`} aria-hidden="true">
              <span className="sk-bar sk-line" />
              <span className="sk-bar sk-rows" />
            </section>
          ))}
        </div>
      ))}
      <span className="sr-only">{t("load.loading")}</span>
    </div>
  );
}
