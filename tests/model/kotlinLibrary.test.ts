// Kotlin library (`libraries/kotlin/`, ready to use and applied by the person): eleven declaration types (class,
// object and interface), each with a component and a document; the properties are reference targets. The
// Relation arrow type (version 6) has no component.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { validateLibrary } from '../../src/model/library';
import { parseSpecText } from '../../src/model/spec';
import { buildCatalog, drawEntry, findEntry } from '../../src/model/catalog';
import { approximateMeasurer } from '../../src/model/components/instantiate';
import { walk, type SceneNode } from '../../src/model/components/scene';
import type { FieldValues } from '../../src/model/components/componentFormat';
import {
  addTableRow,
  addTypedAnnotation,
  arrowLook,
  createArrow,
  diffSpecs,
  layoutAfterOperation,
  loadSpecComponents,
  setFieldValue,
  setProjectDrawingAxis,
  setTableCell,
  type ComponentCatalog,
  type Project,
} from '../../src/model';
import {
  ANNOTATION_IDS,
  loadKotlinSpec,
  packageTexts,
  project,
} from '../e2e/suggestionsKotlinFixture';

const ROOT = join(__dirname, '../../libraries/kotlin');
const SPEC_FILE = 'kotlin.spec.json';

const CLASS_TYPES = [
  'class',
  'data-class',
  'sealed-class',
  'enum-class',
  'value-class',
  'annotation-class',
  'object',
  'data-object',
];
const INTERFACE_TYPES = ['interface', 'sealed-interface', 'fun-interface'];
const ALL_TYPES = [...CLASS_TYPES, ...INTERFACE_TYPES];
const KOTLIN_SUGGESTIONS = [
  ...['String', 'Int', 'Long', 'Boolean', 'Double', 'Float', 'Short', 'Byte', 'Char'],
  ...['UInt', 'ULong', 'UShort', 'UByte', 'Any', 'Unit', 'Nothing', 'List'],
  ...['MutableList', 'Set', 'MutableSet', 'Map', 'MutableMap', 'Array', 'Pair'],
];

function listDisk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? listDisk(join(dir, e.name))
      : [relative(ROOT, join(dir, e.name)).split('\\').join('/')],
  );
}

const files = listDisk(ROOT)
  .sort()
  .map((path) => ({ path, text: readFileSync(join(ROOT, path), 'utf8') }));
const text = (path: string): string => files.find((f) => f.path === path)?.text ?? '';

