// A5 of #5493 (decisions 17 to 20): tabs, segmented buttons and menu items become child markings, and the dropdown
// menu is an anchored popup. Covers the types and slots, the version-24 migration, the indicators, the flip of the
// menu, what `get_code_hints` writes and the notices that left.
import { describe, expect, it } from 'vitest';
import {
  approximateMeasurer,
  codeBlueprint,
  createDrawingCache,
  createMarking,
  runLibraryMigrations,
  setMarkingAnchor,
  snapToAnchor,
} from '../../src/model';
import type { Spec, SpecAnnotationType } from '../../src/model';
import { markingAnchorDefaults } from '../../src/model/anchorDefaults';
import { buildCatalog, findEntry } from '../../src/model/catalog';
import { absoluteBoxes, walk } from '../../src/model/components/scene';
import { catalog as projectCatalog } from '../support/material3Adoption';
import { files, instantiateOptions, spec, typeOf } from '../support/material3Library';
import { instantiate } from '../../src/model/components/instantiate';
import { contentExtent, findSlot } from '../../src/model/components/arrange';
import { layoutNavigation } from '../support/material3NavLayout';
import { libProject, row } from './libraryMigrationFixtures';
import { idGen } from './specFixtures';

const catalog = buildCatalog(files);

const SLOTS: Record<string, { slot: string; accepts: string[] }> = {
  tabs: { slot: 'tabs', accepts: ['leading-icon-tab', 'tab'] },
  'segmented-button': { slot: 'content', accepts: ['segmented-button-item'] },
  'dropdown-menu': {
    slot: 'content',
    accepts: ['divider', 'dropdown-menu-item', 'text'],
  },
};

const ITEM_FIELDS: Record<string, string[]> = {
  tab: ['text', 'icon', 'iconContentDescription', 'selected'],
  'leading-icon-tab': ['text', 'icon', 'iconContentDescription', 'selected'],
  'segmented-button-item': [
    'label',
    'icon',
    'iconContentDescription',
    'selected',
    'enabled',
  ],
  'dropdown-menu-item': ['text', 'leadingIcon', 'trailingIcon', 'enabled'],
};

describe('A5 — the types and their items', () => {
  it.each(Object.entries(SLOTS))('%s has a slot and no table', (id, want) => {
    const t = typeOf(id);
    expect(t.fields.some((f) => f.type === 'table')).toBe(false);
    const slot = t.slots?.find((s) => s.id === want.slot);
    expect([...(slot?.accepts ?? [])].sort()).toEqual(want.accepts);
  });

  it.each(Object.entries(ITEM_FIELDS))('%s has its fields and component', (id, keys) => {
    const t = typeOf(id);
    expect(t.fields.map((f) => f.key)).toEqual(expect.arrayContaining(keys));
    expect(findEntry(catalog, id)?.component).not.toBeNull();
    expect(t.code?.['compose']).toBeDefined();
    expect(t.examples?.length).toBeGreaterThan(0);
    expect(t.accessibility).toBeDefined();
  });

  it('the menu item has no selected: Compose has none', () => {
    expect(typeOf('dropdown-menu-item').fields.map((f) => f.key)).not.toContain(
      'selected',
    );
  });

  it('the menu and the tooltip flip', () => {
    for (const id of ['dropdown-menu', 'tooltip'])
      expect(findEntry(catalog, id)?.component?.anchor?.flip, id).toBe(true);
  });

  it('the notices of the tables left the library', () => {
    const json = JSON.stringify(spec);
    for (const text of [
      'a segment too narrow for check',
      'rows come only from the `items` table',
      'Compose may flip it upward',
      'each tab is a row of `items`',
      'unselected tabs are drawn on-surface-variant',
      'the row height is the marking',
    ])
      expect(json).not.toContain(text);
  });
});

