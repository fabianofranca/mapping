import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  missingMigrations,
  parseSpec,
  runLibraryMigrations,
  SPEC_CHILD_MARKINGS_FORMAT_VERSION,
  SPEC_FORMAT_VERSION,
  specializationUpdateImpact,
  updateSpecialization,
  type Marking,
  type Project,
  type Spec,
  type SpecAnnotationType,
  type SpecMigrationStep,
  type TypedValues,
} from '../../src/model';
import { annotationOf, libProject, libSpec, row } from './libraryMigrationFixtures';
import { idGen } from './specFixtures';

// The migration steps that create markings (delivery #5493, A1, decisions 11 to 14): `rows-to-children`,
// `fields-to-children` and `fields-to-anchor`. The checks of a spec file, the coverage of the `removed-field` break,
// and what each step does to markings, annotations, references and type styles.

const V = SPEC_CHILD_MARKINGS_FORMAT_VERSION;
const jsonValidator = z.fromJSONSchema(
  JSON.parse(readFileSync('docs/spec.schema.json', 'utf8')) as never,
);

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const ROWS: SpecMigrationStep = {
  op: 'rows-to-children',
  type: 'list',
  field: 'items',
  slot: 'content',
  childType: 'item',
  columns: { text: 'text', icon: 'icon' },
  parentFields: { accent: 'accent' },
};
const GROUPS: SpecMigrationStep = {
  op: 'fields-to-children',
  type: 'list',
  slot: 'content',
  childType: 'item',
  groups: [
    { action1: 'text', action1Icon: 'icon' },
    { action2: 'text', action2Icon: 'icon' },
  ],
};
const ANCHOR: SpecMigrationStep = {
  op: 'fields-to-anchor',
  type: 'menu',
  childType: 'field',
  fields: { label: 'label', hint: 'hint' },
  anchor: { side: 'bottom', align: 'start' },
};

/** The parent at the previous version: a table of rows, a field copied into each, and two action groups. */
const oldList = (): SpecAnnotationType => ({
  id: 'list',
  name: 'List',
  component: 'components/list.json',
  fields: [
    { key: 'title', type: 'string' },
    { key: 'accent', type: 'string' },
    {
      key: 'items',
      type: 'table',
      columns: [
        { key: 'text', type: 'string' },
        { key: 'icon', type: 'string' },
        { key: 'extra', type: 'string' },
      ],
    },
    { key: 'action1', type: 'string' },
    { key: 'action1Icon', type: 'string' },
    { key: 'action2', type: 'string' },
    { key: 'action2Icon', type: 'string' },
  ],
});
/** The parent at the new version: only the title is left. */
const newList = (over: Partial<SpecAnnotationType> = {}): SpecAnnotationType => ({
  id: 'list',
  name: 'List',
  component: 'components/list.json',
  fields: [{ key: 'title', type: 'string' }],
  ...over,
});
const itemType = (over: Partial<SpecAnnotationType> = {}): SpecAnnotationType => ({
  id: 'item',
  name: 'Item',
  component: 'components/item.json',
  fields: [
    { key: 'text', type: 'string' },
    { key: 'icon', type: 'string' },
    { key: 'accent', type: 'string' },
  ],
  ...over,
});
const oldMenu = (): SpecAnnotationType => ({
  id: 'menu',
  name: 'Menu',
  component: 'components/menu.json',
  fields: [
    { key: 'label', type: 'string' },
    { key: 'hint', type: 'string' },
    { key: 'open', type: 'string' },
  ],
});
const newMenu = (): SpecAnnotationType => ({
  id: 'menu',
  name: 'Menu',
  component: 'components/menu.json',
  fields: [{ key: 'open', type: 'string' }],
});
const fieldType = (): SpecAnnotationType => ({
  id: 'field',
  name: 'Field',
  component: 'components/field.json',
  fields: [
    { key: 'label', type: 'string' },
    { key: 'hint', type: 'string' },
  ],
});

const oldSpec = (): Spec =>
  libSpec(1, { c: [oldList(), oldMenu()] }, { formatVersion: V });
const next = (...steps: SpecMigrationStep[]): Spec =>
  libSpec(
    2,
    { c: [newList(), itemType(), newMenu(), fieldType()] },
    { formatVersion: V, migrations: [{ from: 1, to: 2, steps }] },
  );

