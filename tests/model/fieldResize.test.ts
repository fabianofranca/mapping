import { describe, expect, it } from 'vitest';
import {
  createMarking,
  placedByLayout,
  resizeByField,
  setFieldValue,
  setMarkingLocked,
  setProjectDrawingAxis,
  sizeFieldsOf,
  type Project,
  type Rect,
} from '../../src/model';
import {
  addSized,
  libraryWith,
  rectOf,
  sizeBase,
  sizeCatalog,
  type SizeLibrary,
} from '../support/materializedSizeLibrary';

// Resizing by a field (stage #3136, MZ4, decision 19): `sizeFieldsOf` names the axes of a materialized marking that
// read a number field, and `resizeByField` writes those fields from a rectangle, in component units (the pixels ÷ the
// container's density), within the floors and the root's ceiling, keeping the opposite edge of a west or north drag.

const std: SizeLibrary = { catalog: sizeCatalog, base: sizeBase };
const r = (x: number, y: number, width: number, height: number): Rect => ({
  x,
  y,
  width,
  height,
});

/** A `sized` marking `S` of the library with its fields written (so its rectangle is what the layout gives). */
function sizedWith(
  lib: SizeLibrary,
  w: number,
  h: number,
  at = r(100, 100, w, h),
): Project {
  const added = addSized(lib, lib.base, 'S', 'sized', at);
  return setFieldValue(setFieldValue(added, 'A_S', 'w', w), 'A_S', 'h', h);
}

const valuesOf = (p: Project): Record<string, unknown> =>
  (p.annotations.find((a) => a.markingId === 'S')?.values ?? {}) as Record<
    string,
    unknown
  >;

