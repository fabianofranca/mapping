// The `catalog-page` fixture (stage #4351, CP3, decision 15): it validates, it is at the current
// specialization formatVersion and `catalogPageLayout` gives the sections each type shows.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildCatalog, catalogPageLayout } from '../../src/model';
import { catalogPageFiles } from '../support/catalogPageFixture';
import { validateLibrary } from '../../src/model/library';
import { SPEC_FORMAT_VERSION } from '../../src/model/spec';

const DIR = 'tests/fixtures/catalog-page';
const read = (path: string): string => readFileSync(join(DIR, path), 'utf8');

describe('the catalog-page fixture', () => {
  it('validates with no error and the exact warnings, four types', () => {
    const report = validateLibrary({ files: catalogPageFiles() });
    expect(report.errors).toEqual([]);
    // The three types with no `code` are deliberate (they are what the page hides) and the
    // platform has no `repo`.
    expect(report.warnings.map((w) => [w.code, w.path])).toEqual([
      ['versions.typeWithoutCode', 'layers[0].annotationTypes[1]'],
      ['versions.typeWithoutCode', 'layers[0].annotationTypes[2]'],
      ['versions.typeWithoutCode', 'layers[0].annotationTypes[3]'],
      ['versions.pathWithoutRepo', 'platforms[0]'],
    ]);
    expect(report.ok).toBe(true);
    expect(report.summary.types).toBe(4);
  });

  it('is at the current specialization formatVersion', () => {
    expect(JSON.parse(read('catalog-page.spec.json')).formatVersion).toBe(
      SPEC_FORMAT_VERSION,
    );
  });

  function layouts(withoutKey: boolean) {
    const catalog = buildCatalog(
      catalogPageFiles(withoutKey).map((f) => ({ path: f.path, text: f.text })),
      { proofs: false },
    );
    return Object.fromEntries(
      catalog.layers
        .flatMap((l) => l.entries)
        .map((e) => [e.type.id, catalogPageLayout(catalog.spec ?? {}, e)]),
    );
  }

  it('the layout of each type, with catalogPage', () => {
    const by = layouts(false);
    const noticesOnly = { id: false, description: false, notices: true };
    expect(by.card!.sections).toEqual(['gallery', 'doc', 'props', 'playground']);
    expect(by.card!.header).toEqual(noticesOnly);
    expect(by.chip!.sections).toEqual(['gallery', 'props', 'playground']);
    expect(by.bare!.sections).toEqual([]);
    expect(by['text-block']!.sections).toEqual(['doc', 'props']);
  });

  it('without catalogPage: today’s order minus the empty sections, with the whole header', () => {
    const by = layouts(true);
    const all = { id: true, description: true, notices: true };
    expect(by.card!.sections).toEqual([
      'doc',
      'props',
      'code',
      'sources',
      'gallery',
      'playground',
    ]);
    expect(by.card!.header).toEqual(all);
    expect(by.chip!.sections).toEqual(['props', 'gallery', 'playground']);
    expect(by.bare!.sections).toEqual([]);
    expect(by['text-block']!.sections).toEqual(['doc', 'props']);
  });
});