// ─── The checks of a spec file ───────────────────────────────────────────────

function file(
  formatVersion: number,
  steps: Json[],
  types: SpecAnnotationType[] = [newList(), itemType(), newMenu(), fieldType()],
): Json {
  return {
    format: 'mapping-spec',
    formatVersion,
    id: 'lib',
    name: 'Lib',
    version: 2,
    layers: [{ id: 'c', name: 'Components', color: '#1E88E5', annotationTypes: types }],
    migrations: [{ from: 1, to: 2, steps }],
  };
}
const issuesOf = (spec: Json): { path: string; message: string }[] => {
  const result = parseSpec(spec);
  if (result.ok) throw new Error('should have failed');
  return result.issues.map(({ path, message }) => ({ path, message }));
};
const M0 = 'migrations[0]';
const paths = (spec: Json): string[] => issuesOf(spec).map((i) => i.path);

describe('the steps that create markings: the version', () => {
  it('the constant is the current format version, and the list takes it', () => {
    expect(SPEC_FORMAT_VERSION).toBe(V);
  });
});

describe('the steps that create markings: the checks', () => {
  it('are accepted from the version, and the schema accepts them', () => {
    const spec = file(V, [ROWS, GROUPS, ANCHOR]);
    const parsed = parseSpec(spec);
    expect(parsed.ok ? [] : parsed.issues).toEqual([]);
    expect(jsonValidator.safeParse(spec).success).toBe(true);
  });

  it('reports a `null` item in the slot `accepts` instead of crashing', () => {
    const slots = [
      { id: 'content', accepts: [null] },
    ] as unknown as SpecAnnotationType['slots'];
    const spec = file(
      V,
      [GROUPS],
      [newList({ slots }), itemType(), newMenu(), fieldType()],
    );
    expect(issuesOf(spec).length).toBeGreaterThan(0);
  });

  it('are refused below the version: only allowed with formatVersion <n>', () => {
    for (const [i, step] of [ROWS, GROUPS, ANCHOR].entries()) {
      expect(issuesOf(file(V - 1, [step]))).toContainEqual({
        path: `${M0}.steps[0].op`,
        message: `only allowed with formatVersion ${V}`,
      });
      expect(i).toBeGreaterThanOrEqual(0);
    }
  });

  it('the type and the child type exist in this version', () => {
    expect(paths(file(V, [{ ...ROWS, type: 'nope' }]))).toContain(`${M0}.steps[0].type`);
    expect(paths(file(V, [{ ...ROWS, childType: 'nope' }]))).toContain(
      `${M0}.steps[0].childType`,
    );
  });

  it('the child type draws a component', () => {
    const { component: _component, ...bare } = itemType();
    void _component;
    expect(paths(file(V, [ROWS], [newList(), bare, newMenu(), fieldType()]))).toContain(
      `${M0}.steps[0].childType`,
    );
  });

  it('the table and the copied fields left the type; the targets are fields of the child type', () => {
    expect(paths(file(V, [{ ...ROWS, field: 'title' }]))).toContain(
      `${M0}.steps[0].field`,
    );
    expect(paths(file(V, [{ ...ROWS, parentFields: { title: 'accent' } }]))).toContain(
      `${M0}.steps[0].parentFields.title`,
    );
    expect(paths(file(V, [{ ...ROWS, columns: { text: 'missing' } }]))).toContain(
      `${M0}.steps[0].columns.text`,
    );
    expect(paths(file(V, [{ ...GROUPS, groups: [{ action1: 'missing' }] }]))).toContain(
      `${M0}.steps[0].groups[0].action1`,
    );
    expect(paths(file(V, [{ ...ANCHOR, fields: { open: 'label' } }]))).toContain(
      `${M0}.steps[0].fields.open`,
    );
  });

  it('the slot is one the type declares and accepts the child type', () => {
    const declared = (accepts: string[]) =>
      newList({ slots: [{ id: 'content', accepts }] });
    const types = (list: SpecAnnotationType) => [
      list,
      itemType(),
      newMenu(),
      fieldType(),
    ];
    expect(parseSpec(file(V, [ROWS], types(declared(['item'])))).ok).toBe(true);
    expect(
      paths(file(V, [{ ...ROWS, slot: 'other' }], types(declared(['item'])))),
    ).toContain(`${M0}.steps[0].slot`);
    expect(paths(file(V, [ROWS], types(declared(['field']))))).toContain(
      `${M0}.steps[0].slot`,
    );
  });

  it('when names fields of the type, or the ones the step consumes', () => {
    expect(parseSpec(file(V, [{ ...ROWS, when: { accent: 'x', title: 'y' } }])).ok).toBe(
      true,
    );
    expect(paths(file(V, [{ ...ROWS, when: { nope: 'x' } }]))).toContain(
      `${M0}.steps[0].when.nope`,
    );
  });

  it('the anchor takes a side and an optional align; the groups are not empty', () => {
    const bad = { ...ANCHOR, anchor: { side: 'middle' } };
    const spec = file(V, [bad]);
    expect(paths(spec)).toContain(`${M0}.steps[0].anchor.side`);
    expect(jsonValidator.safeParse(spec).success).toBe(false);
    expect(paths(file(V, [{ ...GROUPS, groups: [] }]))).toContain(
      `${M0}.steps[0].groups`,
    );
  });
});

