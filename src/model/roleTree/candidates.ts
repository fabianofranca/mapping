import { hasSlotComponent } from '../componentCatalog';
import {
  appliesInAllows,
  hasClasses,
  hasEmphasis,
  libraryEntries,
  searchComponents,
  type MatchWhy,
  type SearchEntry,
  type SearchLibrary,
} from '../componentSearch';
import { fillsScreenRoot } from '../design/resolveSpacing';
import { specTypeSlots, type TypeSlot } from '../specSlots';
import type { RoleAsk } from './shape';

// The candidates of a role node, their order and the fit (stage #3591, SP4, decisions 21 and 22): which types
// of the libraries in scope can draw a node, in which order they are tried and whether one fits the place it
// would take. Pure: the libraries arrive already read.

/** Where the type of a node came from: the two words of its profile, the structure of its component, the caller. */
export type RoleSource = 'declared' | 'inferred' | 'structure' | 'given';

/** The libraries in scope, in the applied order, and the container classes that leave types out. */
export interface Scope {
  readonly libraries: readonly SearchLibrary[];
  readonly classes?: Readonly<Record<string, string>> | undefined;
}

/** A type that can draw a node, with the library it is in. */
export interface RoleCandidate {
  readonly entry: SearchEntry;
  readonly library: SearchLibrary;
  readonly source: RoleSource;
  /** `<specId>/<typeId>`. */
  readonly ref: string;
}

export const refOf = (entry: SearchEntry): string => `${entry.specId}/${entry.type.id}`;

/** The libraries, the parent's first and then the others in the applied order. */
export function libraryOrder(
  libraries: readonly SearchLibrary[],
  parentSpecId: string | undefined,
): SearchLibrary[] {
  const parent = libraries.filter((l) => l.spec.id === parentSpecId);
  return [...parent, ...libraries.filter((l) => l.spec.id !== parentSpecId)];
}

const candidateOf = (
  entry: SearchEntry,
  library: SearchLibrary,
  source: RoleSource,
): RoleCandidate => ({ entry, library, source, ref: refOf(entry) });

/** The word of the profile the node asked for: it must be there and be the one asked (`undefined` when not asked). */
function askedWord<T extends { readonly id: string; readonly source: string }>(
  word: T | undefined,
  asked: string | undefined,
): { readonly ok: boolean; readonly source?: string } {
  if (asked === undefined) return { ok: true };
  return word?.id === asked ? { ok: true, source: word.source } : { ok: false };
}

/** `declared` when every word the node asked for is declared by the type, else `inferred`; none when it differs. */
function profileSource(
  entry: SearchEntry,
  ask: RoleAsk,
): 'declared' | 'inferred' | undefined {
  if (ask.role === undefined && ask.kind === undefined) return undefined;
  const role = askedWord(entry.profile.role, ask.role);
  const kind = askedWord(entry.profile.kind, ask.kind);
  if (!role.ok || !kind.ok) return undefined;
  const sources = [role.source, kind.source].filter((s) => s !== undefined);
  return sources.every((s) => s === 'declared') ? 'declared' : 'inferred';
}

/**
 * Does a type of the library have the kind `screen` by its name? Then the structural reading is not used. Only
 * the types the container class leaves in count: a screen type that does not apply here names no screen here.
 */
function namesScreen(library: SearchLibrary, scope: Scope): boolean {
  return libraryEntries(library).some(
    (e) =>
      e.profile.kind?.id === 'screen' && appliesInAllows(e.type.appliesIn, scope.classes),
  );
}

/** The structural reading of the kind `screen` (decision 22): the root fills both axes and has a slot. */
function structuralScreen(
  entry: SearchEntry,
  library: SearchLibrary,
  ask: RoleAsk,
  namesIt: boolean,
): boolean {
  if (ask.kind !== 'screen' || namesIt) return false;
  if (ask.role !== undefined && entry.profile.role?.id !== ask.role) return false;
  const component = library.components?.get(entry.type.id);
  return component !== undefined && fillsScreenRoot(component);
}

