// LA5 (#2873, stage #1905, decision 15, #2989): the `content` slot of the lazy lists declares `childOverflow:
// "intended"`: the items past the edge stay children, are drawn cut and give no overflow warning.
import { describe, expect, it } from 'vitest';
import {
  approximateMeasurer,
  createDrawingCache,
  layoutTrees,
  type NewComponentArgs,
} from '../../src/model';
import { validateLibrary } from '../../src/model/library';
import { files, SPEC_FILE } from '../support/material3Library';
import {
  at,
  base,
  catalog,
  component,
  put,
  type Json,
} from '../support/material3Adoption';
import { withoutFieldOnlyInCode } from '../support/fieldOnlyInCode';

const slots = (node: unknown, out: Json[] = []): Json[] => {
  if (Array.isArray(node)) node.forEach((n) => slots(n, out));
  else if (node && typeof node === 'object') {
    const r = node as Json;
    if (r.type === 'slot') out.push(r);
    Object.values(r).forEach((v) => slots(v, out));
  }
  return out;
};

describe('lazy lists: childOverflow', () => {
  it('the content slot of the three lazy lists is intended overflow', () => {
    for (const id of ['lazy-row', 'lazy-column', 'lazy-vertical-grid']) {
      const content = slots(component(id).template).find((s) => s.name === 'content')!;
      expect(content.childOverflow, id).toBe('intended');
    }
  });

  it('a lazy-row of 200 keeps four spacers as children, with no overflow warning', () => {
    let p = put(base(), {
      markingId: 'L',
      typeId: 'lazy-row',
      rect: { x: 0, y: 0, width: 200, height: 60 },
      values: { width: 'fixed', fixedWidth: 200 } as NewComponentArgs['values'],
    });
    for (const id of ['S1', 'S2', 'S3', 'S4'])
      p = put(p, {
        markingId: id,
        typeId: 'spacer',
        parentId: 'L',
        rect: { x: 0, y: 0, width: 96, height: 24 },
        values: {
          width: 'fixed',
          fixedWidth: 96,
          height: 'fixed',
          fixedHeight: 24,
        } as NewComponentArgs['values'],
      });
    const l = layoutTrees(p, catalog, approximateMeasurer).project;
    for (const id of ['S1', 'S2', 'S3', 'S4'])
      expect(l.markings.find((m) => m.id === id)!.parentId, id).toBe('L');
    const edge = at(l, 'L').x + at(l, 'L').width;
    const cut = ['S1', 'S2', 'S3', 'S4'].filter(
      (id) => at(l, id).x + at(l, id).width > edge,
    );
    expect(cut.length).toBeGreaterThan(0);
    const drawing = createDrawingCache()(l, catalog, approximateMeasurer, 0).get('L')!;
    expect(drawing.overflow).toBeFalsy();
    expect(
      drawing.warnings
        ?.map((w) => String((w as { message?: string }).message ?? ''))
        .join('|'),
    ).not.toMatch(/larger than the box/);
  });

  it('validate_library gives no error, no warning and no overflow intended note', () => {
    const report = validateLibrary({ files, specPath: SPEC_FILE });
    expect(report.errors).toEqual([]);
    expect(withoutFieldOnlyInCode(report.warnings)).toEqual([]);
    expect(JSON.stringify(report)).not.toContain('overflow intended');
    // Validates the whole library (2,122 icons, 50 components): over 5 s under load or with coverage on in CI.
  }, 30_000);
});
