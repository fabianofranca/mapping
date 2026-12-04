import {
  addComponentMarking,
  addContainer,
  applySpecialization,
  approximateMeasurer,
  loadSpecComponents,
  parseSpec,
  type ComponentCatalog,
  type Project,
  type Rect,
  type TextMeasurer,
} from '../../src/model';
import type { SpecComponents } from '../../src/model/componentCatalog';
import { emptyProject } from '../model/fixtures';

// Two libraries that read each other's inputs (stage #2966, PF1, decisions 1 and 10), built in memory.
//
// Library A (`cross-a`) has two hugging text types: `named`, whose text takes its font family from a token named by
// the field `family` (`{ "$tokenNamed": { "$field": "family" }, "default": "Mapping Sans" }`), and `literal`, whose text
// uses the literal family `Brand`. A declares no tokens and no fonts. A token library (`cross-b`, `cross-c`) declares
// only `tokens` (a font token `brand`) and `fonts`, and no type that draws: it is an input of A's trees and nothing else.
// The measurer tells the families apart: `Brand One` and `Brand Two` (what the token `brand` holds) and `Brand` (the
// literal family, which a font file of a library changes) measure at different widths.

export const A_ID = 'cross-a';
export const B_ID = 'cross-b';
export const C_ID = 'cross-c';
export const FAMILY_ONE = '"Brand One", sans-serif';
export const FAMILY_TWO = '"Brand Two", sans-serif';

type Json = Record<string, unknown>;

/** What a token library declares: its `brand` token (absent = no `tokens` at all) and its font families (absent = no `fonts`). */
export interface TokenLibraryOptions {
  readonly version?: number;
  readonly brand?: string;
  /** The `family` of each declared font, all with the file `fonts/<family>.woff2`. */
  readonly fonts?: readonly string[];
  /** A token other than `brand` (to change `tokens` with nothing A reads). */
  readonly other?: string;
}

function textComponent(id: string, family: unknown): Json {
  return {
    format: 'mapping-component',
    formatVersion: 4,
    id,
    name: id,
    size: { width: 80, height: 24 },
    sizing: { width: 'hug', height: 'hug' },
    template: {
      type: 'frame',
      layout: { type: 'column' },
      fill: '#E8DEF8',
      children: [
        {
          type: 'text',
          name: 'text',
          text: { $field: 'text', default: '' },
          width: 'fill',
          height: 'hug',
          font: { family, size: 14, lineHeight: 20 },
        },
      ],
    },
  };
}

const NAMED = textComponent('named', {
  $tokenNamed: { $field: 'family' },
  default: 'Mapping Sans',
});
const LITERAL = textComponent('literal', 'Brand');

function load(
  spec: Json,
  id: string,
  version: number,
  files: Record<string, Json>,
): { spec: ReturnType<typeof parseSpecOrThrow>; entry: SpecComponents } {
  const parsed = parseSpecOrThrow(spec);
  const texts = new Map(
    Object.entries(files).map(([name, json]) => [
      `specs/${id}/components/${name}.json`,
      JSON.stringify(json),
    ]),
  );
  const entry = loadSpecComponents(
    parsed,
    `specs/${id}/${id}.spec.json`,
    version,
    (path) => texts.get(path),
  );
  if (entry.problems.length > 0) throw new Error(entry.problems.join('\n'));
  return { spec: parsed, entry };
}

function parseSpecOrThrow(spec: Json) {
  const parsed = parseSpec(spec);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.spec;
}

const header = (id: string, version: number): Json => ({
  format: 'mapping-spec',
  formatVersion: 29,
  id,
  name: id,
  version,
});

/** Library A: the types `named` and `literal`, no tokens, no fonts. */
export function libraryA(version = 1) {
  return load(
    {
      ...header(A_ID, version),
      layers: [
        {
          id: 'texts',
          name: 'Texts',
          color: '#6750A4',
          annotationTypes: [
            {
              id: 'named',
              name: 'Named',
              component: 'components/named.json',
              fields: [
                { key: 'text', type: 'string', default: 'Label text' },
                { key: 'family', type: 'string', default: '' },
              ],
            },
            {
              id: 'literal',
              name: 'Literal',
              component: 'components/literal.json',
              fields: [{ key: 'text', type: 'string', default: 'Label text' }],
            },
          ],
        },
      ],
    },
    A_ID,
    version,
    { named: NAMED, literal: LITERAL },
  );
}

/** A library that only brings tokens and fonts; it declares one type with no component so it can be applied. */
export function tokenLibrary(id: string, options: TokenLibraryOptions = {}) {
  const { version = 1, brand, fonts, other } = options;
  const values: Record<string, string> = {};
  if (brand !== undefined) values.brand = brand;
  if (other !== undefined) values.other = other;
  return load(
    {
      ...header(id, version),
      ...(Object.keys(values).length > 0
        ? { tokens: { modes: ['light', 'dark'], values } }
        : {}),
      ...(fonts === undefined
        ? {}
        : { fonts: fonts.map((family) => ({ family, file: `fonts/${family}.woff2` })) }),
      layers: [
        {
          id: `${id}-notes`,
          name: `${id} notes`,
          color: '#00796B',
          annotationTypes: [{ id: 'swatch', name: 'Swatch', fields: [] }],
        },
      ],
    },
    id,
    version,
    {},
  );
}

