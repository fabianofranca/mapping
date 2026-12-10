import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  loadSpecComponents,
  parseSpec,
  type ComponentCatalog,
  type Spec,
} from '../../src/model';
import type { SpecComponents } from '../../src/model/componentCatalog';
import type { ComponentFile } from '../../src/model/components/componentFormat';
import {
  SPEC_KEY_CLASS,
  readsTokenByName,
  specLayoutChanges,
} from '../../src/model/specLayoutChanges';
import { A_ID, libraryA } from '../support/crossLibraryTokens';
import {
  SPEC_ID,
  libraryWith,
  withoutTexts,
  type SizeLibrary,
} from '../support/materializedSizeLibrary';

// What a library update changes for the layout (stage #3883, LU1, decision 2): the whole library, or the set of the
// types whose trees must be laid out again, from the two versions of the specialization and of its components.

type Json = Record<string, unknown>;

/** The specialization and its loaded components of a library variant. */
function versionOf(lib: SizeLibrary): { spec: Spec; components: SpecComponents } {
  const spec = lib.base.specializations[0]?.spec;
  const components = lib.catalog.get(SPEC_ID);
  if (spec === null || spec === undefined || components === undefined)
    throw new Error('the fixture library did not load');
  return { spec, components };
}

/** What changes between two library variants. */
function changes(was: SizeLibrary, now: SizeLibrary): 'library' | ReadonlySet<string> {
  const a = versionOf(was);
  const b = versionOf(now);
  return specLayoutChanges(a.spec, b.spec, a.components, b.components);
}

const sorted = (c: 'library' | ReadonlySet<string>): string[] | 'library' =>
  c === 'library' ? c : [...c].sort();

const std = libraryWith();

/** Edits the field default of the `label` type (a `SpecAnnotationType` difference, no component file). */
const labelDefault =
  (text: string) =>
  (spec: Json): Json => ({
    ...spec,
    layers: (spec.layers as Json[]).map((layer) => ({
      ...layer,
      annotationTypes: (layer.annotationTypes as Json[]).map((type) =>
        type.id === 'label'
          ? {
              ...type,
              fields: [{ key: 'text', type: 'string', default: text }],
            }
          : type,
      ),
    })),
  });

describe('the table of the keys of Spec', () => {
  it('classifies every key as decision 2 says', () => {
    const byClass = (cls: string) =>
      Object.entries(SPEC_KEY_CLASS)
        .filter(([, c]) => c === cls)
        .map(([key]) => key)
        .sort();
    expect(byClass('library')).toEqual(
      [
        'containerClasses',
        'fonts',
        'format',
        'formatVersion',
        'icons',
        'id',
        'inlineFormats',
        'tokens',
      ].sort(),
    );
    expect(byClass('types')).toEqual(['layers']);
    expect(byClass('none')).toEqual(
      [
        'accessibility',
        'containers',
        'description',
        'design',
        'docRepos',
        'documents',
        'fieldModels',
        'fileFormats',
        'migrations',
        'name',
        'origins',
        'catalogPage',
        'patterns',
        'platforms',
        'version',
      ].sort(),
    );
  });

  it('a difference in a library key is the whole library', () => {
    const { spec, components } = versionOf(std);
    for (const [key, cls] of Object.entries(SPEC_KEY_CLASS)) {
      if (cls !== 'library') continue;
      const other = { ...spec, [key]: { sample: key } } as unknown as Spec;
      expect(specLayoutChanges(spec, other, components, components), key).toBe('library');
    }
  });

  it('a difference in a key of the none class changes nothing', () => {
    const { spec, components } = versionOf(std);
    for (const [key, cls] of Object.entries(SPEC_KEY_CLASS)) {
      if (cls !== 'none') continue;
      const other = { ...spec, [key]: { sample: key } } as unknown as Spec;
      expect(sorted(specLayoutChanges(spec, other, components, components)), key).toEqual(
        [],
      );
    }
  });

  it('the order of the keys of a library key is a difference (the first branch is the fallback)', () => {
    const { spec, components } = versionOf(std);
    const a = { ...spec, tokens: { x: 1, y: 2 } } as unknown as Spec;
    const b = { ...spec, tokens: { y: 2, x: 1 } } as unknown as Spec;
    expect(specLayoutChanges(a, b, components, components)).toBe('library');
    expect(specLayoutChanges(a, { ...a }, components, components)).not.toBe('library');
  });

  it('a type with the same value and its keys in another order is not a change', () => {
    const { spec, components } = versionOf(std);
    const reordered: Spec = {
      ...spec,
      layers: spec.layers.map((layer) => ({
        ...layer,
        annotationTypes: layer.annotationTypes.map((t) =>
          Object.fromEntries(Object.entries(t).reverse()),
        ) as typeof layer.annotationTypes,
      })),
    };
    expect(sorted(specLayoutChanges(spec, reordered, components, components))).toEqual(
      [],
    );
  });

  it('a repeated type id counts as the first one, as the project index does', () => {
    const { spec, components } = versionOf(std);
    const [layer] = spec.layers;
    const first = layer?.annotationTypes.find((t) => t.id === 'label');
    if (layer === undefined || first === undefined) throw new Error('no label type');
    const twin = (name: string): Spec => ({
      ...spec,
      layers: [
        {
          ...layer,
          annotationTypes: [...layer.annotationTypes, { ...first, name }],
        },
      ],
    });
    // Only the second `label` differs: the index never sees it.
    expect(
      sorted(specLayoutChanges(twin('One'), twin('Two'), components, components)),
    ).toEqual([]);
  });
});

