// Decision: what the page's key figures come to, and whether each is better or worse than what it is set against
import type { ReactNode } from "react";
import { Figure } from "./Figure.tsx";
import { FigurePanel } from "./FigurePanel.tsx";
import { BasisDoor } from "./Why.tsx";
import "../styles/tiles.css";

/** A signed difference the caller wrote (for example "+120 €") and whether it is good news; the tile computes neither. */
interface TileDelta {
  text: string;
  good: boolean;
}

/** One tile: its name, the figure as the answer wrote it, an optional delta chip and one line that sets it against something. `tone` colours a figure that is itself the good or bad news. */
export interface TileItem {
  label: string;
  figure: string;
  tone?: "good" | "bad";
  delta?: TileDelta;
  note?: string;
  /** A figure that is not known: the tile reads muted. */
  unknown?: true;
  /** A link that follows the note, for the one thing that makes the figure known. */
  action?: { text: string; href: string };
  /** Where the figure's rows are; the figure is then a link. */
  href?: string;
  /** The parts the figure is made of, which the figure opens as a panel under it; the caller's own words and sums. */
  panel?: { label: string; content: ReactNode };
}

/**
 * The two or three key figures of a page in one row separated by hairlines. The labels, figures and notes of the tiles
 * each stand on one line across the row; on a phone each tile is a row. The figures, deltas and their colours are the
 * caller's own: the tiles add up and compare nothing.
 */
export function Tiles({ items }: { items: readonly TileItem[] }) {
  return (
    <ul className="strip" data-count={items.length}>
      {items.map((item) => (
        <li key={item.label} className={item.unknown ? "strip-item is-unknown" : "strip-item"}>
          <span className="strip-label">{item.label}</span>
          <div className={item.tone ? `strip-figure ${item.tone}` : "strip-figure"}>
            {item.panel ? (
              <FigurePanel
                label={item.panel.label}
                figure={
                  <BasisDoor text={item.figure}>
                    <Figure text={item.figure} size="l" />
                  </BasisDoor>
                }
              >
                {item.panel.content}
              </FigurePanel>
            ) : item.href ? (
              <a href={item.href}>
                <Figure text={item.figure} size="l" />
              </a>
            ) : (
              <Figure text={item.figure} size="l" />
            )}
            {item.delta && <span className={`strip-delta ${item.delta.good ? "good" : "bad"}`}>{item.delta.text}</span>}
          </div>
          {(item.note || item.action) && (
            <span className="strip-note">
              {item.note}
              {item.note && item.action && " "}
              {item.action && <a href={item.action.href}>{item.action.text}</a>}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}
