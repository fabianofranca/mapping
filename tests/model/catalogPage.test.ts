// `catalogPage` (stage #4351, CP2; decisions 3 to 9): the root key that chooses which sections the
// Catalog's component page shows, their order and the optional parts of its header. Kept as written
// and outside the version contract; the model gives the layout and the empty-section rule.
import { describe, expect, it } from 'vitest';
import {
  CATALOG_HEADER_PARTS,
  CATALOG_SECTIONS,
  SPEC_FORMAT_VERSION,
  SPEC_FORMAT_VERSIONS,
  catalogPageLayout,
  parseSpec,
  serializeSpec,
  specWarnings,
  type CatalogPageEntry,
} from '../../src/model';
import { diffSpecs } from '../../src/model/specVersions';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const N = 33;
const ONLY_N = `only allowed with formatVersion ${N}`;
const SECTION_IDS = 'doc, props, code, sources, gallery or playground';
const HEADER_IDS = 'id, description or notices';
const NOTES_N = 38;
const ONLY_NOTES = `only allowed with formatVersion ${NOTES_N}`;
const SECTION_IDS_NOTES = 'doc, notes, props, code, sources, gallery or playground';

function base(catalogPage?: unknown, formatVersion = N): Json {
  const spec: Json = {
    format: 'mapping-spec',
    formatVersion,
    id: 'ui',
    name: 'UI',
    version: 1,
    layers: [
      {
        id: 'controls',
        name: 'Controls',
        color: '#112233',
        annotationTypes: [{ id: 'button', name: 'Button', fields: [] }],
      },
    ],
  };
  if (catalogPage !== undefined) spec.catalogPage = catalogPage;
  return spec;
}

/** The problems of the specialization as `path: message` (empty when valid). */
function problems(catalogPage: unknown, formatVersion = N): string[] {
  const result = parseSpec(base(catalogPage, formatVersion));
  return result.ok ? [] : result.issues.map((i) => `${i.path}: ${i.message}`);
}

function parse(catalogPage?: unknown) {
  const result = parseSpec(base(catalogPage));
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.spec;
}

describe('the version', () => {
  it('is accepted, and the current format version is at least that one', () => {
    expect(SPEC_FORMAT_VERSION).toBeGreaterThanOrEqual(N);
    expect(SPEC_FORMAT_VERSIONS).toContain(N);
  });

  it('is only allowed from the new version', () => {
    expect(problems({ sections: ['doc'] }, N - 1)).toEqual([`catalogPage: ${ONLY_N}`]);
    expect(problems({ sections: ['doc'] }, 1)).toEqual([`catalogPage: ${ONLY_N}`]);
  });

  it('keeps every version below accepted without the key', () => {
    for (const v of SPEC_FORMAT_VERSIONS) {
      if (v === 16) continue; // 16 asks for a signature
      expect(problems(undefined, v).filter((p) => p.startsWith('catalogPage'))).toEqual(
        [],
      );
    }
  });
});

describe('valid', () => {
  it.each([
    ['sections', { sections: ['gallery', 'doc'] }],
    ['header', { header: ['notices'] }],
    ['both', { sections: ['gallery', 'doc'], header: ['id', 'notices'] }],
    ['an empty header', { header: [] }],
    [
      'all six sections of version 33',
      { sections: ['doc', 'props', 'code', 'sources', 'gallery', 'playground'] },
    ],
    ['all header parts in any order', { header: ['notices', 'description', 'id'] }],
  ])('accepts %s with no error and no warning', (_name, catalogPage) => {
    expect(problems(catalogPage)).toEqual([]);
    expect(specWarnings(parse(catalogPage))).toEqual([]);
  });

  it('accepts the spec without the key', () => {
    expect(problems(undefined)).toEqual([]);
  });
});

