// Example library `composite-props` (stage #4557, OB8, decision 30): validates with no error or warning, every example
// and every preview draws with no `engine.*` warning, and the object values reach the drawing.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildCatalog, drawEntry, findEntry } from '../../src/model/catalog';
import type { FieldValues } from '../../src/model/components/componentFormat';
import { approximateMeasurer } from '../../src/model/components/instantiate';
import { validateLibrary, type LibraryFile } from '../../src/model/library';

const ROOT = join(__dirname, '../../examples/libraries/composite-props');
const SPEC_FILE = 'composite-props.spec.json';
const IMAGE = /\.(png|jpe?g|webp)$/i;

function listDisk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? listDisk(join(dir, e.name))
      : [relative(ROOT, join(dir, e.name)).split('\\').join('/')],
  );
}

// Images are read as bytes (the validator checks format, size and dimensions); the rest as text.
const files: LibraryFile[] = listDisk(ROOT)
  .sort()
  .map((path) =>
    IMAGE.test(path)
      ? { path, binary: true, bytes: new Uint8Array(readFileSync(join(ROOT, path))) }
      : { path, text: readFileSync(join(ROOT, path), 'utf8') },
  );

interface ExampleType {
  id: string;
  examples: { name: string; values: FieldValues }[];
}
const spec = JSON.parse(files.find((f) => f.path === SPEC_FILE)!.text!) as {
  formatVersion: number;
  layers: { annotationTypes: ExampleType[] }[];
};
const types = spec.layers[0]!.annotationTypes;

describe('example library composite-props', () => {
  it('has the specialization, two components, two documents, an icon set and an image', () => {
    expect(spec.formatVersion).toBe(35);
    expect(files.map((f) => f.path)).toEqual(
      [
        SPEC_FILE,
        'components/avatar.json',
        'components/product-list.json',
        'docs/avatar.md',
        'docs/product-list.md',
        'icons/icons.json',
        'images/avatar.png',
      ].sort(),
    );
  });

  it('validates with no error or warning', () => {
    const report = validateLibrary({ files, specPath: SPEC_FILE });
    expect(report.errors).toEqual([]);
    expect(report.warnings).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.summary).toMatchObject({ level: 3, types: 2, components: 2, docs: 2 });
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

  it('every preview draws with no warning, and the object values are drawn', () => {
    const catalog = buildCatalog(files);
    for (const type of types) {
      const entry = findEntry(catalog, type.id)!;
      const drawing = drawEntry(entry, {}, approximateMeasurer)!;
      expect(drawing.warnings, type.id).toEqual([]);
    }
    const list = drawEntry(
      findEntry(catalog, 'product-list')!,
      types.find((t) => t.id === 'product-list')!.examples[0]!.values,
      approximateMeasurer,
    )!;
    const json = JSON.stringify(list.root);
    for (const text of ['Lamp', 'Desk', '250', 'eur', 'In stock', 'On sale'])
      expect(json, text).toContain(text);
    const avatar = types.find((t) => t.id === 'avatar')!;
    const initial = drawEntry(
      findEntry(catalog, 'avatar')!,
      avatar.examples[0]!.values,
      approximateMeasurer,
    )!;
    expect(JSON.stringify(initial.root)).toContain('AB');
  });
});
