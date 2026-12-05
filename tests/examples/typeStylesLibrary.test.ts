// Example library `type-styles` (stage #4147, TS9): validates with no error or warning, every example
// style draws with no `engine.*` warning, and the Tag reads `color`, `icon`, `variant` and `$style.name`.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildCatalog, drawEntry, findEntry } from '../../src/model/catalog';
import { approximateMeasurer } from '../../src/model/components/instantiate';
import { validateLibrary } from '../../src/model/library';

const ROOT = join(__dirname, '../../examples/libraries/type-styles');
const SPEC_FILE = 'type-styles.spec.json';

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

const spec = JSON.parse(files.find((f) => f.path === SPEC_FILE)!.text) as {
  layers: {
    annotationTypes: {
      id: string;
      styles: { name: string; values: Record<string, string> }[];
    }[];
  }[];
};
const tag = spec.layers[0]!.annotationTypes[0]!;

describe('example library type-styles', () => {
  it('has the specialization, the icons file, the component and its document', () => {
    expect(files.map((f) => f.path)).toEqual(
      [SPEC_FILE, 'icons/icons.json', 'components/tag.json', 'docs/tag.md'].sort(),
    );
  });

  it('validates with no error or warning on the three levels', () => {
    const report = validateLibrary({ files, specPath: SPEC_FILE });
    expect(report.errors).toEqual([]);
    expect(report.warnings).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.summary).toMatchObject({ level: 3, types: 1, components: 1, docs: 1 });
  });

  it('offers two example styles, each documented in the "Styles" section of the type document', () => {
    expect(tag.styles.map((s) => s.name)).toEqual(['Success', 'Warning']);
    const doc = files.find((f) => f.path === 'docs/tag.md')!.text;
    expect(doc).toMatch(/^## Styles$/m);
    for (const style of tag.styles) expect(doc).toContain(`**${style.name}:**`);
  });

  it('each example style draws with no `engine.*` warning and no unknown icon', () => {
    const entry = findEntry(buildCatalog(files), 'tag')!;
    expect(entry).toBeDefined();
    for (const style of tag.styles) {
      const drawing = drawEntry(
        entry,
        { label: 'Tag', ...style.values },
        approximateMeasurer,
      )!;
      expect(drawing, style.name).toBeDefined();
      expect(drawing.warnings, style.name).toEqual([]);
      const icon = drawing.root.children[0];
      expect(icon?.type, style.name).toBe('group');
    }
  });

  it('the component reads `color`, `icon`, `variant`, `label` and `$style.name`', () => {
    const text = files.find((f) => f.path === 'components/tag.json')!.text;
    for (const key of ['"color"', '"icon"', '"variant"', '"label"', '"$style.name"'])
      expect(text, key).toContain(key);
  });
});
