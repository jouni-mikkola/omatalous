import { tintOf } from "../MerchantAvatar.tsx";

/** A small round mark in the colour a category name keeps in both front-page tables (one of the chart series, by a stable hash of the name). Decorative: the name stands beside it. */
export function Dot({ name }: { name: string }) {
  return <span className="home-dot" data-tint={tintOf(name)} aria-hidden="true" />;
}
