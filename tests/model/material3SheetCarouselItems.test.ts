// A6 of #5493 (decisions 17 and 18): the items of the bottom sheet and of the carousel become child markings. Covers
// the types and slots, the version-24 migration, the keyline widths a carousel item takes from its place among its
// siblings, the sheet's rows and what `get_code_hints` writes.
import { describe, expect, it } from 'vitest';
import {
  addComponentMarking,
  addContainer,
  applySpecialization,
  approximateMeasurer,
  layoutAfterOperation,
  codeBlueprint,
  createDrawingCache,
  runLibraryMigrations,
} from '../../src/model';
import type { Spec, SpecAnnotationType } from '../../src/model';
import { buildCatalog, findEntry } from '../../src/model/catalog';
import { walk } from '../../src/model/components/scene';
import { catalog as projectCatalog } from '../support/material3Adoption';
import { files, spec, typeOf } from '../support/material3Library';
import { layoutNavigation } from '../support/material3NavLayout';
import { emptyProject } from './fixtures';
import { libProject, row } from './libraryMigrationFixtures';
import { idGen } from './specFixtures';

const catalog = buildCatalog(files);

describe('A6 — the types', () => {
  it.each([
    ['bottom-sheet', 'content'],
    ['carousel', 'content'],
  ])('%s has a %s slot and no table', (id, slot) => {
    const t = typeOf(id);
    expect(t.fields.some((f) => f.type === 'table')).toBe(false);
    expect(t.slots?.map((s) => s.id)).toContain(slot);
  });

  it('the carousel takes only carousel items', () => {
    expect(typeOf('carousel').slots?.[0]?.accepts).toEqual(['carousel-item']);
  });

  it('carousel-item has its fields, component, code and examples', () => {
    const t = typeOf('carousel-item');
    expect(t.fields.map((f) => f.key)).toEqual(['image', 'label']);
    expect(findEntry(catalog, 'carousel-item')?.component).not.toBeNull();
    expect(t.code?.['compose']?.notes).toContain('maskClip');
    expect(t.examples?.length).toBeGreaterThan(0);
  });

  it('the parent notes no longer write the items', () => {
    for (const id of ['bottom-sheet', 'carousel']) {
      const notes = typeOf(id).code!['compose']!.notes!;
      expect(notes, id).not.toContain('`items`');
      expect(notes, id).not.toContain('items[index]');
    }
  });
});

/** The library as a version-24 project knew the two parents: with their tables. */
function oldSpec(): Spec {
  const str = (key: string) => ({ key, type: 'string' as const });
  const items = (
    columns: SpecAnnotationType['fields'],
  ): SpecAnnotationType['fields'][number] => ({ key: 'items', type: 'table', columns });
  const old: Record<string, SpecAnnotationType['fields']> = {
    'bottom-sheet': [str('title'), items([str('label'), { key: 'icon', type: 'icon' }])],
    carousel: [items([str('image'), str('label')])],
  };
  return {
    ...spec,
    layers: spec.layers.map((l) => ({
      ...l,
      annotationTypes: l.annotationTypes.map((t) => {
        const fields = old[t.id];
        return fields ? { ...t, fields } : t;
      }),
    })),
  };
}

function migrate(type: string, values: Record<string, unknown>) {
  const seeded = libProject(oldSpec(), [
    { id: 'A1', marking: 'M1', type, values: values as never },
  ]);
  const run = runLibraryMigrations(seeded, spec, 24, { newId: idGen('N') });
  const kids = run.project.markings
    .filter((m) => m.parentId === 'M1')
    .map((m) => run.project.annotations.find((a) => a.markingId === m.id)!);
  return { run, kids };
}

describe('A6 — the version-24 migration', () => {
  it('sheet rows become list-item children', () => {
    const { kids, run } = migrate('bottom-sheet', {
      items: [row('r1', { label: 'Edit', icon: 'edit' }), row('r2', { label: 'Share' })],
    });
    expect(kids.map((k) => k.type?.typeId)).toEqual(['list-item', 'list-item']);
    expect(kids.map((k) => k.values?.['headlineContent'])).toEqual(['Edit', 'Share']);
    expect(kids[0]?.values?.['leadingContentIcon']).toBe('edit');
    expect(run.project.annotations.find((a) => a.id === 'A1')!.values).not.toHaveProperty(
      'items',
    );
  });

  it('carousel rows become carousel-item children', () => {
    const { kids } = migrate('carousel', {
      items: [
        row('r1', { image: 'https://example.com/a.jpg', label: 'A' }),
        row('r2', { image: 'https://example.com/b.jpg' }),
      ],
    });
    expect(kids.map((k) => k.type?.typeId)).toEqual(['carousel-item', 'carousel-item']);
    expect(kids.map((k) => k.values?.['label'])).toEqual(['A', undefined]);
    expect(kids[1]?.values?.['image']).toBe('https://example.com/b.jpg');
  });
});

