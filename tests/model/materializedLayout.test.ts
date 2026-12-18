import { describe, expect, it } from 'vitest';
import {
  EMPTY_CATALOG,
  approximateMeasurer,
  componentMinSize,
  createMarking,
  fitToMaterialization,
  layoutChanged,
  layoutAfterOperation,
  layoutAllAfterOperationSteps,
  layoutChangedSteps,
  layoutDelta,
  layoutTrees,
  plainNoneOffsets,
  removeAnnotation,
  setFieldValue,
  setMarkingAnchor,
  setMarkingLocked,
  setMarkingRect,
  type Project,
  type Rect,
} from '../../src/model';
import { buildLayoutProject, layoutCatalog, withEveryTreeText } from './layoutProject';
import {
  addSized,
  libraryWith,
  rectOf,
  sizeBase,
  sizeCatalog,
  type ComponentEdit,
  type SizeLibrary,
  type SizeType,
} from '../support/materializedSizeLibrary';

// The layout engine of stage #3136 (MZ1): a materialized marking is always the size of its materialization.
// Every test states the rectangle the layout must give; the markings are added with wrong rectangles.

const std: SizeLibrary = { catalog: sizeCatalog, base: sizeBase };
const r = (x: number, y: number, width: number, height: number): Rect => ({
  x,
  y,
  width,
  height,
});
const lay = (lib: SizeLibrary, p: Project, roots?: readonly string[]) =>
  layoutTrees(p, lib.catalog, approximateMeasurer, roots);
const layout = (lib: SizeLibrary, p: Project): Project => lay(lib, p).project;
const changed = (lib: SizeLibrary, before: Project, after: Project) =>
  layoutChanged(before, after, lib.catalog, approximateMeasurer);

/** A `box` with two `label`s: wrong rectangles, as a person or an agent might have left them. */
function boxWithLabels(lib: SizeLibrary = std): Project {
  let p = addSized(lib, lib.base, 'B', 'box', r(20, 20, 10, 10));
  p = addSized(lib, p, 'L1', 'label', r(28, 28, 5, 5), { parentId: 'B' });
  p = addSized(lib, p, 'L2', 'label', r(40, 28, 5, 5), { parentId: 'B' });
  return p;
}
const setText = (p: Project, annotation: string, text: string): Project =>
  setFieldValue(p, annotation, 'text', text);
const LONG = 'A much longer label that makes its box and its sibling move';

describe('layoutTrees: a box with two labels', () => {
  const laid = layout(std, boxWithLabels());

  it('sizes every member by its content and lays the labels out in the row', () => {
    const [b, l1, l2] = [rectOf(laid, 'B'), rectOf(laid, 'L1'), rectOf(laid, 'L2')];
    expect(l1.x).toBe(b.x + 8);
    expect(l1.y).toBe(b.y + 8);
    expect(l2.x).toBe(l1.x + l1.width + 8);
    expect(b.width).toBe(8 + l1.width + 8 + l2.width + 8);
    expect(b.height).toBe(8 + Math.max(l1.height, l2.height) + 8);
    expect([b.x, b.y]).toEqual([20, 20]);
  });

  it('changes the label, the box and the second label in one call when a text changes', () => {
    const before = laid;
    const after = setText(before, 'A_L1', LONG);
    const result = changed(std, before, after).project;
    const [l1Was, l1] = [rectOf(before, 'L1'), rectOf(result, 'L1')];
    expect(l1.width).toBeGreaterThan(l1Was.width);
    expect(rectOf(result, 'B').width).toBe(
      rectOf(before, 'B').width + (l1.width - l1Was.width),
    );
    expect(rectOf(result, 'L2').x).toBe(l1.x + l1.width + 8);
    expect(rectOf(result, 'B').x).toBe(20);
  });

  it('is the identity on a laid-out project', () => {
    expect(lay(std, laid).project).toBe(laid);
  });
});