describe('errors (decision 5)', () => {
  it.each<[string, unknown, string[]]>([
    ['not an object', 'doc', ['catalogPage: must be an object']],
    ['a list', ['doc'], ['catalogPage: must be an object']],
    ['null', null, ['catalogPage: must be an object']],
    ['{}', {}, ['catalogPage: cannot be empty']],
    [
      'an unknown key',
      { sections: ['doc'], notes: true },
      ['catalogPage: unknown property: "notes"'],
    ],
    [
      'sections not a list',
      { sections: 'doc' },
      ['catalogPage.sections: must be a list of section ids'],
    ],
    [
      'sections is []',
      { sections: [] },
      ['catalogPage.sections: cannot be empty; remove the key or list at least one item'],
    ],
    [
      'a section that is not text',
      { sections: ['doc', 3] },
      ['catalogPage.sections[1]: must be text'],
    ],
    [
      'an object item (reserved for a later version)',
      { sections: [{ id: 'doc' }] },
      ['catalogPage.sections[0]: must be text'],
    ],
    [
      'an unknown section id',
      { sections: ['doc', 'wiki'] },
      [`catalogPage.sections[1]: section "wiki" is invalid; use ${SECTION_IDS}`],
    ],
    [
      'a repeated section id',
      { sections: ['doc', 'props', 'doc'] },
      ['catalogPage.sections[2]: section "doc" repeated'],
    ],
    [
      'header not a list',
      { header: 'id' },
      ['catalogPage.header: must be a list of header parts'],
    ],
    [
      'a header part that is not text',
      { header: [true] },
      ['catalogPage.header[0]: must be text'],
    ],
    [
      'an unknown header part',
      { header: ['id', 'name'] },
      [`catalogPage.header[1]: header part "name" is invalid; use ${HEADER_IDS}`],
    ],
    [
      'a repeated header part',
      { header: ['id', 'notices', 'id'] },
      ['catalogPage.header[2]: header part "id" repeated'],
    ],
  ])('%s', (_name, catalogPage, expected) => {
    expect(problems(catalogPage)).toEqual(expected);
  });

  it('gives the invalid-id error at [1] and the repeated error at [2] (acceptance)', () => {
    expect(problems({ sections: ['doc', 'wiki', 'doc'] })).toEqual([
      `catalogPage.sections[1]: section "wiki" is invalid; use ${SECTION_IDS}`,
      'catalogPage.sections[2]: section "doc" repeated',
    ]);
  });

  it('checks both lists in one pass', () => {
    expect(problems({ sections: ['x'], header: ['y'] })).toEqual([
      `catalogPage.sections[0]: section "x" is invalid; use ${SECTION_IDS}`,
      `catalogPage.header[0]: header part "y" is invalid; use ${HEADER_IDS}`,
    ]);
  });

  it('gives no warning for a section left out', () => {
    const spec = parse({ sections: ['gallery'] });
    expect(specWarnings(spec)).toEqual([]);
  });
});

describe('as written, outside the version contract', () => {
  const written = { sections: ['gallery', 'doc', 'props'], header: ['notices'] };

  it('keeps the key as written and writes it back unchanged', () => {
    const spec = parse(written);
    expect(spec.catalogPage).toEqual(written);
    const again = parseSpec(JSON.parse(serializeSpec(spec)));
    if (!again.ok) throw new Error('expected a valid specialization');
    expect(again.spec.catalogPage).toEqual(written);
  });

  it('diffSpecs reports nothing between a file with the key and one without it', () => {
    const without = parse();
    const withKey = parse(written);
    const changed = parse({ sections: ['doc'] });
    const none = diffSpecs(without, without);
    expect(diffSpecs(without, withKey)).toEqual(none);
    expect(diffSpecs(withKey, without)).toEqual(none);
    expect(diffSpecs(withKey, changed)).toEqual(none);
  });
});

describe('the table of section ids (decision 6)', () => {
  it('lists the seven ids in the default order, each with its first version', () => {
    expect(CATALOG_SECTIONS.map((s) => s.id)).toEqual([
      'doc',
      'notes',
      'props',
      'code',
      'sources',
      'gallery',
      'playground',
    ]);
    expect(
      CATALOG_SECTIONS.filter((s) => s.id !== 'notes').every((s) => s.since === N),
    ).toBe(true);
    expect(CATALOG_SECTIONS.find((s) => s.id === 'notes')?.since).toBe(NOTES_N);
    expect(CATALOG_HEADER_PARTS).toEqual(['id', 'description', 'notices']);
  });
});

// ---- the layout -------------------------------------------------------------------------------

const component = {} as NonNullable<CatalogPageEntry['component']>;

/** An entry with every section filled; each test empties what it wants to. */
function entry(over: Partial<CatalogPageEntry> = {}): CatalogPageEntry {
  return {
    component,
    docText: '# Doc',
    notesText: null,
    docExternal: null,
    fields: [{}] as unknown as CatalogPageEntry['fields'],
    code: [{}] as unknown as CatalogPageEntry['code'],
    sources: [{}] as unknown as CatalogPageEntry['sources'],
    examples: [{}] as unknown as CatalogPageEntry['examples'],
    ...over,
  };
}

const ALL_HEADER = { id: true, description: true, notices: true };
const DEFAULT_ORDER = ['doc', 'props', 'code', 'sources', 'gallery', 'playground'];