describe('Kotlin library', () => {
  it('has the specialization, one component and one document per type', () => {
    expect(files.map((f) => f.path)).toEqual(
      [
        SPEC_FILE,
        ...ALL_TYPES.map((id) => `components/${id}.json`),
        ...ALL_TYPES.map((id) => `docs/${id}.md`),
        'docs/conventions.md',
        'docs/relation.md',
      ].sort(),
    );
  });

  it('validates without error on the three levels and without warning', () => {
    const report = validateLibrary({ files, specPath: SPEC_FILE });
    expect(report.errors).toEqual([]);
    expect(report.warnings).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.summary).toMatchObject({
      level: 3,
      types: 12,
      components: 11,
      docs: 13,
    });
  });

  it('conventions explains the mapping of declarations, the ref fields and how an agent reads them', () => {
    const body = text('docs/conventions.md');
    expect(body.length).toBeGreaterThan(500);
    for (const needle of [
      '`kotlin-type`',
      '`kotlin-property`',
      '`data-field`',
      'Declared in',
      'Supertypes',
      'Mapped type',
      '`refs`',
      '`backlinks`',
    ])
      expect(body, needle).toContain(needle);
    const readme = readFileSync(join(__dirname, '../../libraries/README.md'), 'utf8');
    expect(readme).toContain('kotlin/docs/conventions.md');
  });

  it('the specialization is formatVersion 40, version 6, with two layers and the properties as targets', () => {
    const parsed = parseSpecText(text(SPEC_FILE));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.spec).toMatchObject({ formatVersion: 40, id: 'kotlin', version: 6 });
    expect(parsed.spec.documents).toEqual([
      { id: 'conventions', name: 'Conventions', doc: 'docs/conventions.md' },
    ]);
    expect(parsed.spec.layers.map((l) => l.id)).toEqual([
      'kotlin-classes',
      'kotlin-interfaces',
    ]);
    expect(parsed.spec.layers[0]?.annotationTypes.map((t) => t.id)).toEqual([
      ...CLASS_TYPES,
      'relation',
    ]);
    expect(parsed.spec.layers[1]?.annotationTypes.map((t) => t.id)).toEqual(
      INTERFACE_TYPES,
    );
    for (const layer of parsed.spec.layers) {
      for (const type of layer.annotationTypes) {
        if (type.id === 'relation') continue;
        const props = type.fields.find((f) => f.key === 'properties');
        expect(props?.type).toBe('table');
        expect(props).toMatchObject({ rowLabel: 'name' });
        expect(props?.tags).toContain('data-field');
        const name = type.fields.find((f) => f.key === 'name');
        expect(name?.tags).toContain('kotlin-type');
        expect(type.labelField).toBe('name');
        const outer = type.fields.find((f) => f.key === 'outer');
        expect(outer?.type).toBe('ref');
        expect(outer?.type === 'ref' && outer.accepts?.tags).toEqual(['kotlin-type']);
      }
    }
  });

  it.each(ALL_TYPES)(
    '%s draws the preview without warning, with the name among the texts',
    (id) => {
      const catalog = buildCatalog(files);
      expect(catalog.report.errors).toEqual([]);
      const entry = findEntry(catalog, id);
      expect(entry?.component?.formatVersion).toBe(4);
      const values = entry?.previewValues ?? {};
      const drawing = drawEntry(entry!, values, approximateMeasurer);
      expect(drawing?.warnings).toEqual([]);
      const texts: string[] = [];
      const visit = (node: SceneNode): void => {
        if (node.type === 'text') texts.push(node.text);
        if (node.type === 'frame') node.children.forEach(visit);
      };
      if (drawing) visit(drawing.root);
      expect(texts.some((t) => t.startsWith(String(values.name)))).toBe(true);
    },
  );

  it('class inner and open has the kind chip `inner open class`', () => {
    const catalog = buildCatalog(files);
    const entry = findEntry(catalog, 'class');
    // pt-BR kept: `inner` option value of the Kotlin library spec (libraries/kotlin/kotlin.spec.json)
    const values = { ...entry?.previewValues, inner: 'sim', modality: 'open' };
    const drawing = drawEntry(entry!, values, approximateMeasurer);
    const texts: string[] = [];
    const visit = (node: SceneNode): void => {
      if (node.type === 'text') texts.push(node.text);
      if (node.type === 'frame') node.children.forEach(visit);
    };
    if (drawing) visit(drawing.root);
    expect(texts.some((t) => t.includes('inner open class'))).toBe(true);
  });

  it('Properties › Type and Functions › Return have the fixed list of suggestions; Supertypes › Type does not', () => {
    const parsed = parseSpecText(text(SPEC_FILE));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const suggestionsOf = (
      fields: readonly { key: string; columns?: readonly unknown[] }[],
      table: string,
      column: string,
    ): unknown => {
      const f = fields.find((x) => x.key === table);
      const cols = (f?.columns ?? []) as { key: string; suggestions?: string[] }[];
      return cols.find((c) => c.key === column)?.suggestions;
    };
    let checked = 0;
    for (const layer of parsed.spec.layers) {
      for (const type of layer.annotationTypes) {
        if (type.id === 'relation') continue;
        expect(suggestionsOf(type.fields, 'properties', 'type'), type.id).toEqual(
          KOTLIN_SUGGESTIONS,
        );
        if (type.fields.some((f) => f.key === 'functions')) {
          expect(suggestionsOf(type.fields, 'functions', 'returnType'), type.id).toEqual(
            KOTLIN_SUGGESTIONS,
          );
        }
        expect(suggestionsOf(type.fields, 'supertypes', 'type'), type.id).toBeUndefined();
        checked += 1;
      }
    }
    expect(checked).toBe(ALL_TYPES.length);
  });

  it('Properties › Type and Supertypes › Type have linkedRef typeRef; Functions › Return does not', () => {
    const parsed = parseSpecText(text(SPEC_FILE));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const linkedOf = (
      fields: readonly { key: string; columns?: readonly unknown[] }[],
      table: string,
      column: string,
    ): string | undefined => {
      const f = fields.find((x) => x.key === table);
      const cols = (f?.columns ?? []) as { key: string; linkedRef?: string }[];
      return cols.find((c) => c.key === column)?.linkedRef;
    };
    for (const layer of parsed.spec.layers) {
      for (const type of layer.annotationTypes) {
        if (type.id === 'relation') continue;
        expect(linkedOf(type.fields, 'properties', 'type'), type.id).toBe('typeRef');
        if (type.fields.some((f) => f.key === 'supertypes')) {
          expect(linkedOf(type.fields, 'supertypes', 'type'), type.id).toBe('typeRef');
        }
        if (type.fields.some((f) => f.key === 'functions')) {
          expect(
            linkedOf(type.fields, 'functions', 'returnType'),
            type.id,
          ).toBeUndefined();
        }
      }
    }
  });
});