describe('floors and caps (decision 11)', () => {
  const boxEdit =
    (extra: Record<string, unknown>, root: Record<string, unknown> = {}): ComponentEdit =>
    (c) => ({
      ...c,
      ...extra,
      template: { ...(c.template as object), ...root },
    });

  it('an empty hug slot lays out at the component minSize', () => {
    const lib = libraryWith({ box: boxEdit({ minSize: { width: 50, height: 30 } }) });
    const p = layout(lib, addSized(lib, lib.base, 'B', 'box', r(10, 10, 99, 99)));
    expect(rectOf(p, 'B')).toEqual(r(10, 10, 50, 30));
  });

  it('an empty hug slot lays out at the root minWidth/minHeight', () => {
    const lib = libraryWith({ box: boxEdit({}, { minWidth: 70, minHeight: 33 }) });
    const p = layout(lib, addSized(lib, lib.base, 'B', 'box', r(10, 10, 99, 99)));
    expect(rectOf(p, 'B')).toEqual(r(10, 10, 70, 33));
  });

  it('the larger of minSize and the root minimum wins', () => {
    const lib = libraryWith({
      box: boxEdit(
        { minSize: { width: 50, height: 60 } },
        { minWidth: 70, minHeight: 33 },
      ),
    });
    const p = layout(lib, addSized(lib, lib.base, 'B', 'box', r(10, 10, 99, 99)));
    expect(rectOf(p, 'B')).toEqual(r(10, 10, 70, 60));
  });

  it('an empty hug slot with nothing declared is never below one pixel and is not refused', () => {
    const p = layout(std, addSized(std, std.base, 'B', 'box', r(10, 10, 99, 99)));
    const rect = rectOf(p, 'B');
    expect(rect.width).toBeGreaterThanOrEqual(1);
    expect(rect.height).toBeGreaterThanOrEqual(1);
    expect(rect.width).toBeLessThan(99);
  });

  it('a root maxWidth caps a hug width', () => {
    const lib = libraryWith({ box: boxEdit({}, { maxWidth: 60 }) });
    let p = addSized(lib, lib.base, 'B', 'box', r(10, 10, 5, 5));
    p = addSized(lib, p, 'L1', 'label', r(18, 18, 5, 5), { parentId: 'B' });
    p = setText(p, 'A_L1', LONG);
    expect(rectOf(layout(lib, p), 'B').width).toBe(60);
  });

  it('a sized marking stays between the minSize and the root maxWidth', () => {
    let p = addSized(std, std.base, 'S', 'sized', r(10, 10, 100, 60));
    p = setFieldValue(setFieldValue(p, 'A_S', 'w', 5), 'A_S', 'h', 5);
    expect(rectOf(layout(std, p), 'S')).toEqual(r(10, 10, 20, 20));
    p = setFieldValue(p, 'A_S', 'w', 900);
    expect(rectOf(layout(std, p), 'S').width).toBe(400);
  });
});