describe('catalogPageLayout (decision 7)', () => {
  it('with no key gives the default order and the three header parts', () => {
    expect(catalogPageLayout(parse(), entry())).toEqual({
      sections: DEFAULT_ORDER,
      header: ALL_HEADER,
      notesTitle: null,
    });
  });

  it('with no key gives the default order minus the empty sections', () => {
    const bare = entry({
      component: null,
      docText: null,
      fields: [],
      code: [],
      sources: [],
      examples: [],
    });
    expect(catalogPageLayout(parse(), bare).sections).toEqual([]);
    expect(catalogPageLayout(parse(), entry({ code: [], sources: [] })).sections).toEqual(
      ['doc', 'props', 'gallery', 'playground'],
    );
  });

  it('with sections gives the list order, minus the empty ones', () => {
    const spec = parse({ sections: ['gallery', 'doc', 'props', 'playground'] });
    expect(catalogPageLayout(spec, entry()).sections).toEqual([
      'gallery',
      'doc',
      'props',
      'playground',
    ]);
    expect(
      catalogPageLayout(spec, entry({ docText: null, fields: [] })).sections,
    ).toEqual(['gallery', 'playground']);
  });

  it('leaves a section out of the list out of the page', () => {
    const spec = parse({ sections: ['doc'] });
    expect(catalogPageLayout(spec, entry()).sections).toEqual(['doc']);
  });

  it('gives the header flags from the list', () => {
    const only = (header: string[]) =>
      catalogPageLayout(parse({ header }), entry()).header;
    expect(only(['notices'])).toEqual({ id: false, description: false, notices: true });
    expect(only(['description', 'id'])).toEqual({
      id: true,
      description: true,
      notices: false,
    });
    expect(only([])).toEqual({ id: false, description: false, notices: false });
  });

  it('keeps the header open when only sections is written, and the sections when only header is', () => {
    expect(catalogPageLayout(parse({ sections: ['doc'] }), entry()).header).toEqual(
      ALL_HEADER,
    );
    expect(catalogPageLayout(parse({ header: [] }), entry()).sections).toEqual(
      DEFAULT_ORDER,
    );
  });
});

describe('an empty section (decision 8)', () => {
  const sections = (over: Partial<CatalogPageEntry>) =>
    catalogPageLayout(parse(), entry(over)).sections;

  it('doc: no docText and no docExternal', () => {
    expect(sections({ docText: null })).not.toContain('doc');
    expect(sections({ docText: '' })).toContain('doc');
  });

  it('doc: an external document is never empty', () => {
    const docExternal = {
      repo: 'r',
      path: 'p.md',
      repoUrl: null,
      url: null,
    };
    expect(sections({ docText: null, docExternal })).toContain('doc');
  });

  it('props: no field', () => {
    expect(sections({ fields: [] })).not.toContain('props');
  });

  it('code: no code entry', () => {
    expect(sections({ code: [] })).not.toContain('code');
  });

  it('sources: no source group', () => {
    expect(sections({ sources: [] })).not.toContain('sources');
  });

  it('gallery: no component and no example', () => {
    expect(sections({ component: null, examples: [] })).not.toContain('gallery');
    expect(sections({ component: null })).toContain('gallery');
    expect(sections({ examples: [] })).toContain('gallery');
  });

  it('playground: no component, even with examples (the Gallery shows, the Playground does not)', () => {
    const result = sections({ component: null });
    expect(result).toContain('gallery');
    expect(result).not.toContain('playground');
  });
});

// ---- `notes` and `notesTitle` (stage #4355, FN1; decisions 1, 3 and 4) -------------------------------