// ─── The coverage of the removed-field break ─────────────────────────────────

describe('the steps that create markings cover what they consume', () => {
  const missing = (...steps: SpecMigrationStep[]) =>
    missingMigrations(oldSpec(), next(...steps))
      .map((c) => `${c.typeId}.${c.fieldKey}`)
      .sort();

  it('without a step, every removed field is missing a migration', () => {
    expect(missing()).toEqual([
      'list.accent',
      'list.action1',
      'list.action1Icon',
      'list.action2',
      'list.action2Icon',
      'list.items',
      'menu.hint',
      'menu.label',
    ]);
  });

  it('each step covers the table and the fields it consumes, and only them', () => {
    expect(missing(ROWS)).not.toContain('list.items');
    expect(missing(ROWS)).not.toContain('list.accent');
    expect(missing(ROWS)).toContain('list.action1');
    expect(missing(ROWS, GROUPS)).toEqual(['menu.hint', 'menu.label']);
    expect(missing(ROWS, GROUPS, ANCHOR)).toEqual([]);
  });
});

// ─── What the steps do to the data ───────────────────────────────────────────

interface Seed {
  readonly id: string;
  readonly marking: string;
  readonly type: string;
  readonly values?: TypedValues;
}

const project = (seed: readonly Seed[], markings: Partial<Marking>[] = []): Project => {
  const p = libProject(
    oldSpec(),
    seed.map((a) => ({ ...a })),
  );
  return {
    ...p,
    markings: p.markings.map((m) => ({
      ...m,
      ...(markings.find((o) => o.id === m.id) ?? {}),
    })),
  };
};
const run = (p: Project, ...steps: SpecMigrationStep[]) =>
  runLibraryMigrations(p, next(...steps), 1, { newId: idGen('N') });
const marking = (p: Project, id: string): Marking =>
  p.markings.find((m) => m.id === id) as Marking;
const children = (p: Project, parentId: string): Marking[] =>
  p.markings.filter((m) => m.parentId === parentId);
const valuesOf = (p: Project, markingId: string): TypedValues | null =>
  p.annotations.find((a) => a.markingId === markingId)?.values ?? null;

const LIST: Seed = {
  id: 'A1',
  marking: 'M1',
  type: 'list',
  values: {
    title: 'Menu',
    accent: 'blue',
    items: [
      row('r1', { text: 'Home', icon: 'home', extra: 'x' }),
      row('r2', { text: 'Search', icon: 'search' }),
      row('r3', { text: 'Profile' }),
    ],
  },
};