describe('the changed types', () => {
  it('a version-only bump changes no type', () => {
    expect(sorted(changes(std, libraryWith({}, { version: 2 })))).toEqual([]);
  });

  it('a component text that no type shares changes that type only', () => {
    const fill = libraryWith({
      sized: (c) => ({ ...c, template: { ...(c.template as Json), fill: '#000000' } }),
    });
    expect(sorted(changes(std, fill))).toEqual(['sized']);
    const label = libraryWith({
      label: (c) => ({ ...c, size: { width: 90, height: 24 } }),
    });
    expect(sorted(changes(std, label))).toEqual(['label']);
    const box = libraryWith({
      box: (c) => ({ ...c, size: { width: 130, height: 60 } }),
    });
    expect(sorted(changes(std, box))).toEqual(['box']);
  });

  it('(c) a field default is a change of the type, with no component file difference', () => {
    expect(
      sorted(changes(std, libraryWith({}, { spec: labelDefault('Other') }))),
    ).toEqual(['label']);
  });

  it('a version bump plus one component keeps the change to that component', () => {
    const v2 = libraryWith(
      { box: (c) => ({ ...c, size: { width: 130, height: 60 } }) },
      { version: 2 },
    );
    expect(sorted(changes(std, v2))).toEqual(['box']);
  });

  it('(b) a type that moves to another layer is changed, and a layer rename is not', () => {
    const moved = libraryWith(
      {},
      {
        spec: (spec) => {
          const [layer] = spec.layers as Json[];
          const types = (layer?.annotationTypes ?? []) as Json[];
          return {
            ...spec,
            layers: [
              { ...layer, annotationTypes: types.filter((t) => t.id !== 'sized') },
              {
                id: 'extra',
                name: 'Extra',
                color: '#112233',
                annotationTypes: types.filter((t) => t.id === 'sized'),
              },
            ],
          };
        },
      },
    );
    expect(sorted(changes(std, moved))).toEqual(['sized']);
    const renamed = libraryWith(
      {},
      {
        spec: (spec) => ({
          ...spec,
          layers: (spec.layers as Json[]).map((l) => ({ ...l, name: 'Renamed' })),
        }),
      },
    );
    expect(sorted(changes(std, renamed))).toEqual([]);
  });

  it('(a) a type that only one version has, added or removed', () => {
    const without = libraryWith(
      {},
      {
        spec: (spec) => ({
          ...spec,
          layers: (spec.layers as Json[]).map((layer) => ({
            ...layer,
            annotationTypes: (layer.annotationTypes as Json[]).filter(
              (t) => t.id !== 'bar',
            ),
          })),
        }),
      },
    );
    expect(sorted(changes(std, without))).toEqual(['bar']);
    expect(sorted(changes(without, std))).toEqual(['bar']);
  });

  it('two catalogs of the same library are no change', () => {
    expect(sorted(changes(std, libraryWith()))).toEqual([]);
  });
});

