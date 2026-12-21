// A4 of #5493 (decisions 17 to 19): the navigation bar, the short bar, the rail and the drawer stop carrying an
// `items` table: each destination is a child marking of its own type, in the parent's `content` slot. Covers the
// types and slots, the version-24 migration (rows become children, with no loss) and what `get_code_hints` writes.
import { describe, expect, it } from 'vitest';
import {
  approximateMeasurer,
  codeBlueprint,
  createDrawingCache,
  runLibraryMigrations,
} from '../../src/model';
import type { Spec, SpecAnnotationType } from '../../src/model';
import { buildCatalog, findEntry } from '../../src/model/catalog';
import { drawIn, files, spec, typeOf } from '../support/material3Library';
import { solid } from '../support/material3Library';
import { absoluteBoxes, walk } from '../../src/model/components/scene';
import { catalog as componentCatalog } from '../support/material3Adoption';
import { libProject, row } from './libraryMigrationFixtures';
import { idGen } from './specFixtures';

const PARENTS: Record<string, string[]> = {
  'navigation-bar': ['navigation-bar-item'],
  'short-navigation-bar': ['short-navigation-bar-item'],
  'navigation-rail': ['navigation-rail-item', 'wide-navigation-rail-item'],
  'navigation-drawer': ['navigation-drawer-item', 'divider', 'text'],
};
const catalog = buildCatalog(files);

describe('A4 — the navigation types and their items', () => {
  it.each(Object.entries(PARENTS))(
    '%s has a content slot and no items table',
    (id, accepts) => {
      const t = typeOf(id);
      expect(t.fields.some((f) => f.key === 'items')).toBe(false);
      const slot = t.slots?.find((s) => s.id === 'content');
      expect([...(slot?.accepts ?? [])].sort()).toEqual([...accepts].sort());
    },
  );

  it.each(Object.values(PARENTS).flatMap((a) => a.filter((x) => x.endsWith('-item'))))(
    '%s is a type with label, icon and selected',
    (id) => {
      const keys = typeOf(id).fields.map((f) => f.key);
      expect(keys).toEqual(expect.arrayContaining(['label', 'icon', 'selected']));
      expect(findEntry(catalog, id)?.component).not.toBeNull();
    },
  );

  it('the notices 58, 116 and 118 left the library', () => {
    const json = JSON.stringify(spec);
    for (const n of [58, 116, 118]) expect(json).not.toContain(`"notice":${n}`);
  });
});

/** The library as the version-24 project knew the parents: with their `items` table. */
function oldSpec(): Spec {
  const rows: SpecAnnotationType['fields'] = [
    {
      key: 'items',
      type: 'table',
      columns: [
        { key: 'label', type: 'string' },
        { key: 'icon', type: 'icon' },
        { key: 'iconDescription', type: 'string' },
        { key: 'selected', type: 'enum', options: ['true', 'false'] },
      ],
    },
    { key: 'alwaysShowLabel', type: 'enum', options: ['true', 'false'] },
  ];
  return {
    ...spec,
    layers: spec.layers.map((l) => ({
      ...l,
      annotationTypes: l.annotationTypes.map((t) =>
        t.id === 'navigation-bar' ? { ...t, fields: [...rows, ...t.fields] } : t,
      ),
    })),
  };
}

describe('A4 — the version-24 navigation bar with three rows', () => {
  const old = oldSpec();
  const seeded = libProject(old, [
    {
      id: 'A1',
      marking: 'M1',
      type: 'navigation-bar',
      values: {
        items: [
          row('r1', { label: 'Home', icon: 'home', selected: 'true' }),
          row('r2', { label: 'Search', icon: 'search', selected: 'false' }),
          row('r3', { label: 'Profile', icon: 'person', selected: 'false' }),
        ],
        alwaysShowLabel: 'false',
      },
    },
  ]);
  const run = runLibraryMigrations(seeded, spec, 24, { newId: idGen('N') });
  const kids = run.project.markings.filter((m) => m.parentId === 'M1');

  it('becomes three navigation-bar-item children, in order', () => {
    expect(kids).toHaveLength(3);
    expect(kids.every((m) => m.slot === undefined)).toBe(true); // one slot: none stored
    const labels = kids.map(
      (m) => run.project.annotations.find((a) => a.markingId === m.id)?.values?.['label'],
    );
    expect(labels).toEqual(['Home', 'Search', 'Profile']);
  });

  it('keeps the selection and moves alwaysShowLabel to every item', () => {
    const vals = kids.map(
      (m) => run.project.annotations.find((a) => a.markingId === m.id)?.values,
    );
    expect(vals.map((v) => v?.['selected'])).toEqual(['true', 'false', 'false']);
    expect(vals.every((v) => v?.['alwaysShowLabel'] === 'false')).toBe(true);
  });

  it('get_code_hints writes NavigationBar { NavigationBarItem × 3 }', () => {
    const drawings = createDrawingCache()(
      run.project,
      componentCatalog,
      approximateMeasurer,
      0,
    );
    const root = codeBlueprint(run.project, 'M1', 'compose', { drawings }).root;
    expect(root.annotations[0]?.typeId).toBe('navigation-bar');
    const slot = root.annotations[0]?.slotArgs?.find((a) => a.slot === 'content');
    const children = (slot?.children ?? []).flatMap((c) =>
      c.annotations.map((a) => a.typeId),
    );
    expect(children).toEqual([
      'navigation-bar-item',
      'navigation-bar-item',
      'navigation-bar-item',
    ]);
  });

  it('the selected indicator of the item is 56 × 32 in secondary-container', () => {
    const item = findEntry(catalog, 'navigation-bar-item')!;
    const d = drawIn(
      catalog,
      item,
      { label: 'Home', icon: 'home', selected: 'true' },
      'light',
    );
    const boxes = absoluteBoxes(d.root);
    const indicator = [...walk(d.root)].find(
      (n) => n.visible && boxes.get(n.id)?.width === 56 && boxes.get(n.id)?.height === 32,
    );
    expect(indicator).toBeDefined();
    const fill = 'fills' in indicator! ? solid(indicator.fills as never) : undefined;
    expect(fill).toBeDefined();
  });
});