function readAs(
  entry: SearchEntry,
  library: SearchLibrary,
  ask: RoleAsk,
  namesIt: boolean,
): RoleSource | undefined {
  return (
    profileSource(entry, ask) ??
    (structuralScreen(entry, library, ask, namesIt) ? 'structure' : undefined)
  );
}

/**
 * Step 1: the types with a component whose profile has the node's `role`, its `kind`, or both, and the types the
 * structural reading gives for the kind `screen`; `containerClasses` leaves out a type whose `appliesIn` names
 * the set without the class. The parent's library first, then the others in the applied order; inside a
 * library, the file order.
 */
export function askedCandidates(
  scope: Scope,
  ask: RoleAsk,
  parentSpecId: string | undefined,
): RoleCandidate[] {
  const out: RoleCandidate[] = [];
  for (const library of libraryOrder(scope.libraries, parentSpecId)) {
    const namesIt = ask.kind === 'screen' && namesScreen(library, scope);
    for (const entry of libraryEntries(library)) {
      const source = readAs(entry, library, ask, namesIt);
      if (source !== undefined && appliesInAllows(entry.type.appliesIn, scope.classes)) {
        out.push(candidateOf(entry, library, source));
      }
    }
  }
  return out;
}

/**
 * The type of a `type` node: `<specId>/<typeId>` or a bare id, the parent's library first, then the applied order.
 * A type the container class leaves out is not in scope, as for the other nodes.
 */
export function givenCandidate(
  scope: Scope,
  type: string,
  parentSpecId: string | undefined,
): RoleCandidate | undefined {
  for (const library of libraryOrder(scope.libraries, parentSpecId)) {
    const entry = libraryEntries(library).find(
      (e) =>
        (e.type.id === type || refOf(e) === type) &&
        appliesInAllows(e.type.appliesIn, scope.classes),
    );
    if (entry !== undefined) return candidateOf(entry, library, 'given');
  }
  return undefined;
}

/** The score of each type for a question, by the component search (never a second scorer). */
export function queryScores(
  libraries: readonly SearchLibrary[],
  query: string,
): ReadonlyMap<string, number> {
  const found = searchComponents(libraries, { query, limit: Number.MAX_SAFE_INTEGER });
  return new Map(found.matches.map((m) => [m.type, m.score]));
}

/**
 * Step 2: the types that have the wanted emphasis level come first, then the higher score of the `query`; the
 * candidates' order breaks a tie. Neither excludes a candidate.
 */
export function orderCandidates(
  candidates: readonly RoleCandidate[],
  ask: RoleAsk,
  scores: ReadonlyMap<string, number> | undefined,
): RoleCandidate[] {
  const level = ask.emphasis;
  const keyed = candidates.map((candidate, index) => ({
    candidate,
    index,
    rest: level !== undefined && hasEmphasis(candidate.entry.profile, level) ? 0 : 1,
    score: scores?.get(candidate.ref) ?? 0,
  }));
  keyed.sort((a, b) => a.rest - b.rest || b.score - a.score || a.index - b.index);
  return keyed.map((k) => k.candidate);
}

const slotCache = new WeakMap<SearchEntry, readonly TypeSlot[]>();

/** The slots of a type's component, in template order (none when the library did not load the component). */
export function slotsOf(candidate: RoleCandidate): readonly TypeSlot[] {
  const known = slotCache.get(candidate.entry);
  if (known !== undefined) return known;
  const { entry, library } = candidate;
  const component = library.components?.get(entry.type.id);
  const slots =
    component !== undefined && hasSlotComponent(component)
      ? specTypeSlots(library.spec, entry.type.id, component)
      : [];
  slotCache.set(candidate.entry, slots);
  return slots;
}

/** A translated parent: its library, its slots and how many children each slot already holds. */
export interface PlacedParent {
  readonly specId: string;
  readonly slots: readonly TypeSlot[];
  readonly counts: Map<string, number>;
}

export type Fit =
  | {
      readonly ok: true;
      /** The slot the child takes (`undefined` without a parent). */
      readonly slotId: string | undefined;
      /** The `slot` of the result node: only when the parent has more than one slot. */
      readonly slot: string | undefined;
    }
  | { readonly ok: false; readonly reason: 'no-slot' | 'not-accepted' };

