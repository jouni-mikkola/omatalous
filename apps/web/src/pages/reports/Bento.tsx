// Decision: which figure answers the page's question, and what stands beside it (the pieces the question pages are built from)
import type { ReactNode } from "react";
import { Figure } from "../../components/Figure.tsx";
import { FigurePanel } from "../../components/FigurePanel.tsx";
import { BasisDoor } from "../../components/Why.tsx";
import { css } from "../../css.ts";
import { percent } from "../../format.ts";
import "../../styles/report-bento.css";

/** A small pill beside a figure: a comparison, a part of it or a link to its rows. `bad` and `good` colour it, plain is neutral. */
export function Chip({ tone, href, title, children }: { tone?: "good" | "bad"; href?: string; title?: string; children: ReactNode }) {
  const className = tone ? `q-chip q-chip-${tone}` : "q-chip";
  return href ? (
    <a className={className} href={href} title={title}>
      {children}
    </a>
  ) : (
    <span className={className} title={title}>
      {children}
    </span>
  );
}

/** A figure that opens the parts it is made of when the caller gives them (`panel`), else a plain figure. */
export function BentoFigure({ text, size = "l", panel }: { text: string; size?: "m" | "l"; panel?: { label: string; content: ReactNode } }) {
  const figure = <Figure text={text} size={size} />;
  if (!panel) return figure;
  return (
    <FigurePanel label={panel.label} figure={<BasisDoor text={text}>{figure}</BasisDoor>}>
      {panel.content}
    </FigurePanel>
  );
}

/**
 * The dark panel that answers the page's question: a kicker, the figure large, its chips, and what the caller puts beside
 * it (a share bar, a chart). `tone` colours a figure that is itself good or bad news.
 */
export function Hero({ kicker, figure, chips, note, tone, children }: { kicker: string; figure: ReactNode; chips?: ReactNode; note?: ReactNode; tone?: "good" | "bad"; children?: ReactNode }) {
  return (
    <section className={tone ? `card q-hero is-${tone}` : "card q-hero"}>
      <div className="q-hero-main">
        <p className="kicker">{kicker}</p>
        <p className="q-hero-fig hero-fig">{figure}</p>
        {chips && <div className="q-chips">{chips}</div>}
        {note && <p className="q-hero-note">{note}</p>}
      </div>
      {children && <div className="q-hero-side">{children}</div>}
    </section>
  );
}

/** One part of a whole as a share of it (0 to 1): the caller counted it. */
export interface ShareItem {
  key: string;
  label: string;
  share: number;
  /** The part's colour (the series of tokens.css, 1 to 7); null is the grey of the rest. */
  tint: number | null;
  /** The part's own figure, written as the answer wrote it. */
  figure?: string;
}

/**
 * A whole as one bar of its parts in the category colours, each part named under it with its share (and its figure when
 * the caller gives one). `rest` is the remainder, drawn grey. `income` draws the parts in steps of the income colour instead of the category colours.
 * The bar is the answer; the legend only names the parts.
 */
export function ShareBar({ items, rest, restLabel, onDark, income }: { items: readonly ShareItem[]; rest?: number; restLabel?: string; onDark?: boolean; income?: boolean }) {
  return (
    <div className={["q-share", onDark ? "is-dark" : "", income ? "is-income" : ""].filter(Boolean).join(" ")}>
      <div className="q-share-bar" aria-hidden="true">
        {items.map((item) => (
          <span key={item.key} data-tint={item.tint ?? undefined} ref={css({ "flex-grow": Math.max(item.share, 0.005) })} title={`${item.label} ${percent(item.share)}`} />
        ))}
        {rest !== undefined && rest > 0 && <span className="q-share-rest" ref={css({ "flex-grow": rest })} />}
      </div>
      <ul className="q-share-legend">
        {items.map((item) => (
          <li key={item.key} data-tint={item.tint ?? undefined}>
            <span className="q-share-dot" aria-hidden="true" />
            <span className="q-share-name">{item.label}</span>
            <span className="q-share-pct">{item.figure ?? percent(item.share)}</span>
          </li>
        ))}
        {rest !== undefined && rest > 0 && restLabel && (
          <li>
            <span className="q-share-dot" aria-hidden="true" />
            <span className="q-share-name">{restLabel}</span>
            <span className="q-share-pct">{percent(rest)}</span>
          </li>
        )}
      </ul>
    </div>
  );
}
