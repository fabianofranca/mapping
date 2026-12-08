// Example library `nested-lists` (stage #4119, NT8, decision 29): validates with no error or warning, every example and
// every preview draws with no `engine.*` warning, and the nested rows reach the drawing at every level.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildCatalog, drawEntry, findEntry } from '../../src/model/catalog';
import type { FieldValues } from '../../src/model/components/componentFormat';
import { approximateMeasurer } from '../../src/model/components/instantiate';
import { validateLibrary } from '../../src/model/library';
import { parseSpec } from '../../src/model';

const ROOT = join(__dirname, '../../examples/libraries/nested-lists');
const SPEC_FILE = 'nested-lists.spec.json';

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

interface ExampleType {
  id: string;
  examples: { name: string; values: FieldValues }[];
}
const spec = JSON.parse(files.find((f) => f.path === SPEC_FILE)!.text) as {
  formatVersion: number;
  layers: { annotationTypes: ExampleType[] }[];
};
const types = spec.layers[0]!.annotationTypes;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>;

describe('example library nested-lists', () => {
  it('has the specialization, three components and three documents', () => {
    expect(spec.formatVersion).toBe(34);
    expect(files.map((f) => f.path)).toEqual(
      [
        SPEC_FILE,
        'components/menu.json',
        'components/option-dots.json',
        'components/variations.json',
        'docs/menu.md',
        'docs/option-dots.md',
        'docs/variations.md',
      ].sort(),
    );
  });

  it('validates with no error or warning on the three levels', () => {
    const report = validateLibrary({ files, specPath: SPEC_FILE });
    expect(report.errors).toEqual([]);
    expect(report.warnings).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.summary).toMatchObject({ level: 3, types: 3, components: 3, docs: 3 });
  });

  it('every example draws with no `engine.*` warning', () => {
    const catalog = buildCatalog(files);
    for (const type of types) {
      const entry = findEntry(catalog, type.id)!;
      expect(entry, type.id).toBeDefined();
      for (const example of type.examples) {
        const drawing = drawEntry(entry, example.values, approximateMeasurer)!;
        expect(drawing, `${type.id} ${example.name}`).toBeDefined();
        expect(drawing.warnings, `${type.id} ${example.name}`).toEqual([]);
      }
    }
  });

  it('every preview draws with no warning, and the nested rows are drawn', () => {
    const catalog = buildCatalog(files);
    for (const type of types) {
      const entry = findEntry(catalog, type.id)!;
      const drawing = drawEntry(entry, {}, approximateMeasurer)!;
      expect(drawing.warnings, type.id).toEqual([]);
    }
    const menu = drawEntry(
      findEntry(catalog, 'menu')!,
      types.find((t) => t.id === 'menu')!.examples[0]!.values,
      approximateMeasurer,
    )!;
    const json = JSON.stringify(menu.root);
    for (const label of ['Account', 'Profile', 'Photo', 'Password', 'Push'])
      expect(json, label).toContain(label);
  });

  it('a migration that renames a nested column cites a column that existed in the previous version', () => {
    const parsed = parseSpec(JSON.parse(files.find((f) => f.path === SPEC_FILE)!.text));
    if (!parsed.ok) throw new Error(parsed.errors.join('; '));
    // Version 2: `variations.options.state` becomes `status` in the type, its example and the component that reads it.
    const next = JSON.parse(files.find((f) => f.path === SPEC_FILE)!.text) as Json;
    next.version = 2;
    const variations = next.layers[0].annotationTypes[0];
    variations.fields[1].columns[2].columns[1].key = 'status';
    for (const section of variations.examples[0].values.variations)
      for (const option of section.options) {
        option.status = option.state;
        delete option.state;
      }
    next.migrations = [
      {
        from: 1,
        to: 2,
        steps: [
          {
            op: 'rename-field',
            type: 'variations',
            from: 'variations.options.state',
            to: 'variations.options.status',
          },
        ],
      },
    ];
    const component = JSON.parse(
      files.find((f) => f.path === 'components/variations.json')!.text,
    ) as Json;
    for (const section of component.preview.variations)
      for (const option of section.options) {
        option.status = option.state;
        delete option.state;
      }
    const opacity = component.template.opacity;
    const renamed = JSON.parse(
      JSON.stringify(component).replaceAll('"$switch":"state"', '"$switch":"status"'),
    ) as Json;
    renamed.template.opacity = opacity;
    const report = validateLibrary({
      files: files.map((f) => {
        if (f.path === SPEC_FILE) return { path: f.path, text: JSON.stringify(next) };
        if (f.path === 'components/variations.json')
          return { path: f.path, text: JSON.stringify(renamed) };
        return f;
      }),
      specPath: SPEC_FILE,
      previous: parsed.spec,
    });
    expect(report.errors).toEqual([]);
    expect(report.warnings).toEqual([]);
  });
});
