/**
 * Paths of the line forms. Values are `null` where there is no datum: the pen lifts there, so a gap is never drawn as
 * a slope. `keep` is the indices to draw (see `decimate`); without it every index is drawn.
 */
type Px = (i: number) => number;

/** A datum that cannot be drawn: missing, or a figure that is not a number (NaN would write "NaN" into the path and drop the whole drawing). */
const undrawn = (v: number | null | undefined): v is null | undefined => v === null || v === undefined || !Number.isFinite(v);

/** A polyline through the points; a point with a coordinate that is not finite is skipped. */
export function polyline(points: readonly (readonly [number, number])[]): string {
  let d = "";
  for (const [px, py] of points) {
    if (!Number.isFinite(px) || !Number.isFinite(py)) continue;
    d += `${d ? "L" : "M"}${px.toFixed(1)},${py.toFixed(1)}`;
  }
  return d;
}

export function linePath(values: readonly (number | null)[], x: Px, y: (v: number) => number, keep?: readonly number[]): string {
  let d = "";
  let pen = false;
  for (const i of keep ?? values.keys()) {
    const v = values[i];
    if (undrawn(v)) {
      pen = false;
      continue;
    }
    d += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
    pen = true;
  }
  return d;
}

/** A step line: the value holds until the next one (a price, a payment), then changes at once. */
export function stepPath(values: readonly (number | null)[], x: Px, y: (v: number) => number): string {
  let d = "";
  let prev: number | null = null;
  values.forEach((v, i) => {
    if (undrawn(v)) {
      prev = null;
      return;
    }
    const px = x(i).toFixed(1);
    d += prev === null ? `M${px},${y(v).toFixed(1)}` : `H${px}V${y(v).toFixed(1)}`;
    prev = v;
  });
  return d;
}

/** The area between two lines (a stack's layer, a usual band): `lower` and `upper` index for index, a gap ends a piece. */
export function areaPath(lower: readonly (number | null)[], upper: readonly (number | null)[], x: Px, y: (v: number) => number): string {
  const pieces: number[][] = [];
  let run: number[] = [];
  upper.forEach((u, i) => {
    if (undrawn(u) || undrawn(lower[i])) {
      if (run.length) pieces.push(run);
      run = [];
    } else run.push(i);
  });
  if (run.length) pieces.push(run);
  return pieces
    .map((p) => {
      const top = p.map((i, k) => `${k ? "L" : "M"}${x(i).toFixed(1)},${y(upper[i]!).toFixed(1)}`).join("");
      const bottom = [...p].reverse().map((i) => `L${x(i).toFixed(1)},${y(lower[i]!).toFixed(1)}`).join("");
      return `${top}${bottom}Z`;
    })
    .join("");
}