describe('a nested component (a `component` node)', () => {
  const SPEC_JSON = {
    format: 'mapping-spec',
    formatVersion: 4,
    id: 'nest',
    name: 'Nest',
    version: 1,
    layers: [
      {
        id: 'components',
        name: 'Components',
        color: '#6750A4',
        annotationTypes: [
          { id: 'outer', name: 'outer', component: 'components/outer.json', fields: [] },
          {
            id: 'holder',
            name: 'holder',
            component: 'components/holder.json',
            fields: [],
          },
          {
            id: 'chip',
            name: 'chip',
            component: 'components/chip.json',
            fields: [{ key: 'label', type: 'string', default: 'dflt' }],
          },
          { id: 'other', name: 'other', component: 'components/other.json', fields: [] },
        ],
      },
    ],
  };

  const component = (id: string, template: Json): Json => ({
    format: 'mapping-component',
    formatVersion: 4,
    id,
    name: id,
    size: { width: 80, height: 40 },
    template,
  });
  const chip = (fill: string): Json =>
    component('chip', { type: 'frame', fill, children: [] });
  const drawing = (inner: string): Json => ({
    type: 'frame',
    layout: { type: 'none' },
    children: [{ type: 'component', id: inner, width: 80, height: 40 }],
  });

  /** `outer` draws `holder`, which draws `chip`; `other` draws nothing. */
  function load(fill: string, mutate?: (spec: Json) => Json) {
    const parsed = parseSpec(mutate === undefined ? SPEC_JSON : mutate(SPEC_JSON));
    if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
    const texts = new Map<string, string>([
      ['outer', JSON.stringify(component('outer', drawing('holder')))],
      ['holder', JSON.stringify(component('holder', drawing('chip')))],
      ['chip', JSON.stringify(chip(fill))],
      ['other', JSON.stringify(component('other', { type: 'frame', children: [] }))],
    ]);
    const components = loadSpecComponents(
      parsed.spec,
      'specs/nest/nest.spec.json',
      1,
      (path) =>
        texts.get(path.replace('specs/nest/components/', '').replace('.json', '')),
    );
    if (components.problems.length > 0) throw new Error(components.problems.join('\n'));
    return { spec: parsed.spec, components };
  }

  const diff = (
    a: ReturnType<typeof load>,
    b: ReturnType<typeof load>,
  ): 'library' | ReadonlySet<string> =>
    specLayoutChanges(a.spec, b.spec, a.components, b.components);

  it('a change of the inner component changes the types that draw it, transitively', () => {
    expect(sorted(diff(load('#111111'), load('#222222')))).toEqual([
      'chip',
      'holder',
      'outer',
    ]);
  });

  it('the type that draws nothing of it is not changed', () => {
    expect(sorted(diff(load('#111111'), load('#222222')))).not.toContain('other');
  });

  it('a change to the inner type (its fields) changes the types that draw it', () => {
    const edited = load('#111111', (spec) => ({
      ...spec,
      layers: (spec.layers as Json[]).map((layer) => ({
        ...layer,
        annotationTypes: (layer.annotationTypes as Json[]).map((t) =>
          t.id === 'chip'
            ? { ...t, fields: [{ key: 'label', type: 'string', default: 'changed' }] }
            : t,
        ),
      })),
    }));
    expect(sorted(diff(load('#111111'), edited))).toEqual(['chip', 'holder', 'outer']);
  });
});

