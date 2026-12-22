/**
 * Component engine (Library stage): instantiates a component (`mapping-component`) in a box and
 * produces the scene tree that the Konva renderer already draws (`src/model/components/scene.ts`).
 *
 * Steps: (1) evaluates the expressions against the field values; (2) computes the size of each
 * node (px, %, `fill`, `hug`); (3) positions the children according to the parent's `layout`;
 * (4) builds the scene nodes. Pure functions, no DOM: the text is measured by an injected
 * `TextMeasurer`.
 *
 * Size rules (documented here for the tests and for whoever writes templates):
 * - Default for omitted `width`/`height`: `'hug'` for text, `'fill'` for everything else, on
 *   both axes. In a `none` parent, a child without a size and without anchors fills the whole parent.
 * - `width`/`height` accept an expression; the evaluated value must be a finite number ≥ 0, a
 *   purely numeric text (`"120"`), `fill`, `hug` or `"N%"`. Any other value falls back to the
 *   type's default, with the warning `invalid value in width: <value>` (or `height`). The same
 *   holds for `layout.type`, `layout.align` and `layout.justify` (defaults `none`, `start`,
 *   `start`).
 * - Fixed px; `"N%"` is a fraction of the parent's content area; `'hug'` comes from the content
 *   (measured text, a frame that wraps its children, path = `viewBox`, rectangle/ellipse/slot = 0;
 *   `image` does not accept `hug`).
 * - `'fill'` on the main axis of `row`/`column` divides what is left among the `fill`s; on the
 *   cross axis and in `none` it is the whole content area (minus the anchors, if any).
 * - `minWidth`/`maxWidth`/`minHeight`/`maxHeight` (px, accept an expression; a non-finite or
 *   negative value = absent) apply to any node, after the child's size is resolved (px, `%`,
 *   `hug`, `fill`). The `fill`s on the main axis divide what is left like flexbox: one that hits
 *   the `min` or the `max` freezes and the difference is split among the other `fill`s. `min` >
 *   `max` takes the `min`. A `hug` text cut by `maxWidth` measures its height by wrapping at the
 *   cut width. The root's limits only apply in `measureComponent` on a `hug` axis (with a given
 *   box the root fills the box); the instance's `minSize` (`layout.ts`) is applied after them.
 * - A `hug` frame, measured in two passes (flexbox shrink-to-fit): first the content is measured
 *   within the available limit (the parent's content, or the limit the parent itself received;
 *   the root uses its `max`): a `fill` child on the cross axis (or in `none`) contributes the
 *   smaller of the limit and what it would hug inside itself (text wrapped at the limit, a frame
 *   measured with the limit, path = `viewBox`, the rest 0) and `"N%"` with the limit × N / 100;
 *   with no known limit they are 0. On the main axis (`row` width, `column` height, no `wrap`),
 *   each `fill` child asks for its `hug` size clamped by its own limits, and the frame measures
 *   the smallest size at which `distributeFill` gives each `fill` at least that (a single `fill`:
 *   the sum), capped by what is left of the available limit after the fixed children, the gaps and
 *   the padding (#2164). Then the result becomes the frame's size and `fill`/`%` are resolved
 *   against it (the text is measured at that width). Text measured with maximum width 0 warns
 *   `text measured with width 0: <name>`. `hug` text does not wrap.
 * - Anchors (`none` parent): `left`+`right` (or `top`+`bottom`) stretch the child between them,
 *   even if it has a fixed size (like a design tool's constraints).
 * - `lineHeight` is handed to the `TextMeasurer` already in px.
 * - A `slot` node with `options.slotContent` (size of the already arranged children plus the
 *   slot's padding, coming from `layout.ts`): `hug` takes the axis's `slotContent`; `fill` (or
 *   anchors on both sides) with the parent being measured (`hug`) also does. With the parent
 *   already measured, `fill` divides what is left, which is then the `slotContent` itself.
 *   Without `slotContent` nothing changes (the slot is 0 when measuring). `measureComponent`
 *   measures only the root's plan.
 * - `slotContent` is either that size (the only slot, as before) or a map by slot id (`slotKey`,
 *   the empty key for a slot without `id`): the slots in the map, and those in `filledSlots`, hold
 *   child markings. A slot with a `fallback` (the default content, decision 3 of #1080) and no child
 *   draws it in its box, at the slot's position, as a sibling node right after the slot node (a
 *   `none` frame that holds the `fallback`, instantiated on its own), and its `hug` is the
 *   fallback's measure on that axis (`fill` and `hug` as the slot's box says). With children (or in
 *   `filledSlots`) the fallback is neither measured nor drawn.
 */
import type {
  Anchors,
  BoolExpr,
  Color,
  ComponentFile,
  ComponentNodeTemplate,
  Direction,
  Expr,
  FieldObject,
  FieldValue,
  FieldValues,
  FillSpec,
  FontSpec,
  FrameTemplate,
  LayoutSpec,
  GradientSpec,
  IconRunTemplate,
  IconTemplate,
  LayoutAlign,
  LayoutJustify,
  LayoutWrap,
  ImageFit,
  BlendMode,
  ImageTemplate,
  IntrinsicSize,
  EllipseTemplate,
  PathTemplate,
  PolylineTemplate,
  ResolvedComponent,
  ResolvedComponentField,
  ShadowSpec,
  SizeSpec,
  SlotTemplate,
  StrokeSide,
  StrokeSpec,
  TemplateNode,
  MentionRunFace,
  TextRunTemplate,
  TextRunText,
  TextTemplate,
} from './componentFormat';
import type { Box } from './box';
import { PERSON_DRAWING_COLORS } from '../personDrawingColors';
import {
  BLEND_MODES,
  COMPONENT_FORMAT_VERSION_LAYOUT,
  IMAGE_FITS_V4,
  STROKE_SIDES,
  isMarkdownItem,
  isMarkupItem,
  isRunsTable,
} from './componentFormat';
import { clipBoxOf } from './clipBox';
import { arcPath } from './arc';
import { clampGrayscale, grayscaleNode } from './grayscale';
import {
  DEFAULT_ICON_VIEWBOX,
  resolveIcon,
  withIconPacks,
  type IconClip,
  type IconDef,
  type IconGradient,
  type IconPackSource,
  type IconPath,
  type IconSet,
} from './icons';
import {
  evaluate,
  evaluateBoolean,
  evaluateText,
  DIRECTION_FIELD,
  linesCitations,
  linesKey,
  linesNodeName,
  providedKey,
  referencedFields,
  sizeKey,
  toNumber,
  type EvalContext,
  type ProvidedValues,
} from './expressions';
import {
  LAYOUT_ALIGNS,
  LAYOUT_JUSTIFIES,
  LAYOUT_TYPES,
  NONE_ALIGNS,
  NONE_JUSTIFIES,
  LAYOUT_WRAPS,
  allowedValue,
  describeValue,
  isIntrinsicSize,
  justifySpacing,
  mirrorMain,
  parseSizeSpec,
} from './layoutValues';
import {
  colorOffers,
  enclosingProvides,
  extendProvided,
  fitInherited,
  providingSlot,
} from './provided';
import { resolveSizing } from './sizingResolve';
import { slotKey } from './slots';
import { anchorFieldValues, type InstanceAnchor } from './anchor';
import { containerFieldValues, type InstanceContainer } from './container';
import { styleFieldValues, type InstanceStyle } from './style';
import { ownDirection, resolveDirections } from './direction';
import { collectFramePins, pinAt, type FramePins } from './drawingPins';
import { createMessageSet, textsOf, type Params } from '../messages/collector';
import type { ModelMessageTemplateCode } from '../messages';
import type { ModelMessage } from '../modelMessage';
import { polylineGeometry, polylinePointsOf, type PolylinePoint } from './polyline';
import { linkBoxesOf, linkOf, type LinkBox } from './nodeAction';
import { expandRepeats } from './repeat';
import { flowExtent } from './flexShare';
import { applyGaps } from './strokeGaps';
import { approximateExtents, lineBaseline, type CapMetrics } from './baseline';
import { withMeasureMemo } from './measureCache';
import { WRAP_SLACK } from './textWrap';
import { textTolerance } from './textTolerance';
import {
  applyTokens,
  defaultFontFamily,
  ownNamedLookup,
  resolveTokens,
  type NamedTokenLookup,
  type ResolvedTokens,
  type TokenSelection,
  withAlpha,
} from './tokens';
import {
  alignInCell,
  parseTrackList,
  placeCells,
  spanExtent,
  trackCount,
  trackOffset,
  trackSize,
  type GridCell,
  type Track,
} from './gridLayout';
import {
  TRACK_KEYS,
  lineExtents,
  maxCellOf,
  needsNaturals,
  slotTrackGeometry,
  fixedTrackList,
  isTrackAbsent,
  numericValue,
  validTrack,
  type GridTracks,
} from './gridPlan';
import { breakLines, stackLines, stackLinesAligned } from './wrapLines';
import { isPackageImagePath } from './imagePath';
import {
  layoutRuns,
  measureRichText,
  minContentRuns,
  type RichBase,
  type RichRun,
  type RunLayout,
  dropLastChar,
  mentionChipGeometry,
} from './richText';
import {
  type CornerRadius,
  type FrameNode,
  type GroupNode,
  type ClipPath,
  type Matrix,
  type GradientStop,
  type Paint,
  type PathNode,
  type SceneNode,
  type SceneTextRun,
  type Shadow,
  type Stroke,
  type TextNode,
  type TextStyle,
  baseNode,
  translate,
} from './scene';

const STROKE_CAPS = ['butt', 'round', 'square'] as const;
const STROKE_JOINS = ['miter', 'round', 'bevel'] as const;

export type { Box };

export interface TextMetrics {
  readonly width: number;
  readonly height: number;
  /** The lines as they will be drawn (already with the `…`), when the measurer can tell them. */
  readonly lines?: readonly string[];
  /**
   * Baseline of the first and last line, in px from the top of the text box (with the text at
   * the top), and the number of measured lines. A measurer without a font may not report them:
   * the engine then uses the approximate computation (decision 2 of #898).
   */
  readonly firstBaseline?: number;
  readonly lastBaseline?: number;
  readonly lineCount?: number;
}

/** The font handed to the measurer: sizes already in px; `wrap`/`ellipsis`/`maxLines` only in v4. */
export interface MeasureFont {
  family: string;
  size: number;
  weight: number;
  italic: boolean;
  lineHeight: number;
  letterSpacing: number;
  /** `none` = one line per paragraph (absent = `word`). */
  wrap?: 'word' | 'none';
  /** Text that does not fit (in the width with `wrap: none`, or beyond `maxLines`) ends in `…`. */
  ellipsis?: boolean;
  /** Integer ≥ 1; the lines beyond it are cut. */
  maxLines?: number;
  /** `rtl` when the text reads right to left (absent = `ltr`); the measurer passes it on to the probe. */
  direction?: 'rtl';
}

/** Measures a text with the given font (optional maximum width, for line wrapping). */
export type TextMeasurer = (
  text: string,
  font: MeasureFont,
  maxWidth?: number,
) => TextMetrics;

/** `font.letterSpacing` as a percentage of the size (`"2%"`, `"-1.5%"`). */
const PERCENT_TEXT = /^-?\d+(\.\d+)?%$/;

/** The size of a slot's content: the arranged children plus the slot's padding. */
export interface SlotSize {
  readonly width: number;
  readonly height: number;
}

/** One size (the component's only slot, as always) or one per slot, by `slotKey`. */
export type SlotContent = SlotSize | ReadonlyMap<string, SlotSize>;

const holdsSlotMemo = new WeakMap<TemplateNode, boolean>();

/** Is the node a slot or a frame with a slot somewhere below it (what `revealSlots` shows)? */
function holdsSlot(node: TemplateNode): boolean {
  if (node.type === 'slot') return true;
  if (node.type !== 'frame') return false;
  const known = holdsSlotMemo.get(node);
  if (known !== undefined) return known;
  const found = (node.children ?? []).some(holdsSlot);
  holdsSlotMemo.set(node, found);
  return found;
}

export interface InstantiateOptions {
  readonly measure: TextMeasurer;
  /** Prefix of the node ids (e.g. the instance id). */
  readonly idPrefix?: string;
  /**
   * Size of the slot content (arranged children plus the slot's padding), to measure a
   * component whose size depends on its children (`hug`). See the comment at the top of the file.
   */
  readonly slotContent?: SlotContent;
  /**
   * Adds the note `overflow intended: <frame>` when only the children flagged `overflow: "intended"`
   * fail a "does not fit" check (decision 5 of #2913; default off). The note is no shortfall: only
   * the validator's proof asks for it.
   */
  readonly reportIntended?: boolean;
  /**
   * The slots (by `slotKey`) that hold child markings even without a `slotContent` entry (a fixed-size
   * slot has nothing to measure): their `fallback` is neither measured nor drawn.
   */
  readonly filledSlots?: ReadonlySet<string>;
  /**
   * Tokens of the drawing mode, already resolved (`resolveTokens`); `font-sans` is the text's
   * default font. Absent = the component's (`resolvedTokens`, set by the catalog) or the built-in ones.
   */
  readonly tokens?: ResolvedTokens;
  /**
   * Icon set (`icons` of the specialization) read by the `icon` node. Absent = the component's
   * (`resolvedIcons`, set by the catalog); with none, every icon is unknown.
   */
  readonly icons?: IconSet;
  /**
   * The project's icon packs: a nested `component` node draws with its own icon set plus these (the outer's set,
   * packs included, is `icons`; a pack icon is `<packId>:<name>`). Absent = no packs for the inner components.
   */
  readonly iconPacks?: readonly IconPackSource[];
  /**
   * Inherited color (v4): what the ancestors' slots offer, already resolved, by name; the
   * template's `$provided` reads it (with `default` when missing). Absent = no ancestor offers anything.
   */
  readonly provided?: ProvidedValues;
  /**
   * The in-drawing scope (`inherit`, v4): only what the `provide` of the frames and nodes of the outer drawings
   * offers, by name, already resolved. A field of a component drawn by a `component` node that the component
   * maps in its `inherit` takes it. Absent (a marking's top level) = empty: what a slot or an ancestor marking
   * offers never reaches it.
   */
  readonly inDrawing?: ProvidedValues;
  /**
   * Where `$tokenNamed` looks a token up by name (v4): the project's applied libraries in the space's
   * drawing selection (`projectNamedLookup`). Absent = the component's own library (its `tokenTables`, in
   * `tokens`) and the built-ins.
   */
  readonly tokenNamed?: NamedTokenLookup;
  /**
   * The drawing mode pinned where this instance is drawn (stage #3438): the merged `drawingMode` of the `component`
   * nodes above it, axis → entry, the nearest wins per axis. `tokens` is already the table of the pinned selection;
   * the pin goes on top of the selection of each library that `$tokenNamed` reads (`tokenNamed`'s third argument).
   * Absent = nothing pinned.
   */
  readonly drawingPin?: TokenSelection;
  /**
   * Reading direction of the instance (v4; default `ltr`): in `rtl` the rows, the grids, the
   * `start`/`end` positions and the default `font.align` mirror, and the `mirror` nodes flip. The
   * final position stays physical (x from the left): see "Reading direction" in `docs/COMPONENT-FORMAT.md`.
   */
  readonly direction?: Direction;
  /**
   * The marking's anchor (v4), already in component units and relative to the instance box (see
   * `anchorValues`, in `componentValues.ts`): it is what the template reads through `$anchor.side`,
   * `$anchor.x`, `$anchor.y`, `$anchor.width` and `$anchor.height`. Absent = no anchor (the five stay empty).
   */
  readonly anchor?: InstanceAnchor;
  /**
   * The container the marking is in (v4), already in component units (see `containerValues`, in
   * `componentValues.ts`): it is what the template and the `sizing` read through `$container.width`,
   * `$container.height` and `$container.<set>`. Absent = no container (canvas, floating, preview): the
   * fields stay empty. The inner instance of a `component` node and the `fallback` of a slot receive it.
   */
  readonly container?: InstanceContainer;
  /**
   * The style of the marking's annotation (v4, stage #4147): what the template and the `sizing` read through
   * `$style.name`. Absent = no style (no annotation, as in the Catalog and the Playground, or an annotation with none):
   * the field stays empty. The inner instance of a `component` node receives it.
   */
  readonly style?: InstanceStyle;
  /**
   * Draw the slots hidden by their `visible` (and the frames of the template that hold one) as if they were
   * visible: the pass that tells where a hidden slot would be (#1978), so a child stays assigned to it. The
   * scene is only read for the slots' boxes, never drawn.
   */
  readonly revealSlots?: boolean;
  /**
   * How many `component` nodes deep this instance is (0 = the marking's own): the engine sets it when it draws the
   * inner component of a node, and a node at depth `MAX_COMPONENT_DEPTH` draws nothing (decision 9 of #2093).
   */
  readonly nestingDepth?: number;
  /**
   * The sizes and baselines of inner components (`component` nodes) already measured in this
   * top-level call, shared by all its nested engines: `instantiate` and `measureComponent` set it,
   * the caller does not.
   */
  readonly nestedMemo?: NestedMemo;
}

const nestingDepthOf = (options: InstantiateOptions): number => options.nestingDepth ?? 0;

/**
 * What one top-level call already measured of its inner components (review of #2292): without it every
 * nested engine measured its inner nodes again and the work grew 4-7x per nesting level.
 */
export interface NestedMemo {
  readonly results: Map<string, number | null>;
  /** A number per object (component, tokens, icons) for the keys. */
  readonly ids: Map<object, number>;
}

const newNestedMemo = (): NestedMemo => ({ results: new Map(), ids: new Map() });

const withNestedMemo = (
  options: InstantiateOptions,
): InstantiateOptions & { readonly nestedMemo: NestedMemo } =>
  options.nestedMemo === undefined
    ? { ...options, nestedMemo: newNestedMemo() }
    : { ...options, nestedMemo: options.nestedMemo };

const memoId = (memo: NestedMemo, object: object | undefined): number => {
  if (object === undefined) return -1;
  const known = memo.ids.get(object);
  if (known !== undefined) return known;
  const id = memo.ids.size;
  memo.ids.set(object, id);
  return id;
};

/**
 * The key of a measure of `component` with `values` in the scope of `options` (the measurer is the
 * call's own, the same for all its engines); `what` is the measure and its box.
 */
const nestedKey = (
  memo: NestedMemo,
  component: ComponentFile,
  values: FieldValues,
  options: InstantiateOptions,
  what: string,
): string =>
  [
    memoId(memo, component),
    memoId(memo, options.tokens),
    memoId(memo, options.icons),
    nestingDepthOf(options),
    options.direction ?? 'ltr',
    memoId(memo, options.tokenNamed),
    JSON.stringify(options.drawingPin ?? null),
    JSON.stringify(options.provided ?? null),
    JSON.stringify(options.inDrawing ?? null),
    JSON.stringify(options.container ?? null),
    options.style?.name ?? '',
    JSON.stringify(values),
    what,
  ].join('|');

/** The deepest `component` node nesting that draws (a cycle never gets that far: the loaders cut it). */
export const MAX_COMPONENT_DEPTH = 8;

export interface Instantiated {
  readonly root: FrameNode;
  /**
   * The component's first baseline (px from the top of the box), that of the first text that
   * has one (`baselinePadding.top` included); absent = the component has no text. It is what the
   * parent slot's `align: "baseline"` reads.
   */
  readonly firstBaseline?: number;
  /**
   * What the component's `slot` offers to its children (`provide`), resolved with the fields,
   * the tokens and the mode of this instance; a value that produces nothing is left out. Absent =
   * offers nothing.
   */
  readonly provides?: ProvidedValues;
  readonly warnings: readonly string[];
  /** The same warnings with code and parameters (the interface translates them): `warnings` = their texts. */
  readonly messages: readonly ModelMessage[];
  /**
   * How much is missing (px) in each "does not fit" warning (`content larger than the box: …`,
   * `text larger than the box: …`), by the warning's message; the largest, if the same warning
   * repeats. Absent = empty.
   */
  readonly shortfalls?: Readonly<Record<string, number>>;
  /**
   * The warnings (among `warnings`) that are "does not fit", in creation order (`warnShort`):
   * this is how, and not by the message text, that the drawing recognizes the overflow. Absent =
   * empty.
   */
  readonly overflowWarnings?: readonly string[];
  /**
   * The link boxes of the drawing (`action: { open }`, RN4 of #4150), in the root's space and in component units, in
   * tree order: one per visible node with a live address (a `repeat` row each), none for a hidden node. Absent = no link.
   */
  readonly links?: readonly LinkBox[];
}

// ---------------------------------------------------------------------------------------
// Approximate measurer
// ---------------------------------------------------------------------------------------

/**
 * Wraps a paragraph by words (a word wider than the width stays alone on its line). The app's
 * drawing uses it so Konva wraps where the model wraps (`wordSafeText`).
 */
