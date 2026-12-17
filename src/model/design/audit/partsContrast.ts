import { annotationAccessibility } from '../../accessibility';
import { containerBackgroundColor } from '../../containerBackground';
import type { ComponentDrawing, ComponentDrawings } from '../../componentDrawings';
import { hasChildren, type Paint, type SceneNode } from '../../components/scene';
import { projectIndex } from '../../projectIndex';
import { isInteractive } from '../../specAccessibility';
import type { DrawingModeMap as DrawingMode, Marking } from '../../types';
import {
  backdropReader,
  outerBackdropReader,
  type BackdropRead,
  type BackdropSources,
  type Point,
} from './backdrop';
import { compositeOver, contrastRatio, hexOf, rgbaOf, type Rgb } from './colorMath';
import type { CheckInput, CheckRun } from './checks';
import { modesOf, shownRatio } from './contrast';
import type { ActiveRule } from './scope';
import { drawnTexts, originOf, rootOrigin, type Origin } from './texts';
import { findingTexts, skipTexts, type DesignFinding, type DesignSkip } from './types';

// The parts-contrast check of the design audit (stage #3637, decision 15): `contrast-parts-low`, rule
// `color.non-text-contrast`. For each audited instance whose resolved accessibility role is interactive, the boundary
// of the control (the root shape of its scene: its solid fill, or its stroke when the stroke paints) is measured
// against the outer backdrop (what the scenes that hold the control paint under its center, starting at its parent),
// and, in a control that draws no text, each icon (`path`) against what is under its center inside the control. A
// control passes when its fill or its stroke reaches `min`; one with no stroke and a fill that does not differ from
// the backdrop (a text-only control) has no boundary to judge. A gradient, an image, a blend mode or a non-solid
// paint is not judged and the `backdrop-unknown` skip counts the control. Pure, no browser API.
//
// The boundary is judged by the control's resolved role (decision 11 of #5393; a `variants` case counts): a button,
// link, tab, menu item or option that draws a text label is identified by that label (WCAG 1.4.11), so its boundary
// is not judged, whether the root or a child node paints it. In a text box, search box, checkbox, radio, switch or
// slider the box is the input area or shows the state, so it is judged with or without a label. The icons rule does
// not depend on the role.

const CHECK = 'contrast-parts-low';
const RULE = 'color.non-text-contrast';

/** The roles whose text label identifies the control: their boundary is not judged when a text is drawn. */
const LABELED_ROLES: ReadonlySet<string> = new Set([
  'button',
  'link',
  'tab',
  'menuitem',
  'option',
]);

/** The part of a control a finding is about. */
type Part = 'border' | 'fill' | 'icon';

/** A part that falls under the minimum, with the numbers the finding shows. */
interface Failure {
  readonly part: Part;
  readonly ratio: number;
  readonly color: Rgb;
  readonly background: Rgb;
}

/** The message of each part (spelled out, so the catalog check finds each code). */
const PART_MESSAGES = {
  border: 'design.contrast-parts-low.border',
  fill: 'design.contrast-parts-low.fill',
  icon: 'design.contrast-parts-low.icon',
} as const;

/** What judging one marking in one drawing mode gave. */
interface Judged {
  readonly failure?: Failure;
  /** Something of the control could not be judged (an unknown backdrop or a paint that is not a solid color). */
  readonly unknown: boolean;
}

/** The colors of the format that paint nothing. */
const NO_PAINT = /^(none|transparent)$/i;

/** A part's paint: a solid color with its alpha, nothing, or something the audit cannot read. */
type Read = { readonly solid: Rgb & { readonly a: number } } | 'unknown' | undefined;

/** The top-most paint that draws, as a solid color with its alpha, or `'unknown'` when it is not a solid color. */
function readPaint(paints: readonly Paint[]): Read {
  for (let i = paints.length - 1; i >= 0; i--) {
    const paint = paints[i]!;
    const opacity = paint.opacity ?? 1;
    if (opacity <= 0) continue;
    if (paint.type !== 'solid') return 'unknown';
    const rgba = rgbaOf(paint.color);
    if (rgba === undefined) {
      if (NO_PAINT.test(paint.color.trim())) continue;
      return 'unknown';
    }
    if (rgba.a * opacity > 0) return { solid: { ...rgba, a: rgba.a * opacity } };
  }
  return undefined;
}

