/**
 * The arithmetic behind the marks that assert something about money: a bracket (the rows add up to the sum) and a share
 * track (a row's place in its block). Money is integer cents; a mark is drawn only when the numbers it claims hold, and
 * every helper answers "no mark" (false, null) when they do not.
 */

type Cents = number | null | undefined;

function known(parts: readonly Cents[]): number[] {
  return parts.filter((p): p is number => p != null);
}

/** True only with two or more known parts that add up to `total` to the cent. A refund (negative part) adds like any other. */
export function addsUp(parts: readonly Cents[], total: number): boolean {
  const ps = known(parts);
  if (ps.length < 2 || !Number.isSafeInteger(total) || !ps.every(Number.isSafeInteger)) return false;
  return ps.reduce((a, b) => a + b, 0) === total;
}

/**
 * Whole percents by the largest remainder, so they add up to exactly 100, one per part (null for a part that is not
 * known). Null, no track on any row, unless every known part is zero or more, `total > 0` and the parts add up to
 * `total` to the cent. A part under half a percent is 0: the track resolves 1 %.
 */
export function shares(parts: readonly Cents[], total: number): (number | null)[] | null {
  const ps = known(parts);
  if (!(total > 0) || ps.some((p) => p < 0) || !addsUp(ps, total)) return null;
  const floors = parts.map((p) => (p == null ? null : Math.floor((p * 100) / total)));
  // a part under half a percent keeps 0 and takes no part of the remainder
  const eligible = parts
    .map((p, i) => ({ i, rem: p == null || p * 200 < total ? -1 : (p * 100) % total }))
    .filter((e) => e.rem >= 0)
    .sort((a, b) => b.rem - a.rem || a.i - b.i);
  if (eligible.length === 0) return null;
  const out = floors.map((f, i) => (f != null && parts[i]! * 200 < total ? 0 : f));
  let left = 100 - out.reduce<number>((a, b) => a + (b ?? 0), 0);
  for (let k = 0; left > 0; k++, left--) out[eligible[k % eligible.length]!.i]! += 1;
  return out;
}