/** The carousel `width` × 205 with `count` items, laid out: the items' boxes and the indices that are drawn. */
function carousel(values: Record<string, unknown>, count: number, width = 360) {
  const laid = layoutNavigation(
    'carousel',
    { itemSpacing: 8, width: 'fillMaxWidth', height: 'fixed', ...values },
    Array.from({ length: count }, (_, i) => ({
      type: 'carousel-item',
      values: { image: '', label: `L${i}` },
    })),
    { width, height: 205 },
  );
  const drawings = createDrawingCache()(
    laid.project,
    projectCatalog,
    approximateMeasurer,
    0,
  );
  const drawn = laid.kidRects.flatMap((r, i) =>
    [...walk(drawings.get(`K${i}`)!.root)].some((n) => n.name === 'image' && n.visible)
      ? [{ x: r.x, width: r.width }]
      : [],
  );
  return { ...laid, drawn };
}

/** Each drawn item as `[x, width]`, as the drawing of the version-24 table had it. */
function expectItems(
  got: readonly { x: number; width: number }[],
  want: readonly (readonly [number, number])[],
) {
  expect(got.length).toBe(want.length);
  want.forEach(([x, width], i) => {
    expect(Math.abs(got[i]!.x - x), `x of ${i}`).toBeLessThanOrEqual(1);
    expect(Math.abs(got[i]!.width - width), `width of ${i}`).toBeLessThanOrEqual(1);
  });
}

const MULTI = 'HorizontalMultiBrowseCarousel';
const UNCONTAINED = 'HorizontalUncontainedCarousel';
const HERO = 'HorizontalCenteredHeroCarousel';

// Recorded from the drawing of the table before this change.
const CASES: [string, object, number, number, [number, number][]][] = [
  [
    'multi-browse, 186 preferred',
    { composable: MULTI },
    3,
    360,
    [
      [0, 186],
      [194, 118],
      [320, 40],
    ],
  ],
  [
    'multi-browse, more items than fit',
    { composable: MULTI },
    6,
    360,
    [
      [0, 186],
      [194, 118],
      [320, 40],
    ],
  ],
  [
    'multi-browse, two items',
    { composable: MULTI },
    2,
    360,
    [
      [0, 141],
      [149, 141],
    ],
  ],
  [
    'multi-browse, 100 preferred',
    { composable: MULTI, preferredItemWidth: 100 },
    6,
    360,
    [
      [0, 100],
      [108, 100],
      [216, 80],
      [304, 56],
    ],
  ],
  [
    'multi-browse, preferred past the width',
    { composable: MULTI, preferredItemWidth: 600 },
    3,
    360,
    [
      [0, 312],
      [320, 40],
    ],
  ],
  [
    'multi-browse, wide',
    { composable: MULTI },
    6,
    600,
    [
      [0, 190],
      [198, 190],
      [397, 139],
      [544, 56],
    ],
  ],
  [
    'uncontained',
    { composable: UNCONTAINED, itemWidth: 140 },
    6,
    360,
    [
      [0, 140],
      [148, 140],
      [296, 64],
    ],
  ],
  [
    'centered hero',
    { composable: HERO },
    3,
    360,
    [
      [0, 264],
      [272, 40],
      [320, 40],
    ],
  ],
  [
    'centered hero, max 100',
    { composable: HERO, maxItemWidth: 100 },
    6,
    360,
    [
      [0, 83],
      [91, 83],
      [182, 83],
      [272, 40],
      [320, 40],
    ],
  ],
];