/** One project state: the libraries applied, in order, and the catalog loaded from them. */
export interface CrossState {
  readonly project: Project;
  readonly catalog: ComponentCatalog;
}

export interface LibraryEntry {
  readonly spec: ReturnType<typeof parseSpecOrThrow>;
  readonly entry: SpecComponents;
}

const SCREEN = { width: 1000, height: 800 };
const r = (x: number, y: number, width: number, height: number): Rect => ({
  x,
  y,
  width,
  height,
});

/**
 * A project that applies the libraries in order (A is the first unless the caller says otherwise) with the container
 * `I1` and, from library A, one marking of each type: `N1`, `N2` (type `named`, family `brand`) and `L1` (type
 * `literal`), plus a `plain` one, `N3`, whose family is empty (the default `Mapping Sans`): a tree that names no
 * token the libraries declare.
 */
export function crossState(libs: readonly LibraryEntry[]): CrossState {
  const catalog: ComponentCatalog = new Map(libs.map((l) => [l.spec.id, l.entry]));
  let n = 0;
  let project = emptyProject();
  for (const l of libs)
    project = applySpecialization(project, l.spec, {
      newId: () => `X${++n}`,
      packageSpecName: `${l.spec.id}.spec.json`,
    });
  project = addContainer(project, {
    id: 'I1',
    file: 'images/screen.png',
    width: SCREEN.width,
    height: SCREEN.height,
  });
  const add = (
    id: string,
    typeId: string,
    rect: Rect,
    values: Record<string, string>,
  ): void => {
    project = addComponentMarking(
      project,
      catalog,
      {
        markingId: id,
        annotationId: `A_${id}`,
        containerId: 'I1',
        parentId: null,
        specId: A_ID,
        typeId,
        rect,
        values,
      },
      approximateMeasurer,
    );
  };
  add('N1', 'named', r(20, 20, 10, 10), { text: 'Brand text one', family: 'brand' });
  add('N2', 'named', r(20, 80, 10, 10), { text: 'Brand text two', family: 'brand' });
  add('N3', 'named', r(20, 140, 10, 10), { text: 'Plain text', family: '' });
  add('L1', 'literal', r(20, 200, 10, 10), { text: 'Literal brand text' });
  return { project, catalog };
}

/** The ids of A's trees, in the project's order. */
export const TREE_IDS = ['N1', 'N2', 'N3', 'L1'] as const;

/**
 * A measurer that tells the families apart, by the width the approximate one gives at a scaled size: `Brand Two` is 1.5
 * times as wide as anything else, `Brand One` 1.25 times, and the literal `Brand` 1.1 times when `brandFont` says a
 * library's font file for it is in the book (a font of a library changes what the family measures).
 */
export function crossMeasurer(brandFont = false): TextMeasurer {
  return (text, font, maxWidth) => {
    const family = font.family;
    const scale = family.includes('Brand Two')
      ? 1.5
      : family.includes('Brand One')
        ? 1.25
        : brandFont && family.includes('Brand')
          ? 1.1
          : 1;
    return approximateMeasurer(text, { ...font, size: font.size * scale }, maxWidth);
  };
}

/** The project's specialization entry of a library, as applying it gives it. */
function entryOf(lib: LibraryEntry) {
  const applied = applySpecialization(emptyProject(), lib.spec, {
    newId: () => 'unused',
    packageSpecName: `${lib.spec.id}.spec.json`,
  });
  const entry = applied.specializations[0];
  if (entry === undefined) throw new Error('library not applied');
  return entry;
}

/** `p` with the library put in its place (an update) or appended (an apply). */
export function withLibrary(p: Project, lib: LibraryEntry): Project {
  const entry = entryOf(lib);
  const has = p.specializations.some((s) => s.id === entry.id);
  return {
    ...p,
    specializations: has
      ? p.specializations.map((s) => (s.id === entry.id ? entry : s))
      : [...p.specializations, entry],
  };
}

/** `p` without the library (a removal). */
export function withoutLibrary(p: Project, id: string): Project {
  return { ...p, specializations: p.specializations.filter((s) => s.id !== id) };
}

/** `p` with the specializations in another order (the ids, first to last). */
export function reordered(p: Project, ids: readonly string[]): Project {
  return {
    ...p,
    specializations: ids.map((id) => {
      const s = p.specializations.find((x) => x.id === id);
      if (s === undefined) throw new Error(`no ${id}`);
      return s;
    }),
  };
}

/** The catalog with the library's entry put in its place or added. */
export function catalogWith(
  catalog: ComponentCatalog,
  lib: LibraryEntry,
): ComponentCatalog {
  return new Map([...catalog, [lib.spec.id, lib.entry]]);
}

/** The catalog without the library's entry. */
export function catalogWithout(catalog: ComponentCatalog, id: string): ComponentCatalog {
  return new Map([...catalog].filter(([key]) => key !== id));
}

/** The rectangle of each marking, by id: what two layouts are compared by. */
export const rectsOf = (p: Project): [string, Rect][] =>
  p.markings.map((m) => [m.id, m.rect]);
