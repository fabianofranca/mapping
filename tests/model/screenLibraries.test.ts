// @vitest-environment node
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { validateLibrary } from '../../src/model/library';
import {
  SCREEN_LIBRARIES,
  libraryFiles,
  packagePaths,
  readJson,
  readSpecJson,
  type ScreenLibrary,
} from '../support/screenLibraries';

// The shared test libraries of stage #3584: each package validates with zero errors and zero warnings,
// its folder holds exactly the files the specialization cites, and its ids, keys, options and slots are
// the contract that the later stages of the roadmap test against (`tests/fixtures/screen-libraries/README.md`).

type Json = Record<string, unknown>;
interface Type {
  id: string;
  name?: string;
  description?: string;
  component?: string;
  doc?: string;
  fields: Field[];
  slots?: { id: string; accepts?: unknown[]; max?: number }[];
  examples?: { name: string; values: Json }[];
  appliesIn?: Record<string, string[]>;
  accessibility?: { role?: string; label?: { fields: string[] } };
}
interface Field {
  key: string;
  type: string;
  description?: string;
  options?: string[];
  default?: unknown;
  codeOnly?: boolean;
  columns?: { key: string }[];
}
interface Layer {
  id: string;
  name: string;
  annotationTypes: Type[];
}

const typesOf = (spec: Json): Type[] =>
  (spec.layers as Layer[]).flatMap((l) => l.annotationTypes);

/** The citations of a specialization file: every package path it names. */
function citedPaths(spec: Json): string[] {
  const cited: string[] = [];
  for (const type of typesOf(spec)) {
    if (type.component !== undefined) cited.push(type.component);
    if (type.doc !== undefined) cited.push(type.doc);
  }
  for (const document of (spec.documents as { doc: string }[] | undefined) ?? [])
    cited.push(document.doc);
  if (typeof spec.icons === 'string') cited.push(spec.icons);
  return cited;
}

describe.each(SCREEN_LIBRARIES)('the shared library $id', (lib: ScreenLibrary) => {
  const spec = readSpecJson(lib);

  it('is a valid package: zero errors and zero warnings', () => {
    const report = validateLibrary({ files: libraryFiles(lib), specPath: lib.specFile });
    expect(report.errors.map((e) => `${e.path}: ${e.message}`)).toEqual([]);
    expect(report.warnings.map((e) => `${e.path}: ${e.message}`)).toEqual([]);
  });

  it('is at formatVersion 28 and version 1, with the id of its folder', () => {
    expect(spec.format).toBe('mapping-spec');
    expect(spec.formatVersion).toBe(28);
    expect(spec.version).toBe(1);
    expect(spec.id).toBe(lib.id);
  });

  it('holds exactly the files the specialization cites', () => {
    const cited = new Set([lib.specFile, ...citedPaths(spec)]);
    for (const path of cited) expect(existsSync(join(lib.dir, path)), path).toBe(true);
    expect(packagePaths(lib)).toEqual([...cited].sort());
  });

  it('every file carries the library prefix of its name', () => {
    for (const path of packagePaths(lib)) {
      const name = path.split('/').pop() ?? '';
      expect(name.startsWith(`${lib.id}-`) || name === lib.specFile, path).toBe(true);
    }
  });

  it('has no fonts, platforms, code or file formats', () => {
    for (const key of ['fonts', 'platforms', 'fileFormats', 'origins', 'docRepos'])
      expect(spec).not.toHaveProperty(key);
    for (const type of typesOf(spec)) expect(type).not.toHaveProperty('code');
  });

  it('never cites a real library, design system or platform', () => {
    const texts = [
      JSON.stringify(spec),
      ...libraryFiles(lib).flatMap((f) => (f.text === undefined ? [] : [f.text])),
    ].join('\n');
    const real =
      /\b(material|compose|swiftui|flutter|android|ios|bootstrap|tailwind|ant design|fluent|carbon|chakra|react|figma|sketch|html|css|web)\b/i;
    expect(texts.match(real)?.[0]).toBeUndefined();
  });
});

