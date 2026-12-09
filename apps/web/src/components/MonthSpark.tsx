import "../styles/trend.css";

/**
 * Twelve small bars on one scale, the newest highlighted. Decorative: the figure beside it says the sum, so it is hidden
 * from a screen reader; `title` is the hover text.
 */
export function MonthSpark({ values, title }: { values: readonly number[]; title?: string }) {
  const top = Math.max(0, ...values);
  const n = values.length;
  const W = 48;
  const H = 20;
  const w = W / n;
  return (
    <svg className="mspark" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
      {title && <title>{title}</title>}
      <line className="mspark-base" x1={0} x2={W} y1={H - 0.5} y2={H - 0.5} vectorEffect="non-scaling-stroke" />
      {values.map((v, i) => {
        const h = top && v > 0 ? Math.max((v / top) * (H - 2), 1.5) : 0;
        return h > 0 ? <rect key={i} className={i === n - 1 ? "mspark-bar on" : "mspark-bar"} x={i * w + w * 0.15} width={w * 0.7} y={H - 1 - h} height={h} rx={0.6} /> : null;
      })}
    </svg>
  );
}
