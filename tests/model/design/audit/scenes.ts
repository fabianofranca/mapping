import type { ComponentDrawing, FrameNode, Rect, SceneNode } from '../../../../src/model';
import {
  baseNode,
  type EllipseNode,
  type PathNode,
  type Stroke,
  type Matrix,
  type Paint,
  type RectNode,
  type SceneTextRun,
  type TextNode,
  type TextStyle,
  type UnknownNode,
} from '../../../../src/model/components/scene';
import type { BlendMode } from '../../../../src/model/components/componentFormat';

// Hand-built scenes for the unit tests of the text checks (stage #3587, decisions 14 to 16): small helpers that make
// the nodes of a drawing without a library, so a test reads the shapes it is about.

export const R = (x: number, y: number, width: number, height: number): Rect => ({
  x,
  y,
  width,
  height,
});

export const solid = (color: string, opacity?: number): Paint => ({
  type: 'solid',
  color,
  ...(opacity === undefined ? {} : { opacity }),
});

export const gradient = (from: string, to: string): Paint => ({
  type: 'linear',
  start: { x: 0, y: 0 },
  end: { x: 100, y: 0 },
  stops: [
    { offset: 0, color: from },
    { offset: 1, color: to },
  ],
});

export const image: Paint = { type: 'image', url: 'https://example.test/a.png' };

export interface NodeOptions {
  readonly at?: readonly [number, number];
  readonly size?: readonly [number, number];
  readonly fills?: readonly Paint[];
  readonly opacity?: number;
  readonly visible?: boolean;
  readonly blendMode?: BlendMode;
  /** A solid stroke (paints and width). */
  readonly stroke?: { readonly paints: readonly Paint[]; readonly width?: number };
}

function strokeOf(o: NonNullable<NodeOptions['stroke']>): Stroke {
  return { paints: o.paints, width: o.width ?? 1, align: 'inside' };
}

function common(id: string, o: NodeOptions) {
  const [x, y] = o.at ?? [0, 0];
  const [width, height] = o.size ?? [100, 20];
  const transform: Matrix = [1, 0, 0, 1, x, y];
  return baseNode({
    id,
    name: id,
    transform,
    width,
    height,
    fills: o.fills ?? [],
    ...(o.opacity === undefined ? {} : { opacity: o.opacity }),
    ...(o.visible === undefined ? {} : { visible: o.visible }),
    ...(o.blendMode === undefined ? {} : { blendMode: o.blendMode }),
    ...(o.stroke === undefined ? {} : { stroke: strokeOf(o.stroke) }),
  });
}

export function rect(
  id: string,
  o: NodeOptions & { readonly radius?: RectNode['cornerRadius'] } = {},
): RectNode {
  return { ...common(id, o), type: 'rect', cornerRadius: o.radius ?? 0 };
}

export function path(id: string, o: NodeOptions = {}): PathNode {
  return {
    ...common(id, { size: [24, 24], ...o }),
    type: 'path',
    d: 'M0 0L24 24',
    fillRule: 'nonzero',
  };
}

export function ellipse(id: string, o: NodeOptions = {}): EllipseNode {
  return { ...common(id, o), type: 'ellipse' };
}

export function frame(
  id: string,
  children: readonly SceneNode[],
  o: NodeOptions & { readonly clip?: boolean } = {},
): FrameNode {
  return {
    ...common(id, { size: [200, 100], ...o }),
    type: 'frame',
    clip: o.clip ?? false,
    cornerRadius: 0,
    children,
  };
}

/** The node a template `slot` becomes: a box with the slot's `id`. */
export function slotNode(id: string, slotId?: string, o: NodeOptions = {}): UnknownNode {
  return {
    ...common(id, o),
    type: 'unknown',
    sourceType: 'slot',
    ...(slotId === undefined ? {} : { slotId }),
  };
}

const STYLE: TextStyle = {
  fontFamily: 'sans',
  fontSize: 14,
  fontWeight: 400,
  italic: false,
  align: 'left',
  verticalAlign: 'top',
};

export interface TextOptions extends NodeOptions {
  readonly style?: Partial<TextStyle>;
  readonly runs?: readonly SceneTextRun[];
  readonly color?: string;
}

export function text(id: string, value: string, o: TextOptions = {}): TextNode {
  return {
    ...common(id, { fills: [solid(o.color ?? '#111111')], ...o }),
    type: 'text',
    text: value,
    style: { ...STYLE, ...o.style },
    ...(o.runs === undefined ? {} : { runs: o.runs }),
  };
}

