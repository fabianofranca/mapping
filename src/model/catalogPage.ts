import type { z } from 'zod';
import type { CatalogEntry } from './catalog';
import { addSpecIssue, specMsg } from './specIssueCode';

// `catalogPage` at the root of the specialization (`formatVersion` 33, stage #4351): which sections the
// component page of the Catalog shows, in what order, and which optional parts of its header show. It
// is kept as written and outside the version contract (`diffSpecs` ignores it). The shape, the checks,
// the layout and the empty-section rule live here; `spec.ts` only gives the key, the version gate and
// the call. No browser APIs: reusable by the MCP server.

/** First `formatVersion` of `catalogPage`. */
export const CATALOG_PAGE_VERSION = 33;
/** First `formatVersion` of the free section: `notes` on a type, the `notes` section id and `notesTitle` (stage #4355). */
export const CATALOG_NOTES_VERSION = 38;
/** The longest `notesTitle`, in characters after trimming. */
export const CATALOG_NOTES_TITLE_MAX = 40;

/**
 * The section ids of the component page, in the default order, each with the first `formatVersion`
 * that accepts it. A later version adds a row (and its own gate at `catalogPage.sections[i]`).
 */
export const CATALOG_SECTIONS = [
  { id: 'doc', since: 33 },
  { id: 'notes', since: CATALOG_NOTES_VERSION },
  { id: 'props', since: 33 },
  { id: 'code', since: 33 },
  { id: 'sources', since: 33 },
  { id: 'gallery', since: 33 },
  { id: 'playground', since: 33 },
] as const;
export type CatalogSectionId = (typeof CATALOG_SECTIONS)[number]['id'];

/** The optional parts of the page's header, in the fixed order they show. */
export const CATALOG_HEADER_PARTS = ['id', 'description', 'notices'] as const;
export type CatalogHeaderPart = (typeof CATALOG_HEADER_PARTS)[number];

/** The key as written in the file. */
export interface SpecCatalogPage {
  sections?: CatalogSectionId[];
  header?: CatalogHeaderPart[];
  /** Title of the free section (`formatVersion` 38 only); without it the section shows no heading. */
  notesTitle?: string;
}

/** What the page renders: the shown sections in page order and the header flags. */
export interface CatalogPageLayout {
  readonly sections: readonly CatalogSectionId[];
  readonly header: Readonly<Record<CatalogHeaderPart, boolean>>;
  /** The trimmed `catalogPage.notesTitle`, or `null` (the free section then shows no heading). */
  readonly notesTitle: string | null;
}

/** The part of a Catalog entry that decides whether a section is empty. */
export type CatalogPageEntry = Pick<
  CatalogEntry,
  | 'component'
  | 'docText'
  | 'notesText'
  | 'docExternal'
  | 'fields'
  | 'code'
  | 'sources'
  | 'examples'
>;

type Path = (string | number)[];
type Obj = Readonly<Record<string, unknown>>;

const isObject = (value: unknown): value is Obj =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const ROOT: Path = ['catalogPage'];
const KEYS = new Set(['sections', 'header', 'notesTitle']);
const SECTION_IDS = CATALOG_SECTIONS.map((s) => s.id);

/** The specialization as `checkCatalogPage` reads it. */
export interface CatalogPageHost {
  readonly formatVersion: number;
  readonly catalogPage?: unknown;
}

interface ListKind {
  readonly key: 'sections' | 'header';
  readonly known: readonly string[];
  /** First version of each id, for the per-item gate (`undefined`: no gate). */
  readonly since?: ReadonlyMap<string, number>;
}

const SECTION_LIST: ListKind = {
  key: 'sections',
  known: SECTION_IDS,
  since: new Map(CATALOG_SECTIONS.map((s) => [s.id, s.since])),
};
const HEADER_LIST: ListKind = { key: 'header', known: CATALOG_HEADER_PARTS };

/** The message of an item that is not in the table. */
function unknownItem(kind: ListKind, id: string, version: number) {
  // The ids the version accepts, so a file below a later gate sees the list as it was.
  const known = kind.known.filter((k) => (kind.since?.get(k) ?? 0) <= version);
  const list = known.slice(0, -1).join(', ');
  const last = known.at(-1) ?? '';
  return kind.key === 'sections'
    ? specMsg('spec.catalogSectionInvalid', { id, list, last })
    : specMsg('spec.catalogHeaderPartInvalid', { id, list, last });
}

/** Checks one item of a list on its own (a later version may accept an object item). */
function checkItem(
  ctx: z.RefinementCtx,
  kind: ListKind,
  item: unknown,
  path: Path,
  version: number,
  seen: Set<string>,
): void {
  if (typeof item !== 'string') {
    return addSpecIssue(ctx, path, specMsg('spec.mustBeText'));
  }
  if (!kind.known.includes(item))
    return addSpecIssue(ctx, path, unknownItem(kind, item, version));
  const since = kind.since?.get(item);
  if (since !== undefined && version < since) {
    return addSpecIssue(
      ctx,
      path,
      specMsg('spec.onlyFormat', { version: String(since) }),
    );
  }
  if (seen.has(item)) {
    const repeated =
      kind.key === 'sections'
        ? specMsg('spec.catalogSectionRepeated', { id: item })
        : specMsg('spec.catalogHeaderPartRepeated', { id: item });
    return addSpecIssue(ctx, path, repeated);
  }
  seen.add(item);
}

