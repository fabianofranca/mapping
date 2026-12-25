// Mirror drawing (stage #5513, MI1): a mirror repaints its original's drawings, image and background,
// with no node per mirrored marking. The paint is read from the calls on a recording 2D context.
import Konva from 'konva/lib/Core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  type LayerDrawing,
  ComponentLayerRenderer,
} from '../../../src/canvas/components/componentLayer';
import { ImageRenderer } from '../../../src/canvas/renderers/images';
import {
  addBackgroundContainer,
  type Placement,
  type Project,
  type Rect,
  setContainerPlacement,
} from '../../../src/model';
import { type FrameNode, baseNode, translate } from '../../../src/model/components/scene';
import { canvasProject, editorFor, fakeContext, frameOf } from '../harness';

/** One `fill()` of the layer canvas: its color and the matrix in force. */
interface Fill {
  readonly color: string;
  readonly matrix: readonly number[];
  /** The native `[shadowBlur, shadowOffsetX, shadowOffsetY]` in force. */
  readonly shadow: readonly number[];
}

type Matrix = [number, number, number, number, number, number];

function multiply([a, b, c, d, e, f]: Matrix, [g, h, i, j, k, l]: Matrix): Matrix {
  return [
    a * g + c * h,
    b * g + d * h,
    a * i + c * j,
    b * i + d * j,
    a * k + c * l + e,
    b * k + d * l + f,
  ];
}

const fills = new WeakMap<HTMLCanvasElement, Fill[]>();

/** The fake context of the harness, plus the matrix stack and the list of fills. */
function recordingContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const base = fakeContext(canvas);
  const log: Fill[] = [];
  fills.set(canvas, log);
  let matrix: Matrix = [1, 0, 0, 1, 0, 0];
  const stack: { matrix: Matrix; fillStyle: unknown }[] = [];
  const own: Record<string, unknown> = {
    save: () => stack.push({ matrix, fillStyle: base.fillStyle }),
    restore: () => {
      const saved = stack.pop();
      if (!saved) return;
      matrix = saved.matrix;
      base.fillStyle = saved.fillStyle as string;
    },
    transform: (...next: Matrix) => (matrix = multiply(matrix, next)),
    translate: (x: number, y: number) => (matrix = multiply(matrix, [1, 0, 0, 1, x, y])),
    scale: (x: number, y: number) => (matrix = multiply(matrix, [x, 0, 0, y, 0, 0])),
    setTransform: (...next: Matrix) => (matrix = next),
    getTransform: () => {
      const [a, b, c, d, e, f] = matrix;
      return { a, b, c, d, e, f };
    },
    fill: () =>
      log.push({
        color: String(base.fillStyle),
        matrix,
        shadow: [base.shadowBlur, base.shadowOffsetX, base.shadowOffsetY],
      }),
  };
  return new Proxy(base, {
    get: (target, key) =>
      typeof key === 'string' && key in own ? own[key] : Reflect.get(target, key),
  });
}

const frames: FrameRequestCallback[] = [];

