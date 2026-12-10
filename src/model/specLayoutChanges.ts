import type { ComponentFile } from './components/componentFormat';
import type { SpecComponents } from './componentCatalog';
import { jsonEqual, toJson } from './proposalValues';
import type { Spec, SpecAnnotationType } from './spec';

// What a library update changes for the layout (stage #3883, decision 2): given the two versions of one library, the
// whole library or the ids of the types whose trees must be laid out again. It costs O(library), never O(project):
// `layoutDelta` reads it once per changed specialization. Pure and with no browser or Node API.
//
// `readsTokenByName` (stage #2966, decision 3) answers the other question `layoutDelta` asks across libraries: whether a
// component's drawing depends on the `tokens` of the applied libraries by a name only the data gives.

/** How a difference in a key of `Spec` reaches the layout. */
export type KeyClass = 'library' | 'types' | 'none';

/**
 * Every key of `Spec` and what a difference in it touches. Exhaustive on purpose: a key added to `Spec` fails
 * `npm run typecheck` until it is classified here (a key the layout does not read is `none`).
 *
 * What the layout reads of a library (`arrangeMarking` and what it calls: `markingComponent`, `componentForDrawing`,
 * `findSpecType`, `containerValues`, `projectNamedLookup`, `measuringAnchor`, `drawingValues`):
 * - the types, by `findSpecType` and `drawingValues`: their `id`, `name` (the label of an unnamed instance),
 *   `fields` (kinds, defaults, options) and `component`, and the layer that holds them (`nature.ts`); all of `layers`
 *   is compared by type, so any other key of a type counts too (never a miss, at worst a tree laid out for nothing);
 * - `tokens` (`componentForDrawing`, `projectNamedLookup`, `drawingAxes`), `fonts` (what a text measures with),
 *   `icons` (the icon set the components draw), `inlineFormats` (the tags a `markup` item expands to: a changed format
 *   changes every tree that uses it, and the types that do are not known without walking each component),
 *   `containerClasses` (`specContainerClasses`, read by
 *   `containerValues`) and the identity of the library (`format`, `formatVersion`, `id`).
 * Everything else is documentation, tooling or an audit (`name`, `description`, `platforms`, `docRepos`, `origins`,
 * `migrations`, `fieldModels`, `accessibility`, `fileFormats`, `documents`, `design`, `patterns`, `catalogPage`) or a suggestion
 * (`containers`' presets: `suggestDensity`), and `version` is the identity the catalog entry is matched against, which
 * both catalogs of an update agree with.
 */
export const SPEC_KEY_CLASS: Record<keyof Spec, KeyClass> = {
  format: 'library',
  formatVersion: 'library',
  id: 'library',
  tokens: 'library',
  fonts: 'library',
  icons: 'library',
  containerClasses: 'library',
  layers: 'types',
  name: 'none',
  version: 'none',
  description: 'none',
  platforms: 'none',
  docRepos: 'none',
  containers: 'none',
  origins: 'none',
  migrations: 'none',
  fieldModels: 'none',
  accessibility: 'none',
  fileFormats: 'none',
  documents: 'none',
  design: 'none',
  patterns: 'none',
  catalogPage: 'none',
  inlineFormats: 'library',
};

/** What changed in a library: all of it, or the ids of the changed types (possibly none). */
export type LibraryChange = 'library' | ReadonlySet<string>;

const KEYS = Object.keys(SPEC_KEY_CLASS) as (keyof Spec)[];

/** Equal by value; identical objects (the usual case: an untouched part) are not walked. */
function same(a: unknown, b: unknown): boolean {
  return a === b || jsonEqual(toJson(a), toJson(b));
}

/**
 * Whether a key of the `library` class differs between the two versions. By the text, so the order of the keys counts:
 * the token resolution falls back to the first branch of a node, and the order is part of what the library says.
 */
function libraryKeysDiffer(before: Spec, after: Spec): boolean {
  return KEYS.some(
    (key) =>
      SPEC_KEY_CLASS[key] === 'library' &&
      before[key] !== after[key] &&
      JSON.stringify(before[key]) !== JSON.stringify(after[key]),
  );
}

/** A type of a version: the id of its layer and the type itself. */
interface TypeEntry {
  readonly layerId: string;
  readonly type: SpecAnnotationType;
}

function typesOf(spec: Spec): ReadonlyMap<string, TypeEntry> {
  const out = new Map<string, TypeEntry>();
  // The first type of an id wins, as in the project index (`findSpecType`).
  for (const layer of spec.layers)
    for (const type of layer.annotationTypes)
      if (!out.has(type.id)) out.set(type.id, { layerId: layer.id, type });
  return out;
}

/** (a) to (d): the types that differ by themselves, over the ids of either version. */
function directlyChanged(
  was: { readonly spec: Spec; readonly components: SpecComponents },
  now: { readonly spec: Spec; readonly components: SpecComponents },
): Set<string> {
  const before = typesOf(was.spec);
  const after = typesOf(now.spec);
  const changed = new Set<string>();
  for (const id of new Set([...before.keys(), ...after.keys()])) {
    const a = before.get(id);
    const b = after.get(id);
    if (
      a === undefined ||
      b === undefined ||
      a.layerId !== b.layerId ||
      !same(a.type, b.type) ||
      was.components.componentTexts?.get(id) !== now.components.componentTexts?.get(id)
    )
      changed.add(id);
  }
  return changed;
}