describe('rows-to-children: what it does', () => {
  it('makes one child marking per row, in row order, in the slot, with the mapped values', () => {
    const out = run(project([LIST]), ROWS);
    const made = children(out.project, 'M1');
    expect(made).toHaveLength(3);
    expect(made.every((m) => m.slot === 'content')).toBe(true);
    expect(made.map((m) => valuesOf(out.project, m.id))).toEqual([
      { text: 'Home', icon: 'home', accent: 'blue' },
      { text: 'Search', icon: 'search', accent: 'blue' },
      { text: 'Profile', accent: 'blue' },
    ]);
    expect(out.project.markings.slice(-3).map((m) => m.id)).toEqual(
      made.map((m) => m.id),
    );
  });

  it('puts them in the parent’s space and page, materialized, with no review pending', () => {
    const out = run(project([LIST]), ROWS);
    const parent = marking(out.project, 'M1');
    for (const m of children(out.project, 'M1')) {
      expect(m).toMatchObject({
        containerId: parent.containerId,
        pageId: parent.pageId,
        needsReview: false,
        locked: false,
        floating: false,
        decorative: false,
        parentId: 'M1',
      });
      expect(m.rect.x).toBeGreaterThanOrEqual(parent.rect.x);
      expect(m.rect.y).toBeGreaterThanOrEqual(parent.rect.y);
    }
  });

  it('puts each annotation in the project layer of the child type, typed in the same specialization', () => {
    const out = run(project([LIST]), ROWS);
    const layer = out.project.layers.find(
      (l) => l.spec?.specId === 'lib' && l.spec.layerId === 'c',
    );
    const made = out.project.annotations.filter((a) => a.type?.typeId === 'item');
    expect(made).toHaveLength(3);
    expect(made.every((a) => a.layerId === layer?.id && a.type?.specId === 'lib')).toBe(
      true,
    );
    expect(
      made.every((a) => a.entries.length === 0 && a.parentAnnotationId === null),
    ).toBe(true);
  });

  it('takes the table and the copied fields off the parent', () => {
    const out = run(project([LIST]), ROWS);
    const values = annotationOf(out.project, 'A1').values ?? {};
    expect(values.title).toBe('Menu');
    expect(values).not.toHaveProperty('items');
    expect(values).not.toHaveProperty('accent');
  });

  it('reports the markings, and the unmapped non-empty cell as a removed-field loss with its row', () => {
    const out = run(project([LIST]), ROWS);
    expect(out.steps[0]).toMatchObject({ annotations: 1, markings: 3 });
    expect(out.losses).toHaveLength(1);
    expect(out.losses[0]).toMatchObject({
      reason: 'removed-field',
      annotationId: 'A1',
      typeId: 'list',
      field: 'items.extra',
      rowId: 'r1',
      value: 'x',
    });
  });

  it('records what it created, with the parent and the slot', () => {
    const out = run(project([LIST]), ROWS);
    expect(out.created).toHaveLength(3);
    expect(out.created.every((c) => c.parentId === 'M1' && c.slot === 'content')).toBe(
      true,
    );
  });

  it('stores no slot when the parent’s type declares exactly one', () => {
    const single = libSpec(
      2,
      {
        c: [newList({ slots: [{ id: 'content' }] }), itemType(), newMenu(), fieldType()],
      },
      { formatVersion: V, migrations: [{ from: 1, to: 2, steps: [ROWS] }] },
    );
    const out = runLibraryMigrations(project([LIST]), single, 1, {
      newId: idGen('N'),
    });
    expect(children(out.project, 'M1').every((m) => m.slot === undefined)).toBe(true);
    expect(out.created.every((c) => c.slot === undefined)).toBe(true);
  });

  it('rewrites a reference to a consumed row to the annotation the row became', () => {
    const pointer: Seed = {
      id: 'A2',
      marking: 'M2',
      type: 'menu',
      values: {
        label: 'x',
        open: JSON.stringify({}),
      },
    };
    const base = project([LIST, pointer]);
    const withRef: Project = {
      ...base,
      annotations: base.annotations.map((a) =>
        a.id === 'A2'
          ? {
              ...a,
              values: {
                ...a.values,
                open: { annotationId: 'A1', key: 'items', rowId: 'r2' },
              },
            }
          : a,
      ),
    };
    const out = run(withRef, ROWS);
    const second = children(out.project, 'M1')[1] as Marking;
    const target = out.project.annotations.find((a) => a.markingId === second.id);
    expect(annotationOf(out.project, 'A2').values?.open).toEqual({
      annotationId: target?.id,
    });
    expect(out.steps[0]?.refs).toBe(1);
  });

  it('skips the section rows and the parents that do not match when', () => {
    const seed: Seed = {
      ...LIST,
      values: {
        ...LIST.values,
        items: [{ _id: 's', _section: 'Group' }, row('r1', { text: 'Home' })],
      },
    };
    const other: Seed = {
      ...LIST,
      id: 'A9',
      marking: 'M2',
      values: { ...LIST.values, title: 'No' },
    };
    const out = run(project([seed, other]), { ...ROWS, when: { title: 'Menu' } });
    expect(children(out.project, 'M1')).toHaveLength(1);
    expect(children(out.project, 'M2')).toHaveLength(0);
    expect(annotationOf(out.project, 'A9').values).toHaveProperty('items');
  });

  it('a parent with no rows makes no child and loses the copied fields it had', () => {
    const empty: Seed = { ...LIST, values: { title: 'Menu', accent: 'blue', items: [] } };
    const out = run(project([empty]), ROWS);
    expect(children(out.project, 'M1')).toHaveLength(0);
    const values = annotationOf(out.project, 'A1').values ?? {};
    expect(values).not.toHaveProperty('items');
    expect(values).not.toHaveProperty('accent');
    expect(out.losses.map((l) => l.field)).toEqual(['accent']);
  });

  it('takes the consumed keys off the type styles, as a loss when they hold something', () => {
    const base = project([LIST]);
    const withStyle: Project = {
      ...base,
      styles: [
        {
          id: 'S1',
          name: 'Dense',
          type: { specId: 'lib', typeId: 'list' },
          values: { title: 'T', accent: 'red' },
        },
      ],
    };
    const out = run(withStyle, ROWS);
    expect(out.project.styles?.[0]?.values).toEqual({ title: 'T' });
    expect(out.losses.some((l) => l.styleId === 'S1' && l.field === 'accent')).toBe(true);
  });
});

