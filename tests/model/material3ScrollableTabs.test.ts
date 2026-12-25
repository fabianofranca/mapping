// SC2 (stage #5674, decisions 4 and 5): the scrollable Material 3 tab rows keep `minTabWidth` and `edgePadding` as
// Compose does (`TabRow.kt` 570-606), the fixed ones keep splitting the width (447), and a `row` with
// `horizontalScroll` no longer cuts its children.
import { describe, expect, it } from 'vitest';
import {
  addComponentMarking,
  addContainer,
  applySpecialization,
  approximateMeasurer,
  arrangeMarking,
  setFieldValue,
  type Project,
} from '../../src/model';
import { buildCatalog, findEntry } from '../../src/model/catalog';
import { findSlot, resolveSlotLayout } from '../../src/model/components/arrange';
import { catalog, spec } from '../support/material3Adoption';
import { drawComposed } from '../support/material3Composed';
import { files } from '../support/material3Library';
import { emptyProject } from './fixtures';

const items = [{ label: 'One' }, { label: 'Two' }, { label: 'Six' }];
const rectOf = (p: Project, id: string) => p.markings.find((m) => m.id === id)!.rect;
const tabIds = ['K0', 'K1', 'K2'];

function tabs(values: Record<string, unknown>) {
  const { project, warnings } = drawComposed('tabs', { items, ...values });
  const arranged = arrangeMarking(project, catalog, 'P', approximateMeasurer);
  const rects = tabIds.map((id) => rectOf(arranged.project, id));
  return { rects, warnings: JSON.stringify([warnings, arranged.warnings]) };
}

const SCROLLABLE = ['PrimaryScrollableTabRow', 'SecondaryScrollableTabRow'];
const FIXED = ['PrimaryTabRow', 'SecondaryTabRow'];

const tabsComponent = findEntry(buildCatalog(files), 'tabs')!.component!;
const padding = (composable: string, values: Record<string, unknown>) =>
  resolveSlotLayout(
    findSlot(tabsComponent)!,
    { composable, ...values } as never,
    tabsComponent.formatVersion,
  ).padding;

describe('scrollable tab rows', () => {
  it.each(SCROLLABLE)(
    '%s: every tab is at least minTabWidth, from x 52',
    (composable) => {
      for (const minTabWidth of [140, 200]) {
        const { rects, warnings } = tabs({ composable, minTabWidth });
        expect(rects.map((r) => r.width)).toEqual(Array(3).fill(minTabWidth));
        expect(rects[0]!.x).toBe(52);
        expect(warnings).not.toMatch(/content larger than the box|no space left/);
      }
    },
  );

  it.each(SCROLLABLE)('%s: the default floor is 90', (composable) => {
    expect(tabs({ composable }).rects.map((r) => r.width)).toEqual([90, 90, 90]);
  });

  it.each(SCROLLABLE)('%s: edgePadding is the inset on both sides', (composable) => {
    expect(padding(composable, {})).toMatchObject({ left: 52, right: 52 });
    expect(padding(composable, { edgePadding: 16 })).toMatchObject({
      left: 16,
      right: 16,
    });
    expect(tabs({ composable, edgePadding: 16 }).rects[0]!.x).toBe(16);
  });

  it.each(FIXED)('%s: the slot has no inset', (composable) => {
    expect(padding(composable, { edgePadding: 16 })).toMatchObject({
      left: 0,
      right: 0,
    });
  });

  it.each(FIXED)('%s: splits the width equally, without the insets', (composable) => {
    const { rects } = tabs({ composable, minTabWidth: 200, edgePadding: 16 });
    expect(rects[0]!.x).toBe(0);
    for (const r of rects) expect(Math.abs(r.width - 412 / 3)).toBeLessThanOrEqual(1);
  });
});

describe('a row with horizontalScroll', () => {
  function widths(horizontalScroll: 'true' | 'false'): number[] {
    let n = 0;
    let p = applySpecialization(emptyProject(), spec, {
      newId: () => `LR${++n}`,
      packageSpecName: 'material3-compose.spec.json',
    });
    p = addContainer(p, { id: 'I1', file: null, width: 412, height: 400 } as never);
    const put = (id: string, typeId: string, parentId: string | null) => {
      p = addComponentMarking(
        p,
        catalog,
        {
          markingId: id,
          annotationId: `A_${id}`,
          containerId: 'I1',
          parentId,
          specId: spec.id,
          typeId,
          rect: { x: 0, y: 0, width: 200, height: 48 },
        },
        approximateMeasurer,
      );
    };
    const set = (id: string, values: Record<string, unknown>) => {
      for (const [key, value] of Object.entries(values))
        p = setFieldValue(p, `A_${id}`, key, value as never);
    };
    put('R', 'row', null);
    set('R', { width: 'fixed', fixedWidth: 200, horizontalScroll });
    for (const id of ['B0', 'B1']) {
      put(id, 'box', 'R');
      set(id, { width: 'fixed', fixedWidth: 300 });
    }
    const arranged = arrangeMarking(p, catalog, 'R', approximateMeasurer).project;
    return ['B0', 'B1'].map((id) => rectOf(arranged, id).width);
  }

  it('keeps the widths of its children', () => {
    expect(widths('true')).toEqual([300, 300]);
  });

  it('cuts them without scrolling', () => {
    expect(widths('false')).toEqual([200, 1]);
  });
});
