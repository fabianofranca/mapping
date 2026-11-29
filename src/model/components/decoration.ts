// The pattern of a dotted or dashed text decoration (stage #3287, decision 6): one pure function for both drawers,
// so the app's canvas and the MCP's PNG put the dots and the dashes at the same `x` along the line. Only the
// positions along the line are shared: each drawer keeps its own `y` and thickness (Konva's, or the MCP bar's).

/** The styles that draw a pattern; `solid` is a plain line and has none. */
export type DecorationStyle = 'dotted' | 'dashed';

/** The dash of a Konva line (`setLineDash`, `lineDashOffset`, `lineCap`) that draws the same pattern. */
export interface KonvaDash {
  readonly dash: readonly number[];
  readonly offset: number;
  readonly cap: 'round' | 'butt';
}

/** The unit of the pattern: the thickness of the MCP's solid bar, for the node's or the run's size. */
export function decorationUnit(fontSize: number): number {
  return Math.max(1, fontSize / 14);
}

/**
 * The centers of the dots of a line of `width`, from its start: at `T/2`, `T/2 + 2T`, `T/2 + 4T`…, every one within
 * the line. The dot's diameter is the drawer's line thickness.
 */
export function dotCenters(width: number, fontSize: number): number[] {
  const unit = decorationUnit(fontSize);
  const centers: number[] = [];
  for (let k = 0; unit / 2 + 2 * unit * k <= width; k++)
    centers.push(unit / 2 + 2 * unit * k);
  return centers;
}

/**
 * The ranges of the dashes of a line of `width`, from its start: `3T` long every `5T` (a gap of `2T`), square ends. The
 * last one is cut at the end of the line, so a line narrower than a dash gets one short dash.
 */
export function dashRanges(width: number, fontSize: number): Array<[number, number]> {
  const unit = decorationUnit(fontSize);
  const ranges: Array<[number, number]> = [];
  for (let k = 0; 5 * unit * k < width; k++) {
    ranges.push([5 * unit * k, Math.min(5 * unit * k + 3 * unit, width)]);
  }
  return ranges;
}

/**
 * The Konva dash that draws the same pattern on a line that starts at the start of the text line. `dashed`: `3T` on and
 * `2T` off, square ends. `dotted`: zero-length dashes every `2T` with round ends (the dot is the cap, its diameter the
 * line width); the phase at a distance `d` is `d + offset`, so the first dot sits at `T/2` with an offset of `2T − T/2`.
 */
export function konvaDash(style: DecorationStyle, fontSize: number): KonvaDash {
  const unit = decorationUnit(fontSize);
  if (style === 'dashed') return { dash: [3 * unit, 2 * unit], offset: 0, cap: 'butt' };
  return { dash: [0, 2 * unit], offset: 1.5 * unit, cap: 'round' };
}