describe('A6 — the keyline widths', () => {
  it.each(CASES)('%s draws as the table did', (_name, values, count, width, want) => {
    expectItems(carousel(values as never, count, width).drawn, want);
  });

  it('an item is as high as the carousel', () => {
    expect(carousel({ composable: MULTI }, 3).kidRects.map((r) => r.height)).toEqual([
      205, 205, 205,
    ]);
  });
});

/** The sheet 412 wide with two list items: their boxes, one below the other, each the sheet's width. */
describe('A6 — the sheet rows', () => {
  it('draws the children as rows of 56 across the sheet', () => {
    const { kidRects, parentRect } = layoutNavigation(
      'bottom-sheet',
      { title: 'Share' },
      ['Edit', 'Share'].map((headlineContent) => ({
        type: 'list-item',
        values: { headlineContent, leadingContentIcon: 'edit', supportingContent: '' },
      })),
      { width: 412, height: 320 },
    );
    expect(kidRects.map((r) => r.height)).toEqual([56, 56]);
    expect(kidRects.map((r) => r.width)).toEqual([412, 412]);
    expect(kidRects[1]!.y).toBe(kidRects[0]!.y + 56);
    // As the table drew it: the rows start at 100 and the sheet keeps 16 under the last one.
    expect([kidRects[0]!.y - parentRect.y, parentRect.height]).toEqual([100, 228]);
  });
});

describe('A6 — get_code_hints', () => {
  it('writes each item inside the carousel, in order', () => {
    const { project } = carousel({ composable: MULTI }, 3);
    const root = codeBlueprint(project, 'P', 'compose', {
      drawings: createDrawingCache()(project, projectCatalog, approximateMeasurer, 0),
    }).root;
    const children =
      root.annotations[0]!.slotArgs?.find((a) => a.slot === 'content')?.children ?? [];
    expect(children.map((c) => c.annotations[0]?.typeId)).toEqual([
      'carousel-item',
      'carousel-item',
      'carousel-item',
    ]);
    expect(children.map((c) => c.position?.index)).toEqual([0, 1, 2]);
  });
});

/** The carousel with `width: wrap` (the default), its items added one at a time and each followed by the layout. */
function wrapCarousel(composable: string, count: number): number[] {
  let n = 0;
  const empty = applySpecialization(emptyProject(), spec, {
    newId: () => `LS${++n}`,
    packageSpecName: 'material3-compose.spec.json',
  });
  const size = { width: 360, height: 205 };
  let p = addContainer(empty, { id: 'I1', file: null, ...size } as never);
  const step = (id: string, typeId: string, values: object, parentId: string | null) => {
    const next = addComponentMarking(
      p,
      projectCatalog,
      {
        markingId: id,
        annotationId: `A_${id}`,
        containerId: 'I1',
        parentId,
        specId: spec.id,
        typeId,
        rect: parentId ? { x: 0, y: 0, width: 40, height: 40 } : { x: 0, y: 0, ...size },
        values: values as never,
      },
      approximateMeasurer,
    );
    p = layoutAfterOperation(p, next, projectCatalog, approximateMeasurer).project;
  };
  step('P', 'carousel', { composable, width: 'wrap', itemWidth: 140 }, null);
  const width = () => p.markings.find((m) => m.id === 'P')!.rect.width;
  const widths = [width()];
  for (let i = 0; i < count; i++) {
    step(`K${i}`, 'carousel-item', { image: '', label: `L${i}` }, 'P');
    widths.push(width());
  }
  // Editing an item lays the carousel out again.
  for (let i = 0; i < 3; i++) {
    p = layoutAfterOperation(p, p, projectCatalog, approximateMeasurer).project;
    widths.push(width());
  }
  return widths;
}

describe('A6 — a wrap carousel keeps its width', () => {
  it.each([MULTI, UNCONTAINED, HERO])(
    '%s with items added one at a time',
    (composable) => {
      expect(new Set(wrapCarousel(composable, 6))).toEqual(new Set([360]));
    },
  );
});

describe('A6 — an item past the multi-browse arrangement takes no room', () => {
  it.each([4, 10])('is 1 wide with %i items', (count) => {
    const got = carousel({ composable: MULTI, preferredItemWidth: 186 }, count);
    const hidden = got.kidRects.slice(got.drawn.length);
    expect(hidden.length).toBeGreaterThan(0);
    expect(hidden.map((r) => r.width)).toEqual(hidden.map(() => 1));
  });
});