describe('fill outside a slot (decision 13)', () => {
  it('with an observation parent: from where it starts to the far edge of the parent', () => {
    let p = createMarking(std.base, {
      id: 'O',
      containerId: 'I1',
      rect: r(100, 100, 300, 200),
    });
    p = addSized(std, p, 'BAR', 'bar', r(150, 120, 10, 10), { parentId: 'O' });
    expect(rectOf(layout(std, p), 'BAR')).toEqual(r(150, 120, 250, 48));
  });

  it('with an observation parent smaller than the child: the floor', () => {
    const lib = libraryWith({
      bar: (c) => ({ ...c, minSize: { width: 40, height: 10 } }),
    });
    let p = createMarking(lib.base, {
      id: 'O',
      containerId: 'I1',
      rect: r(100, 100, 30, 200),
    });
    p = addSized(lib, p, 'BAR', 'bar', r(110, 120, 50, 12), { parentId: 'O' });
    expect(rectOf(layout(lib, p), 'BAR').width).toBe(40);
  });

  it('loose in a container: to the far edge of the image', () => {
    const p = addSized(std, std.base, 'BAR', 'bar', r(40, 700, 10, 10));
    expect(rectOf(layout(std, p), 'BAR')).toEqual(r(40, 700, 960, 48));
  });

  it('on the canvas: the size of the component', () => {
    const p = addSized(std, std.base, 'BAR', 'bar', r(5000, 5000, 10, 10), {
      containerId: null,
    });
    expect(rectOf(layout(std, p), 'BAR')).toEqual(r(5000, 5000, 360, 48));
  });

  it('in a slot: a fill width takes the slot content (decision 2 of #3350), not the stored width', () => {
    let p = addSized(std, std.base, 'B', 'box', r(20, 20, 10, 10));
    p = addSized(std, p, 'BAR', 'bar', r(28, 28, 77, 5), { parentId: 'B' });
    const laid = layout(std, p);
    // The bar's width is `fill`: in a slot it is the slot's share, whatever was stored (77). Decision 18 of #5441: the
    // box hugs, so the share is the bar's floor (before, the type's size, 360).
    const bar = rectOf(laid, 'BAR');
    expect(bar.width).not.toBe(77);
    expect(bar.height).toBe(48);
    expect(rectOf(laid, 'B').width).toBe(8 + bar.width + 8);
  });
});

describe('growth in a container (decision 14)', () => {
  it('a hug width is limited by the room to the edge: the text wraps', () => {
    let p = addSized(std, std.base, 'L', 'label', r(900, 10, 5, 5));
    p = setText(p, 'A_L', LONG);
    const free = rectOf(
      layout(std, addSized(std, std.base, 'F', 'label', r(0, 10, 5, 5))),
      'F',
    );
    expect(free.width).toBeGreaterThan(0);
    const laid = rectOf(layout(std, p), 'L');
    expect(laid.x + laid.width).toBeLessThanOrEqual(1000);
    expect(laid.x).toBe(900);
    expect(laid.height).toBeGreaterThan(
      rectOf(layout(std, addSized(std, std.base, 'F2', 'label', r(900, 10, 5, 5))), 'F2')
        .height,
    );
  });

  it('a box past the bottom edge slides back inside the image', () => {
    const p = addSized(std, std.base, 'S', 'sized', r(10, 780, 30, 20));
    const set = setFieldValue(setFieldValue(p, 'A_S', 'w', 100), 'A_S', 'h', 60);
    expect(rectOf(layout(std, set), 'S')).toEqual(r(10, 740, 100, 60));
  });

  it('a box larger than the image is cut at the edge', () => {
    const lib = libraryWith({
      sized: (c) => ({
        ...c,
        template: { ...(c.template as object), maxWidth: undefined },
      }),
    });
    let p = addSized(lib, lib.base, 'S', 'sized', r(100, 10, 30, 30));
    p = setFieldValue(setFieldValue(p, 'A_S', 'w', 2000), 'A_S', 'h', 60);
    expect(rectOf(layout(lib, p), 'S')).toEqual(r(100, 10, 900, 60));
  });
});