const strokeRead = (node: SceneNode): Read =>
  node.stroke === undefined || node.stroke.width <= 0
    ? undefined
    : readPaint(node.stroke.paints);

const blends = (node: SceneNode): boolean =>
  node.blendMode !== undefined && node.blendMode !== 'normal';

/** Does the node draw a fill or a stroke of its own? */
const paints = (node: SceneNode): boolean =>
  readPaint(node.fills) !== undefined || strokeRead(node) !== undefined;

const isShape = (node: SceneNode): boolean =>
  node.type === 'frame' || node.type === 'rect' || node.type === 'ellipse';

const shows = (node: SceneNode): boolean => node.visible && node.opacity > 0;

/** The root shape of a drawing with its origin in container units. */
interface Boundary {
  readonly node: SceneNode;
  readonly at: Origin;
  /** The opacity of the node and the ancestors inside the drawing. */
  readonly opacity: number;
}

/** A child shape that spans (nearly) the whole width of the root: a field draws its box this way, under its label. */
const FIELD_SPAN = 0.9;

const spansRoot = (child: SceneNode, root: SceneNode): boolean =>
  child.width >= root.width * FIELD_SPAN;

/**
 * The shape that bounds the control: the root of its scene, or, when the root paints nothing (a field draws its box on
 * a child), the first child shape that spans the root's width and paints.
 */
function boundaryOf(drawing: ComponentDrawing): Boundary | undefined {
  const { root } = drawing;
  const at = rootOrigin(drawing);
  if (!shows(root)) return undefined;
  if (paints(root)) return { node: root, at, opacity: root.opacity };
  const child = root.children.find(
    (c) => shows(c) && isShape(c) && spansRoot(c, root) && paints(c),
  );
  return child === undefined
    ? undefined
    : { node: child, at: originOf(child, at), opacity: root.opacity * child.opacity };
}

const centerOf = (node: SceneNode, at: Origin): Point => ({
  x: at.x + node.width / 2,
  y: at.y + node.height / 2,
});

/** The ratio of a solid part, composited over the backdrop, against it. */
function ratioOf(
  solid: Rgb & { readonly a: number },
  opacity: number,
  backdrop: Rgb,
): { ratio: number; color: Rgb } {
  const color = compositeOver({ ...solid, a: solid.a * opacity }, backdrop);
  return { ratio: contrastRatio(color, backdrop), color };
}

/** A fill whose ratio against the backdrop is under this one does not differ from it: it is no boundary. */
const NO_BOUNDARY_RATIO = 1.05;

/** The part with the lowest ratio, or `b` when there is no `a`. */
const lower = (a: Failure | undefined, b: Failure): Failure =>
  a === undefined || b.ratio < a.ratio ? b : a;

/** What is needed to judge a part. */
interface Ground {
  readonly backdrop: Rgb;
  readonly opacity: number;
  readonly min: number;
}

function partOf(part: Part, read: Read, ground: Ground): Failure | 'passes' | undefined {
  if (read === undefined || read === 'unknown') return undefined;
  const { ratio, color } = ratioOf(read.solid, ground.opacity, ground.backdrop);
  if (ratio >= ground.min) return 'passes';
  // A fill that does not differ from the backdrop is no boundary; a stroke or an icon always is a part.
  if (part === 'fill' && ratio < NO_BOUNDARY_RATIO) return undefined;
  return { part, ratio, color, background: ground.backdrop };
}