describe('the notes section id and notesTitle (decisions 1 and 3)', () => {
  const at = (catalogPage: unknown, formatVersion = NOTES_N) =>
    problems(catalogPage, formatVersion);

  it.each([
    ['the notes id', { sections: ['notes', 'doc'] }],
    ['the notes id alone', { sections: ['notes'] }],
    [
      'notesTitle with notes in sections',
      { sections: ['notes'], notesTitle: 'Usage guide' },
    ],
    ['notesTitle alone', { notesTitle: 'Usage guide' }],
    [
      'notesTitle with notes left out of sections',
      { sections: ['doc'], notesTitle: 'Guide' },
    ],
    ['a notesTitle of 40 characters', { notesTitle: 'x'.repeat(40) }],
    ['a padded notesTitle', { notesTitle: '  Guide  ' }],
  ])('accepts %s at the new version, with no error and no warning', (_n, catalogPage) => {
    const result = parseSpec(base(catalogPage, NOTES_N));
    expect(result.ok).toBe(true);
    if (result.ok) expect(specWarnings(result.spec)).toEqual([]);
  });

  it('gates the notes id one version below, at the exact item', () => {
    expect(at({ sections: ['doc', 'notes'] }, NOTES_N - 1)).toEqual([
      `catalogPage.sections[1]: ${ONLY_NOTES}`,
    ]);
  });

  it('gates notesTitle one version below, at its own path', () => {
    expect(at({ notesTitle: 'Guide' }, NOTES_N - 1)).toEqual([
      `catalogPage.notesTitle: ${ONLY_NOTES}`,
    ]);
  });

  it('gives all the gates together (acceptance)', () => {
    expect(
      at({ sections: ['notes', 'doc'], notesTitle: 'Usage guide' }, NOTES_N - 1),
    ).toEqual([
      `catalogPage.sections[0]: ${ONLY_NOTES}`,
      `catalogPage.notesTitle: ${ONLY_NOTES}`,
    ]);
  });

  it.each<[string, unknown, string]>([
    ['not text', 5, 'must be text'],
    ['a list', ['a'], 'must be text'],
    ['empty', '', 'cannot be empty'],
    ['blank', '   ', 'cannot be empty'],
    ['41 characters', 'x'.repeat(41), 'at most 40 characters'],
    ['41 characters after padding', ` ${'x'.repeat(41)} `, 'at most 40 characters'],
  ])('notesTitle %s', (_n, notesTitle, message) => {
    expect(at({ notesTitle })).toEqual([`catalogPage.notesTitle: ${message}`]);
  });

  it('the invalid-id text lists notes from the new version on', () => {
    expect(at({ sections: ['wiki'] })).toEqual([
      `catalogPage.sections[0]: section "wiki" is invalid; use ${SECTION_IDS_NOTES}`,
    ]);
    expect(at({ sections: ['wiki'] }, NOTES_N - 1)).toEqual([
      `catalogPage.sections[0]: section "wiki" is invalid; use ${SECTION_IDS}`,
    ]);
  });

  it('keeps notesTitle as written and outside the version contract', () => {
    const written = { sections: ['notes', 'doc'], notesTitle: '  Guide  ' };
    const result = parseSpec(base(written, NOTES_N));
    if (!result.ok) throw new Error(JSON.stringify(result.issues));
    expect(result.spec.catalogPage).toEqual(written);
    const again = parseSpec(JSON.parse(serializeSpec(result.spec)));
    if (!again.ok) throw new Error('expected a valid specialization');
    expect(again.spec.catalogPage).toEqual(written);
    const plain = parseSpec(base(undefined, NOTES_N));
    if (!plain.ok) throw new Error('expected a valid specialization');
    expect(diffSpecs(plain.spec, result.spec)).toEqual(diffSpecs(plain.spec, plain.spec));
  });
});

describe('the layout with notes (decision 4)', () => {
  const parseN = (catalogPage?: unknown) => {
    const result = parseSpec(base(catalogPage, NOTES_N));
    if (!result.ok) throw new Error(JSON.stringify(result.issues));
    return result.spec;
  };
  const withNotes = entry({ notesText: '# Usage' });

  it('puts the notes right after the document in the default order', () => {
    expect(catalogPageLayout(parseN(), withNotes).sections).toEqual([
      'doc',
      'notes',
      'props',
      'code',
      'sources',
      'gallery',
      'playground',
    ]);
  });

  it('follows the list order when sections is written', () => {
    const spec = parseN({ sections: ['gallery', 'notes', 'doc'] });
    expect(catalogPageLayout(spec, withNotes).sections).toEqual([
      'gallery',
      'notes',
      'doc',
    ]);
  });

  it('leaves notes out of the page when the list leaves it out', () => {
    const spec = parseN({ sections: ['doc'] });
    expect(catalogPageLayout(spec, withNotes).sections).toEqual(['doc']);
  });

  it.each([
    ['no text (no notes key)', null],
    ['an empty text', ''],
    ['a blank text', '  \n\t '],
  ])('hides notes with %s', (_n, notesText) => {
    expect(catalogPageLayout(parseN(), entry({ notesText })).sections).not.toContain(
      'notes',
    );
  });

  it('shows a type whose file is missing as hidden (notesText null)', () => {
    const spec = parseN({ sections: ['notes', 'doc'] });
    expect(catalogPageLayout(spec, entry({ notesText: null })).sections).toEqual(['doc']);
  });

  it('gives notesTitle trimmed, and null without it', () => {
    expect(
      catalogPageLayout(parseN({ notesTitle: '  Usage guide ' }), withNotes).notesTitle,
    ).toBe('Usage guide');
    expect(
      catalogPageLayout(parseN({ sections: ['notes'] }), withNotes).notesTitle,
    ).toBeNull();
    expect(catalogPageLayout(parseN(), withNotes).notesTitle).toBeNull();
    expect(catalogPageLayout({}, withNotes).notesTitle).toBeNull();
  });

  it('an existing library with no notes sees no change', () => {
    expect(catalogPageLayout(parseN(), entry()).sections).toEqual(DEFAULT_ORDER);
  });
});