describe('a $field axis (decision 15)', () => {
  const sizedAt = (rect: Rect, lib: SizeLibrary = std): Project =>
    addSized(lib, lib.base, 'S', 'sized', rect);
  const valuesOf = (p: Project): Record<string, unknown> =>
    (p.annotations.find((a) => a.markingId === 'S')?.values ?? {}) as Record<
      string,
      unknown
    >;

  it('direct: the width and the height are the fields', () => {
    let p = sizedAt(r(10, 10, 30, 30));
    p = setFieldValue(setFieldValue(p, 'A_S', 'w', 150), 'A_S', 'h', 90);
    expect(rectOf(layout(std, p), 'S')).toEqual(r(10, 10, 150, 90));
  });

  it('through a $switch: the branch the values pick', () => {
    const lib = libraryWith(
      {
        sized: (c) => ({
          ...c,
          sizing: {
            width: {
              $switch: 'mode',
              cases: { fixed: { $field: 'w' } },
              default: 'hug',
            },
            height: { $field: 'h' },
          },
        }),
      },
      {
        spec: (spec) => {
          const s = JSON.parse(JSON.stringify(spec)) as {
            layers: { annotationTypes: { id: string; fields: unknown[] }[] }[];
          };
          const type = s.layers[0]?.annotationTypes.find((t) => t.id === 'sized');
          type?.fields.push({
            key: 'mode',
            type: 'enum',
            options: ['fixed', 'hug'],
            default: 'fixed',
          });
          return s;
        },
      },
    );
    let p = sizedAt(r(10, 10, 30, 30), lib);
    p = setFieldValue(setFieldValue(p, 'A_S', 'w', 150), 'A_S', 'h', 90);
    expect(rectOf(layout(lib, p), 'S')).toEqual(r(10, 10, 150, 90));
    const written = layout(lib, sizedAt(r(10, 10, 123, 77), lib));
    expect(valuesOf(written)['w']).toBe(123);
  });

  it('an empty field takes the current size, rounded, in units × density, with no warning', () => {
    const lib = libraryWith({}, { density: 2 });
    const p = sizedAt(r(10, 10, 247, 154), lib);
    const result = lay(lib, p);
    expect(valuesOf(result.project)['w']).toBe(124);
    expect(valuesOf(result.project)['h']).toBe(77);
    expect(result.warnings).toEqual([]);
    expect(rectOf(result.project, 'S').width).toBe(248);
    expect(rectOf(result.project, 'S').height).toBe(154);
  });

  it('an empty field keeps a stretched rectangle as it is (the library gains the field)', () => {
    const p = sizedAt(r(10, 10, 123, 77));
    const laid = layout(std, p);
    expect(rectOf(laid, 'S')).toEqual(r(10, 10, 123, 77));
    expect(valuesOf(laid)).toMatchObject({ w: 123, h: 77 });
  });

  it('a non-number value falls back to the size, with the warning', () => {
    const p = sizedAt(r(10, 10, 30, 30));
    const broken: Project = {
      ...p,
      annotations: p.annotations.map((a) =>
        a.markingId === 'S' && a.values !== null
          ? { ...a, values: { ...a.values, w: 'wide', h: 40 } }
          : a,
      ),
    };
    const result = lay(std, broken);
    expect(rectOf(result.project, 'S')).toEqual(r(10, 10, 100, 40));
    expect(result.warnings.map((m) => m.text).join('\n')).toContain('sizing.width');
  });
});

describe('a plain none slot (decision 16)', () => {
  const noneLib = (): SizeLibrary =>
    libraryWith({
      box: (c) => ({
        ...c,
        template: {
          type: 'frame',
          layout: {
            type: 'row',
            padding: { $field: 'padding', default: 8 },
          },
          fill: '#F3EDF7',
          children: [
            {
              type: 'slot',
              id: 'items',
              name: 'items',
              width: 'fill',
              height: 'fill',
              layout: { type: 'none' },
            },
          ],
        },
      }),
    });

  it('keeps a child offset from the slot box when the slot box moves', () => {
    const lib = noneLib();
    let p = addSized(lib, lib.base, 'B', 'box', r(20, 20, 200, 100));
    p = addSized(lib, p, 'L1', 'label', r(60, 50, 5, 5), { parentId: 'B' });
    const before = layout(lib, p);
    const offset = {
      x: rectOf(before, 'L1').x - rectOf(before, 'B').x,
      y: rectOf(before, 'L1').y - rectOf(before, 'B').y,
    };
    const after = setFieldValue(before, 'A_B', 'padding', 20);
    const result = changed(lib, before, after).project;
    expect(rectOf(result, 'L1').x - rectOf(result, 'B').x).toBe(offset.x + 12);
    expect(rectOf(result, 'L1').y - rectOf(result, 'B').y).toBe(offset.y + 12);
  });
});