describe('the whole library', () => {
  const { spec, components } = versionOf(std);

  it('a null specialization on either side', () => {
    expect(specLayoutChanges(null, spec, components, components)).toBe('library');
    expect(specLayoutChanges(spec, null, components, components)).toBe('library');
  });

  it('a missing catalog entry on either side', () => {
    expect(specLayoutChanges(spec, spec, undefined, components)).toBe('library');
    expect(specLayoutChanges(spec, spec, components, undefined)).toBe('library');
  });

  it('an entry without the component texts (built by hand) on either side', () => {
    const handBuilt = withoutTexts(new Map([[SPEC_ID, components]])).get(SPEC_ID);
    expect(specLayoutChanges(spec, spec, handBuilt, components)).toBe('library');
    expect(specLayoutChanges(spec, spec, components, handBuilt)).toBe('library');
  });

  it('a different icon set text', () => {
    const a = { ...components, iconsText: '{"icons":{}}' };
    const b = { ...components, iconsText: '{"icons":{"x":{}}}' };
    expect(specLayoutChanges(spec, spec, a, b)).toBe('library');
    expect(specLayoutChanges(spec, spec, a, components)).toBe('library');
    expect(sorted(specLayoutChanges(spec, spec, a, { ...a }))).toEqual([]);
  });

  it('a different `inlineFormats` (CL1, P1): a changed format lays out the types that use it again', () => {
    const formats = {
      ...spec,
      inlineFormats: [{ id: 'html', tags: { b: { style: { weight: 700 } } } }],
    } as unknown as Spec;
    expect(specLayoutChanges(spec, formats, components, components)).toBe('library');
    expect(specLayoutChanges(formats, spec, components, components)).toBe('library');
    // The same formats on both sides change nothing.
    expect(
      sorted(specLayoutChanges(formats, { ...formats }, components, components)),
    ).toEqual([]);
  });

  it('a different `tokens` or `fonts`', () => {
    const tokens = { ...spec, tokens: { sample: 1 } } as unknown as Spec;
    const fonts = { ...spec, fonts: [{ sample: 1 }] } as unknown as Spec;
    expect(specLayoutChanges(spec, tokens, components, components)).toBe('library');
    expect(specLayoutChanges(spec, fonts, components, components)).toBe('library');
  });
});

describe('loadSpecComponents records the texts (decision 4)', () => {
  const DIR = 'tests/fixtures/materialized-size';
  const raw = (path: string): string => readFileSync(join(DIR, path), 'utf8');
  const parsed = parseSpec({
    ...(JSON.parse(raw('materialized-size.spec.json')) as Json),
    icons: 'icons.json',
  });
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  const FILE = `specs/${SPEC_ID}/${SPEC_ID}.spec.json`;
  const read = (extra: Record<string, string>) => (path: string) => {
    const name = path.replace(`specs/${SPEC_ID}/`, '');
    if (name in extra) return extra[name];
    return name.startsWith('components/') ? raw(name) : undefined;
  };

  it('keeps the text of each component file as read, and the icon set text', () => {
    const icons =
      '{"format":"mapping-icons","formatVersion":1,"viewBox":[24,24],"icons":{}}';
    const loaded = loadSpecComponents(
      parsed.spec,
      FILE,
      1,
      read({ 'icons.json': icons }),
    );
    expect([...(loaded.componentTexts?.keys() ?? [])].sort()).toEqual([
      'bar',
      'box',
      'label',
      'sized',
    ]);
    expect(loaded.componentTexts?.get('label')).toBe(raw('components/label.json'));
    expect(loaded.iconsText).toBe(icons);
  });

  it('keeps the text of a file that did not parse, and none for a missing one', () => {
    const loaded = loadSpecComponents(parsed.spec, FILE, 1, (path) =>
      path.endsWith('components/box.json')
        ? '{ not json'
        : path.endsWith('components/bar.json')
          ? undefined
          : read({})(path),
    );
    expect(loaded.componentTexts?.get('box')).toBe('{ not json');
    expect(loaded.componentTexts?.has('bar')).toBe(false);
    expect(loaded.byType.has('box')).toBe(false);
    // The icon file was never read: no text.
    expect(loaded.iconsText).toBeUndefined();
  });

  it('a catalog of the library has the texts in its entry', () => {
    const catalog: ComponentCatalog = std.catalog;
    expect(catalog.get(SPEC_ID)?.componentTexts?.size).toBe(4);
  });
});

