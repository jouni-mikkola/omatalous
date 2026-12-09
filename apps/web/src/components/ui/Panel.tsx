import { type HTMLAttributes, type ReactNode, useId } from "react";
import { cx } from "./cx.ts";
import "../../styles/panel.css";

/** The ground of a panel: a full-bleed tone of the token set. Dark tones (ink, teal) carry light text, light tones (sand, lime) dark text. */
export type PanelTone = "ink" | "teal" | "sand" | "lime";

/** The key words of a headline, lit in the panel's accent colour: `<FindingHeadline>Menot ovat <Accent>255 €</Accent> pienemmät</FindingHeadline>`. */
export function Accent({ children }: { children: ReactNode }) {
  return <em className="accent">{children}</em>;
}

/** The headline of a panel in the display face: a plain name now, a sentence that tells the finding with its key figure in `Accent` where one is known. */
function FindingHeadline({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <h2 id={id} className="finding">
      {children}
    </h2>
  );
}

/**
 * One subject on a full-bleed tinted ground: a small `kicker` line, the headline (`title`, see FindingHeadline), the body, and
 * under it the one `action` (a link to the rows or the report). A panel holds no other panel. The tone's colours reach the
 * body through the text, grid and role tokens (panel.css), so a figure, chart or list placed inside needs no colours of its own.
 */
export function Panel({ tone, kicker, title, action, className, children, ...rest }: {
  tone: PanelTone;
  kicker?: ReactNode;
  title: ReactNode;
  action?: ReactNode;
} & Omit<HTMLAttributes<HTMLElement>, "title">) {
  const titleId = useId();
  return (
    <section className={cx("panel", `panel-${tone}`, className)} aria-labelledby={titleId} {...rest}>
      {kicker && <div className="panel-kicker kicker">{kicker}</div>}
      <FindingHeadline id={titleId}>{title}</FindingHeadline>
      {children}
      {action && <div className="panel-foot">{action}</div>}
    </section>
  );
}
