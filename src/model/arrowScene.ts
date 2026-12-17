import type { ArrowPaletteEntry } from './arrowPalette';
import {
  curvePath,
  headDirection,
  isHollowMarker,
  markerPoints,
  pathBehindMarkers,
  pathMidpoint,
  startDirection,
} from './arrowPath';
import type { SpaceArrow } from './arrowSpace';
import { routeRounding } from './arrows';
import type { ArrowMarker } from './specArrows';
import {
  baseNode,
  translate,
  type GroupNode,
  type PathNode,
  type EllipseNode,
  type SceneNode,
  type Stroke,
  type TextNode,
  type RectNode,
} from './components/scene';
import type { TextMeasurer } from './components/instantiate';
import type { ArrowPoint } from './types';

// The arrows as scene nodes (stage #4306, MV1, decision 9): what the MCP drawings paint and the viewer's layer renders.
// Positions are the container's pixels × `scale`; every size (stroke, markers, label) is in output pixels, the canvas's
// on-screen sizes, so an arrow looks the same at any zoom. Pure: no DOM; the text is measured by `measure`.

/** The dashes of a `dashed` line (output px): on, off. */
const DASH: readonly number[] = [6, 4];

type Point = ArrowPoint;

const toPaint = (color: string) => ({ type: 'solid', color }) as const;

/** The length of a polyline. */
function lengthOf(path: readonly Point[]): number {
  let total = 0;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1] as Point;
    const b = path[i] as Point;
    total += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return total;
}

/** The arrow's stroke in output px: the sampled curve, or the route points. */
function strokeOf(arrow: SpaceArrow, scale: number): Point[] {
  const points = arrow.route.points.map((p) => ({ x: p.x * scale, y: p.y * scale }));
  if (arrow.style !== 'curve') return points;
  return curvePath(
    points,
    arrow.route.fromSide,
    arrow.route.toSide,
    routeRounding(arrow.route, scale),
  ).path;
}