describe('fields-to-children: what it does', () => {
  const seed: Seed = {
    id: 'A1',
    marking: 'M1',
    type: 'list',
    values: {
      title: 'Bar',
      action1: 'Search',
      action1Icon: 'search',
      action2: '',
      action2Icon: 'more',
    },
  };

  it('makes one child per group with a filled field, in group order', () => {
    const out = run(project([seed]), GROUPS);
    const made = children(out.project, 'M1');
    expect(made.map((m) => valuesOf(out.project, m.id))).toEqual([
      { text: 'Search', icon: 'search' },
      { icon: 'more' },
    ]);
    expect(made.every((m) => m.slot === 'content')).toBe(true);
    expect(out.steps[0]).toMatchObject({ annotations: 1, markings: 2 });
  });

  it('takes every field of the groups off the parent', () => {
    const out = run(project([seed]), GROUPS);
    const values = annotationOf(out.project, 'A1').values ?? {};
    for (const key of ['action1', 'action1Icon', 'action2', 'action2Icon']) {
      expect(values).not.toHaveProperty(key);
    }
    expect(values.title).toBe('Bar');
  });

  it('a group with every field empty makes no child', () => {
    const quiet: Seed = { ...seed, values: { title: 'Bar', action1: '', action2: '' } };
    const out = run(project([quiet]), GROUPS);
    expect(children(out.project, 'M1')).toHaveLength(0);
    expect(out.steps[0]?.markings).toBe(0);
  });
});

