import { describe, expect, it } from 'vitest';
import {
  approximateMeasurer,
  layoutChanged,
  layoutTrees,
  setFieldValue,
  type Project,
  type Rect,
} from '../../src/model';
import {
  addSized,
  libraryWith,
  rectOf,
  type ComponentEdit,
  type SizeLibrary,
} from '../support/materializedSizeLibrary';

// A negative `gap` in a `row` slot (component formatVersion 4, stage #3131, FB4, decision 10): the continuous
// layout of #3136 places the child markings overlapping, and the component's `hug` follows the sum.

const r = (x: number, y: number, width: number, height: number): Rect => ({
  x,
  y,
  width,
  height,
});
const lay = (lib: SizeLibrary, p: Project): Project =>
  layoutTrees(p, lib.catalog, approximateMeasurer).project;
const changed = (lib: SizeLibrary, before: Project, after: Project): Project =>
  layoutChanged(before, after, lib.catalog, approximateMeasurer).project;

/** A `box` (a `row` slot, padding 8) with three labels whose spacing field is `spacing`. */
function boxWith(lib: SizeLibrary, spacing: number): Project {
  let p = addSized(lib, lib.base, 'B', 'box', r(20, 20, 10, 10));
  p = setFieldValue(p, 'A_B', 'spacing', spacing);
  for (const [i, id] of ['L1', 'L2', 'L3'].entries())
    p = addSized(lib, p, id, 'label', r(30 + i * 10, 28, 5, 5), { parentId: 'B' });
  return p;
}

const stdLib = libraryWith();

describe('a row slot with a negative gap', () => {
  const laid = lay(stdLib, boxWith(stdLib, -12));
  const [b, l1, l2, l3] = ['B', 'L1', 'L2', 'L3'].map((id) => rectOf(laid, id));

  it('overlaps the child markings by 12 image pixels at density 1', () => {
    expect(l1?.x).toBe((b?.x ?? 0) + 8);
    expect(l2?.x).toBe((l1?.x ?? 0) + (l1?.width ?? 0) - 12);
    expect(l3?.x).toBe((l2?.x ?? 0) + (l2?.width ?? 0) - 12);
  });

  it('hugs the sum of the children and the gaps', () => {
    const widths = [l1, l2, l3].map((m) => m?.width ?? 0);
    expect(b?.width).toBe(8 + widths.reduce((a, w) => a + w, 0) - 24 + 8);
  });

  it('keeps each child marking in its stored parent and slot', () => {
    for (const id of ['L1', 'L2', 'L3']) {
      const marking = laid.markings.find((m) => m.id === id);
      expect(marking?.parentId).toBe('B');
      const before = boxWith(stdLib, -12).markings.find((m) => m.id === id);
      expect(marking?.slot).toBe(before?.slot);
    }
  });

  it('lays out the same through the incremental call (layoutChanged)', () => {
    const base = lay(stdLib, boxWith(stdLib, 8));
    const after = setFieldValue(base, 'A_B', 'spacing', -12);
    const result = changed(stdLib, base, after);
    for (const id of ['B', 'L1', 'L2', 'L3'])
      expect(rectOf(result, id)).toEqual(rectOf(laid, id));
  });

  it('the hug is never below the largest child', () => {
    const wide = lay(stdLib, boxWith(stdLib, -500));
    const widths = ['L1', 'L2', 'L3'].map((id) => rectOf(wide, id).width);
    expect(rectOf(wide, 'B').width).toBe(8 + Math.max(...widths) + 8);
  });
});

describe('a reversed row slot that hugs more overlap than its largest child', () => {
  const reversed: ComponentEdit = (c) => {
    const template = c.template as { children: Record<string, unknown>[] };
    return {
      ...c,
      template: {
        ...template,
        children: template.children.map((slot) => {
          const layout = slot.layout as Record<string, unknown>;
          return { ...slot, layout: { ...layout, reverse: true } };
        }),
      },
    };
  };

  it('mirrors the children inside the hugged frame, not inside the unfloored span', () => {
    const flat = lay(stdLib, boxWith(stdLib, 0));
    const widths = ['L1', 'L2', 'L3'].map((id) => rectOf(flat, id).width);
    const sum = widths.reduce((a, w) => a + w, 0);
    // The children's span (sum + 2 gaps) ends 8 px below the largest child: the hug is floored there.
    const gap = -((sum - Math.max(...widths)) / 2) - 4;
    const lib = libraryWith({ box: reversed });
    const forward = lay(stdLib, boxWith(stdLib, gap));
    const mirrored = lay(lib, boxWith(lib, gap));
    const f = rectOf(forward, 'B');
    const m = rectOf(mirrored, 'B');
    expect(f.width).toBe(16 + Math.max(...widths));
    expect(m.width).toBe(f.width);
    const content = f.width - 16;
    for (const id of ['L1', 'L2', 'L3']) {
      const a = rectOf(forward, id);
      const b = rectOf(mirrored, id);
      expect(b.x - m.x - 8 + (a.x - f.x - 8) + a.width).toBeCloseTo(content, 6);
    }
  });
});

describe('a positive gap and an older component', () => {
  it('a positive gap lays out as before (the 8 px gap of the box)', () => {
    const laid = lay(stdLib, boxWith(stdLib, 8));
    const l1 = rectOf(laid, 'L1');
    expect(rectOf(laid, 'L2').x).toBe(l1.x + l1.width + 8);
  });

  it('a formatVersion 3 component keeps clamping a negative gap to 0', () => {
    // A version 3 file has no slot `id` (`only allowed with formatVersion 4`).
    const v3: ComponentEdit = (c) => {
      const template = c.template as { children: Record<string, unknown>[] };
      return {
        ...c,
        formatVersion: 3,
        template: {
          ...template,
          children: template.children.map((slot) => {
            const copy = { ...slot };
            delete copy.id;
            return copy;
          }),
        },
      };
    };
    const lib = libraryWith({ box: v3 });
    const laid = lay(lib, boxWith(lib, -12));
    const l1 = rectOf(laid, 'L1');
    expect(rectOf(laid, 'L2').x).toBe(l1.x + l1.width);
  });
});