// Whether a component reads a token by name (stage #2966, PF1, decision 3): a change to the tokens of another library is
// an input of the trees that do.
describe('readsTokenByName', () => {
  const A = libraryA();
  const typeOf = (id: string): ComponentFile => {
    const component = A.entry.byType.get(id);
    if (component === undefined) throw new Error(`no ${id}`);
    return component;
  };
  /** A component by hand: a frame with `children`, and the components its `component` nodes draw. */
  const handmade = (
    id: string,
    children: unknown[],
    draws: Record<string, ComponentFile> = {},
  ): ComponentFile =>
    ({
      format: 'mapping-component',
      formatVersion: 4,
      id,
      name: id,
      size: { width: 10, height: 10 },
      template: { type: 'frame', children },
      resolvedComponents: Object.fromEntries(
        Object.entries(draws).map(([key, component]) => [key, { component, fields: [] }]),
      ),
    }) as unknown as ComponentFile;
  const named = {
    type: 'rect',
    fill: { $tokenNamed: { $field: 'c' }, default: '#000000' },
  };

  it('is true for a `$tokenNamed` in a font family', () => {
    expect(readsTokenByName(typeOf('named'))).toBe(true);
  });

  it('is false for a component with none', () => {
    expect(readsTokenByName(typeOf('literal'))).toBe(false);
    expect(A_ID).toBe(A.spec.id);
  });

  it('is true for a `$tokenNamed` in a color, however deep', () => {
    const deep = handmade('deep', [{ type: 'frame', children: [named] }]);
    expect(readsTokenByName(deep)).toBe(true);
  });

  it('is true for one inside the component a `component` node draws, transitively', () => {
    const inner = handmade('inner', [named]);
    const middle = handmade('middle', [{ type: 'component', id: 'inner' }], { inner });
    const outer = handmade('outer', [{ type: 'component', id: 'middle' }], { middle });
    expect(readsTokenByName(middle)).toBe(true);
    expect(readsTokenByName(outer)).toBe(true);
    const plain = handmade('plain', [{ type: 'rect', fill: '#000000' }]);
    expect(readsTokenByName(handmade('holder', [], { plain }))).toBe(false);
  });

  it('ends on a cycle of `component` nodes, with or without a reader in it', () => {
    const a = handmade('a', [{ type: 'component', id: 'b' }]);
    const b = handmade('b', [{ type: 'component', id: 'a' }]);
    (a as { resolvedComponents?: unknown }).resolvedComponents = {
      b: { component: b, fields: [] },
    };
    (b as { resolvedComponents?: unknown }).resolvedComponents = {
      a: { component: a, fields: [] },
    };
    expect(readsTokenByName(a)).toBe(false);
    expect(readsTokenByName(b)).toBe(false);
    // A cycle with a reader hanging off one of its members: memoized per object, so built again.
    const first = handmade('first', [{ type: 'component', id: 'second' }]);
    const second = handmade('second', [{ type: 'component', id: 'first' }]);
    const reader = handmade('reader', [named]);
    const link = (target: ComponentFile) => ({ component: target, fields: [] });
    (first as { resolvedComponents?: unknown }).resolvedComponents = {
      second: link(second),
    };
    (second as { resolvedComponents?: unknown }).resolvedComponents = {
      first: link(first),
      reader: link(reader),
    };
    expect(readsTokenByName(first)).toBe(true);
  });

  it('does not read the tables the catalog sets on the component', () => {
    const tables = handmade('tables', []) as unknown as Record<string, unknown>;
    const withTables = {
      ...tables,
      resolvedTokens: { x: { $tokenNamed: 'y' } },
    } as unknown as ComponentFile;
    expect(readsTokenByName(withTables)).toBe(false);
  });

  it('does not read the inline formats the catalog attaches (CL1, P2)', () => {
    const base = handmade('formats', []) as unknown as Record<string, unknown>;
    const attached = {
      ...base,
      resolvedInlineFormats: [
        { id: 'html', tags: { b: { style: { color: { $tokenNamed: 'brand' } } } } },
      ],
    } as unknown as ComponentFile;
    expect(readsTokenByName(attached)).toBe(false);
  });

  it('answers once per component object', () => {
    const component = typeOf('named');
    expect(readsTokenByName(component)).toBe(readsTokenByName(component));
  });
});