const MODES = ['light', 'dark'] as const;
const TOKEN_NAMES = [
  'surface',
  'card',
  'card-border',
  'ink',
  'body',
  'muted',
  'soft',
  'divider',
  'footer',
  'accent-class',
  'accent-interface',
  'shadow',
];
// The accents of decision 7 and the card fill of decision 2, per drawing mode.
const ACCENT = {
  class: { light: '#7F52FF', dark: '#A98BFF' },
  interface: { light: '#E5484D', dark: '#FF7378' },
} as const;
const CARD = { light: '#FFFFFF', dark: '#151B27' } as const;

function drawIn(id: string, mode: string, values?: FieldValues) {
  const entry = findEntry(buildCatalog(files), id);
  const drawing = drawEntry(
    entry!,
    { ...entry?.previewValues, ...values },
    approximateMeasurer,
    undefined,
    mode,
  );
  if (drawing === null) throw new Error(`${id} did not draw`);
  const nodes = [...walk(drawing.root)];
  return {
    drawing,
    nodes,
    texts: nodes.flatMap((n) => (n.type === 'text' ? [n.text] : [])),
  };
}
const solid = (node: SceneNode | undefined): string | undefined => {
  const paint = node?.fills[0];
  return paint?.type === 'solid' ? paint.color.toUpperCase() : undefined;
};