describe('fields-to-anchor: what it does', () => {
  const MENU: Seed = {
    id: 'A1',
    marking: 'M2',
    type: 'menu',
    values: { label: 'Fruit', hint: 'Pick one', open: 'yes' },
  };
  /** M2 sits between two siblings in the slot `content` of M1; M3 follows. */
  const placed = (): Project => {
    const base = project([MENU], [{ id: 'M2', parentId: 'M1', slot: 'content' }]);
    const extra: Marking = {
      ...marking(base, 'M2'),
      id: 'M3',
      parentId: 'M1',
      slot: 'content',
    };
    return { ...base, markings: [...base.markings, extra] };
  };

  it('puts a new marking where the source was, with the moved fields', () => {
    const out = run(placed(), ANCHOR);
    const order = out.project.markings.map((m) => m.id);
    const made = out.project.markings.find(
      (m) => m.id !== 'M1' && m.id !== 'M2' && m.id !== 'M3',
    ) as Marking;
    expect(order.indexOf(made.id)).toBe(order.indexOf('M2') - 1);
    expect(made).toMatchObject({ parentId: 'M1', slot: 'content', needsReview: false });
    expect(valuesOf(out.project, made.id)).toEqual({ label: 'Fruit', hint: 'Pick one' });
    expect(out.steps[0]).toMatchObject({ annotations: 1, markings: 1 });
  });

  it('frees the source and anchors it to the new marking', () => {
    const out = run(placed(), ANCHOR);
    const made = out.project.markings.find(
      (m) => m.id !== 'M1' && m.id !== 'M2' && m.id !== 'M3',
    ) as Marking;
    const source = marking(out.project, 'M2');
    expect(source.parentId).toBeNull();
    expect(source.slot).toBeUndefined();
    expect(source.containerId).toBe('I1');
    expect(source.anchor).toEqual({ to: made.id, side: 'bottom', align: 'start' });
    const kept = annotationOf(out.project, 'A1').values ?? {};
    expect(kept).not.toHaveProperty('label');
    expect(kept).not.toHaveProperty('hint');
    expect(kept.open).toBe('yes');
  });

  it('records the new marking with the parent and slot it took', () => {
    const out = run(placed(), ANCHOR);
    expect(out.created).toEqual([
      expect.objectContaining({ parentId: 'M1', slot: 'content' }),
    ]);
  });

  it('a source with no parent makes a loose new marking', () => {
    const out = run(project([MENU]), ANCHOR);
    const made = out.project.markings.find(
      (m) => m.id !== 'M1' && m.id !== 'M2',
    ) as Marking;
    expect(made.parentId).toBeNull();
    expect(marking(out.project, 'M2').anchor?.to).toBe(made.id);
  });
});

describe('updateSpecialization keeps what the steps created', () => {
  it('the new markings keep their parent and slot through the nature pass', () => {
    const updated = updateSpecialization(project([LIST]), next(ROWS, GROUPS, ANCHOR), {
      newId: idGen('U'),
    });
    const made = updated.markings.filter((m) => m.parentId === 'M1');
    expect(made).toHaveLength(3);
    expect(made.every((m) => m.slot === 'content')).toBe(true);
    expect(updated.annotations.filter((a) => a.type?.typeId === 'item')).toHaveLength(3);
  });
});

describe('the update impact counts the markings', () => {
  it('reports the created markings per step', () => {
    const impact = specializationUpdateImpact(
      project([LIST]),
      next(ROWS, GROUPS, ANCHOR),
    );
    expect(impact.steps.map((s) => s.markings)).toEqual([3, 0, 0]);
  });
});

describe('review fixes', () => {
  it('a section row’s title is reported as a loss, not dropped silently', () => {
    const seed: Seed = {
      ...LIST,
      values: { items: [{ _id: 's1', _section: 'Group' }, row('r1', { text: 'Home' })] },
    };
    const out = run(project([seed]), ROWS);
    expect(out.losses).toContainEqual(
      expect.objectContaining({ field: 'items._section', rowId: 's1', value: 'Group' }),
    );
  });

  it('two annotations of the type on one marking split it once', () => {
    const menu = (id: string): Seed => ({
      id,
      marking: 'M2',
      type: 'menu',
      values: { label: id },
    });
    const out = run(project([menu('A1'), menu('A2')]), ANCHOR);
    const ids = new Set(out.project.markings.map((m) => m.id));
    expect(out.created).toHaveLength(1);
    expect(
      out.project.annotations
        .filter((a) => a.type?.typeId === 'field')
        .every((a) => ids.has(a.markingId)),
    ).toBe(true);
  });

  it('a source with no parent keeps the new marking loose through updateSpecialization', () => {
    const updated = updateSpecialization(
      project([{ id: 'A1', marking: 'M2', type: 'menu', values: { label: 'x' } }]),
      next(ROWS, GROUPS, ANCHOR),
      { newId: idGen('U') },
    );
    const made = updated.markings.find((m) => !['M1', 'M2'].includes(m.id));
    expect(made?.parentId).toBeNull();
    expect(made?.containerId).toBe('I1');
  });
});