/** SVG data for a polyline relative to `origin`; a single point draws a dot-length stroke. */
function pathData(points: readonly Point[], origin: Point, closed: boolean): string {
  const at = (p: Point) => `${p.x - origin.x} ${p.y - origin.y}`;
  const parts = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${at(p)}`);
  if (points.length === 1) parts.push(`L ${at(points[0] as Point)}`);
  if (closed) parts.push('Z');
  return parts.join(' ');
}

function boxOf(points: readonly Point[]): { x: number; y: number; w: number; h: number } {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of points) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

function pathNode(
  id: string,
  points: readonly Point[],
  closed: boolean,
  paint: { fill?: string; stroke?: Stroke },
): PathNode {
  const box = boxOf(points);
  return {
    ...baseNode({ id, name: id }),
    type: 'path',
    transform: translate(box.x, box.y),
    width: box.w,
    height: box.h,
    d: pathData(points, { x: box.x, y: box.y }, closed),
    fillRule: 'nonzero',
    fills: paint.fill === undefined ? [] : [toPaint(paint.fill)],
    ...(paint.stroke === undefined ? {} : { stroke: paint.stroke }),
  };
}

function strokeOfWidth(
  color: string,
  width: number,
  join: 'round' | 'miter',
  dash?: readonly number[],
): Stroke {
  return {
    paints: [toPaint(color)],
    width,
    align: 'center',
    cap: 'butt',
    join,
    ...(dash === undefined ? {} : { dash }),
  };
}

/** One marker as a node: a filled shape, an outline or a dot. */
function markerNode(
  id: string,
  marker: ArrowMarker,
  tip: Point,
  dir: Point,
  color: string,
  palette: ArrowPaletteEntry,
): SceneNode {
  const flat = markerPoints(marker, tip, dir, palette.headLength);
  if (marker === 'dot') {
    const [cx, cy, r] = flat as [number, number, number];
    const ellipse: EllipseNode = {
      ...baseNode({ id, name: id }),
      type: 'ellipse',
      transform: translate(cx - r, cy - r),
      width: 2 * r,
      height: 2 * r,
      fills: [toPaint(color)],
    };
    return ellipse;
  }
  const points: Point[] = [];
  for (let i = 0; i + 1 < flat.length; i += 2) {
    points.push({ x: flat[i] as number, y: flat[i + 1] as number });
  }
  const outlined = isHollowMarker(marker) || marker === 'open-arrow';
  return outlined
    ? pathNode(id, points, marker !== 'open-arrow', {
        stroke: strokeOfWidth(color, palette.strokeWidth, 'round'),
      })
    : pathNode(id, points, true, { fill: color });
}

/** The nodes of one arrow's body and markers. */
function bodyNodes(
  arrow: SpaceArrow,
  palette: ArrowPaletteEntry,
  scale: number,
): SceneNode[] {
  const path = strokeOf(arrow, scale);
  const { look } = arrow;
  const color = look.color ?? palette.stroke;
  // A drawn stroke under twice the head length has no markers, as the canvas's short arrow.
  const short = lengthOf(path) < 2 * palette.headLength;
  const drawn = short ? path : pathBehindMarkers(path, look, palette.headLength);
  const dash = look.line === 'dashed' ? DASH : undefined;
  const join = arrow.style === 'elbow' ? 'miter' : 'round';
  const nodes: SceneNode[] = [
    pathNode(`arrow:${arrow.id}:body`, drawn, false, {
      stroke: strokeOfWidth(color, palette.strokeWidth, join, dash),
    }),
  ];
  if (short) return nodes;
  const first = path[0];
  const last = path[path.length - 1];
  if (look.end !== 'none' && last) {
    const dir = headDirection(path);
    nodes.push(markerNode(`arrow:${arrow.id}:end`, look.end, last, dir, color, palette));
  }
  if (look.start !== 'none' && first) {
    const dir = startDirection(path);
    nodes.push(
      markerNode(`arrow:${arrow.id}:start`, look.start, first, dir, color, palette),
    );
  }
  return nodes;
}

/** The label chip: a rounded box in the card color, bordered in the look color, with the name measured and cut. */
function labelNode(
  arrow: SpaceArrow,
  name: string,
  palette: ArrowPaletteEntry,
  scale: number,
  measure: TextMeasurer,
): GroupNode {
  const id = `arrow:${arrow.id}:label`;
  const { fontSize, lineHeight, labelPadding: pad, haloWidth } = palette;
  const measured = measure(name, {
    family: palette.fontFamily,
    size: fontSize,
    weight: palette.fontWeight,
    italic: false,
    lineHeight,
    letterSpacing: 0,
    wrap: 'none',
  }).width;
  const width = Math.min(measured + 2 * pad, palette.labelMaxWidth);
  const height = lineHeight + 2 * haloWidth;
  const mid = pathMidpoint(strokeOf(arrow, scale));
  const colored = arrow.look.color !== null;
  const rect: RectNode = {
    ...baseNode({ id: `${id}:box`, name: `${id}:box` }),
    type: 'rect',
    cornerRadius: palette.radius,
    width,
    height,
    fills: [toPaint(palette.labelBg)],
    stroke: strokeOfWidth(
      arrow.look.color ?? palette.stroke,
      colored ? palette.strokeWidth : haloWidth,
      'round',
    ),
  };
  const text: TextNode = {
    ...baseNode({ id: `${id}:text`, name: `${id}:text` }),
    type: 'text',
    transform: translate(pad, (height - fontSize) / 2),
    width: width - 2 * pad,
    height: fontSize,
    fills: [toPaint(palette.label)],
    text: name,
    style: {
      fontFamily: palette.fontFamily,
      fontSize,
      fontWeight: palette.fontWeight,
      italic: false,
      lineHeight,
      align: 'left',
      verticalAlign: 'top',
      wrap: 'none',
      ellipsis: true,
    },
  };
  return {
    ...baseNode({ id, name: id }),
    type: 'group',
    transform: translate(mid.x - width / 2, mid.y - height / 2),
    width,
    height,
    children: [rect, text],
  };
}

/**
 * The arrows of a container as scene nodes, in project order: each one's body and markers, then every label chip. The
 * arrow's route is in container pixels; `scale` takes it to output pixels (the render's zoom) and `palette` is the
 * entry `paletteFor` picked for the drawn background. A short arrow draws only its body; a chip's name is measured
 * with `measure` and cut with an ellipsis at the palette's widest chip.
 */
export function arrowScene(
  arrows: readonly SpaceArrow[],
  palette: ArrowPaletteEntry,
  scale: number,
  measure: TextMeasurer,
): readonly SceneNode[] {
  const bodies = arrows.flatMap((arrow) => bodyNodes(arrow, palette, scale));
  const labels = arrows.flatMap((arrow) =>
    arrow.name === null || arrow.name === ''
      ? []
      : [labelNode(arrow, arrow.name, palette, scale, measure)],
  );
  return [...bodies, ...labels];
}