describe('Kotlin library: the modern cards', () => {
  it('declares the light and dark modes and exactly the 12 tokens', () => {
    const parsed = parseSpecText(text(SPEC_FILE));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.spec.version).toBe(6);
    expect(parsed.spec.tokens?.modes).toEqual(['light', 'dark']);
    expect(Object.keys(parsed.spec.tokens?.values ?? {}).sort()).toEqual(
      [...TOKEN_NAMES].sort(),
    );
  });

  it.each(ALL_TYPES.flatMap((id) => MODES.map((mode) => [id, mode] as const)))(
    '%s draws the preview in %s with no warning',
    (id, mode) => {
      expect(drawIn(id, mode).drawing.warnings).toEqual([]);
    },
  );

  it.each(ALL_TYPES.flatMap((id) => MODES.map((mode) => [id, mode] as const)))(
    '%s in %s: the card fill and the accent bar come from the tokens',
    (id, mode) => {
      const { drawing, nodes } = drawIn(id, mode);
      expect(solid(drawing.root)).toBe(CARD[mode]);
      const accent = INTERFACE_TYPES.includes(id) ? 'interface' : 'class';
      expect(solid(nodes.find((n) => n.name === 'accent'))).toBe(ACCENT[accent][mode]);
    },
  );

  it('the card has a two-layer shadow', () => {
    expect(drawIn('data-class', 'light').drawing.root.effects).toHaveLength(2);
  });

  it('a property row without a Type draws `val active` and no trailing colon', () => {
    const { texts } = drawIn('data-class', 'light', {
      properties: [{ name: 'active', mutability: 'val', type: null }],
    });
    expect(texts).toContain('val active');
    expect(texts.filter((t) => t.endsWith(': '))).toEqual([]);
    expect(texts.filter((t) => t.endsWith(':'))).toEqual([]);
  });

  it('the components carry no color, font family or radius literal', () => {
    const offenders: string[] = [];
    const visit = (value: unknown, where: string): void => {
      if (Array.isArray(value)) value.forEach((v, i) => visit(v, `${where}[${i}]`));
      else if (value !== null && typeof value === 'object')
        for (const [k, v] of Object.entries(value)) {
          if (k === 'family' && typeof v === 'string') offenders.push(`${where}.${k}`);
          visit(v, `${where}.${k}`);
        }
      else if (typeof value === 'string' && /^#[0-9a-f]{3,8}$/i.test(value))
        offenders.push(`${where} = ${value}`);
    };
    for (const id of ALL_TYPES) {
      const json = JSON.parse(text(`components/${id}.json`)) as { template: unknown };
      visit(json.template, id);
    }
    expect(offenders).toEqual([]);
  });

  it('a card stays 240 wide after a value edit and grows taller with a property row', () => {
    const spec = loadKotlinSpec();
    const texts = packageTexts();
    const catalog: ComponentCatalog = new Map([
      [
        spec.id,
        loadSpecComponents(
          spec,
          `specs/${spec.id}/kotlin.spec.json`,
          spec.version,
          (path) => texts.get(path.replace(`specs/${spec.id}/`, '')),
        ),
      ],
    ]);
    const before = project();
    const user = (p: typeof before) => p.markings.find((m) => m.id === 'M_USER')!.rect;
    const edited = setFieldValue(before, ANNOTATION_IDS.user, 'name', 'UserProfile');
    const laid = layoutAfterOperation(before, edited, catalog, approximateMeasurer);
    expect(user(laid.project).width).toBe(240);
    let more = addTableRow(laid.project, ANNOTATION_IDS.user, 'properties', 'u-extra');
    more = setTableCell(more, ANNOTATION_IDS.user, 'properties', 'u-extra', 'name', 'x');
    const taller = layoutAfterOperation(laid.project, more, catalog, approximateMeasurer);
    expect(user(taller.project).width).toBe(240);
    expect(user(taller.project).height).toBeGreaterThan(user(laid.project).height);
  });
});

// The Relation arrow type (delivery #4300, A3; decisions 14 and 15): one type for the six kinds of relation between
// two declarations, drawn by the look of its `kind`.
const KINDS = [
  'extends',
  'implements',
  'composition',
  'aggregation',
  'association',
  'dependency',
] as const;
const MUTED = { light: '#64748B', dark: '#94A3B8' } as const;
const RELATION_LOOKS = {
  extends: ['solid', 'none', 'hollow-triangle', 'interface'],
  implements: ['dashed', 'none', 'hollow-triangle', 'interface'],
  composition: ['solid', 'diamond', 'open-arrow', 'class'],
  aggregation: ['solid', 'hollow-diamond', 'open-arrow', 'class'],
  association: ['solid', 'dot', 'open-arrow', 'muted'],
  dependency: ['dashed', 'dot', 'open-arrow', 'muted'],
} as const;

function colorOf(token: 'interface' | 'class' | 'muted', mode: 'light' | 'dark'): string {
  return token === 'muted' ? MUTED[mode] : ACCENT[token][mode];
}

/** The project of the example with an arrow from the user to the address, carrying a Relation of `kind`. */
function relationProject(kind: string | null): Project {
  let p = createArrow(project(), { id: 'AR1', from: 'M_USER', to: 'M_ADDRESS' });
  const layer = p.layers.find(
    (l) => l.spec?.specId === 'kotlin' && l.spec.layerId === 'kotlin-classes',
  );
  p = addTypedAnnotation(p, {
    id: 'REL1',
    markingId: 'AR1',
    layerId: layer!.id,
    type: { specId: 'kotlin', typeId: 'relation' },
  });
  return kind === null ? p : setFieldValue(p, 'REL1', 'kind', kind);
}

