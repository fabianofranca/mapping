// Kotlin library (`libraries/kotlin/`, ready to use and applied by the person): eleven declaration types (class,
// object and interface), each with a component and a document; the properties are reference targets.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { validateLibrary } from '../../src/model/library';
import { parseSpecText } from '../../src/model/spec';
import { buildCatalog, drawEntry, findEntry } from '../../src/model/catalog';
import { approximateMeasurer } from '../../src/model/components/instantiate';
import type { SceneNode } from '../../src/model/components/scene';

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
      types: 11,
      components: 11,
      docs: 12,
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

  it('the specialization is formatVersion 21 with two layers and the properties as targets', () => {
    const parsed = parseSpecText(text(SPEC_FILE));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.spec).toMatchObject({ formatVersion: 21, id: 'kotlin', version: 4 });
    expect(parsed.spec.documents).toEqual([
      { id: 'conventions', name: 'Conventions', doc: 'docs/conventions.md' },
    ]);
    expect(parsed.spec.layers.map((l) => l.id)).toEqual([
      'kotlin-classes',
      'kotlin-interfaces',
    ]);
    expect(parsed.spec.layers[0]?.annotationTypes.map((t) => t.id)).toEqual(CLASS_TYPES);
    expect(parsed.spec.layers[1]?.annotationTypes.map((t) => t.id)).toEqual(
      INTERFACE_TYPES,
    );
    for (const layer of parsed.spec.layers) {
      for (const type of layer.annotationTypes) {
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
      expect(entry?.component?.formatVersion).toBe(2);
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

  it('class inner and open has the stereotype «inner open class»', () => {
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
    expect(texts.some((t) => t.includes('«inner open class»'))).toBe(true);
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