export function run(
  value: string,
  size: number,
  o: { weight?: number; color?: string; background?: string } = {},
): SceneTextRun {
  return {
    text: value,
    fontFamily: 'sans',
    fontSize: size,
    fontWeight: o.weight ?? 400,
    italic: false,
    color: o.color ?? '#222222',
    ...(o.background === undefined ? {} : { background: o.background }),
  };
}

/** The drawing of a marking at `rect` (container units, density 1): the root carries `translate(rect)`. */
export function drawingOf(
  markingId: string,
  children: readonly SceneNode[],
  at: Rect = R(0, 0, 200, 100),
  slotOf: ReadonlyMap<string, string | null> = new Map(),
  rootPaint: Pick<NodeOptions, 'fills' | 'stroke'> = {},
): ComponentDrawing {
  const root: FrameNode = {
    ...frame('root', children, rootPaint),
    transform: [1, 0, 0, 1, at.x, at.y],
    width: at.width,
    height: at.height,
  };
  return {
    markingId,
    containerId: 'I1',
    annotationId: `A-${markingId}`,
    specId: 'S1',
    layerId: 'L1',
    root,
    warnings: [],
    overflow: false,
    shortfalls: {},
    slots: [],
    slotOf,
    inactiveFields: new Map(),
    slotIssues: [],
  };
}

// A real project with hand-built scenes ------------------------------------------------------------------------

import type { ComponentDrawings, Project } from '../../../../src/model';
import type { JsonValue } from '../../../../src/model/types';
import { auditContainer } from '../../../../src/model/design/audit';
import type { DesignAudit } from '../../../../src/model/design/audit/types';
import type { ScreenLibrary } from '../../../support/screenLibraries';
import { buildScreen, type Built } from './support';

/** One top-level marking of a text screen: a `key`, and the scene children of its drawing. */
export interface SceneSpec {
  readonly key: string;
  readonly children: readonly SceneNode[];
  /** The marking's rectangle (container pixels); default 200 x 100 at the origin. */
  readonly rect?: Rect;
  /** The fill and stroke of the drawing's root shape. */
  readonly rootPaint?: Pick<NodeOptions, 'fills' | 'stroke'>;
  /** The type of the instance, `<library>/<type>` (default: the library's button/action). */
  readonly type?: string;
  /** Field values of the instance's annotation. */
  readonly values?: Readonly<Record<string, JsonValue>>;
}

const LEAF = { ui: 'ui/button', blocks: 'blocks/action' } as const;

/**
 * A project with one top-level component instance per spec (so each is a subject of the audit) and the drawings
 * replaced by hand-built scenes, so a test controls every color and size. The container gets the background
 * `background` (default white) unless `null`, which leaves it without a color (a file image).
 */
export function sceneScreen(
  lib: ScreenLibrary,
  specs: readonly SceneSpec[],
  opts: {
    readonly background?: string | null;
    readonly project?: (p: Project) => Project;
  } = {},
): Built {
  const type = LEAF[lib.id as keyof typeof LEAF];
  const built = buildScreen(
    lib,
    specs.map((s, i) => ({
      key: s.key,
      type: s.type ?? type,
      rect: s.rect ?? R(0, i * 120, 200, 100),
      ...(s.values === undefined ? {} : { values: s.values }),
    })),
  );
  const background = opts.background === undefined ? '#ffffff' : opts.background;
  let project: Project = {
    ...built.project,
    containers: built.project.containers.map((c) => ({ ...c, background })),
  };
  if (opts.project !== undefined) project = opts.project(project);
  const drawings: ComponentDrawings = new Map(
    specs.map((s) => {
      const id = built.ids[s.key]!;
      const marking = project.markings.find((m) => m.id === id)!;
      return [id, drawingOf(id, s.children, marking.rect, new Map(), s.rootPaint)];
    }),
  );
  return { ...built, project, drawings };
}

/** The audit of a built screen, narrowed to the checks given. */
export function auditOf(
  built: Built,
  checks: readonly string[],
  extra: {
    readonly modes?: readonly {
      mode: Record<string, string>;
      drawings: ComponentDrawings;
    }[];
  } = {},
): DesignAudit {
  return auditContainer(built.project, built.containerId, {
    drawings: built.drawings,
    catalog: built.catalog,
    checks,
    ...(extra.modes === undefined ? {} : { modes: extra.modes }),
  });
}
