import { Figure } from "./Figure.tsx";
import "../styles/panel.css";

/**
 * The one figure a panel is about, in the display face and several times larger than anything beside it. Takes the text the
 * answer gives, like Figure: the unit and the decimals stand smaller beside the whole part. `bad` is a shortfall.
 */
export function HeroFigure({ text, bad = false }: { text: string; bad?: boolean }) {
  return (
    <p className={bad ? "hero-figure is-bad" : "hero-figure"}>
      <Figure text={text} size="hero" />
    </p>
  );
}