export function wrapWords(
  paragraph: string,
  widthOf: (text: string) => number,
  maxWidth: number,
): string[] {
  const words = paragraph.split(' ').filter((word) => word !== '');
  if (words.length === 0) return [''];
  const lines: string[] = [];
  let current = words[0] ?? '';
  for (const word of words.slice(1)) {
    const candidate = `${current} ${word}`;
    if (widthOf(candidate) > maxWidth + WRAP_SLACK) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  lines.push(current);
  return lines;
}

/** Removes letters from the end until `line` + `…` fits in `maxWidth` (at least the `…` always remains). */
function withEllipsis(
  line: string,
  widthOf: (text: string) => number,
  maxWidth: number | undefined,
): string {
  let kept = line;
  while (
    maxWidth !== undefined &&
    kept.length > 0 &&
    widthOf(`${kept}…`) > maxWidth + WRAP_SLACK
  )
    kept = dropLastChar(kept).trimEnd();
  return `${kept}…`;
}

/** Applies `maxLines` and `ellipsis` to the already wrapped lines. */
function clipLines(
  lines: readonly string[],
  font: MeasureFont,
  widthOf: (text: string) => number,
  maxWidth: number | undefined,
  slack: number,
): string[] {
  const limit = font.maxLines;
  const cut = limit !== undefined && lines.length > limit;
  const kept = cut ? lines.slice(0, limit) : [...lines];
  if (font.ellipsis !== true) return kept;
  const last = kept.length - 1;
  return kept.map((line, i) => {
    const tooWide = maxWidth !== undefined && widthOf(line) > maxWidth + slack;
    return (cut && i === last) || tooWide ? withEllipsis(line, widthOf, maxWidth) : line;
  });
}

/**
 * Wraps, cuts and measures a text with any width function (`widthOf`): `maxWidth` wraps by
 * words (a word wider than the width stays alone on its line), `wrap: none` is one line per
 * paragraph, `maxLines` cuts and `ellipsis` adds the `…`, on a line that exceeds the width by more
 * than `ellipsisSlack`. It is the basis of the approximate measurer and of the MCP server's real-font
 * measurer.
 */
export function measureLines(
  text: string,
  font: MeasureFont,
  maxWidth: number | undefined,
  widthOf: (value: string) => number,
  extents: Pick<CapMetrics, 'ascent' | 'descent'> = approximateExtents(font.size),
  ellipsisSlack: number = WRAP_SLACK,
): TextMetrics {
  const breaks = maxWidth !== undefined && font.wrap !== 'none';
  const raw = text
    .split('\n')
    .flatMap((paragraph) =>
      breaks ? wrapWords(paragraph, widthOf, maxWidth) : [paragraph],
    );
  const lines = clipLines(raw, font, widthOf, maxWidth, ellipsisSlack);
  const widest = lines.reduce((max, line) => Math.max(max, widthOf(line)), 0);
  const count = Math.max(1, lines.length);
  return {
    width: widest,
    height: count * font.lineHeight,
    lines,
    ...lineBaselines(font.lineHeight, count, extents),
  };
}

/** `firstBaseline`, `lastBaseline` and `lineCount` of `count` lines of height `lineHeight`. */
export function lineBaselines(
  lineHeight: number,
  count: number,
  extents: Pick<CapMetrics, 'ascent' | 'descent'>,
): Pick<TextMetrics, 'firstBaseline' | 'lastBaseline' | 'lineCount'> {
  return {
    firstBaseline: lineBaseline(0, lineHeight, extents),
    lastBaseline: lineBaseline((count - 1) * lineHeight, lineHeight, extents),
    lineCount: count,
  };
}

/**
 * Approximate measurer without a canvas (tests and Node without a font): width ≈ 0.55 · size per
 * character (0.6 if the weight is ≥ 600) plus the letter spacing; height = lines × line height.
 */
export const approximateMeasurer: TextMeasurer = (text, font, maxWidth) => {
  const charWidth = font.size * (font.weight >= 600 ? 0.6 : 0.55) + font.letterSpacing;
  return measureLines(text, font, maxWidth, (value) =>
    Math.max(0, value.length * charWidth),
  );
};

// ---------------------------------------------------------------------------------------
// Utilities
// ---------------------------------------------------------------------------------------

export interface Padding {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

/** Number → all sides; `[v, h]`; `[top, right, bottom, left]`. */
export function normalizePadding(
  padding: number | readonly number[] | undefined,
): Padding {
  if (padding === undefined) return { top: 0, right: 0, bottom: 0, left: 0 };
  if (typeof padding === 'number')
    return { top: padding, right: padding, bottom: padding, left: padding };
  if (padding.length === 2) {
    const [v = 0, h = 0] = padding;
    return { top: v, right: h, bottom: v, left: h };
  }
  const [top = 0, right = 0, bottom = 0, left = 0] = padding;
  return { top, right, bottom, left };
}

/** A resolved run: the scene's, and the box of an inline icon (`inline`) for the layout. */
interface ResolvedRun {
  readonly scene: SceneTextRun;
  readonly inline?: { readonly width: number; readonly height: number };
  /** A mention chip: the padding after the name (the leading box is the run's horizontal `padding`). */
  readonly trail?: number;
}

/** The look of a mention chip (stage #4537, decision 5) for a run of `fontSize` px in `color`. */
interface MentionChip {
  readonly background: string;
  readonly radius: number;
  readonly padding: readonly [number, number];
  readonly trail: number;
  readonly weight: number;
  readonly avatar: NonNullable<SceneTextRun['avatar']>;
}

const MENTION_BACKGROUND_ALPHA = 0.12;

function mentionChip(
  face: MentionRunFace,
  weight: number,
  fontSize: number,
  color: string,
  font: MeasureFont,
): MentionChip {
  const lineHeight =
    font.size > 0 ? (font.lineHeight * fontSize) / font.size : font.lineHeight;
  const g = mentionChipGeometry(lineHeight);
  const drawing = Object.hasOwn(PERSON_DRAWING_COLORS, face.color)
    ? (PERSON_DRAWING_COLORS as Readonly<Record<string, string>>)[face.color]
    : undefined;
  return {
    background: withAlpha(color, MENTION_BACKGROUND_ALPHA),
    radius: g.radius,
    padding: [1, g.nameX],
    trail: g.trail,
    weight: weight >= 700 ? 700 : 600,
    avatar: {
      initials: face.initials,
      color: drawing ?? PERSON_DRAWING_COLORS.blue,
      diameter: g.diameter,
      person: face.person,
      photo: face.photo,
    },
  };
}

type Axis = 'w' | 'h';

interface Kid {
  readonly node: TemplateNode;
  /** Index in the template (includes invisible children), for the id path. */
  readonly index: number;
}

interface FrameLayout {
  /** The frame's reading direction (the node's effective one): decides the `start`/`end` mirroring. */
  readonly dir: Direction;
  readonly kind: 'none' | 'row' | 'column' | 'grid';
  /** Main axis (`null` in `none` and `grid`). */
  readonly main: Axis | null;
  readonly gap: number;
  readonly pad: Padding;
  readonly align: LayoutAlign;
  readonly justify: LayoutJustify;
  /** Children in reverse order and `start` at the end (`layout.reverse`). */
  readonly reverse: boolean;
  /** Row wrapping (`layout.wrap`); `none` outside `row`/`column` and in formatVersion < 4. */
  readonly wrap: LayoutWrap;
  readonly lineGap: number;
  readonly maxPerLine?: number | undefined;
  readonly maxLines?: number | undefined;
  /** `layout.alignLines` (v5; only with `wrap`): the cross leftover between and around the lines. */
  readonly alignLines?: LayoutJustify | undefined;
  /** The grid tracks (`kind: 'grid'`); `lineGap` is the space between flow lines. */
  readonly grid?: GridTracks | undefined;
}

interface Placement {
  readonly kid: Kid;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  /** Out of the flow (`position: "absolute"` in a `row`, `column` or `grid` parent). */
  readonly absolute?: true;
}

/** Padding px a child takes off on the physical start (left/top) and end (right/bottom) of an axis (`ignorePadding`). */
interface Bleed {
  readonly start: number;
  readonly end: number;
}

type PaddingSide = 'left' | 'right' | 'top' | 'bottom';

/** Space of one axis when sizing the children: null `content` = the parent is being measured (hug). */
interface AxisSpace {
  /** The parent's content area, when already known. */
  readonly content: number | null;
  /** Limit available during measuring (null `content`); null = no known limit. */
  readonly bound: number | null;
  /**
   * A hug axis, second pass: the sizes the measuring pass gave. A `weightFill: false` child keeps its measured size
   * (decision 8 of #5622: its share came from the space the parent was passed, not from the hugged content).
   */
  readonly measured?: readonly number[];
  /**
   * What is left of the parent's content for this child (rule item 1 of #5491): the space a `hug`
   * child wraps and measures within. Absent = the whole content (or `bound`).
   */
  readonly limit?: number;
}

/** Available limit per axis to measure a `hug` frame (null = unknown). */
interface Limits {
  readonly w: number | null;
  readonly h: number | null;
}

interface SizeLimit {
  readonly min: number;
  readonly max: number;
}

/** The size a `weightFill: false` child takes within a share (`ownWithin`, with its cross size and limits bound). */
type OwnSize = (share: number) => number;

interface Plan {
  readonly w: number;
  readonly h: number;
  readonly placements: readonly Placement[];
}

/** The space of an axis whose size is known: the whole box. */
function whole(size: number): AxisSpace {
  return { content: size, bound: null };
}

const EPS = 0.001;
const FLEX_EPS = 1e-9;
const NO_SIZE_LIMIT: SizeLimit = { min: 0, max: Infinity };
const NO_OWN: readonly (OwnSize | undefined)[] = [];
const NO_LIMITS: Limits = { w: null, h: null };
const NONE_LAYOUT: FrameLayout = {
  dir: 'ltr',
  kind: 'none',
  main: null,
  gap: 0,
  pad: { top: 0, right: 0, bottom: 0, left: 0 },
  align: 'start',
  justify: 'start',
  reverse: false,
  wrap: 'none',
  lineGap: 0,
};

/** How far to move each child down so the baselines sit at the tallest one's (`align: "baseline"`). */
function baselineShifts(lines: readonly number[]): number[] {
  const above = Math.max(0, ...lines);
  return lines.map((line) => above - line);
}

function isNone(color: string): boolean {
  const c = color.trim().toLowerCase();
  return c === '' || c === 'none';
}

/** The limit only counts on a hug axis (`null`); with the size known there is nothing to limit. */
function effectiveBounds(w: number | null, h: number | null, limits: Limits): Limits {
  return { w: w === null ? limits.w : null, h: h === null ? limits.h : null };
}

function planKey(w: number | null, h: number | null, bounds: Limits): string {
  const part = (n: number | null) => n ?? 'n';
  return `${part(w)}x${part(h)}|${part(bounds.w)}x${part(bounds.h)}`;
}

function nodeName(node: TemplateNode): string {
  if (node.type === 'icon') return typeof node.name === 'string' ? node.name : 'icon';
  return node.name ?? node.type;
}

/** A node's anchors on one axis, already evaluated: absent (`undefined`) when the expression gives no value. */
interface ResolvedAnchors {
  start?: number;
  end?: number;
  center: boolean;
}

// ---------------------------------------------------------------------------------------
// Instantiation
// ---------------------------------------------------------------------------------------

/** The pins of the frames of `template`: none for a drawing with no token tables, which has nothing to pin with. */
function templatePins(original: ComponentFile, template: unknown): FramePins {
  return collectFramePins(original.tokenTables === undefined ? undefined : template);
}

/** The pin a frame gives each `$tokenNamed` expression under it; none when no frame pins anything. */
function pinLookup(
  pins: FramePins,
): ((expr: object) => TokenSelection | undefined) | undefined {
  return pins.size === 0 ? undefined : (expr) => pins.get(expr);
}

/** What `evaluate` needs to read a `$tokenNamed` in a color position and in a font-family one. */
function namedContexts(
  options: InstantiateOptions,
  original: ComponentFile,
  tokens: ResolvedTokens,
  pinOf?: (expr: object) => TokenSelection | undefined,
): { colorContext: EvalContext; familyContext: EvalContext } {
  const lookup = options.tokenNamed ?? ownNamedLookup(tokens, original.tokenTables);
  const pin = options.drawingPin;
  // A `drawingMode` above this instance, and the one of a frame around the `$tokenNamed` (the expression's own
  // pin, `pinOf`), go on top of the selection each library is read in; the frame's wins per axis.
  const tokenNamed: NamedTokenLookup =
    pin === undefined && pinOf === undefined
      ? lookup
      : (name, kind, own) =>
          lookup(name, kind, own === undefined ? pin : { ...pin, ...own });
  return {
    colorContext: {
      kind: 'color',
      tokenNamed,
      ...(pinOf === undefined ? {} : { pinOf }),
    },
    familyContext: {
      kind: 'family',
      tokenNamed,
      ...(pinOf === undefined ? {} : { pinOf }),
    },
  };
}

/** The inherited values as reserved engine fields (`$provided:<name>`), where `$provided` reads them. */
function providedFields(
  provided: ProvidedValues | undefined,
): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  for (const [name, value] of Object.entries(provided ?? {}))
    out[providedKey(name)] = value;
  return out;
}

/**
 * Builds a component's "engine" with its values: evaluation, sizes and frame plans.
 * `instantiate` and `measureComponent` share this closure (and the plan cache).
 * `linesSeed`: the number of lines that each `$lines` of the template is worth in this pass (the
 * first uses 1, the second what was measured in the first; see `withLinesPasses`).
 */
type OpenAxes = { readonly width: boolean; readonly height: boolean };

/** The values used to evaluate `min`/`max`: the `$size` of an open (`hug`) axis is infinite. */
function valuesForLimits(values: FieldValues, open: OpenAxes | undefined): FieldValues {
  if (open === undefined) return values;
  const next: Record<string, FieldValues[string]> = { ...values };
  if (open.width) next[sizeKey('width')] = Infinity;
  if (open.height) next[sizeKey('height')] = Infinity;
  return next;
}

function createEngine(
  original: ComponentFile,
  sourceValues: FieldValues,
  callerOptions: InstantiateOptions,
  instanceSize: { readonly width: number; readonly height: number },
  linesSeed?: ReadonlyMap<string, number>,
  openAxes?: OpenAxes,
) {
  // The measurer remembers each (text, font, limit) while the engine lasts (decision 19 of #1078);
  // the app's and the MCP's already memoize, and then it stays the same. Each `$lines` pass is an engine.
  const options: InstantiateOptions = {
    ...callerOptions,
    measure: withMeasureMemo(callerOptions.measure),
  };
  // `$token`s become the mode's value before anything else (also valid inside `repeat`).
  const tokens =
    options.tokens ?? original.resolvedTokens ?? resolveTokens(undefined, {});
  const source = applyTokens(original, tokens);
  // `repeat` becomes frames with each row's values before the engine starts.
  // `$size`: the instance size enters as two reserved values (no DOM), already at expansion,
  // so a `repeat`'s `count` can follow it too.
  const rootDirection: Direction = options.direction ?? 'ltr';
  const {
    component: expanded,
    values: expandedValues,
    messages: expansionMessages,
  } = expandRepeats(
    source,
    {
      ...sourceValues,
      [DIRECTION_FIELD]: rootDirection,
      ...anchorFieldValues(options.anchor),
      ...containerFieldValues(options.container),
      ...styleFieldValues(options.style),
      ...providedFields(options.provided),
      [sizeKey('width')]: instanceSize.width,
      [sizeKey('height')]: instanceSize.height,
    },
    tokens,
  );
  // Each node's effective direction goes into the template (and the `$direction` condition becomes a literal).
  const directed = resolveDirections(expanded.template, rootDirection);
  const component =
    directed === expanded.template ? expanded : { ...expanded, template: directed };
  /** The node's effective direction: the one written by `resolveDirections`, or the instance's without it. */
  const dirOf = (node: TemplateNode): Direction => ownDirection(node) ?? rootDirection;
  // `$lines`: the number of lines of each cited node goes into the values (1 in the first pass).
  const citedLines = linesCitations(component.template);
  const values: FieldValues =
    citedLines.size === 0
      ? expandedValues
      : {
          ...expandedValues,
          ...Object.fromEntries(
            [...citedLines].map((key) => [linesKey(key), linesSeed?.get(key) ?? 1]),
          ),
        };
  /** The measured lines of each node cited by `$lines`, at its final size (the basis of the next pass). */
  const lineCounts = new Map<string, number>();
  const messageSet = createMessageSet(expansionMessages);
  const warn = (code: ModelMessageTemplateCode, params?: Params) =>
    messageSet.add(code, params);
  const shortfalls = new Map<string, number>();
  /** "Does not fit" warning: the usual message and how much is missing, for the drawing proof to tell. */
  const warnShort = (code: ModelMessageTemplateCode, name: string, missing: number) => {
    const { text } = warn(code, { name });
    shortfalls.set(text, Math.max(shortfalls.get(text) ?? 0, missing));
  };
  /** Is the child flagged `overflow: "intended"` (it may go past its parent's box)? */
  const isIntended = (kid: Kid): boolean => kid.node.overflow === 'intended';
  /**
   * A "does not fit" check repeated without the flagged children: `all` is how much is missing with
   * every child, `kept` without the flagged ones (a value above `tolerance` fails). What `kept` still
   * misses is the usual warning with its shortfall; what only the flagged ones add is no shortfall
   * and, with `reportIntended`, the note.
   */
  const warnFit = (name: string, all: number, kept: number, tolerance: number): void => {
    if (kept > tolerance) warnShort('engine.contentTooBig', name, kept);
    else if (all > tolerance && options.reportIntended === true)
      warn('engine.overflowIntended', { name });
  };
  const prefix = options.idPrefix ?? 'c';

  for (const key of referencedFields(component.template))
    if (!(key in values)) warn('engine.fieldMissing', { key });

  // --- expression evaluation ------------------------------------------------------------

  // `$tokenNamed`: the project's lookup, or the own library's declared tokens and then the built-ins.
  // The drawing mode each frame pins around a node or `$tokenNamed` (decision 10 of #3438), like `dirOf`.
  // A drawing with no token tables has nothing to pin with: its frames' pins are ignored as a whole.
  const framePins = templatePins(original, component.template);
  const { colorContext, familyContext } = namedContexts(
    options,
    original,
    tokens,
    pinLookup(framePins),
  );

  const ev = <T>(expr: Expr<T> | undefined, fallback: T): T =>
    expr === undefined ? fallback : evaluate(expr, values, fallback, colorContext);

  const num = (expr: Expr<number> | undefined, fallback: number): number => {
    const value = ev<unknown>(expr as Expr<unknown> | undefined, fallback);
    const n = typeof value === 'number' ? value : parseFloat(String(value));
    return Number.isFinite(n) ? n : fallback;
  };

  const str = (
    expr: Expr<string> | undefined,
    fallback: string,
    context: EvalContext = colorContext,
  ): string => {
    const value =
      expr === undefined
        ? fallback
        : evaluate<unknown>(expr as Expr<unknown>, values, fallback, context);
    return value === null || value === undefined ? fallback : String(value);
  };

  /** Boolean (`visible`, `italic`): a `$field` with "no" is false, via `evaluateBoolean`. */
  const bool = (expr: BoolExpr | undefined, fallback: boolean): boolean =>
    expr === undefined ? fallback : evaluateBoolean(expr, values, fallback);

  /** An anchor value: the number, or none (an expression without a value counts as an absent anchor). */
  const anchorNumber = (expr: Expr<number> | undefined): number | undefined =>
    expr === undefined
      ? undefined
      : toNumber(ev<unknown>(expr as Expr<unknown>, undefined));

  /** `centerX`/`centerY` of the anchor: literal `true` or a true expression. */
  const anchorCenter = (value: Anchors['centerX']): boolean =>
    value === true || (typeof value === 'object' && bool(value, false));

  /**
   * The node's anchors on the axis, as distance from the physical edges (`start` = left or top):
   * on the horizontal axis `anchors.start`/`end` are logical and become `left`/`right` by the
   * parent frame's direction `dir`; the physical `left`/`right` win over the logical one that
   * lands on the same side.
   */
  const anchorsOf = (node: TemplateNode, axis: Axis, dir: Direction): ResolvedAnchors => {
    const a: Anchors | undefined = node.anchors;
    if (!a) return { center: false };
    const rtl = dir === 'rtl';
    return axis === 'w'
      ? {
          start: anchorNumber(a.left) ?? anchorNumber(rtl ? a.end : a.start),
          end: anchorNumber(a.right) ?? anchorNumber(rtl ? a.start : a.end),
          center: anchorCenter(a.centerX),
        }
      : {
          start: anchorNumber(a.top),
          end: anchorNumber(a.bottom),
          center: anchorCenter(a.centerY),
        };
  };

  const oneOf = <T extends string>(
    expr: Expr<T> | undefined,
    allowed: readonly T[],
    fallback: T,
  ): T => {
    const value = ev<unknown>(expr as Expr<unknown> | undefined, fallback);
    return allowed.includes(value as T) ? (value as T) : fallback;
  };

  /**
   * The scene keys of a text's decoration: `decoration` when it is not `none`, and `decorationStyle`
   * only with a decoration and a style other than `solid` (so a solid text's scene is unchanged).
   */
  const decorationOf = (
    decoration: 'none' | 'underline' | 'line-through',
    styleExpr: Expr<'solid' | 'dotted' | 'dashed'> | undefined,
  ): {
    decoration?: 'underline' | 'line-through';
    decorationStyle?: 'dotted' | 'dashed';
  } => {
    if (decoration === 'none') return {};
    const style = oneOf(styleExpr, ['solid', 'dotted', 'dashed'], 'solid');
    return style === 'solid' ? { decoration } : { decoration, decorationStyle: style };
  };

  const isVisible = (node: TemplateNode) =>
    (options.revealSlots === true && holdsSlot(node)) ||
    (bool(node.visible, true) && !(node.type === 'component' && componentIdEmpty(node)));

  // --- text -----------------------------------------------------------------------------

  /** The node's `wrap`, `ellipsis` and `maxLines`; only included when they differ from the default. */
  const textWrapping = (font: FontSpec): Partial<MeasureFont> => {
    const maxLines = Math.floor(num(font.maxLines, 0));
    return {
      ...(oneOf(font.wrap, ['word', 'none'], 'word') === 'none' ? { wrap: 'none' } : {}),
      ...(bool(font.ellipsis, false) ? { ellipsis: true } : {}),
      ...(maxLines >= 1 ? { maxLines } : {}),
    };
  };

  /**
   * `font.letterSpacing` in px: a number, numeric text or a percentage of the size (`"2%"` is
   * `0.02 × size`). Another value is an invalid value: the warning and 0.
   */
  const letterSpacingOf = (expr: FontSpec['letterSpacing'], size: number): number => {
    const value = ev<unknown>(expr as Expr<unknown> | undefined, 0);
    if (value === undefined || value === null || value === '') return 0;
    if (typeof value === 'string' && PERCENT_TEXT.test(value))
      return (parseFloat(value) / 100) * size;
    const n = typeof value === 'number' ? value : Number(value);
    if (Number.isFinite(n)) return n;
    invalidValue('font.letterSpacing', value);
    return 0;
  };

  /**
   * A run's `baselineShift` in px: a number, numeric text or a signed percentage of the run's size
   * (`"33%"` of 12 is 3.96). Another value is an invalid value: the warning and 0.
   */
  const baselineShiftOf = (
    expr: TextRunTemplate['baselineShift'],
    size: number,
  ): number => {
    const value = ev<unknown>(expr as Expr<unknown> | undefined, 0);
    if (value === undefined || value === null || value === '') return 0;
    if (typeof value === 'string' && PERCENT_TEXT.test(value))
      return (parseFloat(value) / 100) * size;
    const n = typeof value === 'number' ? value : Number(value);
    if (Number.isFinite(n)) return n;
    invalidValue('baselineShift', value);
    return 0;
  };

  /** The node's declared `font.size` (px ≥ 0). */
  const declaredSize = (node: TextTemplate): number =>
    Math.max(0, num(node.font?.size, 14));

  /** The node's font at `size`: the size drives a multiple `lineHeight` and a `%` `letterSpacing`. */
  const fontAt = (node: TextTemplate, size: number): MeasureFont => {
    const font: FontSpec = node.font ?? {};
    const lh = num(font.lineHeight, 1.2);
    return {
      ...textWrapping(font),
      family: str(
        font.family,
        defaultFontFamily(tablesFor(pinHere(node))),
        familyContext,
      ),
      size,
      weight: num(font.weight, 400),
      italic: bool(font.italic, false),
      lineHeight: lh <= 3 ? lh * size : lh,
      letterSpacing: letterSpacingOf(font.letterSpacing, size),
      ...(dirOf(node) === 'rtl' ? { direction: 'rtl' as const } : {}),
    };
  };

  /** The node's font at its declared size (`font.size`), before any `fit`. */
  const textFont = (node: TextTemplate): MeasureFont => fontAt(node, declaredSize(node));

  // --- text that shrinks to fit (`font.fit`, decisions 2 and 3 of #2916) --------------------

  /** `font.fit`: `shrink` only on plain text (with `runs` an expression's `shrink` is an invalid value). */
  const fitMode = (node: TextTemplate): 'none' | 'shrink' => {
    if (node.font?.fit === undefined) return 'none';
    const mode = checked(node.font.fit, ['none', 'shrink'], 'none', 'font.fit');
    if (mode === 'shrink' && node.runs !== undefined) {
      invalidValue('font.fit', mode);
      return 'none';
    }
    return mode;
  };

  const fitSizeMemo = new Map<TextTemplate, readonly number[]>();

  /**
   * The candidate sizes, from the largest: `font.size`, then each `fitSizes` item that is greater
   * than 0 and smaller than the last one kept (another is skipped with `engine.invalidValue`).
   */
  const fitSizesOf = (node: TextTemplate): readonly number[] => {
    const known = fitSizeMemo.get(node);
    if (known !== undefined) return known;
    const sizes = [declaredSize(node)];
    for (const item of node.font?.fitSizes ?? []) {
      const value = ev<unknown>(item as Expr<unknown>, undefined);
      // As `font.size`: a number, or text that reads as one.
      const size = typeof value === 'number' ? value : parseFloat(String(value));
      const last = sizes[sizes.length - 1] as number;
      if (size > 0 && size < last) sizes.push(size);
      else invalidValue('font.fitSizes', value);
    }
    fitSizeMemo.set(node, sizes);
    return sizes;
  };

  /**
   * The width the text is laid out in: the given one or, for a `hug`/`max-content` text, its
   * `maxWidth`. A text with no width limit has none (and keeps `font.size`).
   */
  const fitLimit = (
    node: TextTemplate,
    maxWidth: number | undefined,
  ): number | undefined => {
    if (maxWidth !== undefined) return maxWidth;
    const spec = specOf(node, 'w');
    if (spec !== 'hug' && spec !== 'max-content') return undefined;
    const { max } = limitOf(node, 'w');
    return Number.isFinite(max) ? max : undefined;
  };

  /** Does the text fit `limit` at `font`: no line wider than the box and, with `maxLines`, within it? */
  const fitsWidth = (node: TextTemplate, font: MeasureFont, limit: number): boolean => {
    const free: MeasureFont = { ...font };
    delete free.maxLines;
    delete free.ellipsis;
    const measured = options.measure(plainText(node), free, limit);
    if (font.maxLines !== undefined && measuredLines(measured) > font.maxLines)
      return false;
    // Without `lines` the measurer's width may be clamped to the limit: measure it free. With
    // `wrap: none` its `lines` may be cut at the limit (Konva keeps only what fits), so the width
    // is the whole text's, measured free as well.
    const widest =
      measured.lines === undefined || font.wrap === 'none'
        ? options.measure(plainText(node), free).width
        : widestWord(measured.lines, free, limit);
    return widest <= limit + WRAP_SLACK;
  };

  /** The first candidate font that fits `limit`; with none, the smallest. */
  const chooseFitFont = (node: TextTemplate, limit: number): MeasureFont => {
    const sizes = fitSizesOf(node);
    for (const size of sizes) {
      const font = fontAt(node, size);
      if (fitsWidth(node, font, limit)) return font;
    }
    return fontAt(node, smallest(sizes));
  };

  const fitMemo = new Map<TextTemplate, Map<number, MeasureFont>>();

  /**
   * The font the text is laid out and drawn with in a box of width `maxWidth`: `font.size`, or
   * with `fit: "shrink"` the first of its sizes that fits (memoized per node and width).
   */
  const fittedFont = (node: TextTemplate, maxWidth?: number): MeasureFont => {
    if (fitMode(node) !== 'shrink') return textFont(node);
    const limit = fitLimit(node, maxWidth);
    if (limit === undefined || limit <= EPS) return textFont(node);
    let byLimit = fitMemo.get(node);
    if (byLimit === undefined) {
      byLimit = new Map();
      fitMemo.set(node, byLimit);
    }
    let font = byLimit.get(limit);
    if (font === undefined) {
      font = chooseFitFont(node, limit);
      byLimit.set(limit, font);
    }
    return font;
  };

  const smallest = (sizes: readonly number[]): number =>
    sizes[sizes.length - 1] as number;

  /** The font of the text's `min-content`: the smallest size `fit: "shrink"` may take. */
  const smallestFont = (node: TextTemplate): MeasureFont =>
    fitMode(node) === 'shrink'
      ? fontAt(node, smallest(fitSizesOf(node)))
      : textFont(node);

  // --- rich text (runs) ------------------------------------------------------------------

  /** `[vertical, horizontal]` padding of a chip (number = both axes). */
  const runPadding = (run: TextRunText): readonly [number, number] => {
    const value = ev<unknown>(run.padding as Expr<unknown> | undefined, 0);
    const clean = (n: unknown): number => Math.max(0, num(n as Expr<number>, 0));
    if (Array.isArray(value)) return [clean(value[0]), clean(value[1])];
    return [clean(value), clean(value)];
  };

  /**
   * The resolved icon run: the box (`size` tall, `size × viewBox width / height` wide) and the
   * group of its paths. An unknown name keeps an empty box of `size × size` (`engine.iconUnknown`);
   * an empty name gives no piece.
   */
  const resolveIconRun = (
    run: IconRunTemplate,
    node: TextTemplate,
    font: MeasureFont,
    index: number,
    ownerId: string,
  ): ResolvedRun => {
    const name = str(run.icon, '');
    const size = Math.max(0, num(run.size, font.size));
    const color = str(run.color, str(node.color, '#000000'));
    const shift = baselineShiftOf(run.baselineShift, size);
    // The run has no text: only the `…` of a line made of icons alone is drawn with this style, so
    // it takes the node's size and color, as `richRuns` measures it (the icon keeps its own).
    const scene: SceneTextRun = {
      text: '',
      fontFamily: font.family,
      fontSize: font.size,
      fontWeight: font.weight,
      italic: font.italic,
      color: str(node.color, '#000000'),
      ...(shift === 0 ? {} : { baselineShift: shift }),
    };
    if (name === '') return { scene };
    const found = resolveIcon(icons, name);
    if (found === undefined) {
      warn('engine.iconUnknown', { name });
      return { scene, inline: { width: size, height: size } };
    }
    const [vbW, vbH] = found.viewBox;
    const width = vbH > 0 ? (size * vbW) / vbH : size;
    const mirror = dirOf(node) === 'rtl' && found.def.mirror === true;
    const icon = iconGroup(found, {
      id: `${ownerId}/run-icon-${index}`,
      name,
      w: width,
      h: size,
      color,
      mirror,
    });
    return { scene: { ...scene, icon }, inline: { width, height: size } };
  };

  /** A mention chip run (stage #4537): the name in a pill with the avatar's box ahead of it. */
  const resolveMentionRun = (
    run: TextRunText,
    face: MentionRunFace,
    node: TextTemplate,
    font: MeasureFont,
  ): ResolvedRun => {
    const fontSize = Math.max(0, num(run.size, font.size));
    const color = str(run.color, str(node.color, '#000000'));
    const chip = mentionChip(face, num(run.weight, font.weight), fontSize, color, font);
    const shift = baselineShiftOf(run.baselineShift, fontSize);
    const scene: SceneTextRun = {
      text: typeof run.text === 'string' ? run.text : evaluateText(run.text, values, ''),
      fontFamily: str(run.family, font.family, familyContext),
      fontSize,
      fontWeight: chip.weight,
      italic: bool(run.italic, font.italic),
      color,
      ...(shift === 0 ? {} : { baselineShift: shift }),
      background: chip.background,
      radius: chip.radius,
      padding: chip.padding,
      avatar: chip.avatar,
    };
    return { scene, trail: chip.trail };
  };

  /** The resolved style of a run: what it declares over the node's `font` and `color`. */
  const resolveRun = (
    run: TextRunTemplate,
    node: TextTemplate,
    font: MeasureFont,
    index: number,
    ownerId: string,
  ): ResolvedRun => {
    if (run.icon !== undefined) return resolveIconRun(run, node, font, index, ownerId);
    if (run.mention !== undefined) return resolveMentionRun(run, run.mention, node, font);
    const decoration = oneOf(
      run.decoration ?? node.font?.decoration,
      ['none', 'underline', 'line-through'],
      'none',
    );
    const background = str(run.background, 'none');
    const fontSize = Math.max(0, num(run.size, font.size));
    const shift = baselineShiftOf(run.baselineShift, fontSize);
    const scene: SceneTextRun = {
      // A literal text counts as is, even whitespace only (the gap between runs); an empty field's falls back.
      text: typeof run.text === 'string' ? run.text : evaluateText(run.text, values, ''),
      fontFamily: str(run.family, font.family, familyContext),
      fontSize,
      fontWeight: num(run.weight, font.weight),
      italic: bool(run.italic, font.italic),
      color: str(run.color, str(node.color, '#000000')),
      ...decorationOf(decoration, run.decorationStyle ?? node.font?.decorationStyle),
      ...(shift === 0 ? {} : { baselineShift: shift }),
      ...(isNone(background)
        ? {}
        : {
            background,
            radius: Math.max(0, num(run.radius, 0)),
            padding: runPadding(run),
          }),
    };
    return { scene };
  };

  /** The node's runs, in the scene's form and the layout's (the same list, index by index). */
  const richRuns = (
    node: TextTemplate,
    font: MeasureFont,
    ownerId: string = prefix,
  ): { scene: SceneTextRun[]; runs: RichRun[] } => {
    // `expandRepeats` already replaced every runs table with the rows' runs: it never gets here.
    const resolved = (node.runs ?? []).map((run, i) => {
      if (isRunsTable(run) || isMarkdownItem(run) || isMarkupItem(run))
        throw new Error('runs item not expanded');
      return resolveRun(run, node, font, i, ownerId);
    });
    const scene = resolved.map((r) => r.scene);
    const runs = resolved.map(({ scene: run, inline, trail }): RichRun => ({
      text: run.text,
      font: {
        family: run.fontFamily,
        // An icon's font is the node's: the `…` after it is measured and drawn in the text's size.
        size: inline ? font.size : run.fontSize,
        weight: run.fontWeight,
        italic: run.italic,
        lineHeight: font.lineHeight,
        letterSpacing: font.letterSpacing,
      },
      ...(run.padding
        ? { chip: { padding: run.padding, ...(trail === undefined ? {} : { trail }) } }
        : {}),
      ...(inline ? { inline } : {}),
    }));
    return { scene, runs };
  };

  /**
   * The text's physical `align`: `start` (v4's default) and `end` follow the node's effective
   * direction; outside the version's set, the default applies. `justify` only exists in v4 and
   * rich text does not use it.
   */
  const physicalAlign = (node: TextTemplate): 'left' | 'center' | 'right' | 'justify' => {
    const v4 = original.formatVersion >= 4;
    const value = oneOf<string>(
      node.font?.align as Expr<string> | undefined,
      v4
        ? ['left', 'center', 'right', 'justify', 'start', 'end']
        : ['left', 'center', 'right'],
      v4 ? 'start' : 'left',
    );
    const rtl = dirOf(node) === 'rtl';
    if (value === 'start') return rtl ? 'right' : 'left';
    if (value === 'end') return rtl ? 'left' : 'right';
    return value as 'left' | 'center' | 'right' | 'justify';
  };

  /** The rich text layout's `align` (without `justify`). */
  const richAlign = (align: string): 'left' | 'center' | 'right' =>
    align === 'center' || align === 'right' ? align : 'left';

  /** What belongs to the node (and not to the runs) in the rich text layout. */
  const richBase = (node: TextTemplate, font: MeasureFont): RichBase => ({
    size: font.size,
    lineHeight: font.lineHeight,
    // Rich text (with `runs`) does not justify yet: `justify` falls back to `left`.
    align: richAlign(physicalAlign(node)),
    ...(dirOf(node) === 'rtl' ? { direction: 'rtl' as const } : {}),
    ...(font.wrap === 'none' ? { wrap: 'none' as const } : {}),
    ...(font.ellipsis === true ? { ellipsis: true } : {}),
    ...(font.maxLines !== undefined ? { maxLines: font.maxLines } : {}),
  });

  /** The node's text without `runs`. */
  const plainText = (node: TextTemplate): string =>
    node.text === undefined ? '' : evaluateText(node.text, values, '');

  /**
   * `textMemo` (decision 19 of #1078): the measurement of each `text` node per limit (`maxWidth`).
   * The text, the font and the values do not change within the engine, so `isCutByMax`,
   * `textHeight`, `fillContribution`, the baselines and `textContent` read the same measurement
   * instead of repeating it.
   */
  const textMemo = new Map<TextTemplate, Map<string, TextMetrics>>();
  const remembered = (
    node: TextTemplate,
    maxWidth: number | undefined,
    measure: () => TextMetrics,
  ): TextMetrics => {
    let byWidth = textMemo.get(node);
    if (byWidth === undefined) {
      byWidth = new Map();
      textMemo.set(node, byWidth);
    }
    const key = maxWidth === undefined ? '' : String(maxWidth);
    let metrics = byWidth.get(key);
    if (metrics === undefined) {
      metrics = measure();
      byWidth.set(key, metrics);
    }
    return metrics;
  };

  const measureText = (node: TextTemplate, maxWidth?: number): TextMetrics => {
    if (maxWidth !== undefined && maxWidth <= EPS)
      warn('engine.textZeroWidth', { name: nodeName(node) });
    return remembered(node, maxWidth, () => {
      const font = fittedFont(node, maxWidth);
      if (node.runs === undefined)
        return options.measure(plainText(node), font, maxWidth);
      const rich = richRuns(node, font);
      return measureRichText(rich.runs, richBase(node, font), options.measure, maxWidth);
    });
  };

  // --- baseline (decisions 2 to 5 of #898) ----------------------------------------------

  interface TextBaselines {
    readonly height: number;
    readonly first: number;
    readonly last: number;
  }

  /** The node's `baselinePadding` (px ≥ 0 per side); absent = neither. */
  const baselinePaddingOf = (
    node: TextTemplate,
  ): { top?: number; bottom?: number } | undefined => {
    const spec = node.baselinePadding;
    if (spec === undefined) return undefined;
    return { top: limitValue(spec.top), bottom: limitValue(spec.bottom) };
  };

  /** The baselines of a single-line text or of rich text (that of the base font on each line). */
  const richBaselines = (node: TextTemplate, maxWidth?: number): TextBaselines => {
    const font = textFont(node);
    const rich = richRuns(node, font);
    const layout = layoutRuns(rich.runs, richBase(node, font), options.measure, maxWidth);
    const probe = options.measure('H', font);
    const extent =
      (probe.firstBaseline ??
        lineBaseline(0, font.lineHeight, approximateExtents(font.size))) -
      font.lineHeight / 2;
    const baseline = (line: { y: number; height: number }): number =>
      line.y + line.height / 2 + extent;
    const first = layout.lines[0];
    const last = layout.lines[layout.lines.length - 1];
    return {
      height: layout.height,
      first: first ? baseline(first) : extent + font.lineHeight / 2,
      last: last ? baseline(last) : extent + font.lineHeight / 2,
    };
  };

  /** Height and baselines (first and last) of the node's text, at the top of the box. */
  const baselinesOf = (node: TextTemplate, maxWidth?: number): TextBaselines => {
    if (node.runs !== undefined) return richBaselines(node, maxWidth);
    const font = fittedFont(node, maxWidth);
    const m = remembered(node, maxWidth, () =>
      options.measure(plainText(node), font, maxWidth),
    );
    const count = m.lineCount ?? Math.max(1, m.lines?.length ?? 1);
    const first =
      m.firstBaseline ?? lineBaseline(0, font.lineHeight, approximateExtents(font.size));
    return {
      height: m.height,
      first,
      last: m.lastBaseline ?? first + (count - 1) * font.lineHeight,
    };
  };

  /**
   * The height of the text in `hug` with `baselinePadding`: `max(top, first) + (last − first) +
   * max(bottom, height − last)`; without the side, the font's own distance applies.
   */
  const paddedTextHeight = (
    node: TextTemplate,
    height: number,
    wrap?: number,
  ): number => {
    const padding = baselinePaddingOf(node);
    if (padding === undefined) return height;
    const b = baselinesOf(node, wrap);
    const top = Math.max(padding.top ?? 0, b.first);
    const bottom = Math.max(padding.bottom ?? 0, b.height - b.last);
    return top + (b.last - b.first) + bottom;
  };

  /** Where the text's first baseline falls in a box of height `h` (width `w`). */
  const textBaselineIn = (node: TextTemplate, w: number, h: number): number => {
    const b = baselinesOf(node, w);
    const top = baselinePaddingOf(node)?.top;
    if (top !== undefined) return Math.max(top, b.first);
    const align = verticalAlignOf(node);
    if (align === 'top') return b.first;
    const free = h - b.height;
    return (align === 'bottom' ? free : free / 2) + b.first;
  };

  /** A node's first baseline in the `w` × `h` box; `undefined` = no baseline. */
  const kidBaseline = (node: TemplateNode, w: number, h: number): number | undefined => {
    if (node.type === 'text') return textBaselineIn(node, w, h);
    if (node.type === 'component') return componentBaseline(node, w, h);
    if (node.type !== 'frame') return undefined;
    for (const placed of planFrame(node, w, h).placements) {
      if (placed.absolute) continue;
      const inner = kidBaseline(placed.kid.node, placed.w, placed.h);
      if (inner !== undefined) return placed.y + inner;
    }
    return undefined;
  };

  /** Each child's baseline (the bottom of the box when it has none). */
  const kidBaselines = (
    kids: readonly Kid[],
    widths: readonly number[],
    heights: readonly number[],
  ): number[] =>
    kids.map((kid, i) => {
      const h = heights[i] ?? 0;
      return kidBaseline(kid.node, widths[i] ?? 0, h) ?? h;
    });

  /** The height of a `row` aligned by baseline: from the tallest top to the lowest bottom. */
  const baselineExtent = (
    kids: readonly Kid[],
    widths: readonly number[],
    heights: readonly number[],
  ): number => {
    const lines = kidBaselines(kids, widths, heights);
    const above = Math.max(0, ...lines);
    const below = Math.max(0, ...heights.map((h, i) => h - (lines[i] ?? h)));
    return above + below;
  };

  // --- checked values (size and layout) ---------------------------------------------------

  const invalidValue = (label: string, value: unknown) =>
    warn('engine.invalidValue', { label, value: describeValue(value) });

  /** Value of a closed set; no value = default; outside the set = default with a warning. */
  const checked = <T extends string>(
    expr: Expr<T> | undefined,
    allowed: readonly T[],
    fallback: T,
    label: string,
  ): T => {
    const value =
      expr === undefined ? undefined : ev<unknown>(expr as Expr<unknown>, undefined);
    if (value === undefined || value === null) return fallback;
    const valid = allowedValue(value, allowed);
    if (valid === undefined) invalidValue(label, value);
    return valid ?? fallback;
  };

  // --- sizes ------------------------------------------------------------------------------

  const sizeMemo = new Map<TemplateNode, Partial<Record<Axis, SizeSpec>>>();
  /** The nodes and axes whose size is `fill-max` (the spec reads `fill`, see `resolveSpec`). */
  const fillMaxNodes = new Map<TemplateNode, Set<Axis>>();

  /** The size; `min-content`/`max-content` only exist in formatVersion 4 (before it, coming from an expression, they are an invalid value). */
  const parseVersionedSize = (value: unknown): SizeSpec | undefined => {
    const parsed = parseSizeSpec(value);
    if (parsed === 'fill-max' && original.formatVersion < COMPONENT_FORMAT_VERSION_LAYOUT)
      return undefined;
    return isIntrinsicSize(parsed) && original.formatVersion < 4 ? undefined : parsed;
  };

  /**
   * The size an expression gave, or `undefined` when it is invalid. A polyline's size never comes from
   * its data: `hug` and the intrinsic sizes (only reachable through an expression, the parser refuses
   * the literal) are an invalid value there.
   */
  const sizeOfNode = (node: TemplateNode, value: unknown): SizeSpec | undefined => {
    const parsed = parseVersionedSize(value);
    const fromData = parsed === 'hug' || isIntrinsicSize(parsed);
    return node.type === 'polyline' && fromData ? undefined : parsed;
  };

  /** `fill-max` is `fill` everywhere but on the ordered main axis of a row or column (`kidSize`): remember it and read `fill`. */
  const noteFillMax = (node: TemplateNode, axis: Axis): SizeSpec => {
    const axes = fillMaxNodes.get(node) ?? new Set<Axis>();
    fillMaxNodes.set(node, axes.add(axis));
    return 'fill';
  };

  const resolveSpec = (node: TemplateNode, axis: Axis): SizeSpec => {
    // The fallback is asked only when the axis needs it (the `component` node reads the inner `sizing`).
    const fallback = (): SizeSpec =>
      node.type === 'text'
        ? 'hug'
        : node.type === 'component'
          ? componentAxisSpec(node, axis)
          : 'fill';
    const expr = axis === 'w' ? node.width : node.height;
    const value =
      expr === undefined ? undefined : ev<unknown>(expr as Expr<unknown>, undefined);
    if (value === undefined || value === null) return fallback();
    const spec = sizeOfNode(node, value);
    if (spec === undefined) invalidValue(axis === 'w' ? 'width' : 'height', value);
    return spec === 'fill-max' ? noteFillMax(node, axis) : (spec ?? fallback());
  };

  const specOf = (node: TemplateNode, axis: Axis): SizeSpec => {
    let perNode = sizeMemo.get(node);
    if (!perNode) {
      perNode = {};
      sizeMemo.set(node, perNode);
    }
    return (perNode[axis] ??= resolveSpec(node, axis));
  };

  /**
   * Limit in px; non-finite or negative = absent. When measuring a `hug` axis, its `$size` is
   * infinite here: the type's size does not limit what is measured (a label's `maxWidth` of
   * `$size` − slack would stay at 2 lines).
   */
  const limitValues = valuesForLimits(values, openAxes);
  const limitValue = (expr: Expr<number> | undefined): number | undefined => {
    if (expr === undefined) return undefined;
    const raw = evaluate<unknown>(expr as Expr<unknown>, limitValues, Number.NaN);
    const n = typeof raw === 'number' ? raw : parseFloat(String(raw));
    return Number.isFinite(n) && n >= 0 ? n : undefined;
  };

  const limitMemo = new Map<TemplateNode, Partial<Record<Axis, SizeLimit>>>();

  const limitOf = (node: TemplateNode, axis: Axis): SizeLimit => {
    let perNode = limitMemo.get(node);
    if (!perNode) {
      perNode = {};
      limitMemo.set(node, perNode);
    }
    const floor = node.type === 'component' ? componentFloor(node, axis) : 0;
    return (perNode[axis] ??=
      axis === 'w'
        ? {
            min: Math.max(floor, limitValue(node.minWidth) ?? 0),
            max: limitValue(node.maxWidth) ?? Infinity,
          }
        : {
            min: Math.max(floor, limitValue(node.minHeight) ?? 0),
            max: limitValue(node.maxHeight) ?? Infinity,
          });
  };

  /** Applies `min`/`max`; `min` > `max` takes the `min`. */
  const clampTo = (limit: SizeLimit, size: number): number =>
    Math.max(limit.min, Math.min(size, limit.max));

  const clampSize = (node: TemplateNode, axis: Axis, size: number): number =>
    clampTo(limitOf(node, axis), size);

  /** `padding` (also from `$field`): numeric text becomes a number, anything else becomes 0, floor at 0. */
  const paddingOf = (expr: LayoutSpec['padding']): Padding => {
    const value: unknown = evaluate(expr, values, 0);
    const side = (v: unknown) => Math.max(0, num(v as Expr<number>, 0));
    return normalizePadding(Array.isArray(value) ? value.map(side) : side(value));
  };

  /** `baseline` only applies in `row` and in formatVersion 4; otherwise, coming from an expression, it is an invalid value. */
  const alignsFor = (kind: 'row' | 'column'): readonly LayoutAlign[] =>
    kind === 'row' && original.formatVersion >= 4
      ? LAYOUT_ALIGNS
      : LAYOUT_ALIGNS.filter((value) => value !== 'baseline');

  /** `maxPerLine`/`maxLines`: integer ≥ 1; any other value falls to "no limit" with the invalid-value warning. */
  const countOf = (expr: Expr<number> | undefined, label: string): number | undefined => {
    const value = ev<unknown>(expr as Expr<unknown> | undefined, undefined);
    if (value === undefined || value === null) return undefined;
    const n = typeof value === 'number' ? value : parseFloat(String(value));
    if (Number.isInteger(n) && n >= 1) return n;
    invalidValue(label, value);
    return undefined;
  };

  /** The row wrapping of a `row`/`column` frame (v4); without `wrap` (or `none`) the other three keys do not apply. */
  const wrapOf = (
    spec: LayoutSpec,
  ): Pick<FrameLayout, 'wrap' | 'lineGap' | 'maxPerLine' | 'maxLines' | 'alignLines'> => {
    const none = { wrap: 'none', lineGap: 0 } as const;
    if (original.formatVersion < 4) return none;
    const wrap = checked(spec.wrap, LAYOUT_WRAPS, 'none', 'layout.wrap');
    if (wrap === 'none') return none;
    return {
      wrap,
      lineGap: Math.max(0, num(spec.lineGap, 0)),
      maxPerLine: countOf(spec.maxPerLine, 'layout.maxPerLine'),
      maxLines: countOf(spec.maxLines, 'layout.maxLines'),
      ...alignLinesOf(spec),
    };
  };

  /** The v5 keys (`alignLines`, `justifyTracks`): one of the six `justify` values; `start` is the same as no key. */
  const spreadOf = (
    expr: Expr<LayoutJustify> | undefined,
    label: string,
  ): LayoutJustify | undefined => {
    if (expr === undefined || original.formatVersion < COMPONENT_FORMAT_VERSION_LAYOUT)
      return undefined;
    const value = checked(expr, LAYOUT_JUSTIFIES, 'start', label);
    return value === 'start' ? undefined : value;
  };

  const alignLinesOf = (spec: LayoutSpec): { alignLines?: LayoutJustify } => {
    const align = spreadOf(spec.alignLines, 'layout.alignLines');
    return align === undefined ? {} : { alignLines: align };
  };

  /** The `none` layout: `align` (vertical) and `justify` (horizontal) only apply in formatVersion 4. */
  const noneLayoutOf = (spec: LayoutSpec | undefined): FrameLayout => {
    if (!spec || original.formatVersion < 4) return NONE_LAYOUT;
    if (spec.align === undefined && spec.justify === undefined) return NONE_LAYOUT;
    return {
      ...NONE_LAYOUT,
      align: checked(spec.align, NONE_ALIGNS, 'start', 'layout.align'),
      justify: checked(spec.justify, NONE_JUSTIFIES, 'start', 'layout.justify'),
    };
  };

  /**
   * A grid track: `columns`/`rows` take an integer or a track list (v4); an invalid value falls to
   * a single track (`columns: 1`, `rows: 1`) with the warning.
   */
  const trackOf = (entry: (typeof TRACK_KEYS)[number], value: unknown): GridTracks => {
    const list = entry.field === 'count' ? parseTrackList(value) : undefined;
    if (list !== undefined) return { count: list.length, list, vertical: entry.vertical };
    const valid = validTrack(entry.field, value);
    if (valid !== undefined) return { [entry.field]: valid, vertical: entry.vertical };
    invalidValue(`layout.${entry.key}`, value);
    return { count: 1, vertical: entry.vertical };
  };

  /**
   * The grid tracks: the first of the four keys that has a value (`columns` and `minColumnWidth`
   * by expression choose `Fixed` or `Adaptive` through a field); with no value in any, the first
   * present one (invalid: a single track, with the warning); no key = one column.
   */
  const gridTracksOf = (spec: LayoutSpec): GridTracks => {
    const present = TRACK_KEYS.filter(
      (entry) =>
        spec[entry.key] !== undefined &&
        (entry.field !== 'fixed' ||
          original.formatVersion >= COMPONENT_FORMAT_VERSION_LAYOUT),
    ).map((entry) => ({
      entry,
      value: ev<unknown>(spec[entry.key] as Expr<unknown>, undefined),
    }));
    const chosen = present.find((p) => !isTrackAbsent(p.value)) ?? present[0];
    return chosen ? trackOf(chosen.entry, chosen.value) : { count: 1, vertical: true };
  };

  /** The `grid` layout: `justify` is the tracks' axis and `align` the rows' (only the four values). */
  const gridLayoutOf = (spec: LayoutSpec): FrameLayout => ({
    dir: 'ltr',
    kind: 'grid',
    main: null,
    gap: Math.max(0, num(spec.gap, 0)),
    pad: paddingOf(spec.padding),
    align: checked(spec.align, NONE_ALIGNS, 'start', 'layout.align'),
    justify: checked(spec.justify, NONE_JUSTIFIES, 'start', 'layout.justify'),
    reverse: bool(spec.reverse, false),
    wrap: 'none',
    lineGap: Math.max(0, num(spec.lineGap, 0)),
    grid: gridExtrasOf(spec, gridTracksOf(spec)),
  });

  /** `justifyTracks` and `reverseLines` (v5) joined to the tracks. */
  const gridExtrasOf = (spec: LayoutSpec, tracks: GridTracks): GridTracks => {
    const justify = spreadOf(spec.justifyTracks, 'layout.justifyTracks');
    const reverse =
      original.formatVersion >= COMPONENT_FORMAT_VERSION_LAYOUT &&
      bool(spec.reverseLines, false);
    return {
      ...tracks,
      ...(justify === undefined ? {} : { justify }),
      ...(reverse ? { reverseLines: true } : {}),
    };
  };

  /** The `row`/`column` gap: a negative one overlaps the children from formatVersion 4; before it counts as 0, and the grid always does. */
  const flowGapOf = (expr: Expr<number> | undefined): number => {
    const gap = num(expr, 0);
    return original.formatVersion >= 4 ? gap : Math.max(0, gap);
  };

  /** The frame's layout without the direction (`dir` ltr); `layoutOf` puts the node's effective one. */
  const layoutBase = (frame: FrameTemplate): FrameLayout => {
    const spec = frame.layout;
    const kind = checked(spec?.type, LAYOUT_TYPES, 'none', 'layout.type');
    if (!spec || kind === 'none') return noneLayoutOf(spec);
    if (kind === 'grid') return gridLayoutOf(spec);
    return {
      dir: 'ltr',
      kind,
      main: kind === 'row' ? 'w' : 'h',
      gap: flowGapOf(spec.gap),
      pad: paddingOf(spec.padding),
      align: checked(spec.align, alignsFor(kind), 'start', 'layout.align'),
      justify: checked(spec.justify, LAYOUT_JUSTIFIES, 'start', 'layout.justify'),
      reverse: bool(spec.reverse, false),
      ...wrapOf(spec),
    };
  };

  const layoutOf = (frame: FrameTemplate): FrameLayout => {
    const layout = layoutBase(frame);
    const dir = dirOf(frame);
    return layout.dir === dir ? layout : { ...layout, dir };
  };

  const visibleKids = (frame: FrameTemplate): Kid[] =>
    (frame.children ?? [])
      .map((node, index) => ({ node, index }))
      .filter((kid) => isVisible(kid.node));

  /** Is the child out of the flow (`position: "absolute"` in a `row`, `column` or `grid`; in `none` it changes nothing)? */
  const isAbsolute = (kid: Kid, layout: FrameLayout): boolean =>
    layout.kind !== 'none' && kid.node.position === 'absolute';

  /** The children that take part in the flow: the absolute ones leave it (decision 6 of #2913). */
  const flowKids = (kids: readonly Kid[], layout: FrameLayout): Kid[] =>
    kids.filter((kid) => !isAbsolute(kid, layout));

  /**
   * The absolute children of a frame, sized and placed like the children of a `none` frame of the
   * parent's whole box (no padding), once the parent's size is known; the flow's placements and
   * theirs come back in the template order.
   */
  const withAbsolute = (
    frame: FrameTemplate,
    layout: FrameLayout,
    kids: readonly Kid[],
    flow: Plan,
  ): Plan => {
    const absolute = kids.filter((kid) => isAbsolute(kid, layout));
    if (absolute.length === 0) return flow;
    const box: FrameLayout = { ...NONE_LAYOUT, dir: layout.dir };
    const widths = resolveAxis(frame, box, absolute, 'w', whole(flow.w), null);
    const heights = resolveAxis(frame, box, absolute, 'h', whole(flow.h), widths);
    const xs = positionAxis(box, absolute, 'w', widths, flow.w);
    const ys = positionAxis(box, absolute, 'h', heights, flow.h);
    const placed = absolute.map((kid, i): Placement => ({
      kid,
      x: xs[i] ?? 0,
      y: ys[i] ?? 0,
      w: widths[i] ?? 0,
      h: heights[i] ?? 0,
      absolute: true,
    }));
    return {
      ...flow,
      placements: [...flow.placements, ...placed].sort(
        (a, b) => a.kid.index - b.kid.index,
      ),
    };
  };

  const planCache = new Map<FrameTemplate, Map<string, Plan>>();

  /** Does the `hug` text have a `maxWidth` smaller than its natural width (will the width be cut)? */
  const isCutByMax = (node: TextTemplate): boolean => {
    const { max } = limitOf(node, 'w');
    return Number.isFinite(max) && measureText(node).width > max + EPS;
  };

  const textHeight = (node: TextTemplate, otherSize: number | undefined): number => {
    const spec = specOf(node, 'w');
    const hug = spec === 'hug' || spec === 'max-content';
    // A `hug` text wraps only where its single line does not fit the width it was given.
    const wraps =
      otherSize !== undefined &&
      otherSize < measureText(node).width - WRAP_SLACK &&
      spec !== 'max-content';
    const wrap =
      hug && !wraps && !(otherSize !== undefined && isCutByMax(node))
        ? undefined
        : otherSize;
    return paddedTextHeight(node, measureText(node, wrap).height, wrap);
  };

  /**
   * A text's width within `space` (rule item 2 of #5491, decision 30): its single line when that
   * fits, else `min(single line, space)` once it wraps; a word wider than the space keeps its width.
   */
  const textWidthWithin = (node: TextTemplate, space: number | null): number => {
    const single = measureText(node).width;
    if (space === null || single <= space + WRAP_SLACK) return single;
    // Remembered per node: every pass of a wrapping text asks for its widest word again.
    return Math.max(space, intrinsicWidth(node, 'min-content'));
  };

  const frameHug = (
    node: FrameTemplate,
    axis: Axis,
    otherSize: number | undefined,
    bound: number | null,
  ): number =>
    axis === 'w'
      ? planFrame(node, null, null, { w: bound, h: null }).w
      : planFrame(node, otherSize ?? null, null, { w: null, h: bound }).h;

  /** Only an empty slot with a `fallback` has something to measure (a filled one is 0, as always). */
  const slotHug = (
    node: SlotTemplate,
    axis: Axis,
    otherSize: number | undefined,
  ): number => (slotFilled(node) ? 0 : (fallbackSize(node, axis, otherSize) ?? 0));

  /**
   * Size of a node's content on one axis (`otherSize`: the already resolved width, for the
   * height; `bound`: the available limit on the axis, to measure frames with `fill` children).
   */
  const hugSize = (
    node: TemplateNode,
    axis: Axis,
    otherSize: number | undefined,
    bound: number | null,
  ): number => {
    switch (node.type) {
      case 'text':
        return axis === 'w' ? textWidthWithin(node, bound) : textHeight(node, otherSize);
      case 'frame':
        return frameHug(node, axis, otherSize, bound);
      case 'path':
        return node.viewBox[axis === 'w' ? 0 : 1];
      case 'icon':
        return iconBox(node)[axis === 'w' ? 0 : 1];
      case 'slot':
        return slotHug(node, axis, otherSize);
      case 'component':
        return componentHug(node, axis, otherSize);
      default:
        return 0;
    }
  };

  /** What a `fill` child asks of the parent being measured: what it would hug, up to the limit. */
  const fillContribution = (
    node: TemplateNode,
    axis: Axis,
    bound: number,
    otherSize: number | undefined,
  ): number => {
    const natural =
      node.type === 'text' && axis === 'w'
        ? textWidthWithin(node, bound)
        : hugSize(node, axis, otherSize, bound);
    return Math.min(bound, Math.max(0, natural));
  };

  const hasAnchor = (anchors: ResolvedAnchors): boolean =>
    anchors.center || anchors.start !== undefined || anchors.end !== undefined;

  const isStretchAnchored = (anchors: ResolvedAnchors | undefined): boolean =>
    anchors !== undefined &&
    !anchors.center &&
    anchors.start !== undefined &&
    anchors.end !== undefined;

  /** Anchors on both sides stretch the child between them (with the parent already measured). */
  const anchoredSize = (
    anchors: ResolvedAnchors | undefined,
    content: number | null,
  ): number | undefined =>
    isStretchAnchored(anchors) && content !== null
      ? Math.max(0, content - (anchors?.start ?? 0) - (anchors?.end ?? 0))
      : undefined;

  /** The slot's own `slotContent` entry (the map's by `slotKey`, or the single size), if it has one. */
  const slotContentOf = (node: SlotTemplate): SlotSize | undefined => {
    const given = options.slotContent;
    if (given === undefined) return undefined;
    return 'get' in given ? given.get(slotKey(node)) : given;
  };

  /** Does the slot hold child markings (then its `fallback` is neither measured nor drawn)? */
  const slotFilled = (node: SlotTemplate): boolean =>
    slotContentOf(node) !== undefined || options.filledSlots?.has(slotKey(node)) === true;

  /**
   * The slot's default content as a component of its own: a `none` frame, with the slot's box, that
   * holds the `fallback`. Instantiated apart, it brings along the tokens, the repeats, the directions
   * and the whole layout engine, and the `fallback` gets the size rules of a child of a `none` parent
   * (`fill` by default, `hug`, `px`, anchors).
   */
  const fallbackComponent = (node: SlotTemplate): ComponentFile | undefined =>
    node.fallback === undefined
      ? undefined
      : {
          ...original,
          template: {
            type: 'frame',
            layout: { type: 'none' },
            clip: false,
            children: [node.fallback],
          },
        };

  /** The options the default content is instantiated with: the instance's, without the slots' sizes. */
  const fallbackOptions = (node: SlotTemplate, idPath: string): InstantiateOptions => {
    const rest: { -readonly [K in keyof InstantiateOptions]: InstantiateOptions[K] } = {
      ...callerOptions,
    };
    delete rest.slotContent;
    delete rest.filledSlots;
    const pin = pinHere(node);
    return {
      ...rest,
      idPrefix: `${prefix}/${idPath}/fallback`,
      direction: dirOf(node),
      // The `fallback` sits inside the frames pinned around the slot: it draws in their selection.
      ...(pin === undefined || pin === options.drawingPin
        ? {}
        : { drawingPin: pin, tokens: tablesFor(pin) }),
    };
  };

  const fallbackMeasures = new Map<SlotTemplate, Map<string, number>>();

  /**
   * The default content's size on `axis` (the other axis is `otherSize`, or hug), or `undefined` when
   * the slot has no `fallback`. A `fallback` that is not visible measures 0.
   */
  const fallbackSize = (
    node: SlotTemplate,
    axis: Axis,
    otherSize: number | undefined,
  ): number | undefined => {
    const wrapper = fallbackComponent(node);
    if (wrapper === undefined) return undefined;
    let perSlot = fallbackMeasures.get(node);
    if (perSlot === undefined) {
      perSlot = new Map();
      fallbackMeasures.set(node, perSlot);
    }
    const key = `${axis}:${otherSize ?? ''}`;
    const known = perSlot.get(key);
    if (known !== undefined) return known;
    const other = otherSize ?? null;
    const given = {
      width: axis === 'w' ? null : other,
      height: axis === 'h' ? null : other,
    };
    const measured = measureComponent(
      wrapper,
      sourceValues,
      given,
      fallbackOptions(node, 'm'),
    );
    const size = measured[axis === 'w' ? 'width' : 'height'];
    perSlot.set(key, size);
    return size;
  };

  // --- `component` node (decisions 3 to 9 of #2093) ----------------------------------------

  /** The inner component of a node with the values the node gives it, or `undefined` (unavailable). */
  interface ComponentPlan {
    readonly component: ComponentFile;
    readonly values: FieldValues;
  }

  const componentDepth = nestingDepthOf(options);

  /** The value of an inner field from what the node's expression evaluated to. */
  const innerFieldValue = (value: unknown): FieldValue => {
    if (typeof value === 'string' || typeof value === 'number') return value;
    if (typeof value === 'boolean') return String(value);
    if (Array.isArray(value)) return value as FieldValue;
    // An `object` field takes the whole object (`{ "$field": "variant" }`).
    return typeof value === 'object' && value !== null ? (value as FieldObject) : null;
  };

  /** The values of a `provide` (a node's or a frame's) evaluated in the outer scope: text or a finite number; nothing else offers. */
  const offeredBy = (
    provide: Readonly<Record<string, unknown>> | undefined,
  ): ProvidedValues | undefined => {
    if (provide === undefined) return undefined;
    const out: Record<string, string | number> = {};
    for (const [name, expr] of Object.entries(provide)) {
      const value = ev<unknown>(expr as Expr<unknown>, undefined);
      if (typeof value === 'number' && Number.isFinite(value)) out[name] = value;
      else if (typeof value === 'string' && value.trim() !== '') out[name] = value;
    }
    return Object.keys(out).length === 0 ? undefined : out;
  };

  /** The `component` nodes' enclosing frames that offer (decision 7 of #3286), by node. */
  const enclosing = enclosingProvides(component.template);

  /** What a node's inner drawing receives: the color scope (`$provided`) and the in-drawing one (`inherit`). */
  interface InnerScopes {
    readonly provided: ProvidedValues;
    readonly drawing: ProvidedValues;
  }

  const innerScopes = new Map<ComponentNodeTemplate, InnerScopes>();

  /**
   * What the node's inner drawing receives (decisions 7 and 8 of #3286). `$provided` (color): the scope the
   * outer instance received, then the enclosing frames' `provide` (the outermost first), then the node's own.
   * `inherit` (any field): the same chain, but starting from the in-drawing scope the outer instance received,
   * which never holds what a slot or an ancestor marking offers. The nearest wins, name by name. One value per
   * node: the engine's values do not change.
   */
  const scopesOf = (node: ComponentNodeTemplate): InnerScopes => {
    const known = innerScopes.get(node);
    if (known !== undefined) return known;
    let provided = options.provided ?? {};
    let drawing = options.inDrawing ?? {};
    const offered = [
      ...(enclosing.get(node) ?? []).map((frame) => offeredBy(frame.provide)),
      offeredBy(node.provide),
    ];
    for (const values of offered) {
      provided = extendProvided(provided, colorOffers(values));
      drawing = extendProvided(drawing, values);
    }
    const scopes = { provided, drawing };
    innerScopes.set(node, scopes);
    return scopes;
  };

  const innerScope = (node: ComponentNodeTemplate): ProvidedValues =>
    scopesOf(node).provided;

  /**
   * The field's value from the in-drawing scope (`inherit`, decision 5 of #3286): when the inner component maps
   * the field to a name that the scope has. The value must fit the field's type (`fitInherited`, decision 7 of
   * #2405); one that does not is not taken (the field goes on to its default) and the engine warns. A `table`
   * or `ref` field never inherits.
   */
  const inheritedValue = (
    node: ComponentNodeTemplate,
    entry: ResolvedComponent,
    spec: ResolvedComponentField,
  ): FieldValue | undefined => {
    const mapped = entry.component.inherit;
    if (
      mapped === undefined ||
      spec.type === 'table' ||
      spec.type === 'ref' ||
      spec.type === 'object'
    )
      return undefined;
    if (!Object.hasOwn(mapped, spec.key)) return undefined;
    const scope = scopesOf(node).drawing;
    const name = mapped[spec.key] as string;
    if (!Object.hasOwn(scope, name)) return undefined;
    const offered = scope[name] as string | number;
    const fitted = fitInherited(spec, offered);
    if (fitted === undefined)
      warn('engine.inheritedMismatch', {
        key: spec.key,
        kind: spec.type,
        typeId: entry.component.id,
        value: offered,
      });
    return fitted;
  };

  /**
   * The inner type's fields: the key in the node's `values` (outer scope; even when it evaluates empty), else
   * what the component's `inherit` takes from the in-drawing scope, else the type's `default`, else empty.
   */
  const componentValues = (
    node: ComponentNodeTemplate,
    entry: ResolvedComponent,
  ): FieldValues => {
    const given = node.values ?? {};
    const out: Record<string, FieldValue> = {};
    for (const spec of entry.fields) {
      out[spec.key] = Object.hasOwn(given, spec.key)
        ? innerFieldValue(ev<unknown>(given[spec.key] as Expr<unknown>, null))
        : (inheritedValue(node, entry, spec) ??
          spec.default ??
          (spec.type === 'table' ? [] : null));
    }
    return out;
  };

  /** The plans per node and resolved id (instance swap: the same node can draw another type once a field changes). */
  const componentPlans = new Map<
    ComponentNodeTemplate,
    Map<string, ComponentPlan | null>
  >();

  /**
   * The type id the node draws now: its literal `id`, or the expression evaluated in the node's scope
   * (the row's inside a `repeat`). Empty (`''`) when the choice is empty: `null`, `""`, a `$switch`
   * without a matching case and without `default`, or a false `$if` without `else`.
   */
  const componentTypeId = (node: ComponentNodeTemplate): string => {
    if (typeof node.id === 'string') return node.id;
    const value = ev<unknown>(node.id as Expr<unknown>, null);
    if (value === null || value === undefined) return '';
    return typeof value === 'string' ? value : String(value);
  };

  /** An empty choice: the node is not visible, takes no space and warns nothing (decision 4 of #3132). */
  const componentIdEmpty = (node: ComponentNodeTemplate): boolean =>
    componentTypeId(node) === '';

  /** The plans of one node, by resolved id. */
  const plansOf = (node: ComponentNodeTemplate): Map<string, ComponentPlan | null> => {
    let byId = componentPlans.get(node);
    if (byId === undefined) {
      byId = new Map();
      componentPlans.set(node, byId);
    }
    return byId;
  };

  /** The attached inner component of a type id; none past the nesting limit. */
  const attachedComponent = (id: string): ResolvedComponent | undefined => {
    const resolved = original.resolvedComponents;
    if (componentDepth >= MAX_COMPONENT_DEPTH || resolved === undefined) return undefined;
    return Object.hasOwn(resolved, id) ? resolved[id] : undefined;
  };

  /** The node's inner component; one that is not available warns once and draws nothing. */
  const componentPlan = (node: ComponentNodeTemplate): ComponentPlan | undefined => {
    const id = componentTypeId(node);
    if (id === '') return undefined;
    const byId = plansOf(node);
    const known = byId.get(id);
    if (known !== undefined) return known ?? undefined;
    const entry = attachedComponent(id);
    if (entry === undefined) warn('engine.componentUnavailable', { id });
    const plan =
      entry === undefined
        ? null
        : { component: entry.component, values: componentValues(node, entry) };
    byId.set(id, plan);
    return plan ?? undefined;
  };

  const { nestedMemo } = withNestedMemo(options);

  /**
   * The drawing mode the node pins on its inner drawing: each axis of `drawingMode` with the entry it evaluates to
   * in the node's scope (the row's inside a `repeat`). An empty or non-text result pins nothing on that axis.
   */
  const pinsOf = new Map<ComponentNodeTemplate, TokenSelection | undefined>();
  const nodePin = (node: ComponentNodeTemplate): TokenSelection | undefined => {
    if (node.drawingMode === undefined) return undefined;
    if (pinsOf.has(node)) return pinsOf.get(node);
    const pin: Record<string, string> = {};
    for (const [axis, expr] of Object.entries(node.drawingMode)) {
      const entry = typeof expr === 'string' ? expr : ev<unknown>(expr, null);
      if (typeof entry === 'string' && entry !== '') pin[axis] = entry;
    }
    const result = Object.keys(pin).length === 0 ? undefined : pin;
    pinsOf.set(node, result);
    return result;
  };

  /** The shared table of the space's selection with `pin` on top (the space's own when nothing is pinned). */
  const tablesFor = (pin: TokenSelection | undefined): ResolvedTokens =>
    pin === undefined ? tokens : (original.tokenTables?.pinned(tokens, pin) ?? tokens);

  /** The pin where a node sits: the frames pinned around it, on top of the instance's (none = nothing pinned). */
  const pinHere = (node: object): TokenSelection | undefined =>
    pinAt(framePins, node, options.drawingPin);

  /** The pin the node's inner drawing draws in: the pin where the node sits, with the node's own on top. */
  const innerPins = new Map<ComponentNodeTemplate, TokenSelection | undefined>();
  const innerPin = (node: ComponentNodeTemplate): TokenSelection | undefined => {
    if (innerPins.has(node)) return innerPins.get(node);
    const own = nodePin(node);
    const here = pinHere(node);
    const pin = own === undefined ? here : { ...here, ...own };
    innerPins.set(node, pin);
    return pin;
  };

  /** The tokens the node's inner drawing reads: the ones of the space's selection with `innerPin` on top. */
  const innerTokens = (node: ComponentNodeTemplate): ResolvedTokens =>
    tablesFor(innerPin(node));

  /** The options the inner component is instantiated with: the outer's scope, one level deeper, in its own ids. */
  const componentOptions = (
    node: ComponentNodeTemplate,
    idPath: string,
  ): InstantiateOptions => {
    // The inner component reads its own icon set (with the project's packs), never the outer's.
    const icons = withIconPacks(
      componentPlan(node)?.component.resolvedIcons,
      options.iconPacks ?? [],
    );
    const drawingPin = innerPin(node);
    return {
      measure: options.measure,
      idPrefix: `${prefix}/${idPath}/component`,
      tokens: innerTokens(node),
      ...(drawingPin === undefined ? {} : { drawingPin }),
      ...(icons === undefined ? {} : { icons }),
      ...(options.iconPacks === undefined ? {} : { iconPacks: options.iconPacks }),
      provided: innerScope(node),
      inDrawing: scopesOf(node).drawing,
      ...(options.tokenNamed === undefined ? {} : { tokenNamed: options.tokenNamed }),
      direction: dirOf(node),
      ...(options.container === undefined ? {} : { container: options.container }),
      ...(options.style === undefined ? {} : { style: options.style }),
      nestingDepth: componentDepth + 1,
      nestedMemo,
      ...(options.reportIntended === true ? { reportIntended: true } : {}),
    };
  };

  /** An absent axis of the node: the inner `sizing` on it (with the inner values), else the inner `size`. */
  const componentAxisSpec = (node: ComponentNodeTemplate, axis: Axis): SizeSpec => {
    const plan = componentPlan(node);
    if (plan === undefined) return 'fill';
    // The inner `sizing` reads what the inner drawing reads: the direction and `$provided` (frames' and node `provide` included).
    const resolved = resolveSizing(
      plan.component,
      {
        ...plan.values,
        [DIRECTION_FIELD]: dirOf(node),
        ...containerFieldValues(options.container),
        ...styleFieldValues(options.style),
        ...providedFields(innerScope(node)),
      },
      innerTokens(node),
    );
    for (const message of resolved.messages)
      warn(message.code as ModelMessageTemplateCode, message.params);
    return resolved[axis === 'w' ? 'width' : 'height'].spec;
  };

  /** The inner `minSize` on an axis: a floor for the node's size. */
  const componentFloor = (node: ComponentNodeTemplate, axis: Axis): number => {
    const min = componentPlan(node)?.component.minSize;
    return min === undefined ? 0 : min[axis === 'w' ? 'width' : 'height'];
  };

  const measureOptions = new Map<ComponentNodeTemplate, InstantiateOptions>();

  /**
   * A measure of the node's inner component (`what`, with its box), computed once per top-level call:
   * every nested engine reads the same `nestedMemo`.
   */
  const rememberedMeasure = (
    node: ComponentNodeTemplate,
    plan: ComponentPlan,
    what: string,
    compute: (inner: InstantiateOptions) => number | null,
  ): number | null => {
    let inner = measureOptions.get(node);
    if (inner === undefined) {
      inner = componentOptions(node, 'm');
      measureOptions.set(node, inner);
    }
    const key = nestedKey(nestedMemo, plan.component, plan.values, inner, what);
    const known = nestedMemo.results.get(key);
    if (known !== undefined || nestedMemo.results.has(key)) return known ?? null;
    const result = compute(inner);
    nestedMemo.results.set(key, result);
    return result;
  };

  /** The inner drawing's size on `axis` (the other axis is `otherSize`, or hug). */
  const componentHug = (
    node: ComponentNodeTemplate,
    axis: Axis,
    otherSize: number | undefined,
  ): number => {
    const plan = componentPlan(node);
    if (plan === undefined) return 0;
    const other = otherSize ?? null;
    const size = rememberedMeasure(
      node,
      plan,
      `hug:${axis}:${otherSize ?? ''}`,
      (inner) => {
        const measured = measureComponent(
          plan.component,
          plan.values,
          { width: axis === 'w' ? null : other, height: axis === 'h' ? null : other },
          inner,
        );
        return measured[axis === 'w' ? 'width' : 'height'];
      },
    );
    return size ?? 0;
  };

  const componentIntrinsicWidth = (
    node: ComponentNodeTemplate,
    mode: IntrinsicSize,
  ): number => {
    const plan = componentPlan(node);
    if (plan === undefined) return 0;
    const width = rememberedMeasure(
      node,
      plan,
      `intrinsic:${mode}`,
      (inner) =>
        measureComponent(
          plan.component,
          plan.values,
          { width: mode, height: null },
          inner,
        ).width,
    );
    return width ?? 0;
  };

  /** The inner component's first baseline in a `w` × `h` box: the node's baseline. */
  const componentBaseline = (
    node: ComponentNodeTemplate,
    w: number,
    h: number,
  ): number | undefined => {
    const plan = componentPlan(node);
    if (plan === undefined) return undefined;
    const baseline = rememberedMeasure(
      node,
      plan,
      `baseline:${w}x${h}`,
      (inner) =>
        firstBaselineOf(
          plan.component,
          plan.values,
          { x: 0, y: 0, width: w, height: h },
          inner,
        ) ?? null,
    );
    return baseline ?? undefined;
  };

  /** A `slot` node's content size on an axis: its children's, or (empty) its default content's. */
  const slotInner = (node: TemplateNode, axis: Axis): number | undefined => {
    if (node.type !== 'slot') return undefined;
    const given = slotContentOf(node);
    if (given !== undefined) return given[axis === 'w' ? 'width' : 'height'];
    return slotFilled(node) ? undefined : fallbackSize(node, axis, undefined);
  };

  /** A `slot` node with content: the size of the arranged children or of the default content (see the top of the file). */
  const slotSize = (
    node: TemplateNode,
    spec: SizeSpec,
    axis: Axis,
    content: number | null,
    anchors: ResolvedAnchors | undefined,
  ): number | undefined => {
    const inner = slotInner(node, axis);
    if (inner === undefined) return undefined;
    const takesContent =
      spec === 'hug' ||
      isIntrinsicSize(spec) ||
      (content === null && (spec === 'fill' || isStretchAnchored(anchors)));
    return takesContent ? Math.max(0, inner) : undefined;
  };

  /** The grid tracks' axis: the width in a vertical grid, the height in a horizontal one. */
  const trackAxisOf = (layout: FrameLayout): Axis =>
    layout.grid?.vertical === false ? 'h' : 'w';

  /** Does the `hug` child stretch on the axis? In `row`/`column`, on the cross one; in `none`, with no anchor on that axis. */
  const stretchesKid = (
    layout: FrameLayout,
    axis: Axis,
    anchors: ResolvedAnchors | undefined,
  ): boolean => {
    if (layout.kind === 'grid')
      return (axis === trackAxisOf(layout) ? layout.justify : layout.align) === 'stretch';
    if (layout.kind !== 'none') return layout.main !== axis && layout.align === 'stretch';
    const free = anchors === undefined || !hasAnchor(anchors);
    return free && (axis === 'h' ? layout.align : layout.justify) === 'stretch';
  };

  const hugKid = (
    node: TemplateNode,
    axis: Axis,
    space: AxisSpace,
    otherSize: number | undefined,
    layout: FrameLayout,
    anchors: ResolvedAnchors | undefined,
  ): number => {
    const stretched = stretchesKid(layout, axis, anchors);
    if (stretched && space.content !== null) return space.content;
    return Math.max(
      0,
      hugSize(node, axis, otherSize, space.limit ?? space.content ?? space.bound),
    );
  };

  const fillKid = (
    node: TemplateNode,
    axis: Axis,
    space: AxisSpace,
    otherSize: number | undefined,
    anchors: ResolvedAnchors | undefined,
  ): number => {
    const edge = (anchors?.start ?? 0) + (anchors?.end ?? 0);
    if (space.content !== null) return Math.max(0, space.content - edge);
    // Hug parent without a limit: the `fill` child (or one stretched by anchors) asks for what it would hug, not 0.
    if (space.bound === null) return Math.max(0, hugSize(node, axis, otherSize, null));
    return fillContribution(node, axis, Math.max(0, space.bound - edge), otherSize);
  };

  const percentKid = (spec: SizeSpec, space: AxisSpace): number => {
    const percent = parseFloat(String(spec));
    const base = space.content ?? space.bound;
    return base === null || !Number.isFinite(percent) ? 0 : (base * percent) / 100;
  };

  // --- intrinsic measure (`min-content` and `max-content`, decisions 17 and 18 of #1078) --------

  /**
   * The `min-content` of text without `runs`: the widest word, measured without `maxWidth` and
   * without the cut of `maxLines` and `ellipsis` (which only apply in the box). With `wrap: none`
   * the text does not wrap: it is the widest line. Repeated words come back from the measurer's
   * cache (`withMeasureMemo`).
   */
  const plainMinContent = (node: TextTemplate): number => {
    const styled = smallestFont(node);
    if (styled.wrap === 'none')
      return fitMode(node) === 'shrink'
        ? options.measure(plainText(node), styled).width
        : measureText(node).width;
    // The font without the box's cut (`maxLines`, `ellipsis`): each word is measured whole.
    const font: MeasureFont = { ...styled, maxLines: undefined, ellipsis: undefined };
    return plainText(node)
      .split(/[ \t\n]+/)
      .reduce(
        (widest, word) =>
          word === '' ? widest : Math.max(widest, options.measure(word, font).width),
        0,
      );
  };

  /** The widest unwrapped line, at `font.size` (a `fit` text only shrinks inside the box it gets). */
  const maxContentWidth = (node: TextTemplate): number =>
    fitMode(node) === 'shrink'
      ? options.measure(plainText(node), textFont(node)).width
      : measureText(node).width;

  /** The text's intrinsic width: `max-content` the widest unwrapped line, `min-content` the widest word. */
  const textIntrinsic = (node: TextTemplate, mode: IntrinsicSize): number => {
    if (mode === 'max-content') return maxContentWidth(node);
    if (node.runs === undefined) return plainMinContent(node);
    const font = textFont(node);
    return minContentRuns(
      richRuns(node, font).runs,
      richBase(node, font),
      options.measure,
    );
  };

  /**
   * How much a child of `layout` contributes to the intrinsic width of the parent measured in
   * `mode`: the px, its own `min`/`max-content`, the parent's (`fill`, `hug`) or 0 (`%`), within
   * the child's limits; in `none`, plus the anchors (also the child stretched by them: as in
   * `hug`, without a measured parent it takes its natural size).
   */
  const kidIntrinsic = (kid: Kid, layout: FrameLayout, mode: IntrinsicSize): number => {
    const { node } = kid;
    const spec = specOf(node, 'w');
    const anchors = layout.kind === 'none' ? anchorsOf(node, 'w', layout.dir) : undefined;
    const natural = (): number => {
      if (typeof spec === 'number') return spec;
      if (spec === 'fill' || spec === 'hug') return intrinsicWidth(node, mode);
      return isIntrinsicSize(spec) ? intrinsicWidth(node, spec) : 0;
    };
    const size = clampSize(node, 'w', natural());
    if (anchors === undefined || anchors.center) return size;
    return (anchors.start ?? 0) + size + (anchors.end ?? 0);
  };

  /** The intrinsic width of a grid: `n` equal tracks of the largest cell, or the flow lines summed (horizontal grid). */
  const gridIntrinsic = (
    layout: FrameLayout,
    kids: readonly Kid[],
    mode: IntrinsicSize,
  ): number => {
    const ordered = layout.reverse ? [...kids].reverse() : kids;
    const parts = ordered.map((kid) => kidIntrinsic(kid, layout, mode));
    const tracks = layout.grid ?? { vertical: true };
    const spans = ordered.map((kid) => spanOf(kid.node));
    if (trackAxisOf(layout) === 'h') {
      // Horizontal grid: the width sums the flow lines (each has its own largest child).
      const placed = placeCells(spans, tracks.count ?? 1);
      const extents = lineExtents(placed.cells, placed.lines, parts);
      return stackLines(extents, layout.lineGap, false).total;
    }
    // Fixed columns: `columns`. Adaptive: a single one in `min-content`, all on one line in `max-content`.
    const count =
      tracks.count ??
      (mode === 'min-content' ? 1 : spans.reduce((sum, span) => sum + span, 0));
    const { cells } = placeCells(spans, count);
    const track =
      tracks.fixed ??
      Math.max(
        maxCellOf(cells, parts, layout.gap),
        mode === 'min-content' ? (tracks.min ?? 0) : 0,
      );
    return Math.max(1, count) * track + layout.gap * Math.max(0, count - 1);
  };

  /** The intrinsic width of a frame, padding included (see "Sizing" in `docs/COMPONENT-FORMAT.md`). */
  const frameIntrinsic = (frame: FrameTemplate, mode: IntrinsicSize): number => {
    const layout = layoutOf(frame);
    const kids = flowKids(visibleKids(frame), layout);
    const padding = padAxis(layout, 'w');
    if (kids.length === 0) return padding;
    if (layout.kind === 'grid') return gridIntrinsic(layout, kids, mode) + padding;
    const parts = kids.map((kid) => kidIntrinsic(kid, layout, mode));
    // Only `row` sums; `row` with `wrap` sums in `max-content` (a single line) and takes the largest in `min-content`.
    const sums =
      layout.kind === 'row' && (layout.wrap === 'none' || mode === 'max-content');
    // `ignorePadding`: a row's ends lose their padding; a column's child takes its cross padding off its own part.
    if (sums)
      return flowExtent(parts, layout.gap) + padAxis(withMainBleed(layout, kids), 'w');
    const bleeds = crossBleeds(layout, kids, 'w');
    // Not floored at 0 per child: `hugTotal` takes the same largest `size - bleed`, so the three sizings agree.
    const total = Math.max(...parts.map((part, i) => part - bleedTotal(bleeds?.[i])));
    return total + padding;
  };

  const intrinsicMemo = new Map<TemplateNode, Partial<Record<IntrinsicSize, number>>>();

  const computeIntrinsicWidth = (node: TemplateNode, mode: IntrinsicSize): number => {
    switch (node.type) {
      case 'text':
        return textIntrinsic(node, mode);
      case 'frame':
        return frameIntrinsic(node, mode);
      case 'slot':
        return Math.max(0, slotContentOf(node)?.width ?? slotInner(node, 'w') ?? 0);
      case 'path':
        return node.viewBox[0];
      case 'icon':
        return iconBox(node)[0];
      case 'component':
        return componentIntrinsicWidth(node, mode);
      default:
        return 0;
    }
  };

  /**
   * A node's width measured in `mode`, without a space limit (the node's own `min`/`max` is
   * applied by the parent). Remembered per node and mode (`intrinsicMemo`): the nested grid and
   * row do not re-measure the subtree on every pass.
   */
  const intrinsicWidth = (node: TemplateNode, mode: IntrinsicSize): number => {
    let perNode = intrinsicMemo.get(node);
    if (!perNode) {
      perNode = {};
      intrinsicMemo.set(node, perNode);
    }
    return (perNode[mode] ??= computeIntrinsicWidth(node, mode));
  };

  /** The size of a `min-content`/`max-content` child: the intrinsic width; the height is the `hug` one at the already resolved width. */
  const intrinsicKid = (
    node: TemplateNode,
    axis: Axis,
    mode: IntrinsicSize,
    otherSize: number | undefined,
    space: AxisSpace,
  ): number =>
    axis === 'w'
      ? intrinsicWidth(node, mode)
      : Math.max(0, hugSize(node, axis, otherSize, space.content ?? space.bound));

  /**
   * A `fill` child's size: `fill` (a share) on the main axis, or the whole space left when the node is an unweighted
   * `fill-max` in a row or column without `wrap` with a known content; otherwise what the cross axis gives.
   */
  const fillKidSize = (
    kid: Kid,
    axis: Axis,
    space: AxisSpace,
    otherSize: number | undefined,
    layout: FrameLayout,
    anchors: ResolvedAnchors | undefined,
  ): number | 'fill' => {
    const { node } = kid;
    if (layout.main !== axis) return fillKid(node, axis, space, otherSize, anchors);
    const left = space.content === null ? undefined : space.limit;
    const takesAll =
      layout.wrap === 'none' &&
      fillMaxNodes.get(node)?.has(axis) === true &&
      !hasWeight(node);
    return takesAll && left !== undefined ? left : 'fill';
  };

  const kidSize = (
    kid: Kid,
    axis: Axis,
    space: AxisSpace,
    otherSize: number | undefined,
    layout: FrameLayout,
  ): number | 'fill' => {
    const { node } = kid;
    const spec = specOf(node, axis);
    const anchors =
      layout.kind === 'none' ? anchorsOf(node, axis, layout.dir) : undefined;
    const early =
      anchoredSize(anchors, space.content) ??
      (typeof spec === 'number' ? spec : undefined) ??
      slotSize(node, spec, axis, space.content, anchors);
    if (early !== undefined) return early;
    if (isIntrinsicSize(spec)) return intrinsicKid(node, axis, spec, otherSize, space);
    if (spec === 'hug') return hugKid(node, axis, space, otherSize, layout, anchors);
    if (spec === 'fill') return fillKidSize(kid, axis, space, otherSize, layout, anchors);
    return percentKid(spec, space);
  };

  /**
   * The weight of a `fill` child (`weight`, v4): a finite number > 0; absent counts as 1 and an
   * invalid one (coming from an expression) is ignored with the warning `invalid value in weight: <value>`.
   */
  const hasWeight = (node: TemplateNode): boolean => node.weight !== undefined;
  const weightMemo = new Map<TemplateNode, number>();
  const weightOf = (node: TemplateNode): number => {
    const known = weightMemo.get(node);
    if (known !== undefined) return known;
    const value = ev<unknown>(node.weight as Expr<unknown> | undefined, undefined);
    const n = numericValue(value);
    const weight = Number.isFinite(n) && n > 0 ? n : 1;
    if (value !== undefined && value !== null && weight !== n)
      invalidValue('weight', value);
    weightMemo.set(node, weight);
    return weight;
  };

  const weightFillMemo = new Map<TemplateNode, boolean>();
  /**
   * Whether a weighted node takes its whole share (`weightFill`, v6; default `true`). Only read next to a `weight`; a result
   * that is not a boolean is ignored with the warning `invalid value in weightFill: <value>`.
   */
  const weightFillOf = (node: TemplateNode): boolean => {
    if (!hasWeight(node) || node.weightFill === undefined) return true;
    const known = weightFillMemo.get(node);
    if (known !== undefined) return known;
    const value = ev<unknown>(node.weightFill as Expr<unknown>, undefined);
    const fill = typeof value === 'boolean' ? value : true;
    if (value !== undefined && value !== null && typeof value !== 'boolean')
      invalidValue('weightFill', value);
    weightFillMemo.set(node, fill);
    return fill;
  };

  /** Is the child a weighted `fill` that takes only what it needs within its share (`weightFill: false`)? */
  const takesOwnSize = (node: TemplateNode): boolean =>
    hasWeight(node) && !weightFillOf(node);

  /**
   * What a `weightFill: false` child takes within `share` on the main axis (decision 7 of #5622): its own size (a `fill`
   * counts as `hug`), cut to the share, between its floor and cap (the floor yields to the share).
   */
  const ownWithin = (
    node: TemplateNode,
    axis: Axis,
    otherSize: number | undefined,
    share: number,
    limit: SizeLimit,
  ): number => {
    const bound = Number.isFinite(share) ? share : null;
    const natural = Math.max(0, hugSize(node, axis, otherSize, bound));
    return Math.min(share, clampTo(limit, natural));
  };

  /** The weights of the children that are `fill` (the rest count as 1, without evaluating `weight`). */
  const weightsFor = (
    kids: readonly Kid[],
    sizes: readonly (number | 'fill')[],
  ): number[] =>
    sizes.map((size, i) => (size === 'fill' && kids[i] ? weightOf(kids[i].node) : 1));

  /**
   * Splits `free` among the `fill`s (a `SizeLimit` and a weight each, default 1) like flexbox:
   * each gets the share of its weight, the total limit violation is computed; without a
   * violation, it is done; with a positive violation it freezes whoever hit the `min`, with a
   * negative one whoever hit the `max`, and repeats with the rest (the difference is
   * redistributed in proportion to the weights).
   */
  const distributeFill = (
    limits: readonly SizeLimit[],
    free: number,
    weights: readonly number[] = [],
  ): number[] => {
    const sizes = limits.map(() => 0);
    let active = limits.map((_, i) => i);
    let space = free;
    while (active.length > 0) {
      const total = active.reduce((sum, i) => sum + (weights[i] ?? 1), 0);
      const rows = active.map((i) => {
        const share = (space * (weights[i] ?? 1)) / total;
        return { i, share, size: clampTo(limits[i] ?? NO_SIZE_LIMIT, share) };
      });
      const violation = rows.reduce((sum, r) => sum + r.size - r.share, 0);
      const frozen = rows.filter((r) =>
        violation > 0 ? r.size > r.share : r.size < r.share,
      );
      if (Math.abs(violation) < FLEX_EPS || frozen.length === 0) {
        rows.forEach((r) => (sizes[r.i] = r.size));
        break;
      }
      for (const r of frozen) {
        sizes[r.i] = r.size;
        space -= r.size;
      }
      active = active.filter((i) => !frozen.some((r) => r.i === i));
    }
    return sizes;
  };

  /** What is left of `content` on the main axis without the `skip`ped children (their sizes and the gaps around them). */
  const mainRemaining = (
    sizes: readonly (number | 'fill')[],
    gap: number,
    content: number,
    skip: readonly boolean[],
  ): number => {
    const kept = sizes.filter((_, i) => skip[i] !== true);
    const fixed = kept.reduce<number>((sum, s) => sum + (s === 'fill' ? 0 : s), 0);
    return content - fixed - gap * Math.max(0, kept.length - 1);
  };

  /** Sizes on the main axis: fixed ones come ready and the `fill`s split what is left (by the weights). */
  const resolveMain = (
    frame: FrameTemplate,
    layout: FrameLayout,
    sizes: readonly (number | 'fill')[],
    limits: readonly SizeLimit[],
    content: number | null,
    tolerance: number,
    weights: readonly number[] = [],
    intended: readonly boolean[] = [],
    asked: readonly (number | 'fill')[] = sizes,
    owns: readonly (OwnSize | undefined)[] = [],
  ): number[] => {
    const fixed = sizes.reduce<number>((sum, s) => sum + (s === 'fill' ? 0 : s), 0);
    let free = 0;
    if (content !== null) {
      const remaining = content - fixed - layout.gap * Math.max(0, sizes.length - 1);
      const wanted =
        content -
        asked.reduce<number>((sum, s) => sum + (s === 'fill' ? 0 : s), 0) -
        layout.gap * Math.max(0, sizes.length - 1);
      const kept = intended.includes(true)
        ? mainRemaining(asked, layout.gap, content, intended)
        : wanted;
      warnFit(nodeName(frame), -wanted, -kept, tolerance);
      free = Math.max(0, remaining);
    }
    const shares = distributeFill(
      limits.filter((_, i) => sizes[i] === 'fill'),
      free,
      weights.filter((_, i) => sizes[i] === 'fill'),
    );
    let next = 0;
    return sizes.map((s, i) => {
      if (s !== 'fill') return s;
      const share = shares[next++] ?? 0;
      // `weightFill: false`: only what it needs; the leftover of the share stays in the slot (decision 7 of #5622).
      return owns[i]?.(share) ?? share;
    });
  };

  /**
   * The extent of each child of a `none` frame on an axis: start anchor + size + end anchor
   * (only the size when centered by anchor or aligned by the frame); returns the largest.
   */
  const noneExtent = (
    kids: readonly Kid[],
    axis: Axis,
    sizes: readonly number[],
    dir: Direction,
  ): number =>
    kids.reduce((widest, kid, i) => {
      const a = anchorsOf(kid.node, axis, dir);
      const size = sizes[i] ?? 0;
      return Math.max(widest, a.center ? size : (a.start ?? 0) + size + (a.end ?? 0));
    }, -Infinity);

  /**
   * Does the space cut this child (rule item 2 of #5491)? A px or `hug` child takes at most the
   * space it is passed; the floors yield to it. `fill`, `%` and the intrinsic sizes are not cut here.
   */
  const cutBySpace = (kid: Kid, axis: Axis): boolean => {
    const spec = specOf(kid.node, axis);
    // A `hug` text already wrapped at its space: a word wider than it keeps its width, unless the
    // `…` cuts it (an `ellipsis` text never goes past its space).
    if (spec === 'hug')
      return !(
        kid.node.type === 'text' &&
        axis === 'w' &&
        textFont(kid.node as TextTemplate).ellipsis !== true
      );
    return typeof spec === 'number';
  };

  /** What is left of the space for a child after `taken` (null: no known space, or not a flow). */
  const spaceLeft = (space: AxisSpace, flows: boolean, taken: number): number | null => {
    const avail = space.content ?? space.bound;
    return avail === null || !flows ? null : Math.max(0, avail - taken);
  };

  /** Is the node a text that an `…` cuts on purpose? */
  const isEllipsisText = (node: TemplateNode): boolean =>
    node.type === 'text' && textFont(node as TextTemplate).ellipsis === true;

  /**
   * Rule item 2 of #5491: no space was left for the child and it asks for more (a `fill-max` one asks for the whole space).
   */
  const warnNoSpace = (
    kid: Kid,
    axis: Axis,
    space: AxisSpace,
    size: number,
    left: number | null,
    got: number,
  ): void => {
    if (left === null || left > 0 || got > 0) return;
    const asks = fillMaxNodes.get(kid.node)?.has(axis)
      ? (space.content ?? space.bound ?? 0)
      : size;
    if (asks > 0) warn('engine.noSpaceLeft', { name: nodeName(kid.node) });
  };

  /** The size of a child cut to the space it gets, if the rule cuts it on `axis`. */
  const cutTo = (kid: Kid, size: number, left: number, axis: Axis): number =>
    cutBySpace(kid, axis) ? Math.min(size, left) : size;

  /**
   * The height a text asked for before the space cut it (decision 6 of #5611): `text larger than
   * the box` compares the lines with it, so the cut alone never gives that warning.
   */
  const askedHeights = new WeakMap<TemplateNode, number>();

  /** A child's size after the cut (`cut`) and what the warning follows (`ask`: the cut informs, it never hides the overflow, except an `…` text). */
  const settleKid = (
    kid: Kid,
    size: number,
    axis: Axis,
    left: number | null,
  ): { cut: number; ask: number } => {
    const cut = left !== null ? cutTo(kid, size, left, axis) : size;
    if (axis === 'h' && kid.node.type === 'text') {
      if (cut < size) askedHeights.set(kid.node, size);
      else askedHeights.delete(kid.node);
    }
    return { cut, ask: isEllipsisText(kid.node) ? cut : size };
  };

  /**
   * The children's sizes on `axis` in children order (rule item 1 of #5491): on the main axis of a
   * `row`/`column` without `wrap`, each unweighted child gets what is left of the content after the
   * earlier ones and the gaps up to it; on the cross axis (and with `wrap`), the whole content. A px
   * or `hug` child is cut to its space, and a `hug` text wraps within it. The `fill` (weighted)
   * children are set aside: `resolveMain` shares what is left among them.
   */
  const sizesInOrder = (
    layout: FrameLayout,
    kids: readonly Kid[],
    axis: Axis,
    space: AxisSpace,
    others: readonly number[] | null,
    bleeds: readonly Bleed[] | undefined,
    limits: readonly SizeLimit[],
  ): { sizes: (number | 'fill')[]; asked: (number | 'fill')[] } => {
    const flows = layout.kind === 'row' || layout.kind === 'column';
    const ordered = flows && layout.main === axis && layout.wrap === 'none';
    let used = 0;
    const asked: (number | 'fill')[] = [];
    const sizes = kids.map((kid, i): number | 'fill' => {
      const kidSpace = bledSpace(space, bleeds?.[i], kid.node, axis);
      const left = spaceLeft(kidSpace, flows, ordered ? used + layout.gap * i : 0);
      const given = left === null ? kidSpace : { ...kidSpace, limit: left };
      const size = kidSize(kid, axis, given, others?.[i], layout);
      if (size === 'fill') {
        askedHeights.delete(kid.node);
        asked.push(size);
        return size;
      }
      const { cut, ask } = settleKid(
        kid,
        clampTo(limits[i] ?? NO_SIZE_LIMIT, size),
        axis,
        left,
      );
      warnNoSpace(kid, axis, kidSpace, size, ordered ? left : null, cut);
      asked.push(ask);
      if (ordered) used += cut;
      return cut;
    });
    return { sizes, asked };
  };

  /** Are the `fill` shares at `free` each at least what that `fill` asks for? */
  const fillsFit = (
    limits: readonly SizeLimit[],
    weights: readonly number[],
    asks: readonly number[],
    free: number,
  ): boolean =>
    distributeFill(limits, free, weights).every(
      (size, i) => size >= (asks[i] ?? 0) - FLEX_EPS,
    );

  /**
   * The smallest main size of the `fill`s at which `distributeFill` gives each one at least what it
   * asks for (the intrinsic main size of CSS Flexbox, §9.9.1; decision 3 of #2164). A single `fill`
   * is its own ask; with several, the split is monotonic, so a search over it finds the size.
   */
  const fillContent = (
    limits: readonly SizeLimit[],
    weights: readonly number[],
    asks: readonly number[],
  ): number => {
    const floor = asks.reduce((sum, ask) => sum + ask, 0);
    if (asks.length < 2 || fillsFit(limits, weights, asks, floor)) return floor;
    const total = weights.reduce((sum, w) => sum + w, 0);
    let high = Math.max(
      floor,
      ...asks.map((ask, i) => (ask * total) / (weights[i] ?? 1)),
    );
    for (let n = 0; n < 32 && !fillsFit(limits, weights, asks, high); n++) high *= 2;
    let low = floor;
    for (let n = 0; n < 48; n++) {
      const mid = (low + high) / 2;
      if (fillsFit(limits, weights, asks, mid)) high = mid;
      else low = mid;
    }
    const snapped = Math.round(high * 1e6) / 1e6;
    return fillsFit(limits, weights, asks, snapped) ? snapped : high;
  };

  /**
   * `weightFill: false` children of a `hug` frame being measured (decision 8 of #5622): the share comes from the space
   * passed (`left`), over every weighted child; the other weighted children share what is left after them, as always.
   */
  const ownMeasured = (
    kids: readonly Kid[],
    fillAt: readonly number[],
    axis: Axis,
    others: readonly number[] | null,
    limits: readonly SizeLimit[],
    left: number | null,
  ): Map<number, number> => {
    const own = new Map<number, number>();
    const ownAt = fillAt.filter((i) => takesOwnSize((kids[i] as Kid).node));
    if (ownAt.length === 0) return own;
    const full =
      left === null
        ? null
        : distributeFill(
            fillAt.map((i) => limits[i] ?? NO_SIZE_LIMIT),
            left,
            fillAt.map((i) => weightOf((kids[i] as Kid).node)),
          );
    for (const i of ownAt) {
      const share = full?.[fillAt.indexOf(i)] ?? Infinity;
      const node = (kids[i] as Kid).node;
      own.set(i, ownWithin(node, axis, others?.[i], share, limits[i] ?? NO_SIZE_LIMIT));
    }
    return own;
  };

  /**
   * Measuring pass on the main axis of a `hug` frame (decisions 2 to 4 of #2164): each `fill` asks
   * for what it would hug, clamped by its limits; the `fill`s together get the smallest size that
   * gives each one its ask, capped by what is left of the available limit after the fixed
   * children and the gaps. The second pass divides what is left, as always.
   */
  const measureMain = (
    layout: FrameLayout,
    kids: readonly Kid[],
    axis: Axis,
    space: AxisSpace,
    others: readonly number[] | null,
    sizes: readonly (number | 'fill')[],
    limits: readonly SizeLimit[],
  ): number[] => {
    const fillAt = sizes.flatMap((s, i) => (s === 'fill' ? [i] : []));
    if (fillAt.length === 0) return sizes.map((s) => s as number);
    const fixed = sizes.reduce<number>((sum, s) => sum + (s === 'fill' ? 0 : s), 0);
    const left =
      space.bound === null
        ? null
        : Math.max(0, space.bound - fixed - layout.gap * Math.max(0, sizes.length - 1));
    if (fillAt.some((i) => takesOwnSize((kids[i] as Kid).node)))
      return measureWithOwn(kids, fillAt, sizes, axis, others, limits, left);
    const fillLimits = fillAt.map((i) => limits[i] ?? NO_SIZE_LIMIT);
    const weights = fillAt.map((i) => weightOf((kids[i] as Kid).node));
    const asks = fillAt.map((i) =>
      clampTo(
        limits[i] ?? NO_SIZE_LIMIT,
        Math.max(0, hugSize((kids[i] as Kid).node, axis, others?.[i], left)),
      ),
    );
    const wanted = fillContent(fillLimits, weights, asks);
    const shares = distributeFill(
      fillLimits,
      left === null ? wanted : Math.min(wanted, left),
      weights,
    );
    let next = 0;
    return sizes.map((s) => (s === 'fill' ? (shares[next++] ?? 0) : s));
  };

  /** `measureMain` with a `weightFill: false` child: it takes its own size within its share, the rest share what is left. */
  const measureWithOwn = (
    kids: readonly Kid[],
    fillAt: readonly number[],
    sizes: readonly (number | 'fill')[],
    axis: Axis,
    others: readonly number[] | null,
    limits: readonly SizeLimit[],
    left: number | null,
  ): number[] => {
    const own = ownMeasured(kids, fillAt, axis, others, limits, left);
    const rest = fillAt.filter((i) => !own.has(i));
    const taken = [...own.values()].reduce((sum, v) => sum + v, 0);
    const restLeft = left === null ? null : Math.max(0, left - taken);
    const fillLimits = rest.map((i) => limits[i] ?? NO_SIZE_LIMIT);
    const weights = rest.map((i) => weightOf((kids[i] as Kid).node));
    const asks = rest.map((i) =>
      clampTo(
        limits[i] ?? NO_SIZE_LIMIT,
        Math.max(0, hugSize((kids[i] as Kid).node, axis, others?.[i], restLeft)),
      ),
    );
    const wanted = fillContent(fillLimits, weights, asks);
    const shares = distributeFill(
      fillLimits,
      restLeft === null ? wanted : Math.min(wanted, restLeft),
      weights,
    );
    return sizes.map((s, i) => {
      if (s !== 'fill') return s;
      return own.get(i) ?? shares[rest.indexOf(i)] ?? 0;
    });
  };

  /** The largest extent of the children on the cross axis (`noneExtent` in a `none` frame). */
  const crossWidest = (
    layout: FrameLayout,
    kids: readonly Kid[],
    axis: Axis,
    numbers: readonly number[],
  ): number =>
    layout.kind === 'none'
      ? noneExtent(kids, axis, numbers, layout.dir)
      : Math.max(...numbers);

  /**
   * The excess a frame's children tolerate against its content on an axis: a text among them tolerates
   * `max(1, 5%)` of the content (decision 13 of #3248), the rest only `EPS`.
   */
  const kidsTolerance = (kids: readonly Kid[], content: number | null): number =>
    kids.some((kid) => kid.node.type === 'text') ? textTolerance(content ?? 0) : EPS;

  /** The own-size function of each `weightFill: false` child that is a `fill` on the main axis (undefined for the rest). */
  const ownSizes = (
    kids: readonly Kid[],
    sizes: readonly (number | 'fill')[],
    axis: Axis,
    others: readonly number[] | null,
    limits: readonly SizeLimit[],
  ): readonly (OwnSize | undefined)[] => {
    if (!kids.some((kid) => takesOwnSize(kid.node))) return NO_OWN;
    return kids.map((kid, i) => {
      if (sizes[i] !== 'fill' || !takesOwnSize(kid.node)) return undefined;
      return (share) =>
        ownWithin(kid.node, axis, others?.[i], share, limits[i] ?? NO_SIZE_LIMIT);
    });
  };

  /**
   * A `hug` frame's second pass: each `weightFill: false` child on the main axis keeps the size the measuring pass
   * gave, as a fixed one, so the other weighted children split only what it leaves (decision 8 of #5622).
   */
  const keptAsFixed = (
    layout: FrameLayout,
    kids: readonly Kid[],
    axis: Axis,
    sizes: readonly (number | 'fill')[],
    measured: readonly number[] | undefined,
  ): readonly (number | 'fill')[] => {
    if (measured === undefined || layout.main !== axis) return sizes;
    return sizes.map((size, i) => {
      if (size !== 'fill' || !takesOwnSize((kids[i] as Kid).node)) return size;
      return measured[i] ?? size;
    });
  };

  /** Children's sizes on an axis; null `space.content` = the parent is being measured (hug). */
  const resolveAxis = (
    frame: FrameTemplate,
    layout: FrameLayout,
    kids: readonly Kid[],
    axis: Axis,
    space: AxisSpace,
    others: readonly number[] | null,
    bleeds?: readonly Bleed[],
  ): number[] => {
    const limits = kids.map((kid) => limitOf(kid.node, axis));
    const ordered = sizesInOrder(layout, kids, axis, space, others, bleeds, limits);
    const sizes = keptAsFixed(layout, kids, axis, ordered.sizes, space.measured);
    const asked = keptAsFixed(layout, kids, axis, ordered.asked, space.measured);
    const tolerance = kidsTolerance(kids, space.content);
    if (layout.main === axis && space.content === null)
      return measureMain(layout, kids, axis, space, others, sizes, limits);
    if (layout.main === axis) {
      return resolveMain(
        frame,
        layout,
        sizes,
        limits,
        space.content,
        tolerance,
        weightsFor(kids, sizes),
        kids.map(isIntended),
        asked,
        ownSizes(kids, sizes, axis, others, limits),
      );
    }
    const numbers = sizes.map((s) => (s === 'fill' ? 0 : s));
    const askedNumbers = asked.map((s) => (s === 'fill' ? 0 : s));
    if (space.content !== null) {
      const content = space.content;
      // A child that ignores padding is checked against the frame's box on that side.
      const checked = askedNumbers.map((n, i) => n - bleedTotal(bleeds?.[i]));
      const keep = (skip: boolean): number =>
        crossWidest(
          layout,
          kids.filter((kid) => !(skip && isIntended(kid))),
          axis,
          checked.filter((_, i) => !(skip && isIntended(kids[i] as Kid))),
        );
      warnFit(nodeName(frame), keep(false) - content, keep(true) - content, tolerance);
    }
    return numbers;
  };

  // --- `ignorePadding` (decision 11 of #3131) -------------------------------------------------

  const NO_SIDES: ReadonlySet<PaddingSide> = new Set();
  const sidesMemo = new Map<TemplateNode, ReadonlySet<PaddingSide>>();

  /** The physical sides of the parent's padding that a child lists in `ignorePadding` (`start`/`end` follow its direction). */
  const ignoredSides = (node: TemplateNode): ReadonlySet<PaddingSide> => {
    const listed = node.ignorePadding;
    if (listed === undefined || listed.length === 0) return NO_SIDES;
    let sides = sidesMemo.get(node);
    if (sides === undefined) {
      const rtl = dirOf(node) === 'rtl';
      sides = new Set(
        listed.map((side): PaddingSide => {
          if (side === 'start') return rtl ? 'right' : 'left';
          return side === 'end' ? (rtl ? 'left' : 'right') : side;
        }),
      );
      sidesMemo.set(node, sides);
    }
    return sides;
  };

  const isFlow = (layout: FrameLayout): boolean =>
    layout.kind === 'row' || layout.kind === 'column';

  /** The padding of the physical sides of `axis` that `node` ignores, as a `Bleed` (0 when it ignores none). */
  const bleedOfNode = (layout: FrameLayout, node: TemplateNode, axis: Axis): Bleed => {
    const sides = ignoredSides(node);
    const [start, end]: PaddingSide[] =
      axis === 'w' ? ['left', 'right'] : ['top', 'bottom'];
    return {
      start: sides.has(start as PaddingSide) ? layout.pad[start as PaddingSide] : 0,
      end: sides.has(end as PaddingSide) ? layout.pad[end as PaddingSide] : 0,
    };
  };

  /**
   * What each child takes off the padding on the cross axis: the child's area reaches the frame's
   * edge on the ignored side. `undefined` when no child does, and in `none`, `grid`, `wrap` and
   * `baseline` frames, where the cross sides have no effect.
   */
  const crossBleeds = (
    layout: FrameLayout,
    kids: readonly Kid[],
    axis: Axis,
  ): Bleed[] | undefined => {
    if (!isFlow(layout) || layout.main === axis) return undefined;
    if (layout.wrap !== 'none' || layout.align === 'baseline') return undefined;
    const bleeds = kids.map((kid) => bleedOfNode(layout, kid.node, axis));
    return bleeds.some((b) => b.start > 0 || b.end > 0) ? bleeds : undefined;
  };

  /**
   * The padding of the main axis that the children at the two ends of the line take off: the
   * first child for the physical start side, the last for the end side (swapped by `reverse` and
   * by `rtl` on the horizontal axis, as `positionAxis` mirrors them).
   */
  const mainBleed = (layout: FrameLayout, kids: readonly Kid[]): Bleed => {
    const axis = layout.main;
    const first = kids[0];
    const last = kids[kids.length - 1];
    if (!isFlow(layout) || axis === null || first === undefined || last === undefined)
      return { start: 0, end: 0 };
    const firstAtStart = layout.reverse === (axis === 'w' && layout.dir === 'rtl');
    return {
      start: bleedOfNode(layout, (firstAtStart ? first : last).node, axis).start,
      end: bleedOfNode(layout, (firstAtStart ? last : first).node, axis).end,
    };
  };

  /** The layout with the main-axis padding that the children at the ends of the line take off. */
  const withMainBleed = (layout: FrameLayout, kids: readonly Kid[]): FrameLayout => {
    const { start, end } = mainBleed(layout, kids);
    if (start === 0 && end === 0) return layout;
    const { pad } = layout;
    return {
      ...layout,
      pad:
        layout.main === 'w'
          ? { ...pad, left: pad.left - start, right: pad.right - end }
          : { ...pad, top: pad.top - start, bottom: pad.bottom - end },
    };
  };

  const bleedTotal = (bleed: Bleed | undefined): number =>
    bleed === undefined ? 0 : bleed.start + bleed.end;

  /** The space a child sees on the cross axis: the content area plus the padding it ignores (`fill` and `hug`; a percentage stays on the content). */
  const bledSpace = (
    space: AxisSpace,
    bleed: Bleed | undefined,
    node: TemplateNode,
    axis: Axis,
  ): AxisSpace => {
    const spec = specOf(node, axis);
    if (bleed === undefined || (spec !== 'fill' && spec !== 'hug')) return space;
    const extra = bleedTotal(bleed);
    return {
      content: space.content === null ? null : space.content + extra,
      bound: space.bound === null ? null : space.bound + extra,
    };
  };

  /** The frame's size on an axis from the children (`hug`), with the padding. */
  const hugTotal = (
    layout: FrameLayout,
    kids: readonly Kid[],
    axis: Axis,
    sizes: readonly number[],
    padding: number,
    bleeds?: readonly Bleed[],
  ): number => {
    if (sizes.length === 0) return padding;
    if (layout.kind === 'none') {
      let edge = 0;
      kids.forEach((kid, i) => {
        const a = anchorsOf(kid.node, axis, layout.dir);
        const size = sizes[i] ?? 0;
        edge = Math.max(edge, a.center ? size : (a.start ?? 0) + size + (a.end ?? 0));
      });
      return edge + padding;
    }
    if (layout.main === axis) return flowExtent(sizes, layout.gap) + padding;
    return Math.max(...sizes.map((size, i) => size - bleedTotal(bleeds?.[i]))) + padding;
  };

  /** `start` and `end` swapped when the horizontal axis runs right to left. */
  const logicalSide = <T extends LayoutAlign | LayoutJustify>(
    value: T,
    flip: boolean,
  ): T => {
    if (!flip) return value;
    if (value === 'start') return 'end' as T;
    return value === 'end' ? ('start' as T) : value;
  };

  /** The position of a child without an anchor on the axis of a `none` frame (`start` and `stretch`: 0). */
  const alignFree = (
    align: LayoutAlign | LayoutJustify,
    content: number,
    size: number,
  ) => (align === 'center' ? (content - size) / 2 : align === 'end' ? content - size : 0);

  /** Position (relative to the parent) of each child on an axis. */
  const positionAxis = (
    layout: FrameLayout,
    kids: readonly Kid[],
    axis: Axis,
    sizes: readonly number[],
    total: number,
    bleeds?: readonly Bleed[],
  ): number[] => {
    const startPad = axis === 'w' ? layout.pad.left : layout.pad.top;
    const endPad = axis === 'w' ? layout.pad.right : layout.pad.bottom;
    const content = total - startPad - endPad;
    // On the horizontal axis of an `rtl` frame, the alignment's `start`/`end` swap sides.
    const flipSide = axis === 'w' && layout.dir === 'rtl';
    if (layout.kind === 'none') {
      return kids.map((kid, i) => {
        const a = anchorsOf(kid.node, axis, layout.dir);
        const size = sizes[i] ?? 0;
        if (a.center) return (content - size) / 2;
        if (a.start !== undefined) return a.start;
        if (a.end !== undefined) return content - a.end - size;
        return alignFree(
          axis === 'h' ? layout.align : logicalSide(layout.justify, flipSide),
          content,
          size,
        );
      });
    }
    if (layout.main === axis) {
      const used =
        sizes.reduce((sum, s) => sum + s, 0) + layout.gap * Math.max(0, sizes.length - 1);
      const free = Math.max(0, content - used);
      const { offset, extra } = justifySpacing(layout.justify, free, sizes.length);
      let cursor = startPad + offset;
      return sizes.map((size) => {
        const position = cursor;
        cursor += size + layout.gap + extra;
        // `reverse` and the `rtl` direction (on the horizontal axis) both mirror; together they cancel out.
        return layout.reverse !== flipSide
          ? mirrorMain(position, size, startPad, content)
          : position;
      });
    }
    const align = logicalSide(layout.align, flipSide);
    return sizes.map((size, i) => {
      // The area of a child that ignores padding reaches the frame's edge on that side.
      const bleed = bleeds?.[i];
      const from = startPad - (bleed?.start ?? 0);
      const area = content + bleedTotal(bleed);
      if (align === 'center') return from + (area - size) / 2;
      if (align === 'end') return from + area - size;
      return from;
    });
  };

  // --- row wrapping (`layout.wrap`) ---------------------------------------------------------

  /** The children of a frame with `wrap`, the main axis, the cross axis and the space on both. */
  interface WrapSpace {
    readonly frame: FrameTemplate;
    readonly layout: FrameLayout;
    readonly kids: readonly Kid[];
    readonly main: Axis;
    readonly cross: Axis;
    /** The main axis content area (null = `hug`: a single line). */
    readonly mainContent: number | null;
    /** The cross axis limit when the frame is measured (null = unknown). */
    readonly crossBound: number | null;
    /** The frame's known size per axis (null = `hug`). */
    readonly known: { readonly w: number | null; readonly h: number | null };
  }

  const maxOf = (values: readonly number[]): number =>
    values.reduce((m, v) => Math.max(m, v), 0);

  const padAxis = (layout: FrameLayout, axis: Axis): number =>
    axis === 'w'
      ? layout.pad.left + layout.pad.right
      : layout.pad.top + layout.pad.bottom;

  /** Children's sizes on the main axis before splitting the `fill`s (`'fill'` stays), in the order of `kids`. */
  const wrapMainSizes = (space: WrapSpace): (number | 'fill')[] => {
    const { frame, layout, kids, main, cross } = space;
    const crossSizes =
      main === 'h'
        ? resolveAxis(
            frame,
            layout,
            kids,
            cross,
            {
              content:
                space.known[cross] === null
                  ? null
                  : Math.max(0, (space.known[cross] ?? 0) - padAxis(layout, cross)),
              bound: space.crossBound,
            },
            null,
          )
        : null;
    return kids.map((kid, i) => {
      const size = kidSize(
        kid,
        main,
        { content: space.mainContent, bound: null },
        crossSizes?.[i],
        layout,
      );
      return size === 'fill' ? size : clampTo(limitOf(kid.node, main), size);
    });
  };

  /** Each child's basis for deciding the lines: the `fill` counts as what it would hug. */
  const wrapBases = (space: WrapSpace, sizes: readonly (number | 'fill')[]): number[] =>
    sizes.map((size, i) => {
      if (size !== 'fill') return size;
      const kid = space.kids[i] as Kid;
      const natural = hugSize(kid.node, space.main, undefined, space.mainContent);
      return clampTo(limitOf(kid.node, space.main), Math.max(0, natural));
    });

  /** An already resolved line: children, sizes and positions on both axes (relative to the frame). */
  interface WrappedLine {
    readonly kids: readonly Kid[];
    readonly main: readonly number[];
    readonly mainPos: readonly number[];
    readonly cross: readonly number[];
    /** The line's extent on the cross axis. */
    readonly extent: number;
    /** Each child's offset within the line, on the cross axis. */
    readonly offsets: readonly number[];
  }

  /** A child's offset within the line, on the cross axis (`center`/`end`; `start` and `stretch` 0). */
  const crossOffset = (align: LayoutAlign, size: number, extent: number): number => {
    if (align === 'center') return (extent - size) / 2;
    if (align === 'end') return extent - size;
    return 0;
  };

  /** The line with the cross-axis sizes and the offsets within it. */
  const crossOfLine = (
    space: WrapSpace,
    lineKids: readonly Kid[],
    mainSizes: readonly number[],
  ): Pick<WrappedLine, 'cross' | 'extent' | 'offsets'> => {
    const { frame, layout, cross } = space;
    const natural = resolveAxis(
      frame,
      layout,
      lineKids,
      cross,
      { content: null, bound: space.crossBound },
      mainSizes,
    );
    const baselined = layout.kind === 'row' && layout.align === 'baseline';
    const lines = baselined ? kidBaselines(lineKids, mainSizes, natural) : [];
    const extent = baselined
      ? baselineExtent(lineKids, mainSizes, natural)
      : maxOf(natural);
    const sizes = resolveAxis(
      frame,
      layout,
      lineKids,
      cross,
      { content: extent, bound: null },
      mainSizes,
    );
    const shifts = baselined ? baselineShifts(lines) : [];
    return {
      cross: sizes,
      extent,
      offsets: sizes.map((size, i) =>
        baselined ? (shifts[i] ?? 0) : crossOffset(layout.align, size, extent),
      ),
    };
  };

  /** The lines of the frame with `wrap`: wraps, divides each one's `fill`s, measures the cross axis and positions. */
  const wrapLines = (
    space: WrapSpace,
    mainTotal: (used: number) => number,
  ): { lines: WrappedLine[]; total: number } => {
    const { frame, layout, kids } = space;
    const sizes = wrapMainSizes(space);
    const bases = wrapBases(space, sizes);
    const broken = breakLines(bases, space.mainContent, {
      gap: layout.gap,
      maxPerLine: layout.maxPerLine,
      maxLines: layout.maxLines,
    });
    if (broken.dropped > 0)
      warn('engine.childrenOutsideMaxLines', {
        count: broken.dropped,
        name: nodeName(frame),
      });
    const tolerance = kidsTolerance(kids, space.mainContent);
    // `ignorePadding`: the ends of each line lose their padding on the main axis.
    const lineLayouts = broken.lines.map((indices) =>
      withMainBleed(
        layout,
        indices.map((i) => kids[i] as Kid),
      ),
    );
    const lineBleed = (k: number): number =>
      padAxis(layout, space.main) - padAxis(lineLayouts[k] ?? layout, space.main);
    const resolved = broken.lines.map((indices, k) => {
      const lineSizes = indices.map((i) =>
        sizes[i] === 'fill' && space.mainContent === null
          ? (bases[i] ?? 0)
          : (sizes[i] ?? 0),
      );
      return resolveMain(
        frame,
        layout,
        lineSizes,
        indices.map((i) => limitOf((kids[i] as Kid).node, space.main)),
        space.mainContent === null ? null : space.mainContent + lineBleed(k),
        tolerance,
        weightsFor(
          indices.map((i) => kids[i] as Kid),
          indices.map((i) => sizes[i] ?? 0),
        ),
        indices.map((i) => isIntended(kids[i] as Kid)),
        undefined,
        ownSizes(
          indices.map((i) => kids[i] as Kid),
          indices.map((i) => sizes[i] ?? 0),
          space.main,
          null,
          indices.map((i) => limitOf((kids[i] as Kid).node, space.main)),
        ),
      );
    });
    // The widest line, with its own padding: a line narrower than the padding it ignores may go below 0.
    const widest = resolved.reduce(
      (most, line, k) => Math.max(most, flowExtent(line, layout.gap) - lineBleed(k)),
      -Infinity,
    );
    const total = mainTotal(Number.isFinite(widest) ? widest : 0);
    const lines = broken.lines.map((indices, k): WrappedLine => {
      const lineKids = indices.map((i) => kids[i] as Kid);
      const main = resolved[k] ?? [];
      return {
        kids: lineKids,
        main,
        mainPos: positionAxis(
          lineLayouts[k] ?? layout,
          lineKids,
          space.main,
          main,
          total,
        ),
        ...crossOfLine(space, lineKids, main),
      };
    });
    return { lines, total };
  };

  /** The plan of a `row`/`column` frame with `wrap` (see `layout.wrap` in `docs/COMPONENT-FORMAT.md`). */
  const planWrapped = (
    frame: FrameTemplate,
    layout: FrameLayout,
    kids: readonly Kid[],
    w: number | null,
    h: number | null,
    bounds: Limits,
  ): Plan => {
    const row = layout.kind === 'row';
    const main: Axis = row ? 'w' : 'h';
    const cross: Axis = row ? 'h' : 'w';
    const known = { w, h };
    const mainKnown = known[main];
    const crossBound = bounds[cross];
    const space: WrapSpace = {
      frame,
      layout,
      kids,
      main,
      cross,
      mainContent:
        mainKnown === null ? null : Math.max(0, mainKnown - padAxis(layout, main)),
      crossBound:
        crossBound === null ? null : Math.max(0, crossBound - padAxis(layout, cross)),
      known,
    };
    const { lines, total: mainSize } = wrapLines(
      space,
      (used) => mainKnown ?? used + padAxis(layout, main),
    );
    const stacked = stackLinesAligned(
      lines.map((line) => line.extent),
      layout.lineGap,
      layout.wrap === 'wrap-reverse',
      {
        align: layout.alignLines,
        content:
          known[cross] === null
            ? null
            : Math.max(0, (known[cross] ?? 0) - padAxis(layout, cross)),
      },
    );
    const crossStart = row ? layout.pad.top : layout.pad.left;
    const crossSize = known[cross] ?? stacked.total + padAxis(layout, cross);
    const placements = lines.flatMap((line, k) =>
      line.kids.map((kid, i): Placement => {
        const m = line.main[i] ?? 0;
        const c = line.cross[i] ?? 0;
        const mainPos = line.mainPos[i] ?? 0;
        const crossPos = crossStart + (stacked.tops[k] ?? 0) + (line.offsets[i] ?? 0);
        if (row) return { kid, x: mainPos, y: crossPos, w: m, h: c };
        // In `rtl` the columns stack from right to left (the `align` goes along).
        const x =
          layout.dir === 'rtl'
            ? mirrorMain(crossPos, c, layout.pad.left, crossSize - padAxis(layout, cross))
            : crossPos;
        return { kid, x, y: mainPos, w: c, h: m };
      }),
    );
    return row
      ? { w: mainSize, h: crossSize, placements }
      : { w: crossSize, h: mainSize, placements };
  };

  // --- grid (`layout.type: "grid"`) ---------------------------------------------------------

  /** The grid already placed: the children in placement order (`reverse` applied) and their cells. */
  interface GridSpace {
    readonly frame: FrameTemplate;
    readonly layout: FrameLayout;
    readonly kids: readonly Kid[];
    /** The tracks' axis (`w` in a vertical grid). */
    readonly t: Axis;
    readonly known: { readonly w: number | null; readonly h: number | null };
    readonly bounds: Limits;
    readonly count: number;
    readonly cells: readonly GridCell[];
    readonly lines: number;
  }

  /** A resolved grid axis: the frame's size, each child's and where it sits (relative to the frame). */
  interface GridAxis {
    readonly total: number;
    readonly sizes: readonly number[];
    readonly offsets: readonly number[];
  }

  /**
   * How many tracks the `hug` measurement of an adaptive grid (`minColumnWidth`/`minRowHeight`)
   * gave, per resulting size: the final pass, which already receives that size, repeats the
   * number instead of recomputing it from the shrunk size (which would give fewer tracks). Two
   * limits that give the same total with different counts keep the most recent one: with a `hug`
   * parent that measures the grid twice this gives the right drawing, in both orders. The
   * `max-content`/`min-content` parent resolves the width before measuring the grid, so it is
   * measured with a single limit (the parent's width) and the memo reads the input of that
   * measurement; this is proven in both orders in `tests/model/components/huggedCounts.test.ts`
   * (#1692, #1749).
   */
  const huggedCounts = new Map<FrameTemplate, Map<number, number>>();

  /**
   * The count remembered from the `hug` measurement for size `known`, only for a frame whose
   * tracks' axis is `hug`: in a `fill`, `%` or px frame the size comes from the parent and the
   * count comes from it (a total equal to another measurement's, with another limit, does not
   * lend its count).
   */
  const hugMemoOf = (
    frame: FrameTemplate,
    axis: Axis,
    known: number | null,
  ): number | undefined =>
    known !== null && specOf(frame, axis) === 'hug'
      ? huggedCounts.get(frame)?.get(known)
      : undefined;

  /** The axis content area when the frame has a known size (null = `hug`). */
  const gridContent = (space: GridSpace, axis: Axis): number | null => {
    const known = space.known[axis];
    return known === null ? null : Math.max(0, known - padAxis(space.layout, axis));
  };

  /** The axis's available limit in measuring (null = unknown). */
  const gridBound = (space: GridSpace, axis: Axis): number | null => {
    const bound = space.bounds[axis];
    return bound === null ? null : Math.max(0, bound - padAxis(space.layout, axis));
  };

  /**
   * The axis alignment within the cell: `justify` on the tracks' axis, `align` on the rows'. The
   * `stretch` is already in the child's size (the stretched `hug` takes the cell; the px stays as is).
   */
  const gridAlign = (space: GridSpace, axis: Axis): LayoutAlign | LayoutJustify => {
    const value = axis === space.t ? space.layout.justify : space.layout.align;
    return value === 'stretch' ? 'start' : value;
  };

  /** A child's `span`: integer ≥ 1; any other value (from an expression) counts as 1 with the warning. */
  const spanOf = (node: TemplateNode): number => {
    const value = ev<unknown>(node.span as Expr<unknown> | undefined, undefined);
    if (value === undefined || value === null) return 1;
    const n = numericValue(value);
    if (Number.isInteger(n) && n >= 1) return n;
    invalidValue('span', value);
    return 1;
  };

  /** The size of child `i` on the axis: `content` is the cell/line extent (null = measuring the natural one). */
  const gridKidSize = (
    space: GridSpace,
    i: number,
    axis: Axis,
    content: number | null,
    others: readonly number[] | null,
  ): number => {
    const kid = space.kids[i] as Kid;
    const bound = content === null ? gridBound(space, axis) : null;
    const size = kidSize(kid, axis, { content, bound }, others?.[i], space.layout);
    return clampSize(kid.node, axis, size === 'fill' ? 0 : size);
  };

  /** The cells' check: a child larger than its cell, without the flagged children for the usual warning. */
  const warnGridExcess = (
    space: GridSpace,
    sizes: readonly number[],
    extents: readonly number[],
    content: number,
  ): void => {
    const excess = (skip: boolean): number =>
      maxOf(
        sizes.map((size, i) =>
          skip && isIntended(space.kids[i] as Kid) ? 0 : size - (extents[i] ?? 0),
        ),
      );
    warnFit(
      nodeName(space.frame),
      excess(false),
      excess(true),
      kidsTolerance(space.kids, content),
    );
  };

  /**
   * The tracks' axis with a track list: px, `hug` (the largest span 1 child of the track) and `fr`
   * (what is left), the cells of `span` tracks, the child aligned within the cell. The `hug` of the
   * grid on this axis is `listHugExtent`.
   */
  const solveTrackList = (
    space: GridSpace,
    axis: Axis,
    others: readonly number[] | null,
    list: readonly Track[],
  ): GridAxis => {
    const { layout, kids, cells } = space;
    const known = gridContent(space, axis);
    const naturals = needsNaturals(list, known)
      ? kids.map((_, i) => gridKidSize(space, i, axis, null, others))
      : [];
    const geometry = slotTrackGeometry(list, cells, naturals, known, {
      count: list.length,
      gap: layout.gap,
      justify: layout.grid?.justify,
    });
    const total = space.known[axis] ?? geometry.used + padAxis(layout, axis);
    const extents = cells.map((cell) => geometry.spanOf(cell.track, cell.span));
    const sizes = kids.map((_, i) =>
      gridKidSize(space, i, axis, extents[i] ?? 0, others),
    );
    if (known !== null) warnGridExcess(space, sizes, extents, known);
    const start = axis === 'w' ? layout.pad.left : layout.pad.top;
    const align = gridAlign(space, axis);
    return {
      total,
      sizes,
      offsets: sizes.map(
        (size, i) =>
          start +
          geometry.offsetOf(cells[i]?.track ?? 0) +
          alignInCell(align, extents[i] ?? 0, size).pos,
      ),
    };
  };

  /** The tracks' axis: equal tracks, cells of `span` tracks, the child aligned within the cell. */
  const solveEqualTracks = (
    space: GridSpace,
    axis: Axis,
    others: readonly number[] | null,
  ): GridAxis => {
    const { layout, kids, cells, count } = space;
    const known = gridContent(space, axis);
    const track =
      known === null
        ? maxCellOf(
            cells,
            kids.map((_, i) => gridKidSize(space, i, axis, null, others)),
            layout.gap,
          )
        : trackSize(known, count, layout.gap);
    const total =
      space.known[axis] ??
      count * track + layout.gap * (count - 1) + padAxis(layout, axis);
    if (known === null && layout.grid?.min !== undefined)
      huggedCounts.set(
        space.frame,
        (huggedCounts.get(space.frame) ?? new Map()).set(total, count),
      );
    const extents = cells.map((cell) => spanExtent(track, cell.span, layout.gap));
    const sizes = kids.map((_, i) =>
      gridKidSize(space, i, axis, extents[i] ?? 0, others),
    );
    if (known !== null) warnGridExcess(space, sizes, extents, known);
    const start = axis === 'w' ? layout.pad.left : layout.pad.top;
    const align = gridAlign(space, axis);
    return {
      total,
      sizes,
      offsets: sizes.map(
        (size, i) =>
          start +
          trackOffset(cells[i]?.track ?? 0, track, layout.gap) +
          alignInCell(align, extents[i] ?? 0, size).pos,
      ),
    };
  };

  /** The tracks' axis: a track list (v4) or equal tracks. */
  const solveTracks = (
    space: GridSpace,
    axis: Axis,
    others: readonly number[] | null,
  ): GridAxis => {
    const grid = space.layout.grid;
    const list =
      grid?.fixed === undefined ? grid?.list : fixedTrackList(space.count, grid.fixed);
    return list === undefined
      ? solveEqualTracks(space, axis, others)
      : solveTrackList(space, axis, others, list);
  };

  /** The flow lines' axis: each with the extent of its largest child, stacked with the `lineGap`. */
  const solveLines = (
    space: GridSpace,
    axis: Axis,
    others: readonly number[] | null,
  ): GridAxis => {
    const { layout, kids, cells } = space;
    const natural = kids.map((_, i) => gridKidSize(space, i, axis, null, others));
    const extents = lineExtents(cells, space.lines, natural);
    const content = gridContent(space, axis);
    const reversed = layout.grid?.reverseLines === true;
    const stacked = stackLines(extents, layout.lineGap, reversed);
    if (content !== null) {
      const kept = kids.some(isIntended)
        ? stackLines(
            lineExtents(
              cells,
              space.lines,
              natural.map((size, i) => (isIntended(kids[i] as Kid) ? 0 : size)),
            ),
            layout.lineGap,
            false,
          ).total
        : stacked.total;
      warnFit(
        nodeName(space.frame),
        stacked.total - content,
        kept - content,
        kidsTolerance(kids, content),
      );
    }
    const extentOf = (i: number): number => extents[cells[i]?.line ?? 0] ?? 0;
    const sizes = kids.map((_, i) => gridKidSize(space, i, axis, extentOf(i), others));
    const start = axis === 'w' ? layout.pad.left : layout.pad.top;
    const align = gridAlign(space, axis);
    return {
      total: space.known[axis] ?? stacked.total + padAxis(layout, axis),
      sizes,
      offsets: sizes.map(
        (size, i) =>
          start +
          (stacked.tops[cells[i]?.line ?? 0] ?? 0) +
          alignInCell(align, extentOf(i), size).pos,
      ),
    };
  };

  /** The plan of a `grid` frame (see `layout.type: "grid"` in `docs/COMPONENT-FORMAT.md`). */
  const planGrid = (
    frame: FrameTemplate,
    layout: FrameLayout,
    kids: readonly Kid[],
    w: number | null,
    h: number | null,
    bounds: Limits,
  ): Plan => {
    const ordered = layout.reverse ? [...kids].reverse() : kids;
    const t = trackAxisOf(layout);
    const draft: GridSpace = {
      frame,
      layout,
      kids: ordered,
      t,
      known: { w, h },
      bounds,
      count: 1,
      cells: [],
      lines: 0,
    };
    const tracks = layout.grid ?? { vertical: true };
    const count =
      hugMemoOf(frame, t, draft.known[t]) ??
      trackCount(tracks, gridContent(draft, t) ?? gridBound(draft, t), layout.gap);
    const placed = placeCells(
      ordered.map((kid) => spanOf(kid.node)),
      count,
    );
    const space: GridSpace = { ...draft, count, ...placed };
    const solve = (axis: Axis, others: readonly number[] | null): GridAxis =>
      axis === t ? solveTracks(space, axis, others) : solveLines(space, axis, others);
    const horizontal = solve('w', null);
    const vertical = solve('h', horizontal.sizes);
    // In `rtl` the tracks (or the flow lines) run from right to left.
    const xOf = (i: number): number => {
      const x = horizontal.offsets[i] ?? 0;
      return layout.dir === 'rtl'
        ? mirrorMain(
            x,
            horizontal.sizes[i] ?? 0,
            layout.pad.left,
            horizontal.total - padAxis(layout, 'w'),
          )
        : x;
    };
    const byKid = new Map(
      ordered.map((kid, i): [Kid, Placement] => [
        kid,
        {
          kid,
          x: xOf(i),
          y: vertical.offsets[i] ?? 0,
          w: horizontal.sizes[i] ?? 0,
          h: vertical.sizes[i] ?? 0,
        },
      ]),
    );
    return {
      w: horizontal.total,
      h: vertical.total,
      placements: kids.map((kid) => byKid.get(kid) as Placement),
    };
  };

  /** Stores the frame's plan under the cache key and returns it. */
  const remember = (frame: FrameTemplate, key: string, plan: Plan): Plan => {
    let perFrame = planCache.get(frame);
    if (!perFrame) {
      perFrame = new Map();
      planCache.set(frame, perFrame);
    }
    perFrame.set(key, plan);
    return plan;
  };

  /**
   * A frame's plan: `null` on an axis = `hug` (the frame hugs its children). `limits` is the
   * available limit per hug axis, so the `fill`/`%` children contribute in the measurement.
   */
  const planFrame = (
    frame: FrameTemplate,
    w: number | null,
    h: number | null,
    limits: Limits = NO_LIMITS,
  ): Plan => {
    const bounds = effectiveBounds(w, h, limits);
    const key = planKey(w, h, bounds);
    const cached = planCache.get(frame)?.get(key);
    if (cached) return cached;

    const layout = layoutOf(frame);
    const all = visibleKids(frame);
    const flow = planFlow(frame, layout, flowKids(all, layout), w, h, bounds);
    return remember(frame, key, withAbsolute(frame, layout, all, flow));
  };

  /**
   * The main-axis sizes a `hug` frame's measuring pass gave, by frame and total: the build pass that places the frame at
   * that total keeps them for its `weightFill: false` children (decision 8 of #5622).
   */
  const hugMeasured = new Map<FrameTemplate, Map<string, readonly number[]>>();
  const measuredKey = (
    axis: Axis,
    total: number,
    others: readonly number[] | null,
  ): string => `${axis}|${Math.round(total * 1000)}|${others?.join(',') ?? ''}`;
  /** The sizes the measuring pass gave this frame at `total` on its main `axis`, when it kept them. */
  const measuredFor = (
    frame: FrameTemplate,
    layout: FrameLayout,
    axis: Axis,
    total: number | null,
    others: readonly number[] | null,
  ): readonly number[] | undefined => {
    if (total === null || layout.main !== axis || hugMeasured.size === 0)
      return undefined;
    return hugMeasured.get(frame)?.get(measuredKey(axis, total, others));
  };
  /** Keeps the measured main sizes of a frame with a `weightFill: false` child (the others need no memory). */
  const rememberMeasured = (
    frame: FrameTemplate,
    layout: FrameLayout,
    kids: readonly Kid[],
    axis: Axis,
    total: number,
    others: readonly number[] | null,
    sizes: readonly number[],
  ): void => {
    if (layout.main !== axis || !kids.some((kid) => takesOwnSize(kid.node))) return;
    const perFrame = hugMeasured.get(frame) ?? new Map<string, readonly number[]>();
    perFrame.set(measuredKey(axis, total, others), sizes);
    hugMeasured.set(frame, perFrame);
  };

  /** The plan of the children that take part in the flow (all of them in a `none` frame). */
  const planFlow = (
    frame: FrameTemplate,
    declared: FrameLayout,
    kids: readonly Kid[],
    w: number | null,
    h: number | null,
    bounds: Limits,
  ): Plan => {
    if (declared.kind === 'grid') return planGrid(frame, declared, kids, w, h, bounds);
    if (declared.wrap !== 'none') return planWrapped(frame, declared, kids, w, h, bounds);
    // `ignorePadding`: the ends of the main axis lose their padding; the cross axis grows per child.
    const bleeds = {
      w: crossBleeds(declared, kids, 'w'),
      h: crossBleeds(declared, kids, 'h'),
    };
    const layout = withMainBleed(declared, kids);
    const padW = layout.pad.left + layout.pad.right;
    const padH = layout.pad.top + layout.pad.bottom;
    const baselined = layout.kind === 'row' && layout.align === 'baseline';

    const solve = (
      axis: Axis,
      known: number | null,
      others: readonly number[] | null,
    ): { total: number; sizes: number[] } => {
      const pad = axis === 'w' ? padW : padH;
      let total = known;
      let preliminaryOf = measuredFor(frame, layout, axis, total, others);
      if (total === null) {
        const limit = bounds[axis];
        const space: AxisSpace = {
          content: null,
          bound: limit === null ? null : Math.max(0, limit - pad),
        };
        const preliminary = resolveAxis(
          frame,
          layout,
          kids,
          axis,
          space,
          others,
          bleeds[axis],
        );
        preliminaryOf = preliminary;
        total =
          baselined && axis === 'h'
            ? baselineExtent(kids, others ?? [], preliminary) + pad
            : hugTotal(layout, kids, axis, preliminary, pad, bleeds[axis]);
        rememberMeasured(frame, layout, kids, axis, total, others, preliminary);
      }
      const space: AxisSpace = {
        content: Math.max(0, total - pad),
        bound: null,
        ...(preliminaryOf !== undefined ? { measured: preliminaryOf } : {}),
      };
      return {
        total,
        sizes: resolveAxis(frame, layout, kids, axis, space, others, bleeds[axis]),
      };
    };

    const horizontal = solve('w', w, null);
    const vertical = solve('h', h, horizontal.sizes);
    const xs = positionAxis(
      layout,
      kids,
      'w',
      horizontal.sizes,
      horizontal.total,
      bleeds.w,
    );
    const ys = positionAxis(layout, kids, 'h', vertical.sizes, vertical.total, bleeds.h);
    if (baselined)
      baselineShifts(kidBaselines(kids, horizontal.sizes, vertical.sizes)).forEach(
        (offset, i) => (ys[i] = layout.pad.top + offset),
      );
    const plan: Plan = {
      w: horizontal.total,
      h: vertical.total,
      placements: kids.map((kid, i) => ({
        kid,
        x: xs[i] ?? 0,
        y: ys[i] ?? 0,
        w: horizontal.sizes[i] ?? 0,
        h: vertical.sizes[i] ?? 0,
      })),
    };
    return plan;
  };

  // --- style ----------------------------------------------------------------------------

  const stopsOf = (gradient: Pick<GradientSpec, 'stops'>): GradientStop[] =>
    gradient.stops.map((stop) => ({
      offset: stop.offset,
      color: ev<Color>(stop.color, 'none'),
    }));

  /**
   * The paint of a gradient, in the node's local px. The linear one follows the SVG/design-tool
   * convention (not CSS's `linear-gradient`): the angle grows clockwise with the y axis pointing
   * down (0° = left→right, 90° = top→bottom); the line passes through the center of the box, with
   * a length that covers the corners. The radial one is a circle (default radius: half the
   * smaller side) and the angular one sweeps the turn clockwise from its start angle.
   */
  const gradientPaint = (gradient: GradientSpec, w: number, h: number): Paint => {
    if (gradient.type === 'radial') {
      const [fx, fy] = gradient.center ?? [0.5, 0.5];
      return {
        type: 'radial',
        center: { x: fx * w, y: fy * h },
        radius: gradient.radius ?? Math.min(w, h) / 2,
        stops: stopsOf(gradient),
      };
    }
    if (gradient.type === 'angular') {
      const [fx, fy] = gradient.center ?? [0.5, 0.5];
      return {
        type: 'angular',
        center: { x: fx * w, y: fy * h },
        angle: gradient.angle ?? 0,
        stops: stopsOf(gradient),
      };
    }
    const rad = (gradient.angle * Math.PI) / 180;
    const dx = Math.cos(rad);
    const dy = Math.sin(rad);
    const length = Math.abs(w * dx) + Math.abs(h * dy);
    const cx = w / 2;
    const cy = h / 2;
    return {
      type: 'linear',
      start: { x: cx - (dx * length) / 2, y: cy - (dy * length) / 2 },
      end: { x: cx + (dx * length) / 2, y: cy + (dy * length) / 2 },
      stops: stopsOf(gradient),
    };
  };

  const isGradient = (value: unknown): value is GradientSpec =>
    typeof value === 'object' &&
    value !== null &&
    'type' in value &&
    (value.type === 'linear' || value.type === 'radial' || value.type === 'angular');

  const fillsOf = (fill: Expr<FillSpec> | undefined, w: number, h: number): Paint[] => {
    const value = ev<FillSpec>(fill, 'none');
    if (typeof value === 'string')
      return isNone(value) ? [] : [{ type: 'solid', color: value }];
    if (isGradient(value))
      return value.stops.length > 0 ? [gradientPaint(value, w, h)] : [];
    return [];
  };

  const strokeOf = (
    spec: StrokeSpec | undefined,
    defaultAlign: 'inside' | 'center',
    scale: number,
  ): Stroke | undefined => {
    if (!spec) return undefined;
    const color = str(spec.color, 'none');
    if (isNone(color)) return undefined;
    const width = Math.max(0, num(spec.width, 1));
    const dash = dashOf(spec.dash);
    const offset = offsetOf(spec.offset);
    return {
      paints: [{ type: 'solid', color }],
      width: width / scale,
      align: spec.align ?? defaultAlign,
      ...(dash ? { dash } : {}),
      ...(offset > 0 ? { offset: offset / scale } : {}),
      ...strokeStyleOf(spec),
      ...strokeRadiusOf(spec),
    };
  };

  /** `stroke.cornerRadius` (format 4, only `frame` and `rect`): the outline's radius, resolved like the node's. */
  const strokeRadiusOf = (spec: StrokeSpec): Pick<Stroke, 'cornerRadius'> =>
    spec.cornerRadius === undefined
      ? {}
      : { cornerRadius: radiusValue(spec.cornerRadius as Expr<unknown>) };

  /** `stroke.dash` (list, or an expression returning the list): invalid = no dashing, with a warning. */
  const dashOf = (expr: StrokeSpec['dash']): readonly number[] | undefined => {
    if (expr === undefined) return undefined;
    const value = ev<unknown>(expr as Expr<unknown>, undefined);
    if (value === undefined || value === null) return undefined;
    const valid =
      Array.isArray(value) &&
      value.every((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0);
    if (!valid) invalidValue('stroke.dash', value);
    return valid ? (value as readonly number[]) : undefined;
  };

  /** `stroke.offset` in px: negative (coming from a token) falls to 0 with a warning. */
  const offsetOf = (expr: StrokeSpec['offset']): number => {
    if (expr === undefined) return 0;
    const value = num(expr as Expr<number>, 0);
    if (value < 0) invalidValue('stroke.offset', value);
    return Math.max(0, value);
  };

  /** `cap`, `join` and `sides` (format 4): only enter the scene when the key exists and is valid. */
  const strokeStyleOf = (
    spec: StrokeSpec,
  ): Pick<Stroke, 'cap' | 'join' | 'sides' | 'scale'> => {
    const cap = pick(spec.cap, STROKE_CAPS);
    const join = pick(spec.join, STROKE_JOINS);
    const sides = sidesOf(spec.sides);
    return {
      ...(cap ? { cap } : {}),
      ...(join ? { join } : {}),
      ...(sides ? { sides } : {}),
      ...(spec.scale === false ? { scale: false } : {}),
    };
  };

  const pick = <T extends string>(
    expr: Expr<T> | undefined,
    allowed: readonly T[],
  ): T | undefined => {
    if (expr === undefined) return undefined;
    const value = str(expr as Expr<string>, '');
    return (allowed as readonly string[]).includes(value) ? (value as T) : undefined;
  };

  const sidesOf = (
    expr: Expr<readonly StrokeSide[]> | undefined,
  ): StrokeSide[] | undefined => {
    if (expr === undefined) return undefined;
    const value = ev<unknown>(expr as Expr<unknown>, undefined);
    if (!Array.isArray(value)) return undefined;
    const sides = STROKE_SIDES.filter((side) => value.includes(side));
    // The four sides are the whole outline, with the corner radius: the scene does not carry `sides`.
    return sides.length > 0 && sides.length < STROKE_SIDES.length ? sides : undefined;
  };

  /** A shadow number: no value is `fallback`; text or another non-number is `fallback` with a warning. */
  const shadowNumber = (expr: Expr<number> | undefined, label: string): number => {
    const value = ev<unknown>(expr as Expr<unknown> | undefined, undefined);
    if (value === undefined || value === null || value === '') return 0;
    const n = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(n)) invalidValue(label, value);
    return Number.isFinite(n) ? n : 0;
  };

  /** One shadow of the list (or the only one): color `none` gives no shadow; `spread` only enters when it is not 0 and `inner` when it is true. */
  const shadowOf = (shadow: ShadowSpec, scale: number): Shadow[] => {
    const color = str(shadow.color, 'none');
    if (isNone(color)) return [];
    const blur = shadowNumber(shadow.blur as Expr<number> | undefined, 'shadow.blur');
    if (blur < 0) invalidValue('shadow.blur', blur);
    const spread =
      shadowNumber(shadow.spread as Expr<number> | undefined, 'shadow.spread') / scale;
    return [
      {
        color,
        offset: {
          x: shadowNumber(shadow.x as Expr<number> | undefined, 'shadow.x') / scale,
          y: shadowNumber(shadow.y as Expr<number> | undefined, 'shadow.y') / scale,
        },
        blur: Math.max(0, blur) / scale,
        ...(spread !== 0 ? { spread } : {}),
        ...(shadow.inner === true ? { inner: true } : {}),
      },
    ];
  };

  /** The node's shadows, in list order (the first stays on top). */
  const effectsOf = (node: TemplateNode, scale: number): Shadow[] => {
    const shadow = node.shadow;
    if (!shadow) return [];
    const list: readonly ShadowSpec[] = Array.isArray(shadow)
      ? (shadow as readonly ShadowSpec[])
      : [shadow as ShadowSpec];
    return list.flatMap((spec) => shadowOf(spec, scale));
  };

  // --- outline gap (`stroke.gap`) ------------------------------------------------------------

  /** The nodes that open a gap and the nodes built per template node: the gap is resolved at the end. */
  const gapNeeds: { id: string; name: string; padding: number }[] = [];
  const builtIds = new Map<TemplateNode, string>();

  const registerGap = (
    node: TemplateNode,
    id: string,
    stroke: Stroke | undefined,
  ): void => {
    const gap =
      node.type === 'frame' || node.type === 'rect' ? node.stroke?.gap : undefined;
    if (gap && stroke)
      gapNeeds.push({ id, name: gap.node, padding: num(gap.padding, 0) });
  };

  /** The first template node with that name (template order, depth-first). */
  const firstNamed = (node: TemplateNode, name: string): TemplateNode | undefined => {
    if (nodeName(node) === name) return node;
    if (node.type !== 'frame') return undefined;
    for (const child of node.children ?? []) {
      const found = firstNamed(child, name);
      if (found) return found;
    }
    return undefined;
  };

  const withGaps = (root: FrameNode): FrameNode =>
    applyGaps(
      root,
      gapNeeds.map((need) => {
        const target = firstNamed(component.template, need.name);
        return {
          id: need.id,
          target: target && builtIds.get(target),
          padding: need.padding,
        };
      }),
    );

  /** One corner radius: no value is 0; a negative or non-numeric value is 0 with a warning. */
  const radiusItem = (value: unknown): number => {
    if (value === undefined || value === null || value === '') return 0;
    const n = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(n) || n < 0) invalidValue('cornerRadius', value);
    return Number.isFinite(n) ? Math.max(0, n) : 0;
  };

  const radiusOf = (node: TemplateNode): CornerRadius =>
    radiusValue(node.cornerRadius as Expr<unknown> | undefined);

  /** A corner radius expression (a number, or a list of 4 items, each one an expression too). */
  const radiusValue = (expr: Expr<unknown> | undefined): CornerRadius => {
    const value = ev<unknown>(expr, 0);
    if (Array.isArray(value) && value.length === 4) {
      const [a, b, c, d] = value.map((item) =>
        radiusItem(ev<unknown>(item as Expr<unknown>, 0)),
      );
      return [a ?? 0, b ?? 0, c ?? 0, d ?? 0];
    }
    return radiusItem(value);
  };

  // --- node assembly --------------------------------------------------------------------

  /** The evaluated `rotation` (degrees); with no value, 0 or non-finite, the node does not rotate. */
  const rotationOf = (node: TemplateNode): { rotation?: number } => {
    const degrees = num(node.rotation, 0);
    return degrees === 0 ? {} : { rotation: degrees };
  };

  /**
   * `overlay: true` on the scene node, only at the top level of a component with no `screen`: inside a
   * `component` node (nesting depth > 0) or in a `screen` component there are no child markings to go above.
   */
  const overlayOf = (node: TemplateNode): { overlay?: true } =>
    node.overlay === true && componentDepth === 0 && original.screen === undefined
      ? { overlay: true }
      : {};

  /**
   * `href` on the scene node (`action: { open }`, RN4 of #4150): the evaluated address when it is a live link; an empty
   * value is no link and no warning, any other text is no link with `invalid value in action.open`.
   */
  const actionOf = (node: TemplateNode): { href?: string } => {
    if (node.action === undefined) return {};
    const { href, invalid } = linkOf(ev<unknown>(node.action.open as Expr<unknown>, ''));
    if (invalid !== undefined) invalidValue('action.open', invalid);
    return href === undefined ? {} : { href };
  };

  /**
   * The evaluated `blendMode`; with no value, an empty one or `normal` the node has none; a value outside the 16
   * (from an expression) is `normal` with a warning.
   */
  const blendModeOf = (node: TemplateNode): { blendMode?: BlendMode } => {
    const value = ev<unknown>(node.blendMode as Expr<unknown> | undefined, undefined);
    if (value === undefined || value === null || value === '') return {};
    const mode = allowedValue(value, BLEND_MODES);
    if (mode === undefined) {
      invalidValue('blendMode', value);
      return {};
    }
    return mode === 'normal' ? {} : { blendMode: mode };
  };

  /** The inner root's own non-normal mode is the nearer one and wins; otherwise the `component` node's reaches the drawing. */
  const innerBlendOf = (
    node: TemplateNode,
    root: SceneNode,
  ): { blendMode?: BlendMode } => (root.blendMode === undefined ? blendModeOf(node) : {});

  /** The evaluated `scale`; with no value or 1 the node does not scale, an invalid one (negative, not a number) is 1 with a warning. */
  const scaleOf = (node: TemplateNode): { scale?: number } => {
    const value = ev<unknown>(node.scale as Expr<unknown> | undefined, undefined);
    if (value === undefined || value === null || value === '') return {};
    const n = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(n) || n < 0) {
      invalidValue('scale', value);
      return {};
    }
    return n === 1 ? {} : { scale: n };
  };

  /** The evaluated `backdropBlur` of a frame or rect; 0, absent or invalid (negative, not a number, with a warning) is omitted. */
  const backdropBlurOf = (node: TemplateNode): { backdropBlur?: number } => {
    if (node.type !== 'frame' && node.type !== 'rect') return {};
    const value = ev<unknown>(node.backdropBlur as Expr<unknown> | undefined, undefined);
    if (value === undefined || value === null || value === '') return {};
    const n = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(n) || n < 0) {
      invalidValue('backdropBlur', value);
      return {};
    }
    return n === 0 ? {} : { backdropBlur: n };
  };

  /** The inner root's own `scale` times the `component` node's: they compose by multiplying. */
  const composedScale = (own: number | undefined, node: TemplateNode): number =>
    (own ?? 1) * (scaleOf(node).scale ?? 1);

  /** The evaluated `filter.grayscale` (clamped to 0..1); an invalid value is 0 with a warning. */
  const grayscaleOf = (node: TemplateNode): number => {
    const value = ev<unknown>(
      node.filter?.grayscale as Expr<unknown> | undefined,
      undefined,
    );
    if (value === undefined || value === null || value === '') return 0;
    const n = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(n)) {
      invalidValue('filter.grayscale', value);
      return 0;
    }
    return clampGrayscale(n);
  };

  /** The node's built subtree through its `filter` (the drawing of a `component` node included). */
  const filtered = <T extends SceneNode>(node: TemplateNode, built: T): T =>
    node.filter === undefined ? built : grayscaleNode(built, grayscaleOf(node));

  const common = (
    node: TemplateNode,
    id: string,
    x: number,
    y: number,
    w: number,
    h: number,
  ) => ({
    ...baseNode({ id, name: nodeName(node) }),
    opacity: Math.min(1, Math.max(0, num(node.opacity, 1))),
    transform: translate(x, y),
    ...rotationOf(node),
    ...scaleOf(node),
    ...blendModeOf(node),
    ...overlayOf(node),
    ...actionOf(node),
    width: w,
    height: h,
    fills: fillsOf(node.fill, w, h),
    effects: effectsOf(node, 1),
  });

  /**
   * The frame's `clipPath` as the scene's: `d` in `viewBox` units with the matrix that scales each axis to the
   * frame's box (a different proportion stretches it, with no warning), mirrored inside the box in `rtl` with `mirror`.
   */
  const frameClipPath = (
    frame: FrameTemplate,
    w: number,
    h: number,
  ): ClipPath | undefined => {
    const clip = frame.clipPath;
    if (clip === undefined) return undefined;
    const [vbW, vbH] = clip.viewBox;
    const sx = vbW > 0 ? w / vbW : 1;
    const sy = vbH > 0 ? h / vbH : 1;
    const mirror = dirOf(frame) === 'rtl' && bool(clip.mirror, false);
    const transform: Matrix = mirror ? [-sx, 0, 0, sy, w, 0] : [sx, 0, 0, sy, 0, 0];
    return { d: str(clip.d, ''), fillRule: clip.fillRule ?? 'nonzero', transform };
  };

  const buildFrame = (
    frame: FrameTemplate,
    path: string,
    x: number,
    y: number,
    w: number,
    h: number,
    isRoot: boolean,
  ): FrameNode => {
    const plan = planFrame(frame, w, h);
    const stroke = strokeOf(frame.stroke, 'inside', 1);
    builtIds.set(frame, `${prefix}/${path}`);
    registerGap(frame, `${prefix}/${path}`, stroke);
    const children = plan.placements.flatMap((p) => {
      const kidPath = `${path}.${p.kid.index}`;
      const built = buildNode(p.kid.node, kidPath, p.x, p.y, p.w, p.h);
      const defaults =
        p.kid.node.type === 'slot' ? buildFallback(p.kid.node, kidPath, p) : undefined;
      return [built, defaults].filter((n): n is SceneNode => n !== undefined);
    });
    const base = {
      ...common(frame, `${prefix}/${path}`, x, y, w, h),
      ...backdropBlurOf(frame),
      ...(stroke ? { stroke } : {}),
      type: 'frame' as const,
      clip: bool(frame.clip, isRoot),
      cornerRadius: radiusOf(frame),
      children,
    };
    const clipBox = base.clip ? clipBoxOf(base) : undefined;
    const clipPath = frameClipPath(frame, w, h);
    return {
      ...base,
      ...(clipBox ? { clipBox } : {}),
      ...(clipPath ? { clipPath } : {}),
    };
  };

  const buildPath = (
    node: PathTemplate,
    id: string,
    x: number,
    y: number,
    w: number,
    h: number,
  ): SceneNode => {
    const [vbW, vbH] = node.viewBox;
    const sx = vbW > 0 ? w / vbW : 1;
    const sy = vbH > 0 ? h / vbH : 1;
    if (Math.abs(sx - sy) > 1e-6 * Math.max(1, Math.abs(sx), Math.abs(sy))) {
      warn('engine.iconStretched');
    }
    const scale = (Math.abs(sx) + Math.abs(sy)) / 2 || 1;
    const stroke = strokeOf(node.stroke, 'center', scale);
    // `mirror` in `rtl`: flips horizontally inside the node's box (x + w is the right edge).
    const mirror = dirOf(node) === 'rtl' && bool(node.mirror, false);
    const transform: Matrix = mirror ? [-sx, 0, 0, sy, x + w, y] : [sx, 0, 0, sy, x, y];
    return {
      ...common(node, id, x, y, vbW, vbH),
      transform,
      effects: effectsOf(node, scale),
      ...(stroke ? { stroke } : {}),
      type: 'path',
      d: str(node.d, ''),
      fillRule: node.fillRule ?? 'nonzero',
    };
  };

  /** The points of a `polyline`, one per row; a row with no number in `x` or `y` is a gap (`undefined`). */
  const polylinePoints = (node: PolylineTemplate): (PolylinePoint | undefined)[] =>
    polylinePointsOf(node, values, colorContext);

  /** A bound of the range (instance scope): a number, or none (the data's bound applies, with no warning). */
  const polylineBound = (expr: Expr<number> | undefined): number | undefined =>
    expr === undefined
      ? undefined
      : toNumber(ev<unknown>(expr as Expr<unknown>, undefined));

  /** `curve`: `linear` or `smooth`; another value from an expression draws `linear` with a warning. */
  const polylineCurve = (node: PolylineTemplate): 'linear' | 'smooth' => {
    const value = ev<unknown>(node.curve as Expr<unknown> | undefined, undefined);
    if (value === 'smooth') return 'smooth';
    if (value !== undefined && value !== null && value !== 'linear')
      invalidValue('curve', value);
    return 'linear';
  };

  /** One path of the polyline's group, in the node's local box. */
  const polylinePath = (
    id: string,
    name: string,
    w: number,
    h: number,
    d: string,
    paint: Pick<PathNode, 'fills' | 'effects'> & { stroke?: Stroke },
  ): PathNode => ({
    ...baseNode({ id, name }),
    width: w,
    height: h,
    ...paint,
    type: 'path',
    d,
    fillRule: 'nonzero',
  });

  /**
   * `polyline`: a scene `group` with the area (`fill`, closed down to the bottom edge of the box) and
   * the line (`stroke`, always centered) as paths in the node's local space. The shadow goes on the
   * line or, with no line, on the area. Nothing is drawn with fewer than 2 valid points.
   */
  const buildPolyline = (
    node: PolylineTemplate,
    id: string,
    x: number,
    y: number,
    w: number,
    h: number,
  ): SceneNode => {
    const curve = polylineCurve(node);
    const mirror = dirOf(node) === 'rtl' && bool(node.mirror, false);
    const bounds = {
      xMin: polylineBound(node.xMin),
      xMax: polylineBound(node.xMax),
      yMin: polylineBound(node.yMin),
      yMax: polylineBound(node.yMax),
    };
    const geometry = polylineGeometry(polylinePoints(node), bounds, w, h, {
      mirror,
      curve,
    });
    const fills = fillsOf(node.fill, w, h);
    const edge = strokeOf(node.stroke, 'center', 1);
    const line =
      edge && geometry.line !== '' ? { ...edge, align: 'center' as const } : undefined;
    const shadows = effectsOf(node, 1);
    const children: PathNode[] = [];
    if (fills.length > 0 && geometry.area !== '')
      children.push(
        polylinePath(`${id}/area`, 'area', w, h, geometry.area, {
          fills,
          effects: line ? [] : shadows,
        }),
      );
    if (line)
      children.push(
        polylinePath(`${id}/line`, 'line', w, h, geometry.line, {
          fills: [],
          effects: shadows,
          stroke: line,
        }),
      );
    return {
      ...common(node, id, x, y, w, h),
      fills: [],
      effects: [],
      type: 'group',
      children,
    };
  };

  const icons = options.icons ?? original.resolvedIcons;

  /** The node's icon name, already evaluated. */
  const iconName = (node: IconTemplate): string => str(node.name, '');

  /** The `viewBox` box of the node's icon (the set's when the name is unknown); without warning. */
  const iconBox = (node: IconTemplate): readonly [number, number] =>
    resolveIcon(icons, iconName(node))?.viewBox ?? icons?.viewBox ?? DEFAULT_ICON_VIEWBOX;

  /** Stroke or fill color of a path: `true` and absent take the node's color. */
  const iconPaint = (
    value: boolean | string | undefined,
    nodeColor: string,
  ): string | undefined => {
    if (value === false) return undefined;
    return typeof value === 'string' ? value : nodeColor;
  };

  /**
   * The paint of an icon gradient, in `viewBox` units (the path node is in that space): the linear
   * one by `from`/`to` keeps the points, the others use the component's `gradientPaint` on the box.
   * The node's color does not tint it.
   */
  const iconGradientPaint = (
    gradient: IconGradient,
    box: readonly [number, number],
  ): Paint => {
    if (gradient.type === 'linear' && 'from' in gradient)
      return {
        type: 'linear',
        start: { x: gradient.from[0], y: gradient.from[1] },
        end: { x: gradient.to[0], y: gradient.to[1] },
        stops: stopsOf(gradient),
      };
    return gradientPaint(gradient, box[0], box[1]);
  };

  /** Path fill: explicit `fill`, otherwise the node's color, unless it only has a stroke. */
  const iconFills = (
    iconPath: IconPath,
    nodeColor: string,
    box: readonly [number, number],
  ): Paint[] => {
    const wanted = iconPath.fill ?? iconPath.stroke === undefined;
    if (typeof wanted === 'object') return [iconGradientPaint(wanted, box)];
    const color = iconPaint(wanted, nodeColor);
    return color === undefined || isNone(color) ? [] : [{ type: 'solid', color }];
  };

  /** Path stroke (`stroke`), with the node's width when it overrides it. */
  const iconStroke = (
    iconPath: IconPath,
    nodeColor: string,
    strokeWidth: number | undefined,
  ): Stroke | undefined => {
    if (iconPath.stroke === undefined) return undefined;
    const color = iconPaint(iconPath.stroke, nodeColor);
    if (color === undefined || isNone(color)) return undefined;
    return {
      paints: [{ type: 'solid', color }],
      width: strokeWidth ?? iconPath.width ?? 1,
      align: 'center',
      ...(iconPath.cap ? { cap: iconPath.cap } : {}),
      ...(iconPath.join ? { join: iconPath.join } : {}),
    };
  };

  const iconPathNode = (
    iconPath: IconPath,
    id: string,
    box: readonly [number, number],
    nodeColor: string,
    strokeWidth: number | undefined,
  ): PathNode => {
    const stroke = iconStroke(iconPath, nodeColor, strokeWidth);
    return {
      ...baseNode({ id, name: 'icon-path' }),
      width: box[0],
      height: box[1],
      fills: iconFills(iconPath, nodeColor, box),
      ...(stroke ? { stroke } : {}),
      type: 'path',
      d: iconPath.d,
      fillRule: iconPath.fillRule ?? 'nonzero',
    };
  };

  /** The icon's `clip` as the scene's `clipPath`: in `viewBox` units, with the children's matrix. */
  const iconClipPath = (
    clip: IconClip | undefined,
    matrix: Matrix,
  ): ClipPath | undefined =>
    clip === undefined
      ? undefined
      : { d: clip.d, fillRule: clip.fillRule ?? 'nonzero', transform: matrix };

  /** The paths of an icon scaled from its `viewBox` to the box (flipped inside it when `mirror`), and its clip. */
  const iconPaths = (
    found: { def: IconDef; viewBox: readonly [number, number] },
    id: string,
    w: number,
    h: number,
    color: string,
    strokeWidth: number | undefined,
    mirror: boolean,
  ): { children: PathNode[]; clipPath: ClipPath | undefined } => {
    const [vbW, vbH] = found.viewBox;
    const sx = vbW > 0 ? w / vbW : 1;
    const sy = vbH > 0 ? h / vbH : 1;
    const matrix: Matrix = mirror ? [-sx, 0, 0, sy, w, 0] : [sx, 0, 0, sy, 0, 0];
    const children = found.def.paths.map((iconPath, i) => ({
      ...iconPathNode(iconPath, `${id}/${i}`, found.viewBox, color, strokeWidth),
      transform: matrix,
    }));
    return { children, clipPath: iconClipPath(found.def.clip, matrix) };
  };

  /** The group of an icon run: the icon at the origin of its box (the drawers move it to the piece). */
  const iconGroup = (
    found: { def: IconDef; viewBox: readonly [number, number] },
    at: {
      id: string;
      name: string;
      w: number;
      h: number;
      color: string;
      mirror: boolean;
    },
  ): GroupNode => {
    const { children, clipPath } = iconPaths(
      found,
      at.id,
      at.w,
      at.h,
      at.color,
      undefined,
      at.mirror,
    );
    return {
      ...baseNode({ id: at.id, name: at.name }),
      width: at.w,
      height: at.h,
      type: 'group',
      children,
      ...(clipPath ? { clipPath } : {}),
    };
  };

  /** The icon becomes a group with one path per stroke, scaled from the `viewBox` to the node's box. */
  const buildIcon = (
    node: IconTemplate,
    id: string,
    x: number,
    y: number,
    w: number,
    h: number,
  ): SceneNode => {
    const name = iconName(node);
    const found = resolveIcon(icons, name);
    const base = { ...common(node, id, x, y, w, h), name: name || 'icon' };
    if (found === undefined) {
      warn('engine.iconUnknown', { name });
      return { ...base, type: 'unknown', sourceType: 'icon' };
    }
    const [vbW, vbH] = found.viewBox;
    const sx = vbW > 0 ? w / vbW : 1;
    const sy = vbH > 0 ? h / vbH : 1;
    if (Math.abs(sx - sy) > 1e-6 * Math.max(1, Math.abs(sx), Math.abs(sy)))
      warn('engine.iconStretched');
    const color = str(node.color, '#000000');
    const strokeWidth =
      node.strokeWidth === undefined ? undefined : Math.max(0, num(node.strokeWidth, 1));
    // The node's `mirror` (or, absent, the icon's in the set): in `rtl` the paths flip inside the box.
    const mirror = dirOf(node) === 'rtl' && bool(node.mirror, found.def.mirror === true);
    const { children, clipPath } = iconPaths(found, id, w, h, color, strokeWidth, mirror);
    return { ...base, type: 'group', children, ...(clipPath ? { clipPath } : {}) };
  };

  /** The `$lines` key that cites this node: the name, with the row scope when inside a `repeat`. */
  const linesKeyOf = (node: TextTemplate): string =>
    node.name === undefined
      ? ''
      : node.linesScope === undefined
        ? node.name
        : `${node.linesScope}:${node.name}`;
  const recordLines = (node: TextTemplate, count: number): void => {
    lineCounts.set(linesKeyOf(node), count);
  };
  const measuredLines = (m: TextMetrics): number =>
    m.lineCount ?? Math.max(1, m.lines?.length ?? 1);

  /** Is it worth checking whether the text exceeds the height? No, if `maxLines`/`ellipsis` cut it on purpose. */
  const checksOverflow = (font: MeasureFont, w: number): boolean =>
    font.maxLines === undefined && font.ellipsis !== true && w > EPS;

  /** Do the wrapped lines exceed the node's height with nothing cutting them (`maxLines`/`ellipsis`)? */
  const warnTextTooTall = (
    node: TextTemplate,
    height: (() => number) | number,
    font: MeasureFont,
    w: number,
    h: number,
  ): void => {
    if (!checksOverflow(font, w)) return;
    const measured = typeof height === 'number' ? height : height();
    if (measured > h + textTolerance(h))
      warnShort('engine.textTooBig', nodeName(node), measured - h);
  };

  /**
   * The word wider than the box (decision 3 of #1631). Text only wraps between words, so the one
   * that does not fit stays alone on a line; with `wrap: none` the line is the whole paragraph.
   * Only the lines with a space wrapped by word (which already fit) and those that the
   * `wordSafeWidth` shortcut (letters × size plus spacing) proves fit are skipped, which only
   * holds for narrow letters (below U+2000: emoji and CJK can exceed 1em). The rest is measured
   * without a limit. It does not use `TextMetrics.width`, which the app's measurer clamps to the
   * limit. Returns the width of the widest, or 0.
   */
  const widestWord = (lines: readonly string[], font: MeasureFont, w: number): number => {
    const advance = font.size + font.letterSpacing;
    const free: MeasureFont = { ...font };
    delete free.maxLines;
    delete free.ellipsis;
    const spaced = font.wrap !== 'none';
    const fitsByAdvance = (line: string): boolean =>
      [...line].length * advance <= w &&
      ![...line].some((ch) => (ch.codePointAt(0) ?? 0) >= 0x2000);
    let widest = 0;
    for (const line of lines) {
      if ((spaced && line.includes(' ')) || fitsByAdvance(line)) continue;
      widest = Math.max(widest, options.measure(line, free).width);
    }
    return widest;
  };

  /** Does a word (or a chip) exceed the node's width with nothing cutting the text? */
  const warnTextTooWide = (
    node: TextTemplate,
    widest: (() => number) | number,
    font: MeasureFont,
    w: number,
  ): void => {
    if (!checksOverflow(font, w)) return;
    const measured = typeof widest === 'number' ? widest : widest();
    if (measured > w + textTolerance(w))
      warnShort('engine.textTooBig', nodeName(node), measured - w);
  };

  /** The scene's text and, with `runs`, the resolved runs and their layout in the box. */
  const textContent = (
    node: TextTemplate,
    id: string,
    font: MeasureFont,
    w: number,
    h: number,
  ): { text: string; extra: { runs?: SceneTextRun[]; runLayout?: RunLayout } } => {
    const cited = citedLines.has(linesKeyOf(node));
    if (node.runs === undefined) {
      const text = plainText(node);
      const measured = () => remembered(node, w, () => options.measure(text, font, w));
      warnTextTooTall(node, () => measured().height, font, w, h);
      warnTextTooWide(node, () => widestWord(measured().lines ?? [], font, w), font, w);
      if (cited) recordLines(node, text === '' ? 0 : measuredLines(measured()));
      return { text, extra: {} };
    }
    const rich = richRuns(node, font, id);
    const runLayout = layoutRuns(rich.runs, richBase(node, font), options.measure, w);
    warnTextTooTall(node, runLayout.height, font, w, h);
    warnTextTooWide(node, runLayout.width, font, w);
    const text = rich.scene.map((run) => run.text).join('');
    const hasBox = rich.runs.some((run) => run.inline !== undefined);
    if (cited) recordLines(node, text === '' && !hasBox ? 0 : runLayout.lines.length);
    return { text, extra: { runs: rich.scene, runLayout } };
  };

  /** The scene's `align`. Rich text (`runs`) does not justify: the scene says `left`, which is what was laid out. */
  const styleAlign = (node: TextTemplate): TextStyle['align'] => {
    const value = physicalAlign(node);
    return value === 'justify' && node.runs !== undefined ? 'left' : value;
  };

  const verticalAlignOf = (node: TextTemplate): TextStyle['verticalAlign'] =>
    oneOf(
      node.font?.verticalAlign,
      // `cap-middle` only exists in formatVersion 4; before it, coming from an expression, it is a value outside the set.
      original.formatVersion >= 4
        ? ['top', 'middle', 'bottom', 'cap-middle']
        : ['top', 'middle', 'bottom'],
      'top',
    );

  /** The node's `baselinePadding.top` in a box of width `w`: never less than the font's baseline. */
  const baselineTopOf = (node: TextTemplate, w: number): number | undefined => {
    const top = baselinePaddingOf(node)?.top;
    return top === undefined ? undefined : Math.max(top, baselinesOf(node, w).first);
  };

  /** The `style` keys that only enter when off the default: decoration, wrapping, ellipsis and line limit. */
  const textStyleExtras = (node: TextTemplate, font: MeasureFont): Partial<TextStyle> => {
    const font0: FontSpec = node.font ?? {};
    const decoration = oneOf(
      font0.decoration,
      ['none', 'underline', 'line-through'],
      'none',
    );
    return {
      ...decorationOf(decoration, font0.decorationStyle),
      ...(font.wrap === 'none' ? { wrap: 'none' as const } : {}),
      ...(font.ellipsis === true ? { ellipsis: true } : {}),
      ...(font.maxLines !== undefined ? { maxLines: font.maxLines } : {}),
    };
  };

  /** The scene `style` of a text node: the measured font, the effective direction and the baseline. */
  const textStyleOf = (
    node: TextTemplate,
    font: MeasureFont,
    baselineTop: number | undefined,
  ): TextStyle => ({
    fontFamily: font.family,
    fontSize: font.size,
    fontWeight: font.weight,
    italic: font.italic,
    lineHeight: font.lineHeight,
    letterSpacing: font.letterSpacing,
    // `justify` only exists in formatVersion 4; before it, coming from an expression, it is a value outside the set.
    align: styleAlign(node),
    ...(dirOf(node) === 'rtl' ? { direction: 'rtl' as const } : {}),
    // With `baselinePadding.top` the `verticalAlign` no longer applies (the first baseline rules).
    verticalAlign: baselineTop === undefined ? verticalAlignOf(node) : 'top',
    ...(baselineTop === undefined ? {} : { baselineTop }),
    ...textStyleExtras(node, font),
  });

  const buildText = (
    node: TextTemplate,
    id: string,
    x: number,
    y: number,
    w: number,
    h: number,
  ): SceneNode => {
    const font = fittedFont(node, w);
    const style = textStyleOf(node, font, baselineTopOf(node, w));
    const { text, extra } = textContent(node, id, font, w, askedHeights.get(node) ?? h);
    const color = str(node.color, '#000000');
    const stroke = strokeOf(node.stroke, 'inside', 1);
    const result: TextNode = {
      ...common(node, id, x, y, w, h),
      fills: isNone(color) ? [] : [{ type: 'solid', color }],
      ...(stroke ? { stroke } : {}),
      type: 'text',
      text,
      style,
      ...extra,
    };
    return result;
  };

  /**
   * `image` becomes a rectangle: the node's `fill` is the background and, on top, the `image`
   * paint with the URL (the literal, or the field's value if it is non-empty text). The model
   * does not download the image or apply the URL policy (whoever draws decides); the layout does
   * not depend on it.
   */
  const IMAGE_FITS: readonly ImageFit[] = ['cover', 'contain', 'fill', ...IMAGE_FITS_V4];

  /** The image's fit: no value is `cover`; a value outside the fits is `cover` with a warning. */
  const fitOf = (node: ImageTemplate): ImageFit =>
    checked(node.fit, IMAGE_FITS, 'cover', 'image.fit');

  const buildImage = (
    node: ImageTemplate,
    id: string,
    x: number,
    y: number,
    w: number,
    h: number,
  ): SceneNode => {
    const raw = typeof node.src === 'string' ? node.src : ev<unknown>(node.src, '');
    const text = typeof raw === 'string' ? raw.trim() : '';
    // A package file draws from the package; an http(s) text from the web (the policy is the
    // renderer's); anything else, the placeholder.
    const source = isPackageImagePath(text)
      ? { asset: text }
      : /^https?:\/\//i.test(text)
        ? { url: text }
        : {};
    const stroke = strokeOf(node.stroke, 'inside', 1);
    const base = common(node, id, x, y, w, h);
    return {
      ...base,
      fills: [...base.fills, { type: 'image', fit: fitOf(node), ...source }],
      ...(stroke ? { stroke } : {}),
      type: 'rect',
      cornerRadius: radiusOf(node),
    };
  };

  /**
   * The inner component drawn in the node's box: the node is the inner root frame (ids prefixed by
   * `<path>/component`), named after the node or, without a name, the inner component. The node's
   * `opacity`, `rotation` and `scale` apply to the whole drawing. Its warnings and "does not fit" shortfalls
   * come to this instance. Unavailable: nothing.
   */
  const buildComponent = (
    node: ComponentNodeTemplate,
    path: string,
    x: number,
    y: number,
    w: number,
    h: number,
  ): SceneNode | undefined => {
    const plan = componentPlan(node);
    if (plan === undefined) return undefined;
    const drawn = instantiate(
      plan.component,
      plan.values,
      { x, y, width: w, height: h },
      componentOptions(node, path),
    );
    for (const message of drawn.messages)
      warn(message.code as ModelMessageTemplateCode, message.params);
    for (const [text, missing] of Object.entries(drawn.shortfalls ?? {}))
      shortfalls.set(text, Math.max(shortfalls.get(text) ?? 0, missing));
    const { root } = drawn;
    // The node's rotation adds to the inner root's own.
    const { rotation: own = 0, scale: ownScale, ...rest } = root;
    const rotation = own + num(node.rotation, 0);
    // The node's scale composes with the inner root's own (and with the outer ones, by the nesting).
    const scale = composedScale(ownScale, node);
    // The scene node is the inner root (`<path>/component/root`): a `stroke.gap` naming the node opens on it.
    builtIds.set(node, root.id);
    return {
      ...rest,
      name: node.name ?? plan.component.name,
      opacity: root.opacity * Math.min(1, Math.max(0, num(node.opacity, 1))),
      ...(rotation === 0 ? {} : { rotation }),
      ...(scale === 1 ? {} : { scale }),
      ...innerBlendOf(node, root),
      ...overlayOf(node),
      ...actionOf(node),
    };
  };

  /** An angle in degrees (`startAngle`/`sweepAngle`); invalid is `undefined`, with a warning. */
  const angleOf = (expr: Expr<number> | undefined, label: string): number | undefined => {
    const value = ev<unknown>(expr as Expr<unknown> | undefined, undefined);
    if (value === undefined || value === null || value === '') return undefined;
    const n = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(n)) invalidValue(label, value);
    return Number.isFinite(n) ? n : undefined;
  };

  /**
   * `ellipse`: whole, or (with `sweepAngle`) an arc as a scene `path` with the stroke centered on
   * the arc, which `arcPath` already moved by the ellipse's `align` and `offset`; `cap`, `join`
   * and `dash` stay the ellipse's. The fill closes on the chord and the stroke does not.
   */
  const buildEllipse = (
    node: EllipseTemplate,
    id: string,
    x: number,
    y: number,
    w: number,
    h: number,
  ): SceneNode => {
    const stroke = strokeOf(node.stroke, 'inside', 1);
    const sweep = angleOf(node.sweepAngle, 'sweepAngle');
    const start = angleOf(node.startAngle, 'startAngle') ?? 0;
    if (sweep === undefined)
      return {
        ...common(node, id, x, y, w, h),
        ...(stroke ? { stroke } : {}),
        type: 'ellipse',
      };
    const { offset, ...rest } = stroke ?? {};
    const arc = (withStroke: boolean): string =>
      arcPath({
        width: w,
        height: h,
        startAngle: start,
        sweepAngle: sweep,
        ...(withStroke && stroke
          ? { stroke: { width: stroke.width, align: stroke.align, offset } }
          : {}),
      });
    const line = stroke
      ? { stroke: { ...rest, align: 'center' as const } as Stroke }
      : {};
    const base = common(node, id, x, y, w, h);
    const moved = arc(true) !== arc(false);
    if (!moved || base.fills.length === 0)
      return { ...base, ...line, type: 'path', d: arc(true), fillRule: 'nonzero' };
    // The stroke sits apart from the box's outline (`align`, `offset`) but the fill stays on the
    // box: two paths in a group, which carries the node's matrix and opacity.
    const kid = { ...baseNode({ id: '', name: base.name }), width: w, height: h };
    const fill: PathNode = {
      ...kid,
      id: `${id}/fill`,
      fills: base.fills,
      effects: base.effects,
      type: 'path',
      d: arc(false),
      fillRule: 'nonzero',
    };
    const edge: PathNode = {
      ...kid,
      id: `${id}/stroke`,
      fills: [],
      effects: [],
      ...line,
      type: 'path',
      d: arc(true),
      fillRule: 'nonzero',
    };
    return { ...base, fills: [], effects: [], type: 'group', children: [fill, edge] };
  };

  const buildNode = (
    node: TemplateNode,
    path: string,
    x: number,
    y: number,
    w: number,
    h: number,
  ): SceneNode | undefined => {
    const built = buildPlainNode(node, path, x, y, w, h);
    return built === undefined ? undefined : filtered(node, built);
  };

  const buildPlainNode = (
    node: TemplateNode,
    path: string,
    x: number,
    y: number,
    w: number,
    h: number,
  ): SceneNode | undefined => {
    const id = `${prefix}/${path}`;
    builtIds.set(node, id);
    switch (node.type) {
      case 'frame':
        return buildFrame(node, path, x, y, w, h, false);
      case 'path':
        return buildPath(node, id, x, y, w, h);
      case 'polyline':
        return buildPolyline(node, id, x, y, w, h);
      case 'icon':
        return buildIcon(node, id, x, y, w, h);
      case 'text':
        return buildText(node, id, x, y, w, h);
      case 'slot': {
        const label = str(node.label, node.name ?? 'slot');
        return {
          ...common(node, id, x, y, w, h),
          name: label,
          type: 'unknown',
          sourceType: 'slot',
          ...(node.id === undefined ? {} : { slotId: node.id }),
          ...(bool(node.clip, false) ? { clipChildren: true as const } : {}),
        };
      }
      case 'rect': {
        const stroke = strokeOf(node.stroke, 'inside', 1);
        registerGap(node, id, stroke);
        return {
          ...common(node, id, x, y, w, h),
          ...backdropBlurOf(node),
          ...(stroke ? { stroke } : {}),
          type: 'rect',
          cornerRadius: radiusOf(node),
        };
      }
      case 'ellipse':
        return buildEllipse(node, id, x, y, w, h);
      case 'image':
        return buildImage(node, id, x, y, w, h);
      case 'component':
        return buildComponent(node, path, x, y, w, h);
      case 'repeat':
        // `expandRepeats` already replaced every `repeat` with a frame: it never gets here.
        throw new Error('repeat not expanded');
    }
  };

  /**
   * The default content of an empty slot, as the node that follows the slot node (the slot's box, in
   * the same parent): the `fallback` instantiated apart (`fallbackComponent`). Its warnings and its
   * "does not fit" come to this instance; `undefined` when the slot holds children, has no
   * `fallback` or its `fallback` is not visible.
   */
  const buildFallback = (
    node: SlotTemplate,
    path: string,
    p: { readonly x: number; readonly y: number; readonly w: number; readonly h: number },
  ): SceneNode | undefined => {
    const wrapper = slotFilled(node) ? undefined : fallbackComponent(node);
    if (wrapper === undefined) return undefined;
    const drawn = instantiate(
      wrapper,
      sourceValues,
      { x: p.x, y: p.y, width: p.w, height: p.h },
      fallbackOptions(node, path),
    );
    for (const message of drawn.messages)
      warn(message.code as ModelMessageTemplateCode, message.params);
    for (const [text, missing] of Object.entries(drawn.shortfalls ?? {}))
      shortfalls.set(text, Math.max(shortfalls.get(text) ?? 0, missing));
    // The slot's `blendMode` reaches its default content, unless the fallback's own root has a nearer one.
    return drawn.root.children.length === 0
      ? undefined
      : { ...drawn.root, ...innerBlendOf(node, drawn.root) };
  };

  /** What the slot offers to its children: each `provide` evaluated with this instance's values; only a color reaches `$provided`. */
  const provides = (): ProvidedValues | undefined =>
    colorOffers(offeredBy(providingSlot(component)?.provide));

  const buildRoot = (box: Box): FrameNode =>
    filtered(
      component.template,
      withGaps(
        buildFrame(component.template, 'root', box.x, box.y, box.width, box.height, true),
      ),
    );

  return {
    messages: messageSet.list,
    shortfalls,
    provides,
    planFrame,
    intrinsicWidth,
    buildRoot,
    /** The component's first baseline in box `box` (what the parent's `align: "baseline"` reads). */
    rootBaseline: (box: Box): number | undefined =>
      kidBaseline(component.template, box.width, box.height),
    template: component.template,
    limitOf,
    clampSize,
    citedLines,
    lineCounts,
    /** A node's line count changed between the two passes: the second's stays (decision 8). */
    warnLinesUnstable: (key: string) =>
      warn('engine.linesUnstable', { name: linesNodeName(key) }),
  };
}