describe('closing review fixes', () => {
  const styled = (style: TypedValues, base: Project, id = 'A1'): Project => ({
    ...base,
    styles: [
      { id: 'S1', name: 'Dense', type: { specId: 'lib', typeId: 'list' }, values: style },
    ],
    annotations: base.annotations.map((a) => (a.id === id ? { ...a, style: 'S1' } : a)),
  });

  it('a style value of a linked field the annotation follows makes the child and is carried', () => {
    const seed: Seed = {
      id: 'A1',
      marking: 'M1',
      type: 'list',
      values: { title: 'Bar' },
    };
    const old = libSpec(
      1,
      {
        c: [
          {
            ...oldList(),
            fields: oldList().fields.map((f) =>
              f.key === 'action1' ? { ...f, appearance: true } : f,
            ),
          },
          oldMenu(),
        ],
      },
      { formatVersion: V },
    );
    const base = styled({ action1: 'search' }, libProject(old, [seed]));
    const out = run(base, GROUPS);
    const [made] = out.project.annotations.filter((a) => a.type?.typeId === 'item');
    expect(made?.values).toEqual({ text: 'search' });
  });

  it('a style loss names the style, not an annotation or marking', () => {
    const out = run(styled({ accent: 'red' }, project([LIST])), ROWS);
    expect(out.losses.find((l) => l.styleId !== undefined)).toMatchObject({
      styleId: 'S1',
      annotationId: '',
      markingId: '',
      field: 'accent',
    });
  });

  it('rewrites a row reference that is copied into a new child', () => {
    const seed: Seed = {
      ...LIST,
      values: {
        ...LIST.values,
        accent: { annotationId: 'A1', key: 'items', rowId: 'r2' } as never,
      },
    };
    const base = project([LIST]);
    const withRef: Project = {
      ...base,
      annotations: base.annotations.map((a) =>
        a.id === 'A1' ? { ...a, values: { ...a.values, ...seed.values } } : a,
      ),
    };
    const out = run(withRef, ROWS);
    const items = out.project.annotations.filter((a) => a.type?.typeId === 'item');
    expect(items[0]?.values?.accent).toEqual({ annotationId: items[1]?.id });
  });

  it('gives the same child ids to the same upgrade of the same project', () => {
    const base = project([
      LIST,
      { id: 'A7', marking: 'M2', type: 'menu', values: { label: 'x' } },
    ]);
    const ids = (p: Project): string[] =>
      updateSpecialization(p, next(ROWS, GROUPS, ANCHOR), {
        newId: () => crypto.randomUUID(),
      }).markings.map((m) => m.id);
    expect(ids(base)).toEqual(ids(base));
    expect(new Set(ids(base)).size).toBe(ids(base).length);
  });

  it('the new marking of fields-to-anchor carries no authorship of the source', () => {
    const stamp = { by: 'ana@example.com', at: '2026-01-01T00:00:00.000Z' };
    const base = project([
      { id: 'A7', marking: 'M2', type: 'menu', values: { label: 'x' } },
    ]);
    const stamped: Project = {
      ...base,
      markings: base.markings.map((m) => ({
        ...m,
        created: stamp as never,
        edited: stamp as never,
      })),
    };
    const out = run(stamped, ANCHOR);
    const made = out.project.markings.find((m) => !['M1', 'M2'].includes(m.id));
    expect(made).toBeDefined();
    expect(made).not.toHaveProperty('created');
    expect(made).not.toHaveProperty('edited');
  });

  it('keeps an old step valid and working after a later version renames the types', () => {
    const renamed = libSpec(
      3,
      {
        c: [
          { ...newList(), id: 'list2' },
          itemType({ id: 'item2' }),
          oldMenu(),
          fieldType(),
        ],
      },
      {
        formatVersion: V,
        migrations: [
          { from: 1, to: 2, steps: [ROWS] },
          {
            from: 2,
            to: 3,
            steps: [
              { op: 'rename-type', from: 'list', to: 'list2' },
              { op: 'rename-type', from: 'item', to: 'item2' },
            ],
          },
        ],
      },
    );
    const updated = updateSpecialization(project([LIST]), renamed, { newId: idGen('U') });
    expect(updated.annotations.filter((a) => a.type?.typeId === 'item2')).toHaveLength(3);
  });

  it('accepts a field moved to markings and declared again by add-field', () => {
    const spec = file(
      V,
      [ROWS as Json, { op: 'add-field', type: 'list', field: 'items' }],
      [
        newList({ fields: [...newList().fields, { key: 'items', type: 'string' }] }),
        itemType(),
        newMenu(),
        fieldType(),
      ],
    );
    const parsed = parseSpec(spec);
    expect(parsed.ok ? [] : parsed.issues.map((i) => i.path)).not.toContain(
      `${M0}.steps[0].field`,
    );
  });
});