/** A `sized` whose width reads `w` only while `mode` is `fixed` (the Text of the notes library has this shape). */
const switched = libraryWith(
  {
    sized: (c) => ({
      ...c,
      sizing: {
        width: { $switch: 'mode', cases: { fixed: { $field: 'w' } }, default: 'hug' },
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

describe('sizeFieldsOf', () => {
  it('a direct field on both axes', () => {
    const p = sizedWith(std, 100, 60);
    expect(sizeFieldsOf(p, std.catalog, 'S')).toEqual({ width: 'w', height: 'h' });
  });

  it('the field a $switch picks: both values of the switch', () => {
    const fixed = sizedWith(switched, 100, 60);
    expect(sizeFieldsOf(fixed, switched.catalog, 'S')).toEqual({
      width: 'w',
      height: 'h',
    });
    const hug = setFieldValue(fixed, 'A_S', 'mode', 'hug');
    expect(sizeFieldsOf(hug, switched.catalog, 'S')).toEqual({ height: 'h' });
  });

  it('a non-number field is not resizable', () => {
    const lib = libraryWith(
      {},
      {
        spec: (spec) => {
          const s = JSON.parse(JSON.stringify(spec)) as {
            layers: {
              annotationTypes: { id: string; fields: { key: string; type: string }[] }[];
            }[];
          };
          const type = s.layers[0]?.annotationTypes.find((t) => t.id === 'sized');
          const h = type?.fields.find((f) => f.key === 'h');
          if (h) h.type = 'string';
          return s;
        },
      },
    );
    const p = addSized(lib, lib.base, 'S', 'sized', r(10, 10, 100, 60));
    expect(sizeFieldsOf(p, lib.catalog, 'S')).toEqual({ width: 'w' });
  });

  it('no field: a hug type, a fill type and an observation marking', () => {
    let p = addSized(std, std.base, 'L', 'label', r(10, 10, 40, 20));
    p = addSized(std, p, 'B', 'bar', r(10, 100, 200, 48));
    p = createMarking(p, {
      id: 'O',
      containerId: 'I1',
      rect: r(500, 500, 100, 100),
      name: 'Observation',
    });
    expect(sizeFieldsOf(p, std.catalog, 'L')).toEqual({});
    expect(sizeFieldsOf(p, std.catalog, 'B')).toEqual({});
    expect(sizeFieldsOf(p, std.catalog, 'O')).toEqual({});
  });
});

describe('resizeByField', () => {
  it('writes the fields from the rectangle and keeps the top-left corner of an east or south drag', () => {
    const p = sizedWith(std, 100, 60);
    const resized = resizeByField(p, std.catalog, 'S', r(100, 100, 160, 90));
    expect(valuesOf(resized)).toMatchObject({ w: 160, h: 90 });
    expect(rectOf(resized, 'S')).toEqual(r(100, 100, 160, 90));
  });

  it('writes only the axis the drag moved when the rectangle keeps the other', () => {
    const p = sizedWith(std, 100, 60);
    const resized = resizeByField(p, std.catalog, 'S', r(100, 100, 160, 60));
    expect(valuesOf(resized)).toMatchObject({ w: 160, h: 60 });
  });

  it('a west drag keeps the opposite (east) edge', () => {
    const p = sizedWith(std, 100, 60);
    const resized = resizeByField(p, std.catalog, 'S', r(60, 100, 140, 60));
    expect(valuesOf(resized)).toMatchObject({ w: 140, h: 60 });
    expect(rectOf(resized, 'S')).toEqual(r(60, 100, 140, 60));
  });

  it('a north drag keeps the opposite (south) edge', () => {
    const p = sizedWith(std, 100, 60);
    const resized = resizeByField(p, std.catalog, 'S', r(100, 70, 100, 90));
    expect(valuesOf(resized)).toMatchObject({ w: 100, h: 90 });
    expect(rectOf(resized, 'S')).toEqual(r(100, 70, 100, 90));
  });

  it('a west drag whose width the density rounds still ends at the opposite edge', () => {
    const lib = libraryWith({}, { density: 2 });
    const p = sizedWith(lib, 50, 30, r(100, 100, 100, 60));
    // The pointer put the west edge at 59: width 141 px → round(70.5) = 71 units → 142 px.
    const resized = resizeByField(p, lib.catalog, 'S', r(59, 100, 141, 60));
    expect(valuesOf(resized)['w']).toBe(71);
    expect(rectOf(resized, 'S')).toEqual(r(58, 100, 142, 60));
  });

  it('in a density-2 container writes round(px ÷ 2)', () => {
    const lib = libraryWith({}, { density: 2 });
    const p = sizedWith(lib, 50, 30, r(100, 100, 100, 60));
    const resized = resizeByField(p, lib.catalog, 'S', r(100, 100, 140, 60));
    expect(valuesOf(resized)).toMatchObject({ w: 70, h: 30 });
    expect(rectOf(resized, 'S')).toEqual(r(100, 100, 140, 60));
  });

  it('the floor stops it at the minSize', () => {
    const p = sizedWith(std, 100, 60);
    const resized = resizeByField(p, std.catalog, 'S', r(100, 100, 5, 3));
    expect(valuesOf(resized)).toMatchObject({ w: 20, h: 20 });
    expect(rectOf(resized, 'S')).toEqual(r(100, 100, 20, 20));
  });

  it('a container smaller than the floor writes the field and leaves the rectangle to the layout', () => {
    const small = { container: { width: 30, height: 30 } };
    const p = sizedWith(libraryWith({}, small), 25, 25, r(0, 0, 25, 25));
    const lib = libraryWith(
      { sized: (c) => ({ ...c, minSize: { width: 40, height: 40 } }) },
      small,
    );
    const resized = resizeByField(p, lib.catalog, 'S', r(0, 0, 5, 5));
    expect(valuesOf(resized)).toMatchObject({ w: 40, h: 40 });
    expect(rectOf(resized, 'S')).toEqual(r(0, 0, 25, 25));
  });

  it('the floor of a west drag keeps the opposite edge', () => {
    const p = sizedWith(std, 100, 60);
    const resized = resizeByField(p, std.catalog, 'S', r(195, 100, 5, 60));
    expect(valuesOf(resized)['w']).toBe(20);
    expect(rectOf(resized, 'S')).toEqual(r(180, 100, 20, 60));
  });

  it('the minSize is in units: a density-2 container floors at 40 px', () => {
    const lib = libraryWith({}, { density: 2 });
    const p = sizedWith(lib, 50, 30, r(100, 100, 100, 60));
    const resized = resizeByField(p, lib.catalog, 'S', r(100, 100, 30, 60));
    expect(valuesOf(resized)['w']).toBe(20);
    expect(rectOf(resized, 'S').width).toBe(40);
  });

  it("the root's maxWidth stops it", () => {
    const p = sizedWith(std, 100, 60);
    const resized = resizeByField(p, std.catalog, 'S', r(100, 100, 900, 60));
    expect(valuesOf(resized)['w']).toBe(400);
    expect(rectOf(resized, 'S').width).toBe(400);
  });

  it("the root's maxWidth is read with the tokens of the drawing mode", () => {
    const lib = libraryWith(
      {
        sized: (c) => ({
          ...c,
          template: { ...(c['template'] as object), maxWidth: { $token: 'cap' } },
        }),
      },
      {
        spec: (spec) => ({
          ...spec,
          tokens: {
            axes: { theme: ['light', 'dark'] },
            values: { cap: { $axis: 'theme', light: 400, dark: 200 } },
          },
        }),
      },
    );
    const dark = setProjectDrawingAxis(sizedWith(lib, 100, 60), 'theme', 'dark');
    const resized = resizeByField(dark, lib.catalog, 'S', r(100, 100, 900, 60));
    expect(valuesOf(resized)['w']).toBe(200);
  });

  it('the root maxWidth is in units too: density 2 allows 800 px', () => {
    const lib = libraryWith({}, { density: 2 });
    const p = sizedWith(lib, 50, 30, r(10, 100, 100, 60));
    const resized = resizeByField(p, lib.catalog, 'S', r(10, 100, 900, 60));
    expect(valuesOf(resized)['w']).toBe(400);
    expect(rectOf(resized, 'S').width).toBe(800);
  });

  it('an axis without a field keeps its size', () => {
    const p = sizedWith(switched, 100, 60);
    const hug = setFieldValue(p, 'A_S', 'mode', 'hug');
    const before = rectOf(hug, 'S');
    const resized = resizeByField(hug, switched.catalog, 'S', r(100, 100, 300, 90));
    expect(valuesOf(resized)).toMatchObject({ w: 100, h: 90 });
    expect(rectOf(resized, 'S').width).toBe(before.width);
  });

  it('a marking with no field axis comes back unchanged', () => {
    const p = addSized(std, std.base, 'L', 'label', r(10, 10, 40, 20));
    expect(resizeByField(p, std.catalog, 'L', r(10, 10, 80, 40))).toBe(p);
  });

  it('the same rectangle is not a change', () => {
    const p = sizedWith(std, 100, 60);
    expect(resizeByField(p, std.catalog, 'S', r(100, 100, 100, 60))).toBe(p);
  });

  it('a locked marking is refused', () => {
    const p = setMarkingLocked(sizedWith(std, 100, 60), 'S', true);
    expect(() => resizeByField(p, std.catalog, 'S', r(100, 100, 160, 60))).toThrowError(
      /^locked/,
    );
  });
});

describe('placedByLayout', () => {
  it('a child of a row slot is placed by the layout; a loose marking is not', () => {
    let p = addSized(std, std.base, 'B', 'box', r(20, 20, 10, 10));
    p = addSized(std, p, 'L', 'label', r(24, 24, 5, 5), { parentId: 'B' });
    p = addSized(std, p, 'S', 'sized', r(400, 400, 100, 60));
    p = createMarking(p, {
      id: 'O',
      containerId: 'I1',
      rect: r(600, 100, 100, 100),
      name: 'Observation',
    });
    expect(placedByLayout(p, std.catalog, 'L')).toBe(true);
    expect(placedByLayout(p, std.catalog, 'B')).toBe(false);
    expect(placedByLayout(p, std.catalog, 'S')).toBe(false);
    expect(placedByLayout(p, std.catalog, 'O')).toBe(false);
  });

  it('a child of a plain none slot keeps its offset: it is not placed by the layout', () => {
    const lib = libraryWith({
      box: (c) => {
        const template = JSON.parse(JSON.stringify(c.template)) as {
          children: { layout: unknown }[];
        };
        const [slot] = template.children;
        if (slot) slot.layout = { type: 'none' };
        return { ...c, template };
      },
    });
    let p = addSized(lib, lib.base, 'B', 'box', r(20, 20, 10, 10));
    p = addSized(lib, p, 'L', 'label', r(24, 24, 5, 5), { parentId: 'B' });
    expect(placedByLayout(p, lib.catalog, 'L')).toBe(false);
  });
});
