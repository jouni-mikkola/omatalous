/** A label at the end of a line (a slope's side, a line's last value): its datum's pixel height. */
export interface EndLabel {
  key: string;
  y: number;
}

/**
 * Moves end labels apart vertically so none is closer than `gap` px to the next, in the order of their data, inside
 * `[0, height]`, each as near its datum as the others allow (the labels of one cluster are centred on it). A side with
 * more labels than room hides the labels farthest from the middle of their cluster; the readout carries them.
 */
export function spreadLabels(labels: readonly EndLabel[], height: number, gap = 14): (EndLabel & { at: number; hidden: boolean })[] {
  const room = Math.max(1, Math.floor(height / gap) + 1);
  const sorted = [...labels].sort((a, b) => a.y - b.y);
  // more labels than rows: keep every k-th one in order, from the top, so the kept ones still read in order
  const keep = new Set(sorted.length <= room ? sorted.map((l) => l.key) : sorted.filter((_, i) => Math.floor((i * room) / sorted.length) !== Math.floor(((i - 1) * room) / sorted.length)).map((l) => l.key));
  const shown = sorted.filter((l) => keep.has(l.key));
  // clusters: a run of labels that would touch is set as one block centred on the mean of its data, then clamped
  type Block = { items: EndLabel[]; top: number };
  const blocks: Block[] = [];
  for (const l of shown) {
    blocks.push({ items: [l], top: l.y });
    for (;;) {
      const b = blocks[blocks.length - 1]!;
      const mean = b.items.reduce((s, x) => s + x.y, 0) / b.items.length;
      b.top = Math.max(0, Math.min(height - (b.items.length - 1) * gap, mean - ((b.items.length - 1) * gap) / 2));
      const prev = blocks[blocks.length - 2];
      if (!prev || prev.top + prev.items.length * gap <= b.top) break;
      prev.items.push(...b.items);
      blocks.pop();
    }
  }
  const at = new Map<string, number>();
  for (const b of blocks) b.items.forEach((l, i) => at.set(l.key, b.top + i * gap));
  return labels.map((l) => ({ ...l, at: at.get(l.key) ?? l.y, hidden: !keep.has(l.key) }));
}
