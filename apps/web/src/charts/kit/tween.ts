import { useEffect, useRef, useState } from "react";

/** Whether the reader asked for no motion: a change then lands at once. */
const reduced = (): boolean => typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * `target` as numbers that glide to it: when `target` changes the shown values move from where they stand to the new ones over
 * `ms` (ease-out), also when a change comes while one is under way. A chart that draws its bars and its line from these values
 * moves both together, which a CSS transition of one of them cannot do. With reduced motion, or a change of length, the values
 * jump.
 */
export function useTween(target: readonly number[], ms = 260): number[] {
  const [shown, setShown] = useState<number[]>([...target]);
  const latest = useRef<number[]>([...target]);
  useEffect(() => {
    const from = latest.current;
    if (reduced() || from.length !== target.length || from.every((v, i) => v === target[i])) {
      latest.current = [...target];
      setShown([...target]);
      return;
    }
    const began = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const p = Math.min(1, (now - began) / ms);
      const eased = 1 - (1 - p) ** 3;
      latest.current = target.map((v, i) => from[i]! + (v - from[i]!) * eased);
      setShown(latest.current);
      if (p < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `target` is a new array on each render; its numbers are the dependency
  }, [target.join(","), ms]);
  // for the one render before the effect runs on a change of length, the old values do not fit: the target is what shows
  return shown.length === target.length ? shown : [...target];
}
