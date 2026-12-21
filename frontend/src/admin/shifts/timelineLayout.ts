export type LabelPlace = 'inside' | 'stacked' | 'after' | 'before'
export type Placed = { lane: number; label: LabelPlace }
type Box = { left: number; right: number }
const clash = (a: Box, b: Box) => a.left < b.right - 0.5 && b.left < a.right - 0.5

/**
 * Finds room for the full start and end time of every shift of one doctor. The text goes inside its block on one
 * line, then on two lines, then next to the block. Overlapping blocks and labels move to another line of the row.
 * All values are pixels: `line` is the width of "20:00–08:00" and `time` the width of "20:00–", with padding.
 */
export function layoutShifts(blocks: Box[], width: number, line: number, time: number): Placed[] {
  const lanes: Box[][] = []
  const result = Array<Placed>(blocks.length)
  const order = blocks.map((_, index) => index).sort((a, b) => blocks[a].left - blocks[b].left)
  for (const index of order) {
    const block = blocks[index], size = block.right - block.left
    const options: { label: LabelPlace; box: Box }[] = size >= line ? [{ label: 'inside', box: block }]
      : size >= time ? [{ label: 'stacked', box: block }]
      : [
        { label: 'after' as const, box: { left: block.left, right: block.right + line } },
        { label: 'before' as const, box: { left: block.left - line, right: block.right } },
      ].filter(({ box }) => box.left >= 0 && box.right <= width)
    if (!options.length) options.push({ label: block.left > width / 2 ? 'before' : 'after', box: block })
    const crowded = ({ box }: { box: Box }) => Number(blocks.some((other, i) => i !== index && clash(box, other)))
    options.sort((a, b) => crowded(a) - crowded(b))
    for (let lane = 0; !result[index]; lane++) {
      const taken = lanes[lane] ??= []
      const option = options.find(({ box }) => !taken.some(other => clash(box, other)))
      if (!option) continue
      taken.push(option.box)
      result[index] = { lane, label: option.label }
    }
  }
  return result
}