const takes = (slot: TypeSlot, candidate: RoleCandidate, parent: PlacedParent): boolean =>
  slot.accepts === undefined ||
  (candidate.entry.specId === parent.specId && slot.accepts.has(candidate.entry.type.id));

const isFull = (slot: TypeSlot, parent: PlacedParent): boolean =>
  slot.max !== undefined && (parent.counts.get(slot.id) ?? 0) >= slot.max;

/**
 * Step 3: a node with children needs a type whose component has a slot; under a translated parent the type
 * must be accepted by a slot of the parent that is not full (`accepts`, `except` and `max`, counting the
 * children already placed), and the child goes to the first such slot.
 */
export function fitOf(
  candidate: RoleCandidate,
  hasChildren: boolean,
  parent: PlacedParent | undefined,
): Fit {
  if (hasChildren && slotsOf(candidate).length === 0) {
    return { ok: false, reason: 'no-slot' };
  }
  if (parent === undefined) return { ok: true, slotId: undefined, slot: undefined };
  const slot = parent.slots.find(
    (s) => takes(s, candidate, parent) && !isFull(s, parent),
  );
  if (slot === undefined) return { ok: false, reason: 'not-accepted' };
  return {
    ok: true,
    slotId: slot.id,
    slot: parent.slots.length > 1 ? slot.id : undefined,
  };
}

/** A type offered for a node that stays unmapped, and why. */
export interface PlaceCandidate {
  readonly type: string;
  readonly name: string;
  readonly why: string;
}

/** The most types offered for an unmapped node. */
export const MAX_PLACE_CANDIDATES = 3;
/** The `why` of a type offered only because it has a slot. */
export const HAS_A_SLOT = 'has a slot';

const whyText = (why: readonly MatchWhy[]): string =>
  why.map((w) => `"${w.words}" in ${w.in}`).join(', ');

function fitsPlace(
  candidate: RoleCandidate,
  hasChildren: boolean,
  parent: PlacedParent | undefined,
): boolean {
  return fitOf(candidate, hasChildren, parent).ok;
}

/** Every type with a component of the libraries, as a candidate, by its reference. */
function candidatesByRef(
  scope: Scope,
  parentSpecId: string | undefined,
): Map<string, RoleCandidate> {
  const out = new Map<string, RoleCandidate>();
  for (const library of libraryOrder(scope.libraries, parentSpecId)) {
    for (const entry of libraryEntries(library)) {
      out.set(refOf(entry), candidateOf(entry, library, 'inferred'));
    }
  }
  return out;
}

/**
 * The types that fit the place of an unmapped node (decision 23), at most three: first the matches of the
 * component search for the node's words, in rank order and with the search's `why`; then, for a node with
 * children, the types with a slot, in file order, with the `why` "has a slot". `words` are the node's `query`
 * and the ids of its wanted role and kind (or the type it asked for). An empty list is a valid answer.
 */
export function placeCandidates(
  scope: Scope,
  words: string,
  hasChildren: boolean,
  parent: PlacedParent | undefined,
): PlaceCandidate[] {
  const byRef = candidatesByRef(scope, parent?.specId);
  const found = searchComponents(scope.libraries, {
    query: words,
    ...(hasClasses(scope.classes) ? { containerClasses: scope.classes } : {}),
    limit: Number.MAX_SAFE_INTEGER,
  });
  const out: PlaceCandidate[] = [];
  const add = (candidate: RoleCandidate | undefined, why: string): void => {
    if (candidate === undefined || out.length >= MAX_PLACE_CANDIDATES) return;
    if (out.some((c) => c.type === candidate.ref)) return;
    if (!fitsPlace(candidate, hasChildren, parent)) return;
    out.push({ type: candidate.ref, name: candidate.entry.type.name, why });
  };
  for (const match of found.matches) add(byRef.get(match.type), whyText(match.why));
  if (!hasChildren) return out;
  for (const candidate of byRef.values()) {
    const open =
      slotsOf(candidate).length > 0 &&
      appliesInAllows(candidate.entry.type.appliesIn, scope.classes);
    if (open) add(candidate, HAS_A_SLOT);
  }
  return out;
}
