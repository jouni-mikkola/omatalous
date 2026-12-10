import { PanelSkeleton } from "../../components/PanelSkeleton.tsx";
import { t } from "../../text.ts";
import "../../styles/reports.css";

/**
 * Vuosi before its first card: the card's own frame at its size, while the cards' code and the year's answer are on the
 * way, so the page does not empty between the click and the first card. Its size is in reports.css, which is there before
 * the cards' own styles are.
 */
export function StoryWait() {
  return (
    <div className="story-wait" aria-busy="true" aria-label={t("story.loading")}>
      <PanelSkeleton tone="ink" />
    </div>
  );
}