// --- ui: the table of decision 11 -----------------------------------------------------------------

const UI = SCREEN_LIBRARIES.find((l) => l.id === 'ui')!;

const GAPS = ['none', 'small', 'medium', 'large'];
const ON_OFF = ['off', 'on'];
const ICONS = [
  'add',
  'back',
  'check',
  'chevron-right',
  'close',
  'home',
  'info',
  'menu',
  'person',
  'search',
  'settings',
  'warning',
];

/** layer → type → fields (key → options, `string`, `number` or `table`) and slots (id → accepted types). */
const UI_TABLE: Record<
  string,
  Record<
    string,
    { fields: Record<string, string[] | 'string' | 'number' | 'table'>; slots?: string[] }
  >
> = {
  layout: {
    screen: { fields: {}, slots: ['top', 'content', 'bottom'] },
    column: { fields: { gap: GAPS }, slots: ['items'] },
    row: { fields: { gap: GAPS }, slots: ['items'] },
    section: { fields: { title: 'string' }, slots: ['content'] },
    card: { fields: {}, slots: ['content'] },
    list: { fields: {}, slots: ['items'] },
    divider: { fields: {} },
  },
  content: {
    text: {
      fields: { text: 'string', role: ['display', 'title', 'body', 'label', 'caption'] },
    },
    icon: { fields: { name: ICONS } },
    image: { fields: { label: 'string', ratio: ['square', 'wide'] } },
    avatar: { fields: { initials: 'string' } },
    'list-item': {
      fields: { title: 'string', subtitle: 'string', trailing: ['none', 'chevron'] },
    },
    banner: {
      fields: { message: 'string', tone: ['info', 'success', 'warning', 'error'] },
    },
    progress: { fields: { kind: ['bar', 'spinner'] } },
    skeleton: { fields: { lines: 'number' } },
    'empty-state': { fields: { title: 'string', message: 'string' }, slots: ['action'] },
  },
  controls: {
    'app-bar': { fields: { title: 'string' }, slots: ['actions'] },
    'nav-bar': { fields: { items: 'table', active: 'number' } },
    button: {
      fields: {
        label: 'string',
        variant: ['primary', 'secondary', 'ghost'],
        state: ['enabled', 'disabled'],
      },
    },
    'icon-button': { fields: { icon: ICONS, label: 'string' } },
    'floating-action': { fields: { icon: ICONS, label: 'string' } },
    link: { fields: { label: 'string' } },
    'text-field': {
      fields: {
        label: 'string',
        value: 'string',
        placeholder: 'string',
        helper: 'string',
        error: 'string',
      },
    },
    'search-field': { fields: { placeholder: 'string', value: 'string' } },
    checkbox: { fields: { label: 'string', checked: ON_OFF } },
    switch: { fields: { label: 'string', checked: ON_OFF } },
    chip: { fields: { label: 'string', selected: ON_OFF } },
  },
};

