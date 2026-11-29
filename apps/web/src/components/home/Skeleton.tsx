import { t } from "../../text.ts";
/**
 * The loading frame of Yhteenveto: the card of what is left to the payday at its final size, with grey
 * bars where the text stands (the same classes as the finished blocks give them their place, home.css), so nothing moves
 * when the answer lands.
 */
export function HomeSkeleton() {
  return (
    <div className="page-grid front home-skeleton" role="status" aria-live="polite" aria-busy="true">
      <section className="card home-now" aria-hidden="true">
        <span className="sk-bar sk-line" />
        <span className="sk-bar sk-rows" />
      </section>
      <span className="sr-only">{t("load.loading")}</span>
    </div>
  );
}
