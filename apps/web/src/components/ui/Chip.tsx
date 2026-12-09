import type { ReactNode } from "react";
import { cx } from "./cx.ts";
import "../../styles/panel.css";

/** A small tinted pill with a sign and a figure: good or bad by what the change means, `neutral` for a label such as "uusi". */
export function Chip({ tone = "neutral", title, children }: { tone?: "good" | "bad" | "neutral"; title?: string; children: ReactNode }) {
  return (
    <span className={cx("pill", `pill-${tone}`)} title={title}>
      {children}
    </span>
  );
}