type Engine = ReturnType<typeof createEngine>;

/**
 * Runs `run` in the engine and, if the template uses `$lines`, in two passes (decision 8 of
 * #898): the first with 1 line in each `$lines`, the second with the lines measured in the first.
 * `run` builds the nodes of a cited text (that is where the lines are measured, at the final
 * width). If the second measures another number on a cited node, the second's stays and the
 * engine warns `$lines unstable: <node>` (no third pass). Without `$lines`, a single pass.
 */
function withLinesPasses<R>(
  component: ComponentFile,
  values: FieldValues,
  options: InstantiateOptions,
  size: { readonly width: number; readonly height: number },
  run: (engine: Engine) => R,
  openAxes?: OpenAxes,
): { engine: Engine; result: R } {
  const first = createEngine(component, values, options, size, undefined, openAxes);
  if (first.citedLines.size === 0) return { engine: first, result: run(first) };
  run(first);
  const seed = new Map(
    [...first.citedLines].map((key) => [key, first.lineCounts.get(key) ?? 0]),
  );
  const second = createEngine(component, values, options, size, seed, openAxes);
  const result = run(second);
  for (const [key, count] of second.lineCounts)
    if (count !== (seed.get(key) ?? 0)) second.warnLinesUnstable(key);
  return { engine: second, result };
}