describe('a plain none slot after a move or an annotation removal (review of MZ1)', () => {
  it('keeps the place a person moved a plain none child to', () => {
    const lib = libraryWith({
      box: (c) => ({
        ...c,
        template: {
          type: 'frame',
          layout: { type: 'row', padding: 8 },
          fill: '#F3EDF7',
          children: [
            {
              type: 'slot',
              id: 'items',
              name: 'items',
              width: 'fill',
              height: 'fill',
              layout: { type: 'none' },
            },
          ],
        },
      }),
    });
    let p = addSized(lib, lib.base, 'B', 'box', r(20, 20, 200, 100));
    p = addSized(lib, p, 'L1', 'label', r(60, 50, 5, 5), { parentId: 'B' });
    const before = layout(lib, p);
    const moved = rectOf(before, 'L1');
    const after = setMarkingRect(before, 'L1', {
      ...moved,
      x: moved.x + 30,
      y: moved.y + 10,
    });
    const result = changed(lib, before, after).project;
    expect(rectOf(result, 'L1').x).toBe(moved.x + 30);
    expect(rectOf(result, 'L1').y).toBe(moved.y + 10);
  });

  it('lays the parent out again when a child stops being materialized', () => {
    const before = layout(std, boxWithLabels());
    const after = removeAnnotation(before, 'A_L2');
    const result = changed(std, before, after).project;
    const l1 = rectOf(result, 'L1');
    expect(rectOf(result, 'B').width).toBe(8 + l1.width + 8);
    expect(rectOf(result, 'B').width).toBeLessThan(rectOf(before, 'B').width);
  });
});

describe('anchors (decision 17)', () => {
  it('re-snaps an anchored marking whose size the layout changed, in the same call', () => {
    let p = addSized(std, std.base, 'S', 'sized', r(500, 100, 100, 60));
    p = setFieldValue(setFieldValue(p, 'A_S', 'w', 100), 'A_S', 'h', 60);
    p = addSized(std, p, 'L', 'label', r(300, 100, 5, 5), {
      anchor: { to: 'S', side: 'start', align: 'start' },
    });
    const before = layout(std, p);
    expect(rectOf(before, 'L').x + rectOf(before, 'L').width).toBe(500);
    const after = setText(before, 'A_L', LONG);
    const result = changed(std, before, after).project;
    const label = rectOf(result, 'L');
    expect(label.width).toBeGreaterThan(rectOf(before, 'L').width);
    expect(label.x + label.width).toBe(500);
  });
});

describe('anchored to a target that the layout grew (P1)', () => {
  it('re-snaps the marking anchored to the end of a label whose text grew, in the same call', () => {
    let p = addSized(std, std.base, 'S', 'label', r(100, 100, 5, 5));
    p = addSized(std, p, 'L', 'label', r(300, 100, 5, 5), {
      anchor: { to: 'S', side: 'end', align: 'start' },
    });
    const before = layout(std, p);
    expect(rectOf(before, 'L').x).toBeGreaterThanOrEqual(
      rectOf(before, 'S').x + rectOf(before, 'S').width,
    );
    const after = setText(before, 'A_S', LONG);
    const result = changed(std, before, after).project;
    const target = rectOf(result, 'S');
    expect(target.width).toBeGreaterThan(rectOf(before, 'S').width);
    const gap =
      rectOf(before, 'L').x - (rectOf(before, 'S').x + rectOf(before, 'S').width);
    expect(rectOf(result, 'L').x).toBe(target.x + target.width + gap);
  });
});

describe('setting an anchor on a laid-out marking (4.8)', () => {
  it('keeps the size the materialization gives: the layout after the anchor edit changes nothing in the size', () => {
    let p = addSized(std, std.base, 'S', 'sized', r(500, 100, 100, 60));
    p = addSized(std, p, 'L', 'label', r(300, 100, 5, 5));
    const before = layout(std, p);
    const anchored = setMarkingAnchor(before, 'L', {
      to: 'S',
      side: 'top',
      align: 'center',
      offset: { main: 8, cross: 0 },
    });
    const result = changed(std, before, anchored).project;
    expect(rectOf(result, 'L').width).toBe(rectOf(before, 'L').width);
    expect(rectOf(result, 'L').height).toBe(rectOf(before, 'L').height);
    expect(layout(std, result)).toBe(result);
  });
});

