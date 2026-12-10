import { lineBaseline, type CapMetrics } from '../../src/model/components/baseline';
import {
  dashRanges,
  dotCenters,
  type DecorationStyle,
} from '../../src/model/components/decoration';
import type { TextMeasurer } from '../../src/model/components/instantiate';
import type { RunLayout, RunPiece } from '../../src/model/components/richText';
import type { SceneTextRun, TextNode } from '../../src/model/components/scene';
import {
  capHeightOf,
  fontExtents,
  layingFace,
  textPolygons,
  textWidth,
  type Polygon,
} from './glyphs';
import {
  blockTop,
  avatarPlacements,
  iconPlacements,
  lineHeightOf,
  lineLeft,
  pieceTop,
  plainLines,
  richShift,
  type IconPlacement,
} from './textBars';
import type { FontBook } from './textMeasurer';
import type { BidiRun } from './harfbuzz';

// Layout of a scene's text with a real font: the glyph outlines of each line and run
// (and the chips' background), measured with the same font that draws them.

// ---------------------------------------------------------------------------------------
// Glifos
// ---------------------------------------------------------------------------------------

/** Outlines painted in the run's color (`undefined` = the node's text color). */
export interface InkGlyphs {
  readonly polygons: Polygon[];
  readonly color?: string;
}

/** Background of an inline box (chip), in the node's local space. */
export interface InkBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly radius: number;
  readonly color: string;
}

export interface TextInk {
  readonly glyphs: InkGlyphs[];
  readonly boxes: InkBox[];
}

interface FontSpec {
  readonly family: string;
  readonly size: number;
  readonly weight: number;
  readonly italic: boolean;
  readonly letterSpacing: number;
  /** The node's base direction (absent = `ltr`), for plain lines, justified words and rich-text pieces alike. */
  readonly direction?: 'rtl';
}

const rectPolygon = (x: number, y: number, w: number, h: number): Polygon => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + h },
  { x, y: y + h },
];

/** The segments of a dot's outline (a multiple of 4, so the box of the polygon is the circle's). */
const DOT_SEGMENTS = 24;

/** A circle as a polygon, its first vertex at angle 0. */
function circlePolygon(cx: number, cy: number, radius: number): Polygon {
  return Array.from({ length: DOT_SEGMENTS }, (_, i) => {
    const angle = (2 * Math.PI * i) / DOT_SEGMENTS;
    return { x: cx + radius * Math.cos(angle), y: cy + radius * Math.sin(angle) };
  });
}

/**
 * The vertical metrics of the node's font (the base of `cap-middle`), read from the face that lays the node's `text`
 * out (the library font's, or the embedded one when its shaping throws).
 */
function capMetricsOf(book: FontBook, spec: FontSpec, text: string): CapMetrics {
  const face = layingFace(book, text, spec);
  return { ...fontExtents(face, spec.size), capHeight: capHeightOf(face, spec.size) };
}

/** `cap-middle` and `baselinePadding.top` read the metrics of the font that draws. */
const needsMetrics = (node: TextNode): boolean =>
  node.style.verticalAlign === 'cap-middle' || node.style.baselineTop !== undefined;

/** Outlines of a line of text whose top is at `top` and height `lineHeight`, plus the decoration. */
function lineInk(
  book: FontBook,
  text: string,
  spec: FontSpec,
  x: number,
  top: number,
  lineHeight: number,
  decoration: 'underline' | 'line-through' | undefined,
  decorationStyle?: DecorationStyle,
): Polygon[] {
  // The baseline is computed inside the guarded layout, from the face that lays the text out.
  const { polygons, baseline } = textPolygons(
    book.fontFor(spec.family, spec.weight, spec.italic),
    () => book.embeddedFor(spec.family, spec.weight),
    text,
    x,
    (face) => lineBaseline(top, lineHeight, fontExtents(face, spec.size)),
    spec,
    book.synthesis(spec.family, spec.weight, spec.italic),
  );
  if (decoration === undefined) return polygons;
  return [
    ...polygons,
    ...decorationBar(
      decoration,
      decorationStyle,
      spec,
      x,
      baseline,
      textWidth(book, text, spec),
    ),
  ];
}

/**
 * The decoration of a line from `x` over `width`: one solid bar (`solid` or no style), or the dots or the dashes of the
 * shared pattern (`src/model/components/decoration.ts`) at the bar's `y` and thickness (stage #3287, decision 8).
 */
function decorationBar(
  decoration: 'underline' | 'line-through',
  style: DecorationStyle | undefined,
  spec: FontSpec,
  x: number,
  baseline: number,
  width: number,
): Polygon[] {
  const thickness = Math.max(1, spec.size / 14);
  const y =
    decoration === 'underline' ? baseline + spec.size * 0.12 : baseline - spec.size * 0.3;
  if (style === 'dotted')
    return dotCenters(width, spec.size).map((c) =>
      circlePolygon(x + c, y + thickness / 2, thickness / 2),
    );
  if (style === 'dashed')
    return dashRanges(width, spec.size).map(([from, to]) =>
      rectPolygon(x + from, y, to - from, thickness),
    );
  return [rectPolygon(x, y, width, thickness)];
}