/** The boundary of a control: its fill and its stroke against the outer backdrop. */
function judgeBoundary(boundary: Boundary, outer: BackdropRead, min: number): Judged {
  const fill = readPaint(boundary.node.fills);
  const stroke = strokeRead(boundary.node);
  const hasUnknown = fill === 'unknown' || stroke === 'unknown';
  if (!outer.backdrop.known || blends(boundary.node)) return { unknown: true };
  const ground: Ground = {
    backdrop: outer.backdrop.color,
    opacity: outer.opacity * boundary.opacity,
    min,
  };
  const parts = [partOf('fill', fill, ground), partOf('border', stroke, ground)];
  if (parts.includes('passes')) return { unknown: false };
  const failure = parts.reduce<Failure | undefined>(
    (worst, p) => (p === undefined || p === 'passes' ? worst : lower(worst, p)),
    undefined,
  );
  if (hasUnknown) return { unknown: true };
  return failure === undefined ? { unknown: false } : { failure, unknown: false };
}

/** The icons of a drawing: its `path` nodes that draw, with their origin and the opacity down from the root. */
interface Icon {
  readonly node: SceneNode;
  readonly at: Origin;
}

function collectIcons(node: SceneNode, at: Origin, out: Icon[]): void {
  if (!shows(node)) return;
  if (node.type === 'path') out.push({ node, at });
  if (!hasChildren(node)) return;
  for (const child of node.children) collectIcons(child, originOf(child, at), out);
}

/** The paint of an icon: its fill, else its stroke. */
const iconRead = (node: SceneNode): Read => {
  const fill = readPaint(node.fills);
  return fill === undefined ? strokeRead(node) : fill;
};

/** Each icon of a control with no text, against what is under its center inside the control. */
function judgeIcons(
  drawing: ComponentDrawing,
  markingId: string,
  inner: (
    id: string,
    target: Parameters<ReturnType<typeof backdropReader>>[1],
  ) => BackdropRead,
  min: number,
): Judged {
  const icons: Icon[] = [];
  collectIcons(drawing.root, rootOrigin(drawing), icons);
  let failure: Failure | undefined;
  let unknown = false;
  for (const { node, at } of icons) {
    const read = iconRead(node);
    if (read === undefined) continue;
    const seen = inner(markingId, {
      nodeId: node.id,
      box: { x: at.x, y: at.y, width: node.width, height: node.height },
    });
    if (read === 'unknown' || !seen.backdrop.known) {
      unknown = true;
      continue;
    }
    const found = partOf('icon', read, {
      backdrop: seen.backdrop.color,
      opacity: seen.opacity,
      min,
    });
    if (found !== undefined && found !== 'passes') failure = lower(failure, found);
  }
  return failure === undefined ? { unknown } : { failure, unknown };
}

/** One control in one drawing mode: its boundary, then its icons when it draws no text. */
function judgeMarking(
  drawing: ComponentDrawing,
  markingId: string,
  readers: {
    outer: (id: string, point: Point) => BackdropRead;
    inner: Parameters<typeof judgeIcons>[2];
  },
  min: number,
  role: string | undefined,
): Judged {
  const labeled = drawnTexts(drawing).length > 0;
  // WCAG 1.4.11 asks no boundary of a control whose text label identifies it (decision 5 of #4002), by its role
  // (decision 11 of #5393): the box of a field, a checkbox or a switch is still its input area or its state.
  const exempt = labeled && role !== undefined && LABELED_ROLES.has(role);
  const boundary = exempt ? undefined : boundaryOf(drawing);
  const edge: Judged =
    boundary === undefined
      ? { unknown: false }
      : judgeBoundary(
          boundary,
          readers.outer(markingId, centerOf(boundary.node, boundary.at)),
          min,
        );
  const icons: Judged = !labeled
    ? judgeIcons(drawing, markingId, readers.inner, min)
    : { unknown: false };
  const failure =
    edge.failure === undefined
      ? icons.failure
      : icons.failure === undefined
        ? edge.failure
        : lower(edge.failure, icons.failure);
  return {
    ...(failure === undefined ? {} : { failure }),
    unknown: edge.unknown || icons.unknown,
  };
}