describe('locks and a missing component', () => {
  it('lays a locked member out (decision 18)', () => {
    const locked = setMarkingLocked(boxWithLabels(), 'L1', true);
    const result = layout(std, locked);
    expect(rectOf(result, 'L1')).not.toEqual(r(28, 28, 5, 5));
  });

  it('keeps the rectangle of a marking whose component the catalog lacks', () => {
    const p = boxWithLabels();
    expect(layoutTrees(p, EMPTY_CATALOG, approximateMeasurer).project).toBe(p);
  });
});

describe('fitToMaterialization', () => {
  it('lays out the tree of the marking and returns the same project when nothing changes', () => {
    const p = boxWithLabels();
    const fitted = fitToMaterialization(p, std.catalog, 'L1', approximateMeasurer);
    expect(rectOf(fitted.project, 'B')).not.toEqual(r(20, 20, 10, 10));
    const again = fitToMaterialization(
      fitted.project,
      std.catalog,
      'L2',
      approximateMeasurer,
    );
    expect(again.project).toBe(fitted.project);
  });

  it('refuses an observation marking with not-fittable', () => {
    const p = createMarking(std.base, {
      id: 'O',
      containerId: 'I1',
      rect: r(1, 1, 50, 50),
    });
    expect(() => fitToMaterialization(p, std.catalog, 'O', approximateMeasurer)).toThrow(
      /not-fittable|fit/i,
    );
  });
});

describe('types helper', () => {
  it('keeps the library types in the order of the fixture', () => {
    const order: SizeType[] = ['label', 'box', 'bar', 'sized'];
    expect(order).toHaveLength(4);
  });
});

describe('layoutChangedSteps: the layout one tree at a time (stage #3560, decision 11)', () => {
  /** Two separate boxes, each with a label: two trees whose text changes together. */
  function twoTrees(): { before: Project; after: Project } {
    let p = addSized(std, std.base, 'B1', 'box', r(20, 20, 10, 10));
    p = addSized(std, p, 'L1', 'label', r(28, 28, 5, 5), { parentId: 'B1' });
    p = addSized(std, p, 'B2', 'box', r(20, 200, 10, 10));
    p = addSized(std, p, 'L2', 'label', r(28, 208, 5, 5), { parentId: 'B2' });
    const before = layout(std, p);
    const after = setText(setText(before, 'A_L1', LONG), 'A_L2', LONG);
    return { before, after };
  }

  it('yields one step per tree and its last project equals layoutChanged', () => {
    const { before, after } = twoTrees();
    const steps = layoutChangedSteps(before, after, std.catalog, approximateMeasurer);
    const seen: Project[] = [];
    let next = steps.next();
    while (!next.done) {
      seen.push(next.value.project);
      next = steps.next();
    }
    const whole = changed(std, before, after);
    expect(seen).toHaveLength(2);
    // The first step has laid out only the first tree; the last is the whole result.
    expect(seen[0]).not.toBe(seen[1]);
    expect(rectOf(seen[0]!, 'L2')).toEqual(rectOf(after, 'L2'));
    expect(seen.at(-1)).toEqual(whole.project);
    expect(next.value).toEqual(whole);
  });

  it('yields nothing and returns the project as it is when no tree changed', () => {
    const { before } = twoTrees();
    const steps = layoutChangedSteps(before, before, std.catalog, approximateMeasurer);
    const first = steps.next();
    expect(first.done).toBe(true);
    expect(first.value).toEqual({ project: before, warnings: [] });
  });
});