/** The library as a version-24 project knew the three parents: with their tables. */
function oldSpec(): Spec {
  const yesNo = (key: string) => ({
    key,
    type: 'enum' as const,
    options: ['true', 'false'],
  });
  const str = (key: string) => ({ key, type: 'string' as const });
  const table = (
    key: string,
    columns: SpecAnnotationType['fields'],
  ): SpecAnnotationType['fields'][number] => ({ key, type: 'table', columns });
  const item = [str('label'), { key: 'icon', type: 'icon' as const }];
  const old: Record<string, SpecAnnotationType['fields']> = {
    tabs: [
      table('items', [...item, str('iconDescription'), yesNo('selected')]),
      { key: 'style', type: 'enum', options: ['primary', 'secondary'] },
      { key: 'iconPosition', type: 'enum', options: ['top', 'leading'] },
    ],
    'segmented-button': [
      table('options', [...item, str('iconDescription'), yesNo('selected')]),
      yesNo('enabled'),
    ],
    'dropdown-menu': [
      { key: 'style', type: 'enum', options: ['menu', 'exposed'] },
      table('items', [
        str('text'),
        { key: 'leadingIcon', type: 'icon' },
        { key: 'trailingIcon', type: 'icon' },
        yesNo('enabled'),
        yesNo('selected'),
      ]),
      str('label'),
      str('value'),
    ],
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
  const annotationOfMarking = (id: string) =>
    run.project.annotations.find((a) => a.markingId === id);
  const kids = run.project.markings
    .filter((m) => m.parentId === 'M1')
    .map((m) => annotationOfMarking(m.id)!);
  return { run, kids, annotationOfMarking };
}

const TABS = [
  row('r1', { label: 'Home', icon: 'home', selected: 'true' }),
  row('r2', { label: 'Search', icon: 'search', selected: 'false' }),
];

describe('A5 — the version-24 migration', () => {
  it.each([
    ['top', 'tab'],
    ['leading', 'leading-icon-tab'],
  ])('tabs with iconPosition %s become %s children', (iconPosition, typeId) => {
    const { kids, run } = migrate('tabs', { items: TABS, iconPosition });
    expect(kids.map((k) => k.type?.typeId)).toEqual([typeId, typeId]);
    expect(kids.map((k) => k.values?.['text'])).toEqual(['Home', 'Search']);
    expect(kids.map((k) => k.values?.['selected'])).toEqual(['true', 'false']);
    const row1 = run.project.annotations.find((a) => a.id === 'A1')!;
    expect(row1.values).not.toHaveProperty('items');
    expect(row1.values).not.toHaveProperty('iconPosition');
  });

  it('segmented options become segmented-button-item children, each with `enabled`', () => {
    const { kids, run } = migrate('segmented-button', {
      options: [
        row('r1', { label: 'Day', selected: 'true' }),
        row('r2', { label: 'Week', icon: 'home', iconDescription: 'House' }),
      ],
      enabled: 'false',
    });
    expect(kids.map((k) => k.type?.typeId)).toEqual([
      'segmented-button-item',
      'segmented-button-item',
    ]);
    expect(kids.map((k) => k.values?.['enabled'])).toEqual(['false', 'false']);
    expect(kids[1]?.values?.['iconContentDescription']).toBe('House');
    expect(run.project.annotations.find((a) => a.id === 'A1')!.values).not.toHaveProperty(
      'enabled',
    );
  });

  const ITEMS = [
    row('r1', { text: 'Edit', leadingIcon: 'edit', enabled: 'true', selected: 'true' }),
    row('r2', { text: 'Share', trailingIcon: 'share', enabled: 'false' }),
  ];

  it('menu rows become dropdown-menu-item children and `selected` is a loss', () => {
    const { kids, run } = migrate('dropdown-menu', { style: 'menu', items: ITEMS });
    expect(kids.map((k) => k.values?.['text'])).toEqual(['Edit', 'Share']);
    expect(kids[0]?.values?.['leadingIcon']).toBe('edit');
    expect(kids[1]?.values?.['trailingIcon']).toBe('share');
    expect(kids[1]?.values?.['enabled']).toBe('false');
    expect(kids[0]?.values).not.toHaveProperty('selected');
    expect(run.losses.some((l) => l.field === 'items.selected')).toBe(true);
  });

  it('an exposed menu becomes a text field and a menu anchored to it', () => {
    const { kids, run } = migrate('dropdown-menu', {
      style: 'exposed',
      items: ITEMS,
      label: 'Country',
      value: 'Brazil',
    });
    const menu = run.project.markings.find((m) => m.id === 'M1')!;
    const field = run.project.markings.find((m) => m.id === menu.anchor?.to)!;
    expect(menu.anchor).toMatchObject({ side: 'bottom', align: 'start' });
    const fieldAnnotation = run.project.annotations.find((a) => a.markingId === field.id);
    expect(fieldAnnotation?.type?.typeId).toBe('text-field');
    expect(fieldAnnotation?.values).toMatchObject({ label: 'Country', value: 'Brazil' });
    const own = run.project.annotations.find((a) => a.id === 'A1')!;
    expect(own.values).toMatchObject({ composable: 'ExposedDropdownMenu' });
    expect(own.values).not.toHaveProperty('label');
    expect(own.values).not.toHaveProperty('value');
    expect(kids).toHaveLength(2);
  });
});

const drawingsOf = (project: Parameters<ReturnType<typeof createDrawingCache>>[0]) =>
  createDrawingCache()(project, projectCatalog, approximateMeasurer, 0);

/** Heights of the visible boxes of the drawing of the tab `K0`. */
function boxHeights(style: string): { width: number; height: number }[] {
  const { project } = layoutNavigation(
    'tabs',
    { composable: style === 'primary' ? 'PrimaryTabRow' : 'SecondaryTabRow' },
    [
      { type: 'tab', values: { text: 'Home', selected: 'true' } },
      { type: 'tab', values: { text: 'Search', selected: 'false' } },
    ],
    { width: 412, height: 72 },
  );
  const d = drawingsOf(project).get('K0')!;
  const boxes = absoluteBoxes(d.root);
  return [...walk(d.root)].filter((n) => n.visible).map((n) => boxes.get(n.id)!);
}

describe('A5 — the drawing', () => {
  it('the primary indicator is 3 high and the content width, the secondary 2 and the tab width', () => {
    const primary = boxHeights('primary');
    const indicator = primary.find((b) => b.height === 3);
    expect(indicator).toBeDefined();
    expect(indicator!.width).toBeLessThan(206);
    const secondary = boxHeights('secondary');
    expect(secondary.find((b) => b.height === 2 && b.width === 206)).toBeDefined();
    expect(secondary.find((b) => b.height === 3)).toBeUndefined();
  });

  it('the row is as high as its tabs: 48 with text only, 72 with the icon above', () => {
    const at = (values: Record<string, unknown>) =>
      layoutNavigation('tabs', {}, [{ type: 'tab', values }], {
        width: 412,
        height: 200,
      });
    expect(at({ text: 'Home', icon: null }).kidRects[0]?.height).toBe(48);
    expect(at({ text: 'Home', icon: 'home' }).kidRects[0]?.height).toBe(72);
  });

  it('the segments have equal widths and overlap by the border', () => {
    const { kidRects } = layoutNavigation(
      'segmented-button',
      {},
      ['Day', 'A much longer label', 'Week'].map((label) => ({
        type: 'segmented-button-item',
        values: { label },
      })),
      { width: 412, height: 48 },
    );
    const widths = kidRects.map((r) => r.width);
    expect(Math.max(...widths) - Math.min(...widths)).toBeLessThanOrEqual(1);
    expect(
      Math.abs(kidRects[1]!.x - (kidRects[0]!.x + kidRects[0]!.width - 1)),
    ).toBeLessThanOrEqual(1);
  });

  it('a menu near the bottom of a screen opens upward', () => {
    const { project } = layoutNavigation(
      'dropdown-menu',
      {},
      ['Edit', 'Share', 'Delete'].map((text) => ({
        type: 'dropdown-menu-item',
        values: { text },
      })),
      { width: 412, height: 800 },
    );
    const anchorRect = { x: 16, y: 740, width: 100, height: 40 };
    const withAnchor = createMarking(project, {
      id: 'ANCHOR',
      containerId: 'I1',
      rect: anchorRect,
    });
    const anchored = setMarkingAnchor(withAnchor, 'P', {
      to: 'ANCHOR',
      side: 'bottom',
      align: 'start',
    });
    const snapped = snapToAnchor(anchored, 'P', {
      defaults: markingAnchorDefaults(anchored, projectCatalog),
    }).project;
    const rect = snapped.markings.find((m) => m.id === 'P')!.rect;
    expect(rect.height).toBeGreaterThan(48);
    expect(rect.y + rect.height).toBe(anchorRect.y);
  });
});

/** The type ids of the children `get_code_hints` writes in `slot`, and the child nodes. */
function hints(parent: string, values: object, kids: string[], slot: string) {
  const { project } = layoutNavigation(
    parent,
    values as never,
    kids.map((type, i) => ({
      type,
      values: type === 'tab' ? { text: `T${i}` } : { label: `L${i}` },
    })),
    { width: 412, height: 72 },
  );
  const root = codeBlueprint(project, 'P', 'compose', {
    drawings: drawingsOf(project),
  }).root;
  const call = root.annotations[0]!;
  const children = call.slotArgs?.find((a) => a.slot === slot)?.children ?? [];
  return {
    call,
    children,
    types: children.flatMap((c) => c.annotations.map((a) => a.typeId)),
  };
}

describe('A5 — get_code_hints', () => {
  it.each([
    ['primary', 'PrimaryTabRow'],
    ['secondary', 'SecondaryTabRow'],
  ])('writes %s as %s { Tab × 3 }', (_name, symbol) => {
    const h = hints('tabs', { composable: symbol }, ['tab', 'tab', 'tab'], 'tabs');
    expect(JSON.stringify(h.call)).toContain(`androidx.compose.material3.${symbol}`);
    expect(h.types).toEqual(['tab', 'tab', 'tab']);
    expect(typeOf('tab').code?.['compose']?.symbol).toBe(
      'androidx.compose.material3.Tab',
    );
  });

  it('writes SegmentedButton with itemShape and the position', () => {
    const h = hints(
      'segmented-button',
      {},
      ['segmented-button-item', 'segmented-button-item'],
      'content',
    );
    expect(h.types).toEqual(['segmented-button-item', 'segmented-button-item']);
    expect(h.children.map((c) => c.position?.index)).toEqual([0, 1]);
    const code = typeOf('segmented-button-item').code!['compose']!;
    expect(code.symbol).toBe('androidx.compose.material3.SegmentedButton');
    expect(code.notes).toContain('SegmentedButtonDefaults.itemShape');
    expect(code.notes).toContain('position');
    expect(code.notes).toContain('onCheckedChange');
  });
});

describe('A5 — review fixes', () => {
  const radii = (first: boolean, last: boolean, direction: 'ltr' | 'rtl') => {
    const entry = findEntry(catalog, 'segmented-button-item')!;
    const d = instantiate(
      entry.component!,
      { label: 'A', '$sibling.first': first, '$sibling.last': last } as never,
      { x: 0, y: 0, width: 109, height: 40 },
      { ...instantiateOptions(catalog, 'light'), direction },
    );
    const node = [...walk(d.root)].find(
      (n) => 'cornerRadius' in n && n.name === 'segment',
    ) as unknown as { cornerRadius: number[] };
    const [tl, tr] = node.cornerRadius;
    return [tl! > 0, tr! > 0];
  };

  it('the outer ends of the segments stay rounded in rtl', () => {
    expect(radii(true, false, 'ltr')).toEqual([true, false]);
    expect(radii(true, false, 'rtl')).toEqual([false, true]);
    expect(radii(false, true, 'rtl')).toEqual([true, false]);
  });

  it('a scrollable tab row cuts what goes past it', () => {
    const tabs = findEntry(catalog, 'tabs')!.component!;
    expect(findSlot(tabs)?.clip).toBe(true);
  });

  it('a wrapping hug row shares the fill tracks line by line', () => {
    const layout = {
      type: 'row',
      gap: 0,
      lineGap: 0,
      wrap: 'wrap',
      maxPerLine: 2,
      align: 'start',
      padding: [0, 0, 0, 0],
      justify: 'start',
    } as never;
    const kid = (width: number) => ({
      box: { x: 0, y: 0, width: 10, height: 10 },
      weight: 1,
      contentMain: width,
    });
    expect(contentExtent(layout, [kid(50), kid(50), kid(200)], null).width).toBe(200);
  });

  it('the leading icon tab requires its icon', () => {
    const icon = typeOf('leading-icon-tab').fields.find((f) => f.key === 'icon');
    expect(icon?.required).toBe(true);
  });
});