/** Whether the component draws, through a `component` node, a changed type (transitively). */
function drawsChanged(
  component: ComponentFile,
  changed: ReadonlySet<string>,
  seen: Set<ComponentFile>,
): boolean {
  if (seen.has(component)) return false;
  seen.add(component);
  for (const [typeId, inner] of Object.entries(component.resolvedComponents ?? {}))
    if (changed.has(typeId) || drawsChanged(inner.component, changed, seen)) return true;
  return false;
}

/** (e) the types of this version that draw a type of `changed`, added to it. */
function addDrawers(
  byType: ReadonlyMap<string, ComponentFile>,
  changed: ReadonlySet<string>,
  into: Set<string>,
): void {
  for (const [id, component] of byType)
    if (!into.has(id) && drawsChanged(component, changed, new Set())) into.add(id);
}

/**
 * What a library update changes for the layout: `'library'` when every tree of the library is to be laid out again,
 * and otherwise the ids of the types whose trees are. `before` and `after` are the specialization of each version
 * (`null` = its file is missing) and `was` and `now` the components loaded from each, with the texts they were read
 * from (`loadSpecComponents`).
 *
 * The whole library: either spec is `null`; either catalog entry is missing or has no `componentTexts` (built by
 * hand); the icon set text differs; or a key of the `library` class differs. Otherwise a type is changed when (a) only
 * one version has it, (b) the layer that holds it differs, (c) it differs by value, (d) the text of its component file
 * differs or (e) its component draws, through a `component` node, a changed type, in either version.
 */
export function specLayoutChanges(
  before: Spec | null,
  after: Spec | null,
  was: SpecComponents | undefined,
  now: SpecComponents | undefined,
): LibraryChange {
  if (before === null || after === null) return 'library';
  if (was?.componentTexts === undefined || now?.componentTexts === undefined)
    return 'library';
  if (was.iconsText !== now.iconsText || libraryKeysDiffer(before, after))
    return 'library';
  const changed = directlyChanged(
    { spec: before, components: was },
    { spec: after, components: now },
  );
  const direct = new Set(changed);
  if (direct.size > 0) {
    addDrawers(was.byType, direct, changed);
    addDrawers(now.byType, direct, changed);
  }
  return changed;
}

/** The keys the catalog sets on a loaded component; never part of the file, so never a `$tokenNamed` of the library. */
const CATALOG_KEYS: ReadonlySet<string> = new Set([
  'resolvedTokens',
  'tokenTables',
  'resolvedIcons',
  'resolvedInlineFormats',
  'resolvedComponents',
  'preview',
]);

/** A `$tokenNamed` expression anywhere in a parsed value (an object with that key, in any array or object). */
function holdsTokenNamed(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false;
  if (Array.isArray(value)) return value.some(holdsTokenNamed);
  const record = value as Record<string, unknown>;
  return '$tokenNamed' in record || Object.values(record).some(holdsTokenNamed);
}

/** Whether the file itself, not the components its `component` nodes draw, holds a `$tokenNamed`. */
function namesTokenItself(component: ComponentFile): boolean {
  return Object.entries(component).some(
    ([key, value]) => !CATALOG_KEYS.has(key) && holdsTokenNamed(value),
  );
}

function readsThrough(component: ComponentFile, seen: Set<ComponentFile>): boolean {
  if (seen.has(component)) return false;
  seen.add(component);
  if (namesTokenItself(component)) return true;
  return Object.values(component.resolvedComponents ?? {}).some((inner) =>
    readsThrough(inner.component, seen),
  );
}

const readsTokenByNameMemo = new WeakMap<ComponentFile, boolean>();

/**
 * Whether the drawing of a component depends on a token that a field value names (stage #2966, decision 3): its parsed
 * file holds a `$tokenNamed` expression, or it draws, through a `component` node (`resolvedComponents`, transitively),
 * a component that does. The parser accepts a `$tokenNamed` only where a color or a font family is expected
 * (`checkTokenNamedExpr`, `parseComponent.ts`: a node's `color`, `fill`, `stroke`, a border, a shadow or a gradient
 * stop, and a `font`'s `family`), and the walk finds it in any of them, in every branch of an `if`, `cases` or `default`;
 * the `let` variables of the file are already replaced when it is read. The tables the catalog sets on the component
 * (tokens, icons, the components it draws) are not part of the file and are read only through `resolvedComponents`.
 * Memoized per `ComponentFile`; a cycle of `component` nodes ends on the seen set.
 */
export function readsTokenByName(component: ComponentFile): boolean {
  const known = readsTokenByNameMemo.get(component);
  if (known !== undefined) return known;
  const reads = readsThrough(component, new Set());
  readsTokenByNameMemo.set(component, reads);
  return reads;
}