export function instantiate(
  component: ComponentFile,
  values: FieldValues,
  box: Box,
  options: InstantiateOptions,
): Instantiated {
  const { engine, result: root } = withLinesPasses(
    component,
    values,
    withNestedMemo(options),
    box,
    (e) => e.buildRoot(box),
  );
  const provides = engine.provides();
  const messages = engine.messages();
  const firstBaseline = engine.rootBaseline(box);
  const links = linkBoxesOf(root);
  return {
    root,
    ...(firstBaseline === undefined ? {} : { firstBaseline }),
    ...(links.length === 0 ? {} : { links }),
    ...(provides === undefined ? {} : { provides }),
    warnings: textsOf(messages),
    messages,
    shortfalls: Object.fromEntries(engine.shortfalls),
    overflowWarnings: [...engine.shortfalls.keys()],
  };
}

/**
 * The component's first baseline in `box`, what `instantiate` gives as `firstBaseline`, without
 * building the nodes (only a template with `$lines` builds them, to measure the lines).
 */
function firstBaselineOf(
  component: ComponentFile,
  values: FieldValues,
  box: Box,
  options: InstantiateOptions,
): number | undefined {
  return withLinesPasses(component, values, withNestedMemo(options), box, (e) => {
    if (e.citedLines.size > 0) e.buildRoot(box);
    return e.rootBaseline(box);
  }).result;
}