beforeAll(() => {
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb));
  vi.stubGlobal('cancelAnimationFrame', () => undefined);
  const contexts = new WeakMap<HTMLCanvasElement, CanvasRenderingContext2D>();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    let context = contexts.get(this);
    if (!context) contexts.set(this, (context = recordingContext(this)));
    return context as never;
  });
});
afterAll(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const RED = '#ff0000';
const BLUE = '#0000ff';

function drawing(
  markingId: string,
  containerId: string,
  color: string,
  x = 0,
): LayerDrawing {
  const root: FrameNode = {
    ...baseNode({
      id: markingId,
      name: markingId,
      width: 100,
      height: 40,
      transform: translate(x, 10),
    }),
    type: 'frame',
    clip: false,
    cornerRadius: 0,
    fills: [{ type: 'solid', color }],
    children: [],
  };
  return { markingId, containerId, root };
}

function toMap(...list: LayerDrawing[]): Map<string, LayerDrawing> {
  return new Map(list.map((d) => [d.markingId, d]));
}

const all = () => true;
const PLACEMENTS: ReadonlyMap<string, Placement> = new Map([
  ['original', { x: 50, y: 20, scale: 0.5 }],
  ['mirror', { x: 400, y: 0, scale: 0.5 }],
]);
const MIRRORS: ReadonlyMap<string, string> = new Map([['mirror', 'original']]);
/** Canvas area that holds only the original, only the mirror, and nothing. */
const AT_ORIGINAL: Rect = { x: 0, y: 0, width: 150, height: 100 };
const AT_MIRROR: Rect = { x: 390, y: 0, width: 150, height: 100 };
const NOWHERE: Rect = { x: 5000, y: 5000, width: 10, height: 10 };
/** Where the drawing at `x = 0` lands in each space (placement, then the node's own translate). */
const IN_ORIGINAL = [0.5, 0, 0, 0.5, 50, 25];
const IN_MIRROR = [0.5, 0, 0, 0.5, 400, 5];

function setup() {
  const container = document.createElement('div');
  const stage = new Konva.Stage({ container, width: 800, height: 600 });
  const konvaLayer = new Konva.Layer();
  stage.add(konvaLayer);
  const layer = new ComponentLayerRenderer(konvaLayer);
  /** Draws the layer now and returns the fills of `color` it made. */
  const paint = (color: string): (readonly number[])[] => {
    const canvas = konvaLayer.getCanvas()._canvas;
    fills.get(canvas)?.splice(0);
    konvaLayer.draw();
    return (fills.get(canvas) ?? [])
      .filter((f) => f.color === color)
      .map((f) => f.matrix);
  };
  /** The native shadow of each fill of `color` in the last `paint`. */
  const shadows = (color: string): (readonly number[])[] =>
    (fills.get(konvaLayer.getCanvas()._canvas) ?? [])
      .filter((f) => f.color === color)
      .map((f) => f.shadow);
  const nodeCount = (): number => konvaLayer.find(() => true).length;
  /** A drag group in another layer, above, as in the app. */
  const overlay = new Konva.Layer();
  stage.add(overlay);
  const target = new Konva.Group();
  overlay.add(target);
  return { konvaLayer, layer, paint, shadows, nodeCount, overlay, target };
}

describe('ComponentLayerRenderer with mirrors', () => {
  it("paints the original's drawings inside the mirror, with no node per mirrored marking", () => {
    const { layer, paint, nodeCount } = setup();
    const drawings = toMap(
      drawing('a', 'original', RED),
      drawing('b', 'original', RED, 200),
    );
    layer.render(drawings, all, PLACEMENTS);
    const nodes = nodeCount();
    layer.setMirrors(MIRRORS);
    expect(layer.render(drawings, all, PLACEMENTS)).toBe(true);
    expect(paint(RED)).toEqual([
      IN_MIRROR,
      [0.5, 0, 0, 0.5, 500, 5],
      IN_ORIGINAL,
      [0.5, 0, 0, 0.5, 150, 25],
    ]);
    // One shape for the mirror, none per mirrored marking.
    expect(nodeCount()).toBe(nodes + 1);
    expect(layer.size).toBe(2);
    expect(layer.mountedCount).toBe(2);
  });

  it("paints the mirror's own drawings above the mirrored content", () => {
    const { layer, konvaLayer } = setup();
    layer.setMirrors(MIRRORS);
    layer.render(
      toMap(drawing('own', 'mirror', BLUE), drawing('a', 'original', RED)),
      all,
      PLACEMENTS,
    );
    const canvas = konvaLayer.getCanvas()._canvas;
    fills.get(canvas)?.splice(0);
    konvaLayer.draw();
    const colors = (fills.get(canvas) ?? []).map((f) => f.color);
    expect(colors.indexOf(RED)).toBeLessThan(colors.indexOf(BLUE));
  });

  it('mounts an original out of view when its mirror is in view, and paints it only there', () => {
    const { layer, paint } = setup();
    layer.setMirrors(MIRRORS);
    layer.render(toMap(drawing('a', 'original', RED)), all, PLACEMENTS, 1, AT_MIRROR);
    expect(layer.mountedCount).toBe(1);
    expect(paint(RED)).toEqual([IN_MIRROR]);
  });

  it('paints nothing in a mirror that is out of view', () => {
    const { layer, paint } = setup();
    layer.setMirrors(MIRRORS);
    layer.render(toMap(drawing('a', 'original', RED)), all, PLACEMENTS, 1, AT_ORIGINAL);
    expect(paint(RED)).toEqual([IN_ORIGINAL]);
  });

  it('mounts and shows on pan, as the mirror comes into view and leaves it', () => {
    const { layer, paint } = setup();
    layer.setMirrors(MIRRORS);
    layer.render(toMap(drawing('a', 'original', RED)), all, PLACEMENTS, 1, NOWHERE);
    expect(layer.mountedCount).toBe(0);
    expect(layer.reveal(AT_MIRROR, 1)).toBe(true);
    expect(layer.mountedCount).toBe(1);
    expect(paint(RED)).toEqual([IN_MIRROR]);
    expect(layer.reveal(NOWHERE, 1)).toBe(true);
    expect(paint(RED)).toEqual([]);
    expect(layer.reveal(AT_ORIGINAL, 1)).toBe(true);
    expect(paint(RED)).toEqual([IN_ORIGINAL]);
  });

  it('follows the visibility filter of the view', () => {
    const { layer, paint } = setup();
    layer.setMirrors(MIRRORS);
    layer.render(
      toMap(drawing('a', 'original', RED), drawing('hidden', 'original', RED, 200)),
      (d) => d.markingId !== 'hidden',
      PLACEMENTS,
    );
    expect(paint(RED)).toEqual([IN_MIRROR, IN_ORIGINAL]);
  });

  it('keeps painting in the mirror a drawing that a gesture took to the drag group', () => {
    const { layer, konvaLayer, paint } = setup();
    const target = new Konva.Group();
    konvaLayer.add(target);
    const drawings = toMap(drawing('a', 'original', RED));
    layer.setMirrors(MIRRORS);
    layer.render(drawings, all, PLACEMENTS);
    layer.setDragged(new Set(['a']), target);
    layer.render(drawings, all, PLACEMENTS);
    expect(paint(RED)).toEqual([IN_MIRROR, IN_ORIGINAL]);
  });

  it('keeps a screen-pixel drawing at its screen size in a mirror of another scale', () => {
    const { layer, paint } = setup();
    const screen = {
      ...drawing('s', 'original', RED),
      screen: {
        anchor: 'top-left' as const,
        rect: { x: 0, y: 0, width: 300, height: 100 },
      },
    };
    layer.setMirrors(MIRRORS);
    layer.render(
      toMap(screen),
      all,
      new Map([
        ['original', { x: 50, y: 20, scale: 0.5 }],
        ['mirror', { x: 400, y: 0, scale: 2 }],
      ]),
    );
    // 1 component unit = 1 screen pixel in both; the root's translate (0, 10) is replaced by the anchor.
    expect(paint(RED)).toEqual([
      [1, 0, 0, 1, 400, 0],
      [1, 0, 0, 1, 50, 20],
    ]);
  });

  it('scales the shadow of a drawing with the mirror, not with its original', () => {
    const { layer, paint, shadows } = setup();
    const plain = drawing('a', 'original', RED);
    const shadowed: LayerDrawing = {
      ...plain,
      root: {
        ...plain.root,
        effects: [{ color: '#000000', blur: 16, offset: { x: 4, y: 8 } }],
      },
    };
    layer.setMirrors(MIRRORS);
    layer.render(
      toMap(shadowed),
      all,
      new Map([
        ['original', { x: 50, y: 20, scale: 1 }],
        ['mirror', { x: 400, y: 0, scale: 0.25 }],
      ]),
    );
    paint(RED);
    const ratio = window.devicePixelRatio;
    expect(shadows(RED)).toEqual([
      [4 * ratio, 1 * ratio, 2 * ratio],
      [16 * ratio, 4 * ratio, 8 * ratio],
    ]);
  });

  it('with an empty map creates no node and changes no count', () => {
    const plain = setup();
    const empty = setup();
    empty.layer.setMirrors(new Map());
    const drawings = () =>
      toMap(drawing('a', 'original', RED), drawing('own', 'mirror', BLUE));
    plain.layer.render(drawings(), all, PLACEMENTS, 1, AT_ORIGINAL);
    empty.layer.render(drawings(), all, PLACEMENTS, 1, AT_ORIGINAL);
    expect(empty.nodeCount()).toBe(plain.nodeCount());
    expect(empty.layer.mountedCount).toBe(plain.layer.mountedCount);
    expect(empty.layer.size).toBe(plain.layer.size);
    expect(empty.paint(RED)).toEqual(plain.paint(RED));
    expect(empty.layer.reveal(AT_ORIGINAL, 1)).toBe(false);
  });

  it('drops the shape with the mirror, the original hidden out of view coming back', () => {
    const { layer, paint, nodeCount } = setup();
    const drawings = toMap(drawing('a', 'original', RED));
    layer.render(drawings, all, PLACEMENTS);
    const nodes = nodeCount();
    layer.setMirrors(MIRRORS);
    layer.render(drawings, all, PLACEMENTS, 1, AT_MIRROR);
    layer.setMirrors(new Map());
    expect(layer.render(drawings, all, PLACEMENTS)).toBe(true);
    expect(nodeCount()).toBe(nodes);
    expect(paint(RED)).toEqual([IN_ORIGINAL]);
  });

  it('paints in the mirror an original that is not on the canvas (another page), only there', () => {
    const { layer, paint } = setup();
    layer.setMirrors(MIRRORS);
    const onlyMirror = new Map([['mirror', { x: 400, y: 0, scale: 0.5 }]]);
    const drawings = toMap(drawing('a', 'original', RED));
    expect(layer.render(drawings, all, onlyMirror)).toBe(true);
    expect(paint(RED)).toEqual([IN_MIRROR]);
    expect(layer.reveal(AT_MIRROR, 1)).toBe(false);
    expect(paint(RED)).toEqual([IN_MIRROR]);
    layer.setMirrors(new Map());
    expect(layer.render(drawings, all, onlyMirror)).toBe(true);
    expect(layer.mountedCount).toBe(0);
    expect(paint(RED)).toEqual([]);
  });

  it('creates no shape for a mirror whose original has no drawing', () => {
    const { layer, nodeCount } = setup();
    const drawings = toMap(drawing('own', 'mirror', BLUE));
    layer.render(drawings, all, PLACEMENTS);
    const nodes = nodeCount();
    layer.setMirrors(MIRRORS);
    expect(layer.render(drawings, all, PLACEMENTS)).toBe(false);
    expect(nodeCount()).toBe(nodes);
  });

  it('reports a change for a mirrored space when a node in the drag group changes, not when it only moves', () => {
    const { layer, target } = setup();
    layer.setMirrors(MIRRORS);
    const drawings = toMap(drawing('a', 'original', RED));
    layer.render(drawings, all, PLACEMENTS);
    layer.setDragged(new Set(['a']), target);
    expect(layer.render(drawings, all, PLACEMENTS)).toBe(true);
    const preview = toMap(drawing('a', 'original', RED, 5));
    expect(layer.render(preview, all, PLACEMENTS)).toBe(true);
    layer.takeDragChanged();
    const moved = new Map(PLACEMENTS).set('original', { x: 60, y: 30, scale: 0.5 });
    expect(layer.render(preview, all, moved)).toBe(false);
    expect(layer.takeDragChanged()).toBe(true);
  });

  it('reports a change for a mirrored space when a dragged drawing is redone', () => {
    const { layer, target } = setup();
    layer.setMirrors(MIRRORS);
    const base = drawing('a', 'original', RED);
    const image: FrameNode = {
      ...base.root,
      id: 'img',
      name: 'img',
      fills: [{ type: 'image', url: 'https://cdn.example.com/a.png' }],
    };
    const drawings = toMap({ ...base, root: { ...base.root, children: [image] } });
    layer.render(drawings, all, PLACEMENTS);
    layer.setDragged(new Set(['a']), target);
    layer.render(drawings, all, PLACEMENTS);
    expect(layer.refreshImages(null)).toBe(true);
  });

  it('takes the shape of a dragged mirror to the drag group, below the space groups, and back', () => {
    const { layer, konvaLayer, target } = setup();
    layer.setMirrors(MIRRORS);
    const drawings = toMap(drawing('a', 'original', RED), drawing('own', 'mirror', BLUE));
    layer.render(drawings, all, PLACEMENTS);
    const names = (of: Konva.Container): string[] =>
      of.getChildren().map((n: Konva.Node) => n.name());
    const inLayer = names(konvaLayer);
    layer.takeDragChanged();
    layer.setDragged(new Set(['own']), target, new Set(['mirror']));
    expect(layer.render(drawings, all, PLACEMENTS)).toBe(true);
    expect(layer.takeDragChanged()).toBe(true);
    expect(names(target)).toEqual(['component-layer-mirror', 'component-layer-drag']);
    expect(names(konvaLayer)).not.toContain('component-layer-mirror');
    const moved = new Map(PLACEMENTS).set('mirror', { x: 420, y: 10, scale: 0.5 });
    expect(layer.render(drawings, all, moved)).toBe(false);
    expect(layer.takeDragChanged()).toBe(true);
    layer.setDragged(null, target, null);
    expect(layer.render(drawings, all, moved)).toBe(true);
    expect(layer.takeDragChanged()).toBe(true);
    expect(names(target)).toEqual([]);
    expect(names(konvaLayer)).toEqual(inLayer);
  });

  it('repaints when a mirror is pointed at another original, at the same place', () => {
    const { layer, paint } = setup();
    const placements = new Map(PLACEMENTS).set('other', { x: 50, y: 200, scale: 0.5 });
    const drawings = toMap(drawing('a', 'original', RED), drawing('b', 'other', BLUE));
    layer.setMirrors(MIRRORS);
    layer.render(drawings, all, placements);
    layer.setMirrors(new Map([['mirror', 'other']]));
    expect(layer.render(drawings, all, placements)).toBe(true);
    expect(paint(BLUE)[0]).toEqual(IN_MIRROR);
  });
});

/** Two containers without a file, the first one red and the second one blue. */
function twoBackgrounds(): Project {
  let project = addBackgroundContainer(canvasProject(), {
    id: 'RED',
    width: 100,
    height: 100,
    background: '#FF0000',
  });
  project = addBackgroundContainer(project, {
    id: 'MIRROR',
    width: 100,
    height: 100,
    background: '#0000FF',
  });
  // At scale 1, so each box is 100 × 100 canvas units.
  project = setContainerPlacement(project, 'RED', { x: 0, y: 2000, scale: 1 });
  return setContainerPlacement(project, 'MIRROR', { x: 200, y: 2000, scale: 1 });
}

describe('ImageRenderer with mirrors', () => {
  const mirrorsOf = (originalId: string) => new Map([['MIRROR', originalId]]);

  it("paints the original's background on the mirror", () => {
    const renderer = new ImageRenderer(new Konva.Layer());
    const editor = editorFor(twoBackgrounds());
    renderer.render(frameOf(editor));
    expect(renderer.node('MIRROR')?.placeholder.fill()).toBe('#0000FF');
    renderer.render({ ...frameOf(editor), mirrors: mirrorsOf('RED') });
    expect(renderer.node('MIRROR')?.placeholder.fill()).toBe('#FF0000');
    expect(renderer.changed).toBe(true);
  });

  it("paints the original's bitmap on the mirror, at the mirror's box", () => {
    const layer = new Konva.Layer();
    const renderer = new ImageRenderer(layer);
    const editor = editorFor(twoBackgrounds());
    const bitmap = { width: 1000, height: 800, close: () => undefined };
    const bitmaps = new Map([
      [
        'images/a.jpg',
        { status: 'ready' as const, bitmap: bitmap as unknown as ImageBitmap },
      ],
    ]);
    renderer.render({ ...frameOf(editor, { bitmaps }), mirrors: mirrorsOf('I1') });
    const node = renderer.node('MIRROR');
    expect(node?.bitmap.visible()).toBe(true);
    expect(node?.bitmap.image()).toBe(bitmap);
    expect(node?.bitmap.width()).toBe(100);
    expect(node?.group.position()).toEqual({ x: 200, y: 2000 });
    expect(node?.group.getChildren()).toHaveLength(4);
  });

  it('reads the original and its background from `originals`, the project not cut to the page', () => {
    const renderer = new ImageRenderer(new Konva.Layer());
    const full = twoBackgrounds();
    const cut = { ...full, containers: full.containers.filter((c) => c.id !== 'RED') };
    renderer.render({
      ...frameOf(editorFor(cut)),
      mirrors: mirrorsOf('RED'),
      originals: full,
    });
    expect(renderer.node('MIRROR')?.placeholder.fill()).toBe('#FF0000');
  });
});