describe('Kotlin library: the Relation arrow type', () => {
  const relation = () => {
    const parsed = parseSpecText(text(SPEC_FILE));
    if (!parsed.ok) throw new Error('kotlin.spec.json does not parse');
    const type = parsed.spec.layers
      .flatMap((l) => l.annotationTypes)
      .find((t) => t.id === 'relation');
    if (type === undefined) throw new Error('no relation type');
    return { spec: parsed.spec, type };
  };

  it('lists docs/relation.md in the package and the type points to it', () => {
    expect(files.map((f) => f.path)).toContain('docs/relation.md');
    expect(relation().type).toMatchObject({
      name: 'Relation',
      doc: 'docs/relation.md',
    });
  });

  it('applies only to arrows, has no component and one required `kind` with the six options', () => {
    const { type } = relation();
    expect(type.appliesTo).toEqual(['arrow']);
    expect(type.component).toBeUndefined();
    expect(type.fields.map((f) => f.key)).toEqual(['kind']);
    const kind = type.fields[0];
    expect(kind).toMatchObject({ label: 'Kind', type: 'enum', required: true });
    expect(kind?.type === 'enum' && kind.options).toEqual([...KINDS]);
    expect(kind?.type === 'enum' && kind.default).toBeFalsy();
    expect(kind?.description?.length).toBeGreaterThan(100);
    for (const k of KINDS) expect(kind?.description, k).toContain(k);
  });

  it('the base look is a solid muted open arrow', () => {
    expect(relation().type.arrows).toMatchObject({
      line: 'solid',
      end: 'open-arrow',
      color: { $token: 'muted' },
    });
  });

  it.each(KINDS.flatMap((k) => MODES.map((mode) => [k, mode] as const)))(
    'an arrow with the kind %s draws the look of its kind in %s',
    (kind, mode) => {
      const [line, start, end, token] = RELATION_LOOKS[kind];
      let p = relationProject(kind);
      p = setProjectDrawingAxis(p, 'mode', mode);
      const arrow = p.arrows.find((a) => a.id === 'AR1')!;
      expect(arrowLook(p, arrow)).toEqual({
        line,
        start,
        end,
        color: colorOf(token, mode),
      });
    },
  );

  it('an arrow whose kind is still empty draws the base look', () => {
    const p = relationProject(null);
    const arrow = p.arrows.find((a) => a.id === 'AR1')!;
    expect(arrowLook(p, arrow)).toEqual({
      line: 'solid',
      start: 'none',
      end: 'open-arrow',
      color: MUTED.light,
    });
  });

  it('the update from version 5 only adds the type', () => {
    const { spec } = relation();
    const previous = {
      ...spec,
      version: 5,
      layers: spec.layers.map((layer) => ({
        ...layer,
        annotationTypes: layer.annotationTypes.filter((t) => t.id !== 'relation'),
      })),
    };
    const changes = diffSpecs(previous, spec);
    expect(changes.map((c) => [c.kind, c.code, c.typeId])).toEqual([
      ['additive', 'added-type', 'relation'],
    ]);
  });

  it('docs/relation.md teaches the six kinds, the direction and the naming of the label', () => {
    const body = text('docs/relation.md');
    for (const needle of [
      ...KINDS.map((k) => `\`${k}\``),
      'hollow-triangle',
      '`items · 1..*`',
      '`players · 0..*`',
      '`customer · 1`',
      '`uses`',
      '`from`',
    ])
      expect(body, needle).toContain(needle);
    expect(body).toContain('```kotlin');
  });

  it('conventions has a Relations section: the kind is a choice and the typeRef only hints', () => {
    const body = text('docs/conventions.md');
    expect(body).toContain('## Relations');
    for (const needle of [
      'composition',
      'aggregation',
      'hint',
      'create_arrow',
      '`supertypes`',
      '`typeRef`',
    ])
      expect(body, needle).toContain(needle);
  });
});