/** A piece of a justified line: a word, its offsets in the line, its `x` and the direction of the run it sits in. */
export interface JustifiedPiece {
  readonly start: number;
  readonly end: number;
  readonly x: number;
  readonly rtl: boolean;
}

/**
 * The words of one directional run, in the order they read on the screen: a right-to-left run goes from right to left,
 * so its words are taken in reverse logical order. An empty word (two spaces in a row) stays: it still counts its space.
 */
function runWords(line: string, run: BidiRun): { start: number; end: number }[] {
  const words: { start: number; end: number }[] = [];
  let start = run.start;
  for (let i = run.start; i <= run.end; i++) {
    if (i === run.end || line[i] === ' ') {
      words.push({ start, end: i });
      start = i + 1;
    }
  }
  return run.rtl ? words.reverse() : words;
}

/**
 * The pieces of a justified `line`, reordered as a whole like Chromium's DOM (stage #2653, decision 3): each run, in the
 * visual order of `runs`, is split at its spaces and each word is laid out in its run's direction. `x` starts at 0 and
 * grows by the width of each word and by `spaceWidth + extra` for each space, wherever the space sits in the visual order.
 */
export function justifiedPieces(
  line: string,
  runs: readonly BidiRun[],
  widthOf: (text: string, rtl: boolean) => number,
  spaceWidth: number,
  extra: number,
): JustifiedPiece[] {
  const pieces: JustifiedPiece[] = [];
  let x = 0;
  for (const run of runs) {
    const words = runWords(line, run);
    words.forEach((word, i) => {
      if (word.end > word.start)
        pieces.push({ start: word.start, end: word.end, x, rtl: run.rtl });
      x += widthOf(line.slice(word.start, word.end), run.rtl);
      if (i < words.length - 1) x += spaceWidth + extra;
    });
  }
  return pieces;
}

/**
 * Justified line (like Konva, laid out like the DOM): the space left up to the node's width is split equally
 * among the line's spaces; the words keep their size and each is drawn in the direction of its run.
 */
function justifiedInk(
  book: FontBook,
  line: string,
  spec: FontSpec,
  nodeWidth: number,
  top: number,
  lineHeight: number,
  decoration: 'underline' | 'line-through' | undefined,
  decorationStyle?: DecorationStyle,
): Polygon[] {
  const spaces = line.split(' ').length - 1;
  const spaceWidth = textWidth(book, ' ', spec);
  const extra = (nodeWidth - textWidth(book, line, spec)) / spaces;
  const ltrSpec: FontSpec = { ...spec, direction: undefined };
  const specOf = (rtl: boolean): FontSpec =>
    rtl ? { ...ltrSpec, direction: 'rtl' } : ltrSpec;
  const pieces = justifiedPieces(
    line,
    book.bidiRuns(line, spec.direction ?? 'ltr'),
    (text, rtl) => textWidth(book, text, specOf(rtl)),
    spaceWidth,
    extra,
  );
  const polygons = pieces.flatMap((piece) =>
    lineInk(
      book,
      line.slice(piece.start, piece.end),
      specOf(piece.rtl),
      piece.x,
      top,
      lineHeight,
      undefined,
    ),
  );
  if (decoration === undefined) return polygons;
  // The decoration belongs to the line: its baseline comes from the face that lays the whole line out.
  const baseline = lineBaseline(
    top,
    lineHeight,
    fontExtents(layingFace(book, line, spec), spec.size),
  );
  return [
    ...polygons,
    ...decorationBar(decoration, decorationStyle, spec, 0, baseline, nodeWidth),
  ];
}

function plainInk(node: TextNode, measure: TextMeasurer, book: FontBook): TextInk {
  const { style } = node;
  const lineHeight = lineHeightOf(style);
  const spec: FontSpec = {
    family: style.fontFamily,
    size: style.fontSize,
    weight: style.fontWeight,
    italic: style.italic,
    letterSpacing: style.letterSpacing ?? 0,
    ...(style.direction ? { direction: style.direction } : {}),
  };
  const widthOf = (text: string) => textWidth(book, text, spec);
  // Only the lines that fit the box's height (decision 31); `cap-middle` centers by them.
  const { lines, ends } = plainLines(node, measure, widthOf);
  const top = blockTop(
    node,
    lines.length,
    lineHeight,
    needsMetrics(node) ? capMetricsOf(book, spec, node.text) : undefined,
  );
  const widths = lines.map(widthOf);
  const block = widths.reduce((max, w) => Math.max(max, w), 0);
  const polygons: Polygon[] = [];
  lines.forEach((line, i) => {
    if (line === '') return;
    if (ends[i] === false && node.width > 0 && line.includes(' ')) {
      polygons.push(
        ...justifiedInk(
          book,
          line,
          spec,
          node.width,
          top + i * lineHeight,
          lineHeight,
          style.decoration,
          style.decorationStyle,
        ),
      );
      return;
    }
    polygons.push(
      ...lineInk(
        book,
        line,
        spec,
        lineLeft(node, widths[i] ?? 0, block),
        top + i * lineHeight,
        lineHeight,
        style.decoration,
        style.decorationStyle,
      ),
    );
  });
  return { glyphs: [{ polygons }], boxes: [] };
}