describe('ui: the types, fields, options and slots of decision 11', () => {
  const spec = readSpecJson(UI);
  const layers = spec.layers as Layer[];

  it('has the three layers, in order, with their names', () => {
    expect(layers.map((l) => [l.id, l.name])).toEqual([
      ['layout', 'Layout'],
      ['content', 'Content'],
      ['controls', 'Controls'],
    ]);
  });

  it('has the 27 types, in the three layers, with exactly those ids', () => {
    for (const layer of layers)
      expect(layer.annotationTypes.map((t) => t.id)).toEqual(
        Object.keys(UI_TABLE[layer.id]!),
      );
    expect(typesOf(spec)).toHaveLength(27);
  });

  describe.each(
    Object.entries(UI_TABLE).flatMap(([layer, types]) =>
      Object.entries(types).map(([id, row]) => ({ layer, id, row })),
    ),
  )('$id', ({ id, row }) => {
    const type = typesOf(spec).find((t) => t.id === id)!;

    it('has exactly the field keys, kinds and options', () => {
      expect(type.fields.map((f) => f.key)).toEqual(Object.keys(row.fields));
      for (const field of type.fields) {
        const want = row.fields[field.key]!;
        if (Array.isArray(want)) {
          expect(field.type).toBe('enum');
          expect(field.options).toEqual(want);
        } else expect(field.type).toBe(want);
      }
    });

    it('has exactly the slot ids', () => {
      expect((type.slots ?? []).map((s) => s.id)).toEqual(row.slots ?? []);
    });

    it('has a component, a document and one to three examples', () => {
      expect(type.component).toBe(`components/ui-${id}.json`);
      expect(type.doc).toBe(`docs/ui-${id}.md`);
      expect(type.examples!.length).toBeGreaterThanOrEqual(1);
      expect(type.examples!.length).toBeLessThanOrEqual(3);
    });

    it('has a description on the type and on every field', () => {
      expect(type.description ?? '').not.toBe('');
      for (const field of type.fields)
        expect(field.description ?? '', field.key).not.toBe('');
    });
  });

  const typeOf = (id: string): Type => typesOf(spec).find((t) => t.id === id)!;
  const slotOf = (type: string, slot: string) =>
    typeOf(type).slots!.find((s) => s.id === slot)!;

  it('what each slot accepts', () => {
    expect(slotOf('screen', 'top')).toMatchObject({ accepts: ['app-bar'], max: 1 });
    expect(slotOf('screen', 'bottom')).toMatchObject({ accepts: ['nav-bar'], max: 1 });
    expect(slotOf('screen', 'content').accepts).toEqual([
      { layer: 'layout', except: ['screen'] },
      { layer: 'content' },
      { layer: 'controls', except: ['app-bar', 'nav-bar'] },
    ]);
    expect(slotOf('list', 'items').accepts).toEqual(['list-item', 'divider']);
    expect(slotOf('empty-state', 'action')).toMatchObject({
      accepts: ['button'],
      max: 1,
    });
    expect(slotOf('app-bar', 'actions').accepts).toEqual(['icon-button']);
    for (const [type, slot] of [
      ['column', 'items'],
      ['row', 'items'],
      ['section', 'content'],
      ['card', 'content'],
    ] as const)
      expect(slotOf(type, slot).accepts, `${type}.${slot}`).toBeUndefined();
  });

  it('the nav-bar items table has the column label', () => {
    const items = typeOf('nav-bar').fields.find((f) => f.key === 'items')!;
    expect(items.columns!.map((c) => c.key)).toEqual(['label']);
  });

  it('the screen is the only root: nothing else accepts a screen', () => {
    for (const type of typesOf(spec))
      for (const slot of type.slots ?? []) {
        expect(slot.accepts ?? [], `${type.id}.${slot.id}`).not.toContain('screen');
      }
  });
});