describe('layoutAllAfterOperationSteps: every tree, for a measurer that changed (stage #2966, decision 6)', () => {
  /** The wide measurer a font change gives: the same text measures wider. */
  const wider: typeof approximateMeasurer = (text, font) => {
    const size = approximateMeasurer(text, font);
    return { ...size, width: size.width * 1.5 };
  };

  it('gives layoutTrees of every tree of `after`, also for the trees that no input of the delta touches', () => {
    let p = addSized(std, std.base, 'B1', 'box', r(20, 20, 10, 10));
    p = addSized(std, p, 'L1', 'label', r(28, 28, 5, 5), { parentId: 'B1' });
    p = addSized(std, p, 'B2', 'box', r(20, 200, 10, 10));
    p = addSized(std, p, 'L2', 'label', r(28, 208, 5, 5), { parentId: 'B2' });
    const before = layoutTrees(p, std.catalog, approximateMeasurer).project;
    // Nothing changed between `before` and `after`: the delta lays out no tree, the measurer is the input.
    expect(layoutChanged(before, before, std.catalog, wider).project).toBe(before);
    const steps = layoutAllAfterOperationSteps(before, before, std.catalog, wider);
    const seen: Project[] = [];
    let next = steps.next();
    while (!next.done) {
      seen.push(next.value.project);
      next = steps.next();
    }
    expect(seen).toHaveLength(2);
    const whole = layoutTrees(before, std.catalog, wider);
    expect(next.value.project).toEqual(whole.project);
    expect(next.value.warnings).toEqual(whole.warnings);
    expect(rectOf(next.value.project, 'B1')).not.toEqual(rectOf(before, 'B1'));
  });

  it('reads the offsets of a plain none slot with the measurer `before` was laid out with', () => {
    const lib = libraryWith({
      box: (c) => ({
        ...c,
        template: {
          type: 'frame',
          layout: { type: 'column', padding: 8 },
          fill: '#F3EDF7',
          children: [
            {
              type: 'text',
              text: 'Title',
              font: { family: 'Mapping Sans', size: 16, weight: 400, lineHeight: 20 },
              color: '#000000',
            },
            {
              type: 'slot',
              id: 'items',
              name: 'items',
              width: 'fill',
              height: 'fill',
              layout: { type: 'none' },
            },
          ],
        },
      }),
    });
    let p = addSized(lib, lib.base, 'B', 'box', r(20, 20, 200, 100));
    p = addSized(lib, p, 'L1', 'label', r(60, 60, 5, 5), { parentId: 'B' });
    const before = layoutTrees(p, lib.catalog, approximateMeasurer).project;
    const offset = {
      x: rectOf(before, 'L1').x - rectOf(before, 'B').x,
      y: rectOf(before, 'L1').y - rectOf(before, 'B').y,
    };
    // A font whose lines are taller: the header above the slot grows, the slot box moves down.
    const taller: typeof approximateMeasurer = (text, font) => ({
      ...approximateMeasurer(text, font),
      height: approximateMeasurer(text, font).height + 10,
    });
    const next = layoutAllAfterOperationSteps(
      before,
      before,
      lib.catalog,
      taller,
      true,
      approximateMeasurer,
    );
    let step = next.next();
    while (!step.done) step = next.next();
    const result = step.value.project;
    // The child keeps its offset from the slot box as it was drawn with the old measurer.
    expect(rectOf(result, 'L1').x - rectOf(result, 'B').x).toBe(offset.x);
    expect(rectOf(result, 'L1').y - rectOf(result, 'B').y).toBe(offset.y + 10);
  });

  it('yields nothing with an empty catalog', () => {
    const first = layoutAllAfterOperationSteps(
      std.base,
      std.base,
      EMPTY_CATALOG,
      approximateMeasurer,
    ).next();
    expect(first.done).toBe(true);
    expect(first.value).toEqual({ project: std.base, warnings: [] });
  });
});

