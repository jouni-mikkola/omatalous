import "../styles/panel.css";
import { cx } from "./ui/cx.ts";

/**
 * The loading frame of a page that opens on a tinted panel: that panel in its own tone, with bars in a shade of the tone
 * where its title, its figure and its picture will stand. `className` names the page's rule that gives it the drawn
 * panel's height, so what is under the panel does not move when the answer lands.
 */
export function PanelSkeleton({ tone, className }: { tone: "ink" | "teal" | "sand" | "lime"; className?: string }) {
  return (
    <section className={cx("panel", `panel-${tone}`, "panel-skeleton", className)} aria-hidden="true">
      <span className="sk-bar psk-title" />
      <span className="sk-bar psk-figure" />
      <span className="sk-bar psk-plot" />
    </section>
  );
}