describe('ui: each item that decision 11 lists', () => {
  const spec = readSpecJson(UI);
  const tokens = (spec.tokens as { axes: Json; values: Record<string, unknown> }) ?? {
    axes: {},
    values: {},
  };
  const typeOf = (id: string): Type => typesOf(spec).find((t) => t.id === id)!;

  it('a description on the library', () => {
    expect(String(spec.description ?? '')).not.toBe('');
    expect(spec.name).toBe('UI');
  });

  it('two library documents, conventions and content', () => {
    const documents = spec.documents as { id: string; name: string; doc: string }[];
    expect(documents.map((d) => [d.id, d.doc])).toEqual([
      ['conventions', 'guides/ui-conventions.md'],
      ['content', 'guides/ui-content.md'],
    ]);
  });

  it('tokens: the theme axis, the color roles, the space and type groups, the radii', () => {
    expect(tokens.axes).toEqual({ theme: ['light', 'dark'] });
    const group = (name: string): string[] =>
      Object.entries(tokens.values)
        .filter(([, v]) => (v as Json).$group === name)
        .map(([k]) => k);
    for (const role of [
      'surface',
      'on-surface',
      'surface-variant',
      'on-surface-variant',
      'primary',
      'on-primary',
      'outline',
      'error',
      'on-error',
    ])
      expect(tokens.values, role).toHaveProperty(role);
    expect(group('space')).toEqual([
      'space-4',
      'space-8',
      'space-12',
      'space-16',
      'space-24',
      'space-32',
    ]);
    expect(group('type')).toEqual([
      'type-display',
      'type-title',
      'type-body',
      'type-label',
      'type-caption',
    ]);
    expect(group('radius').length).toBeGreaterThanOrEqual(2);
    for (const [name, value] of Object.entries(tokens.values))
      expect(String((value as Json).$description ?? ''), name).not.toBe('');
    // The color roles follow the theme axis.
    for (const role of ['surface', 'on-surface', 'primary', 'error']) {
      const value = (tokens.values[role] as { $value: Json }).$value;
      expect(value.$axis).toBe('theme');
      expect(Object.keys(value).sort()).toEqual(['$axis', 'dark', 'light']);
    }
  });

  it('the three ready-made containers, on the surface token', () => {
    expect(spec.containers).toEqual([
      {
        id: 'phone',
        name: 'Phone',
        width: 360,
        height: 800,
        background: { $token: 'surface' },
      },
      {
        id: 'tablet',
        name: 'Tablet',
        width: 768,
        height: 1024,
        background: { $token: 'surface' },
      },
      {
        id: 'desktop',
        name: 'Desktop',
        width: 1280,
        height: 800,
        background: { $token: 'surface' },
      },
    ]);
  });

  it('the window class set, computed by width', () => {
    expect(spec.containerClasses).toEqual([
      {
        id: 'window',
        name: 'Window',
        by: 'width',
        classes: [
          { id: 'compact', name: 'Compact', below: 600 },
          { id: 'medium', name: 'Medium', below: 840 },
          { id: 'expanded', name: 'Expanded' },
        ],
      },
    ]);
  });

  it('accessibility: the root touch target and a role and a label on every interactive type', () => {
    expect((spec.accessibility as Json).touchTarget).toEqual({
      width: 24,
      height: 24,
      mode: 'visual',
      spacing: true,
    });
    const interactive: Record<string, string> = {
      button: 'button',
      'icon-button': 'button',
      'floating-action': 'button',
      link: 'link',
      'text-field': 'textbox',
      'search-field': 'searchbox',
      checkbox: 'checkbox',
      switch: 'switch',
      chip: 'option',
      'list-item': 'button',
    };
    for (const [id, role] of Object.entries(interactive)) {
      const a = typeOf(id).accessibility!;
      expect(a.role, id).toBe(role);
      expect(a.label?.fields.length, id).toBeGreaterThan(0);
    }
    expect(typeOf('nav-bar').accessibility?.role).toBe('navigation');
    expect(typeOf('progress').accessibility?.role).toBe('progressbar');
  });

  it('appliesIn: nav-bar in compact, floating-action in compact and medium', () => {
    expect(typeOf('nav-bar').appliesIn).toEqual({ window: ['compact'] });
    expect(typeOf('floating-action').appliesIn).toEqual({
      window: ['compact', 'medium'],
    });
    for (const type of typesOf(spec))
      if (type.id !== 'nav-bar' && type.id !== 'floating-action')
        expect(type.appliesIn, type.id).toBeUndefined();
  });

  it('codeOnly: the accessible name of icon-button and floating-action', () => {
    for (const id of ['icon-button', 'floating-action'])
      expect(typeOf(id).fields.find((f) => f.key === 'label')!.codeOnly).toBe(true);
  });

  it('the icon set: about twelve icons, all of them the options of the icon fields', () => {
    const icons = readJson(join(UI.dir, spec.icons as string));
    expect(Object.keys(icons.icons as Json)).toEqual(ICONS);
  });

  it('the link is 20 units high, on purpose', () => {
    const link = readJson(join(UI.dir, 'components/ui-link.json'));
    expect(link.sizing).toMatchObject({ height: 20 });
  });
});
