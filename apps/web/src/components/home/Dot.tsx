import "../../styles/home.css";

/** A small round mark in the colour the category has in the categories panel (`tint`, from the server; none for a category outside the month's largest). Decorative: the name stands beside it. */
export function Dot({ tint }: { tint: number | null }) {
  return <span className="home-dot" data-tint={tint ?? undefined} aria-hidden="true" />;
}
