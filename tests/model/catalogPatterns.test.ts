import { describe, expect, it } from 'vitest';
import { buildCatalog } from '../../src/model/catalog';
import {
  SCREEN_LIBRARIES,
  libraryFiles,
  type ScreenLibrary,
} from '../support/screenLibraries';

// The Catalog's screen patterns (stage #3658, phase A1, decision 13): `buildCatalog` lists the library's
// `patterns` in file order, each with the entry as written, the pattern file read, the first problem when the
// file does not load and the document's text.

const UI = SCREEN_LIBRARIES.find((l) => l.id === 'ui') as ScreenLibrary;
const BLOCKS = SCREEN_LIBRARIES.find((l) => l.id === 'blocks') as ScreenLibrary;

const PATH = 'patterns/ui-team-list.json';

/** The `ui` package with the text of one file replaced (or the file taken out with `null`). */
function uiFiles(path: string, text: string | null) {
  return libraryFiles(UI).flatMap((file) =>
    file.path !== path ? [file] : text === null ? [] : [{ path, text }],
  );
}

describe('buildCatalog: the patterns of a library', () => {
  const catalog = buildCatalog(libraryFiles(UI), { proofs: false });

  it('lists the patterns in the order of the specialization', () => {
    expect(catalog.patterns.map((p) => p.pattern.id)).toEqual([
      'team-list',
      'team-list-wide',
    ]);
  });

  it('carries the entry as written, with the `when` text and `appliesIn`', () => {
    const [first] = catalog.patterns;
    expect(first?.pattern.name).toBe('Team list');
    expect(first?.pattern.when).toMatch(/lists the members of a team/);
    expect(first?.pattern.appliesIn).toEqual({ window: ['compact', 'medium'] });
  });

  it('reads each file: the tree and its states', () => {
    const [first, second] = catalog.patterns;
    expect(first?.file?.tree.type).toBe('ui/screen');
    expect(first?.file?.states.length).toBeGreaterThan(0);
    expect(second?.file).not.toBeNull();
    expect(first?.problem).toBeUndefined();
  });

  it('carries the text of the document', () => {
    const [first] = catalog.patterns;
    expect(first?.docText).toMatch(/\S/);
  });
});

describe('buildCatalog: a pattern that does not load', () => {
  it('keeps the entry with the first problem and no file, and the others stay', () => {
    const catalog = buildCatalog(uiFiles(PATH, '{ "tree": '), { proofs: false });
    const [broken, other] = catalog.patterns;
    expect(broken?.pattern.id).toBe('team-list');
    expect(broken?.file).toBeNull();
    expect(broken?.problem?.text).toMatch(/invalid JSON/);
    expect(other?.file).not.toBeNull();
    expect(other?.problem).toBeUndefined();
  });

  it('says the file is missing when the package does not have it', () => {
    const catalog = buildCatalog(uiFiles(PATH, null), { proofs: false });
    const [missing, other] = catalog.patterns;
    expect(missing?.file).toBeNull();
    expect(missing?.problem?.code).toBe('catalog.fileMissing');
    expect(other?.file).not.toBeNull();
  });

  it('has no document text without the document file', () => {
    const catalog = buildCatalog(uiFiles('patterns/ui-team-list.md', null), {
      proofs: false,
    });
    expect(catalog.patterns[0]?.docText).toBeNull();
    expect(catalog.patterns[0]?.file).not.toBeNull();
  });
});

describe('buildCatalog: a library without patterns', () => {
  it('gives an empty list', () => {
    const catalog = buildCatalog(libraryFiles(BLOCKS), { proofs: false });
    expect(catalog.patterns).toEqual([]);
  });

  it('gives an empty list when there is no specialization', () => {
    expect(buildCatalog([], { proofs: false }).patterns).toEqual([]);
  });
});