// Review speed (stage #3750, RS1, decisions 2 and 3): a pass over several changed roots settles once at its end. The
// result is the one of laying the same roots out one at a time, each with its own settle, which is what the pass gave
// when it settled after every tree.
describe('layoutAfterOperation: one settle per pass equals one settle per tree (stage #3750)', () => {
  /** `layoutAfterOperation` as it was: every changed root laid out on its own, with its own settle. */
  function oneAtATime(lib: SizeLibrary, before: Project, after: Project): Project {
    const roots = [...layoutDelta(before, after)];
    const options = {
      settle: true,
      before,
      minSizeOf: (id: string) => componentMinSize(after, lib.catalog, id),
      noneOffsets: plainNoneOffsets(
        before,
        after,
        lib.catalog,
        approximateMeasurer,
        roots,
      ),
    };
    return roots.reduce(
      (p, root) =>
        layoutTrees(p, lib.catalog, approximateMeasurer, [root], options).project,
      after,
    );
  }

  /** Every marking's rectangle and parent, and the perspectives: what a layout can change. */
  const shape = (p: Project) => ({
    markings: p.markings.map((m) => ({ id: m.id, rect: m.rect, parentId: m.parentId })),
    perspectives: p.perspectives,
  });

  function expectSameAsOneAtATime(lib: SizeLibrary, before: Project, after: Project) {
    const pass = layoutAfterOperation(before, after, lib.catalog, approximateMeasurer);
    const reference = oneAtATime(lib, before, after);
    expect(pass.project).not.toBe(after);
    expect(shape(pass.project)).toEqual(shape(reference));
    expect(pass.project).toEqual(reference);
  }

  it('lays out a text changed in every tree of a project with observation markings below', () => {
    const trees = 4;
    const { project } = buildLayoutProject(trees, 4, 12);
    const after = withEveryTreeText(project, trees, 'A somewhat longer label text');
    expectSameAsOneAtATime({ catalog: layoutCatalog, base: project }, project, after);
  });

  it('lays out a follower of a tree that the layout grows past the container edge', () => {
    // The first tree sits at the right edge of its container, so its growth is clamped there; a second tree follows
    // one of its labels. The layout of the first tree must not leave the second one laid out against a stale anchor.
    let p = addSized(std, std.base, 'B1', 'box', r(900, 20, 10, 10));
    p = addSized(std, p, 'L1', 'label', r(908, 28, 5, 5), { parentId: 'B1' });
    p = addSized(std, p, 'B2', 'box', r(20, 300, 10, 10));
    p = addSized(std, p, 'L2', 'label', r(28, 308, 5, 5), { parentId: 'B2' });
    p = setMarkingAnchor(p, 'B2', {
      to: 'L1',
      side: 'start',
      align: 'start',
      offset: { main: 16, cross: 0 },
    });
    const before = layout(std, p);
    const after = setText(setText(before, 'A_L1', LONG), 'A_L2', LONG);
    expect(layoutDelta(before, after).size).toBeGreaterThan(1);
    expectSameAsOneAtATime(std, before, after);
  });

  it('lays out a marking anchored to a marking of another tree', () => {
    let p = addSized(std, std.base, 'B1', 'box', r(20, 20, 10, 10));
    p = addSized(std, p, 'L1', 'label', r(28, 28, 5, 5), { parentId: 'B1' });
    p = addSized(std, p, 'B2', 'box', r(400, 20, 10, 10));
    p = addSized(std, p, 'L2', 'label', r(408, 28, 5, 5), { parentId: 'B2' });
    p = setMarkingAnchor(p, 'B2', {
      to: 'L1',
      side: 'end',
      align: 'start',
      offset: { main: 24, cross: 0 },
    });
    const before = layout(std, p);
    const after = setText(setText(before, 'A_L1', LONG), 'A_L2', LONG);
    expect(layoutDelta(before, after).size).toBeGreaterThan(1);
    expectSameAsOneAtATime(std, before, after);
    // The follower is where its anchor ended up: the pass settled after both trees.
    const result = layoutAfterOperation(before, after, std.catalog, approximateMeasurer);
    expect(rectOf(result.project, 'B2').x).toBeGreaterThan(rectOf(before, 'B2').x);
  });
});