/** The subjects: the audited instances whose resolved role is interactive, each with that role. */
function interactiveSubjects(input: CheckInput): ReadonlyMap<Marking, string> {
  const { annotationsByMarking } = projectIndex(input.project);
  const out = new Map<Marking, string>();
  for (const m of input.subjects) {
    for (const a of annotationsByMarking.get(m.id) ?? []) {
      const role = annotationAccessibility(input.project, a)?.role;
      if (role === undefined || !isInteractive(role)) continue;
      out.set(m, role);
      break;
    }
  }
  return out;
}

/** What one drawing mode gave: the judged result of each control. */
function judgeMode(
  input: CheckInput,
  subjects: ReadonlyMap<Marking, string>,
  drawings: ComponentDrawings,
  pinned: DrawingMode | undefined,
  min: number,
): ReadonlyMap<string, Judged> {
  const { markings } = projectIndex(input.project);
  const src: BackdropSources = {
    drawings,
    parentOf: (id) => markings.get(id)?.parentId ?? undefined,
    containerBackground: containerBackgroundColor(
      input.project,
      input.containerId,
      pinned,
    ),
  };
  const readers = { outer: outerBackdropReader(src), inner: backdropReader(src) };
  const out = new Map<string, Judged>();
  for (const [marking, role] of subjects) {
    const drawing = drawings.get(marking.id);
    if (drawing !== undefined)
      out.set(marking.id, judgeMarking(drawing, marking.id, readers, min, role));
  }
  return out;
}

/** The failure with the lowest ratio across the modes it fails in. */
const worstOf = (failing: readonly { failure: Failure }[]): Failure =>
  failing.map((f) => f.failure).reduce((a, b) => (b.ratio < a.ratio ? b : a));

function findingOf(
  marking: Marking,
  failure: Failure,
  min: number,
  modes: readonly DrawingMode[],
  active: ActiveRule,
): DesignFinding {
  const ratio = shownRatio(failure.ratio, min);
  const color = hexOf(failure.color);
  const background = hexOf(failure.background);
  return {
    check: CHECK,
    rule: RULE,
    severity: active.rule.severity,
    markings: [marking.id],
    measured: { ratio, part: failure.part, color, background },
    expected: { min },
    ...(active.changed === undefined ? {} : { changed: active.changed }),
    drawingModes: modes,
    ...findingTexts(
      [PART_MESSAGES[failure.part], { ratio, color, background, min }],
      ['design.contrast-parts-low.hint', {}],
    ),
  };
}

function backdropSkip(count: number): DesignSkip {
  return {
    check: CHECK,
    rule: RULE,
    reason: 'backdrop-unknown',
    count,
    ...skipTexts(
      count === 1
        ? 'design.skip.parts-backdrop-unknown.one'
        : 'design.skip.parts-backdrop-unknown.many',
      { count },
    ),
  };
}

/** `contrast-parts-low`: the border, fill or icon of an interactive control too close to what is around it. */
export function contrastPartsLow(input: CheckInput): CheckRun {
  const active = input.rules[RULE];
  if (active === undefined) return { findings: [], skipped: [] };
  const min = active.params.min ?? 3;
  const subjects = interactiveSubjects(input);
  const modes = modesOf(input);
  const results = modes.map((m) => judgeMode(input, subjects, m.drawings, m.pinned, min));
  const unknown = new Set<string>();
  const findings: DesignFinding[] = [];
  for (const marking of subjects.keys()) {
    const failing = results.flatMap((r, i) => {
      const judged = r.get(marking.id);
      if (judged?.unknown === true) unknown.add(marking.id);
      return judged?.failure === undefined
        ? []
        : [{ failure: judged.failure, mode: modes[i]!.mode }];
    });
    if (failing.length === 0) continue;
    findings.push(
      findingOf(
        marking,
        worstOf(failing),
        min,
        failing.map((f) => f.mode),
        active,
      ),
    );
  }
  // A control that has a finding was judged: only the ones with nothing to report count as skipped.
  const skippedCount = [...unknown].filter(
    (id) => !findings.some((f) => f.markings[0] === id),
  ).length;
  return { findings, skipped: skippedCount === 0 ? [] : [backdropSkip(skippedCount)] };
}