/**
 * Measures the component without building nodes: the template root's plan, with `null` = `hug`
 * on that axis (the frame hugs its children; with `slotContent`, the slot takes the children's size).
 */
export function measureComponent(
  component: ComponentFile,
  values: FieldValues,
  size: {
    readonly width: number | IntrinsicSize | null;
    readonly height: number | IntrinsicSize | null;
  },
  options: InstantiateOptions,
): {
  width: number;
  height: number;
  warnings: readonly string[];
  messages: readonly ModelMessage[];
} {
  // Only px is a given size; `null` (hug) and `min-content`/`max-content` (decision 17 of #1078) are measured.
  // The intrinsic height is the hug one: the height the content asks for at the already resolved width.
  const given = {
    width: typeof size.width === 'number' ? size.width : null,
    height: typeof size.height === 'number' ? size.height : null,
  };
  const start = {
    width: given.width ?? component.size.width,
    height: given.height ?? component.size.height,
  };
  // Hug axis: its `$size` does not limit the `min`/`max` by expression (infinite = absent).
  const open = { width: given.width === null, height: given.height === null };
  const plan = (engine: Engine): { width: number; height: number } => {
    const { template } = engine;
    // On a hug axis the root's `max` is the available limit; after the plan, the root's min/max
    // applies (width first: the height is measured already at the limited width).
    const finiteMax = (axis: Axis) => {
      const { max } = engine.limitOf(template, axis);
      return Number.isFinite(max) ? max : null;
    };
    const fixedWidth = isIntrinsicSize(size.width)
      ? engine.clampSize(template, 'w', engine.intrinsicWidth(template, size.width))
      : given.width;
    const limits: Limits = {
      w: fixedWidth === null ? finiteMax('w') : null,
      h: given.height === null ? finiteMax('h') : null,
    };
    const first = engine.planFrame(template, fixedWidth, given.height, limits);
    const width = fixedWidth ?? engine.clampSize(template, 'w', first.w);
    const planned =
      width === first.w ? first : engine.planFrame(template, width, given.height, limits);
    return { width, height: given.height ?? engine.clampSize(template, 'h', planned.h) };
  };
  // With `$lines`, the two passes also build the nodes (that is where each text's lines are measured).
  const { engine, result } = withLinesPasses(
    component,
    values,
    withNestedMemo(options),
    start,
    (e) => {
      const measured = plan(e);
      if (e.citedLines.size > 0) e.buildRoot({ x: 0, y: 0, ...measured });
      return measured;
    },
    open,
  );
  const { width, height } = result;
  const messages = engine.messages();
  return { width, height, warnings: textsOf(messages), messages };
}
