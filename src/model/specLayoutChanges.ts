import type { ComponentFile } from './components/componentFormat';
import type { SpecComponents } from './componentCatalog';
import { jsonEqual, toJson } from './proposalValues';
import type { Spec, SpecAnnotationType } from './spec';

// What a library update changes for the layout (stage #3883, decision 2): given the two versions of one library, the
// whole library or the ids of the types whose trees must be laid out again. It costs O(library), never O(project):
// `layoutDelta` reads it once per changed specialization. Pure and with no browser or Node API.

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
 *   `icons` (the icon set the components draw), `containerClasses` (`specContainerClasses`, read by
 *   `containerValues`) and the identity of the library (`format`, `formatVersion`, `id`).
 * Everything else is documentation, tooling or an audit (`name`, `description`, `platforms`, `docRepos`, `origins`,
 * `migrations`, `fieldModels`, `accessibility`, `fileFormats`, `documents`, `design`) or a suggestion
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