function pieceInk(
  book: FontBook,
  piece: RunPiece,
  run: SceneTextRun,
  top: number,
  out: TextInk,
  direction: 'rtl' | undefined,
): void {
  const [padV, padH] = piece.chip ? (run.padding ?? [0, 0]) : [0, 0];
  if (piece.chip && run.background !== undefined) {
    out.boxes.push({
      x: piece.x,
      y: top,
      width: piece.width,
      height: piece.height,
      radius: run.radius ?? 0,
      color: run.background,
    });
  }
  const spec: FontSpec = {
    family: run.fontFamily,
    size: run.fontSize,
    weight: run.fontWeight,
    italic: run.italic,
    letterSpacing: 0,
    ...(direction ? { direction } : {}),
  };
  out.glyphs.push({
    polygons: lineInk(
      book,
      piece.text,
      spec,
      piece.x + (padH ?? 0),
      top + (padV ?? 0),
      piece.height - 2 * (padV ?? 0),
      run.decoration,
      run.decorationStyle,
    ),
    color: run.color,
  });
}

/** The node's base font, with which the rich text's vertical shift reads its metrics. */
function baseSpec(node: TextNode): FontSpec {
  return {
    family: node.style.fontFamily,
    size: node.style.fontSize,
    weight: node.style.fontWeight,
    italic: node.style.italic,
    letterSpacing: 0,
    ...(node.style.direction ? { direction: node.style.direction } : {}),
  };
}

/** The metrics the node's vertical shift reads (only `cap-middle` and `baselinePadding.top` need them). */
function shiftMetrics(node: TextNode, book: FontBook): CapMetrics | undefined {
  return needsMetrics(node) ? capMetricsOf(book, baseSpec(node), node.text) : undefined;
}

function richInk(node: TextNode, layout: RunLayout, book: FontBook): TextInk {
  const runs = node.runs ?? [];
  const shift = richShift(node, layout, shiftMetrics(node, book));
  const out: TextInk = { glyphs: [], boxes: [] };
  for (const line of layout.lines) {
    for (const piece of line.pieces) {
      const run = runs[piece.run];
      // An inline icon has no glyph, bar or decoration: the raster paints its paths.
      if (run === undefined || piece.inline) continue;
      pieceInk(
        book,
        piece,
        run,
        pieceTop(line, piece, run, shift),
        out,
        node.style.direction,
      );
    }
  }
  return out;
}

/** The inline icons of a rich text, placed with the same shift as its glyphs. */
export function iconInk(node: TextNode, book: FontBook): IconPlacement[] {
  return iconPlacements(node, shiftMetrics(node, book));
}

/** A mention chip's avatar: where it sits and the white initials' outlines, in the node's local space. */
export interface AvatarInk {
  readonly avatar: NonNullable<SceneTextRun['avatar']>;
  readonly x: number;
  readonly y: number;
  readonly initials: Polygon[];
}

/** The initials' size against the circle's diameter (the app's `INITIALS_RATIO`). */
const INITIALS_RATIO = 0.45;

/** The initials centered in the circle: weight 700, in the run's family, with a line as tall as the body. */
function initialsInk(
  book: FontBook,
  avatar: NonNullable<SceneTextRun['avatar']>,
  run: SceneTextRun,
  x: number,
  y: number,
): Polygon[] {
  if (avatar.initials === '') return [];
  const size = avatar.diameter * INITIALS_RATIO;
  const spec: FontSpec = {
    family: run.fontFamily,
    size,
    weight: 700,
    italic: false,
    letterSpacing: 0,
  };
  const width = textWidth(book, avatar.initials, spec);
  const left = x + (avatar.diameter - width) / 2;
  return lineInk(
    book,
    avatar.initials,
    spec,
    left,
    y + (avatar.diameter - size) / 2,
    size,
    undefined,
  );
}

/** The avatars of a rich text's mention chips, with the initials' outlines. */
export function avatarInk(node: TextNode, book: FontBook): AvatarInk[] {
  return avatarPlacements(node, shiftMetrics(node, book)).map(
    ({ avatar, run, x, y }) => ({
      avatar,
      x,
      y,
      initials: initialsInk(book, avatar, run, x, y),
    }),
  );
}

/** The glyphs (and the chip backgrounds) of the text in the node's local space, measured and drawn with the same font. */
export function textInk(node: TextNode, measure: TextMeasurer, book: FontBook): TextInk {
  return node.runLayout && node.runs
    ? richInk(node, node.runLayout, book)
    : plainInk(node, measure, book);
}
