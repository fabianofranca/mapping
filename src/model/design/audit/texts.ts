import type { ComponentDrawing, ComponentDrawings } from '../../componentDrawings';
import {
  hasChildren,
  type Paint,
  type SceneNode,
  type SceneTextRun,
  type TextNode,
} from '../../components/scene';
import type { Rect } from '../../types';

// The texts of a drawing (stage #3587, decision 14): each visible text with its box in container units, its sizes,
// weight, alignment, paint and a sample. Pure, no browser API.

/** The longest sample of a text. */
export const SAMPLE_LENGTH = 40;

/** One run of a rich text, as the drawing resolved it. */
export interface DrawnRun {
  readonly text: string;
  readonly size: number;
  readonly weight: number;
  readonly color: string;
  /** The inline box behind the run (a highlight), when the run has one. */
  readonly background?: string;
}

/** A visible text of a drawing. */
export interface DrawnText {
  readonly nodeId: string;
  /**
   * The text node's box in CONTAINER units (container pixels divided by the container's density): the drawing's root
   * origin plus the translations down to the node. The box is the node's own, unrotated and unscaled (`rotation` and
   * `scale` only change the drawing, the same choice as `absoluteBoxes`).
   */
  readonly box: Rect;
  /** The font size in units: one per run of a rich text, else the style's one. */
  readonly sizes: readonly number[];
  /** The heaviest weight of the text (the runs' with `runs`, else the style's). */
  readonly weight: number;
  /** The alignment against the reading direction: `left` is the end in a right-to-left text. */
  readonly align: 'start' | 'center' | 'end' | 'justify';
  /** The node's fills (the text color); the runs carry their own colors in `runs`. */
  readonly paint: readonly Paint[];
  /** The text of a rich text, one entry per run that has text; absent for a text of a single style. */
  readonly runs?: readonly DrawnRun[];
  /** The whole text, trimmed. */
  readonly text: string;
  /** The first 40 characters of `text`. */
  readonly sample: string;
}

/** What the walk carries down: the node's origin in container units. */
export interface Origin {
  readonly x: number;
  readonly y: number;
}

/** Does the node draw at all (it and every ancestor are visible and above zero opacity)? */
function drawn(node: SceneNode): boolean {
  return node.visible && node.opacity > 0;
}

const ALIGN_LTR = {
  left: 'start',
  right: 'end',
  center: 'center',
  justify: 'justify',
} as const;
const ALIGN_RTL = {
  left: 'end',
  right: 'start',
  center: 'center',
  justify: 'justify',
} as const;

/** The alignment of a text against its reading direction (its `align` is already physical). */
function alignOf(node: TextNode): DrawnText['align'] {
  const table = node.style.direction === 'rtl' ? ALIGN_RTL : ALIGN_LTR;
  return table[node.style.align];
}

/** The runs that carry text (an icon run and an empty run have no size to read). */
function textRuns(node: TextNode): readonly SceneTextRun[] {
  return (node.runs ?? []).filter((r) => r.text !== '');
}

function drawnRun(run: SceneTextRun): DrawnRun {
  return {
    text: run.text,
    size: run.fontSize,
    weight: run.fontWeight,
    color: run.color,
    ...(run.background === undefined ? {} : { background: run.background }),
  };
}

/** The first `SAMPLE_LENGTH` characters, never cutting a character that takes two code units. */
function sampleOf(text: string): string {
  const chars = Array.from(text);
  return chars.length <= SAMPLE_LENGTH ? text : chars.slice(0, SAMPLE_LENGTH).join('');
}

/** The sizes, weight and runs of a text: from its runs when it has some with text, else from its style. */
function fontOf(node: TextNode): Pick<DrawnText, 'sizes' | 'weight' | 'runs'> {
  const runs = textRuns(node).map(drawnRun);
  if (runs.length === 0) {
    return { sizes: [node.style.fontSize], weight: node.style.fontWeight };
  }
  return {
    sizes: runs.map((r) => r.size),
    weight: Math.max(...runs.map((r) => r.weight)),
    runs,
  };
}

/** The drawn text of a node whose own box starts at `at`; `null` for an empty text. */
function drawnText(node: TextNode, at: Origin): DrawnText | null {
  const text = node.text.trim();
  if (text === '') return null;
  return {
    nodeId: node.id,
    box: { x: at.x, y: at.y, width: node.width, height: node.height },
    ...fontOf(node),
    align: alignOf(node),
    paint: node.fills,
    text,
    sample: sampleOf(text),
  };
}

/** The node's origin in container units: the parent's plus the node's own translation. */
export function originOf(node: SceneNode, parent: Origin): Origin {
  return { x: parent.x + node.transform[4], y: parent.y + node.transform[5] };
}

/** Collects, in pre-order, the texts of the node and its descendants; a node that does not draw hides its subtree. */
function collect(node: SceneNode, at: Origin, out: DrawnText[]): void {
  if (!drawn(node)) return;
  if (node.type === 'text') {
    const found = drawnText(node, at);
    if (found !== null) out.push(found);
  }
  if (!hasChildren(node)) return;
  for (const child of node.children) collect(child, originOf(child, at), out);
}

/**
 * The root's origin in container units. The root's matrix is `translate(rect) · scale(density)` (image pixels), so
 * the translation divided by the scale is where the marking sits in units; a root with no scale (density 1) is
 * already in units.
 */
export function rootOrigin(drawing: ComponentDrawing): Origin {
  const [scale, , , , e, f] = drawing.root.transform;
  const density = scale > 0 ? scale : 1;
  return { x: e / density, y: f / density };
}

/**
 * Every visible text of one drawing, in pre-order, with its box in container units. A text counts when it is a
 * `text` node whose own and ancestors' `visible` are true and `opacity` above 0, and whose text is not empty after
 * trimming. A slot's default content is in the tree and counts like any other node; the child markings' content is
 * not (each child has its own entry in the project's drawings).
 */
export function drawnTexts(drawing: ComponentDrawing): readonly DrawnText[] {
  const out: DrawnText[] = [];
  collect(drawing.root, rootOrigin(drawing), out);
  return out;
}

/** The texts of each marking id that has a drawing (the others are skipped), in the order of `markingIds`. */
export function drawingTexts(
  drawings: ComponentDrawings,
  markingIds: readonly string[],
): ReadonlyMap<string, readonly DrawnText[]> {
  const out = new Map<string, readonly DrawnText[]>();
  for (const id of markingIds) {
    const drawing = drawings.get(id);
    if (drawing !== undefined) out.set(id, drawnTexts(drawing));
  }
  return out;
}