function checkList(
  ctx: z.RefinementCtx,
  kind: ListKind,
  value: unknown,
  version: number,
): void {
  const path: Path = [...ROOT, kind.key];
  if (!Array.isArray(value)) {
    const shape =
      kind.key === 'sections' ? 'spec.catalogSectionsShape' : 'spec.catalogHeaderShape';
    return addSpecIssue(ctx, path, specMsg(shape));
  }
  // `header: []` is valid (it shows none of the parts); `sections: []` is not (the page would be empty).
  if (value.length === 0 && kind.key === 'sections') {
    return addSpecIssue(ctx, path, specMsg('spec.acceptsAnnotationsEmpty'));
  }
  const seen = new Set<string>();
  value.forEach((item, i) => checkItem(ctx, kind, item, [...path, i], version, seen));
}

/** Checks `catalogPage.notesTitle`: the version gate, then text of 1 to 40 characters after trimming. */
function checkNotesTitle(value: unknown, version: number, ctx: z.RefinementCtx): void {
  const path: Path = [...ROOT, 'notesTitle'];
  if (version < CATALOG_NOTES_VERSION) {
    return addSpecIssue(
      ctx,
      path,
      specMsg('spec.onlyFormat', { version: String(CATALOG_NOTES_VERSION) }),
    );
  }
  if (typeof value !== 'string')
    return addSpecIssue(ctx, path, specMsg('spec.mustBeText'));
  const length = [...value.trim()].length;
  if (length === 0) return addSpecIssue(ctx, path, specMsg('spec.notEmpty'));
  if (length > CATALOG_NOTES_TITLE_MAX) {
    addSpecIssue(
      ctx,
      path,
      specMsg('spec.designTextMax', { max: String(CATALOG_NOTES_TITLE_MAX) }),
    );
  }
}

/** Checks the root key `catalogPage`: the version, the shape and each list item. */
export function checkCatalogPage(spec: CatalogPageHost, ctx: z.RefinementCtx): void {
  const value = spec.catalogPage;
  if (value === undefined) return;
  if (spec.formatVersion < CATALOG_PAGE_VERSION) {
    return addSpecIssue(
      ctx,
      ROOT,
      specMsg('spec.onlyFormat', { version: String(CATALOG_PAGE_VERSION) }),
    );
  }
  if (!isObject(value)) return addSpecIssue(ctx, ROOT, specMsg('spec.mustBeObject'));
  const keys = Object.keys(value);
  if (keys.length === 0) return addSpecIssue(ctx, ROOT, specMsg('spec.notEmpty'));
  const unknown = keys.filter((key) => !KEYS.has(key));
  if (unknown.length > 0) {
    const list = unknown.map((key) => `"${key}"`).join(', ');
    addSpecIssue(ctx, ROOT, specMsg('spec.unknownKeys', { keys: list }));
  }
  if (value.sections !== undefined) {
    checkList(ctx, SECTION_LIST, value.sections, spec.formatVersion);
  }
  if (value.header !== undefined) {
    checkList(ctx, HEADER_LIST, value.header, spec.formatVersion);
  }
  if (value.notesTitle !== undefined) {
    checkNotesTitle(value.notesTitle, spec.formatVersion, ctx);
  }
}

// ---- the layout ---------------------------------------------------------------------------------

/** Whether a section has nothing to show for this entry (decision 8; hidden in every library). */
const EMPTY: Readonly<Record<CatalogSectionId, (entry: CatalogPageEntry) => boolean>> = {
  // A document in an external repository is never empty: its own states stay as they are.
  doc: (e) => e.docText === null && e.docExternal === null,
  // The free section is a package `.md` only: a missing file (`null`) or a blank one is empty.
  notes: (e) => e.notesText === null || e.notesText.trim() === '',
  props: (e) => e.fields.length === 0,
  code: (e) => e.code.length === 0,
  sources: (e) => e.sources.length === 0,
  gallery: (e) => e.component === null && e.examples.length === 0,
  playground: (e) => e.component === null,
};

/**
 * What the component page of the Catalog renders for a type: the sections of `catalogPage.sections` (or
 * the seven in the default order) minus the empty ones, and which header parts show. The page renders
 * only what this function says.
 */
export function catalogPageLayout(
  spec: { readonly catalogPage?: SpecCatalogPage | undefined },
  entry: CatalogPageEntry,
): CatalogPageLayout {
  const page = spec.catalogPage;
  const listed: readonly CatalogSectionId[] = page?.sections ?? SECTION_IDS;
  const parts = page?.header;
  return {
    sections: listed.filter((id) => !EMPTY[id](entry)),
    notesTitle: page?.notesTitle?.trim() || null,
    header: {
      id: parts === undefined || parts.includes('id'),
      description: parts === undefined || parts.includes('description'),
      notices: parts === undefined || parts.includes('notices'),
    },
  };
}
