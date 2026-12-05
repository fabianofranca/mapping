import type { ComponentFile } from '../components/componentFormat';
import { componentSlots, slotKey } from '../components/slots';
import type { Spec, SpecAnnotationType, SpecField } from '../spec';
import { typeProfile, type TypeProfile } from '../typeProfile';
import { nameWords } from '../vocabulary';
import type { QueryUnit } from './query';

// What is read of a type, and its weight (stage #3588, FC3, decision 11). Pure, no browser API: the
// component files and the documents arrive already read.

/** Where a unit matched, as `why[].in` says it. */
export type MatchIn =
  | 'name'
  | 'alias'
  | 'role'
  | 'kind'
  | 'when'
  | 'emphasis'
  | 'description'
  | 'field'
  | 'option'
  | 'slot'
  | 'fieldDescription'
  | 'column'
  | 'doc'
  | 'example';

/** The weight of each place a unit can match, highest first (the order the places are tried in). */
export const MATCH_WEIGHTS: Readonly<Record<MatchIn, number>> = {
  name: 6,
  alias: 5,
  role: 5,
  kind: 5,
  when: 4,
  emphasis: 4,
  description: 3,
  field: 3,
  option: 3,
  slot: 3,
  fieldDescription: 2,
  column: 2,
  doc: 2,
  example: 2,
};

const ORDER = Object.keys(MATCH_WEIGHTS) as MatchIn[];

type TextIn = Exclude<MatchIn, 'role' | 'kind' | 'emphasis'>;

/** A library as the search reads it: the parsed specialization and what the tool read of its package. */
export interface SearchLibrary {
  readonly spec: Spec;
  /** The component file of each type that loaded, by type id. */
  readonly components?: ReadonlyMap<string, ComponentFile>;
  /** The package `.md` of each type that has one, by type id. */
  readonly documents?: ReadonlyMap<string, string>;
}

export interface OptionEntry {
  readonly field: string;
  readonly option: string;
  readonly words: readonly string[];
}

/** A type with what the search reads of it, built once per library. */
export interface SearchEntry {
  readonly specId: string;
  readonly layerId: string;
  readonly type: SpecAnnotationType;
  readonly profile: TypeProfile;
  /** The words of each text, by the place it is read in. */
  readonly texts: Readonly<Record<TextIn, readonly (readonly string[])[]>>;
  readonly options: readonly OptionEntry[];
  /** The ids of the slots: the declared ones, then the `slot` nodes of the component with an `id`. */
  readonly slotIds: readonly string[];
}

/** A unit matches a text when its words are consecutive words of it or, joined, one word of it. */
export function textMatches(unit: readonly string[], text: readonly string[]): boolean {
  const n = unit.length;
  for (let i = 0; i + n <= text.length; i++) {
    if (unit.every((w, k) => text[i + k] === w)) return true;
  }
  return n > 1 && text.includes(unit.join(''));
}

const words = (text: string | undefined): string[][] =>
  text === undefined ? [] : [nameWords(text)];

function enumFields(type: SpecAnnotationType): SpecField[] {
  return type.fields.filter((f) => f.type === 'enum');
}

function fieldTexts(type: SpecAnnotationType) {
  const field: string[][] = [];
  const fieldDescription: string[][] = [];
  for (const f of type.fields) {
    field.push(nameWords(f.key), ...words(f.label));
    fieldDescription.push(...words(f.description));
  }
  return { field, fieldDescription };
}

/** The key, the label and the options of the columns of the `table` fields: read below the field itself. */
function columnTexts(type: SpecAnnotationType): string[][] {
  return type.fields.flatMap((f) =>
    f.type === 'table'
      ? f.columns.flatMap((c) => [
          nameWords(c.key),
          ...words(c.label),
          ...(c.type === 'enum' ? c.options : []).map((o) => nameWords(o)),
        ])
      : [],
  );
}

function optionEntries(type: SpecAnnotationType): OptionEntry[] {
  return enumFields(type).flatMap((f) =>
    (f.type === 'enum' ? (f.options ?? []) : []).map((option) => ({
      field: f.key,
      option,
      words: nameWords(option),
    })),
  );
}

function exampleTexts(type: SpecAnnotationType): string[][] {
  return (type.examples ?? []).flatMap((example) => [
    nameWords(example.name),
    ...words(example.description),
    ...Object.values(example.values ?? {}).flatMap((v) =>
      typeof v === 'string' ? [nameWords(v)] : [],
    ),
  ]);
}

function slotIdsOf(type: SpecAnnotationType, component: ComponentFile | undefined) {
  const ids = (type.slots ?? []).map((s) => s.id);
  for (const slot of component === undefined ? [] : componentSlots(component)) {
    const id = slotKey(slot);
    if (id !== '' && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

function slotTexts(type: SpecAnnotationType, ids: readonly string[]): string[][] {
  const declared = type.slots ?? [];
  return [...ids.map((id) => nameWords(id)), ...declared.flatMap((s) => words(s.name))];
}

/** The lines outside the code fences, trimmed; a fence line is a blank one, so it ends a paragraph. */
function linesOutsideFences(text: string): string[] {
  const out: string[] = [];
  let fence: string | undefined;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const marker = /^(```|~~~)/.exec(line)?.[1];
    if (marker === undefined) {
      if (fence === undefined) out.push(line);
      continue;
    }
    if (fence === undefined) fence = marker;
    else if (fence === marker) fence = undefined;
    out.push('');
  }
  return out;
}

const isHeading = (line: string): boolean => line.startsWith('#');

/** The first block of text lines (not headings), joined. */
function firstParagraph(lines: readonly string[]): string | undefined {
  const start = lines.findIndex((l) => l !== '' && !isHeading(l));
  if (start < 0) return undefined;
  const end = lines.findIndex((l, i) => i > start && (l === '' || isHeading(l)));
  return lines.slice(start, end < 0 ? undefined : end).join(' ');
}

/** The headings and the first paragraph outside a code fence of a Markdown document. */
export function documentReadings(text: string): string[] {
  const lines = linesOutsideFences(text);
  const paragraph = firstParagraph(lines);
  return [
    ...lines.filter(isHeading).map((h) => h.replace(/^#+/, '')),
    ...(paragraph === undefined ? [] : [paragraph]),
  ];
}

function buildEntry(
  library: SearchLibrary,
  layerId: string,
  type: SpecAnnotationType,
): SearchEntry {
  const slotIds = slotIdsOf(type, library.components?.get(type.id));
  const usage = type.usage;
  const document = library.documents?.get(type.id);
  return {
    specId: library.spec.id,
    layerId,
    type,
    profile: typeProfile(type),
    options: optionEntries(type),
    slotIds,
    texts: {
      name: [nameWords(type.id), nameWords(type.name)],
      alias: (usage?.aliases ?? []).map((a) => nameWords(a)),
      when: words(usage?.when),
      description: words(type.description),
      ...fieldTexts(type),
      column: columnTexts(type),
      option: optionEntries(type).map((o) => [...o.words]),
      slot: slotTexts(type, slotIds),
      doc: (document === undefined ? [] : documentReadings(document)).map((t) =>
        nameWords(t),
      ),
      example: exampleTexts(type),
    },
  };
}

interface Built {
  readonly components: SearchLibrary['components'];
  readonly documents: SearchLibrary['documents'];
  readonly entries: readonly SearchEntry[];
}

const built = new WeakMap<Spec, Built>();

/**
 * The entries of a library, in file order (the layers in order, the types in order of each layer),
 * only the types that have a `component`. Built once per parsed specialization and document set.
 */
export function libraryEntries(library: SearchLibrary): readonly SearchEntry[] {
  const known = built.get(library.spec);
  if (
    known !== undefined &&
    known.components === library.components &&
    known.documents === library.documents
  ) {
    return known.entries;
  }
  const entries = library.spec.layers.flatMap((layer) =>
    layer.annotationTypes
      .filter((type) => type.component !== undefined)
      .map((type) => buildEntry(library, layer.id, type)),
  );
  built.set(library.spec, {
    components: library.components,
    documents: library.documents,
    entries,
  });
  return entries;
}

/** What a unit matched in an entry: the place and its weight. */
export interface UnitMatch {
  readonly in: MatchIn;
  readonly weight: number;
}

function profileMatches(entry: SearchEntry, unit: QueryUnit, place: MatchIn): boolean {
  const { profile } = entry;
  if (place === 'role') {
    return unit.reads.some((r) => r.kind === 'role' && r.id === profile.role?.id);
  }
  if (place === 'kind') {
    return unit.reads.some((r) => r.kind === 'component' && r.id === profile.kind?.id);
  }
  const { emphasis } = profile;
  if (emphasis === undefined) return false;
  return unit.reads.some((r) => {
    if (r.kind !== 'emphasis') return false;
    return 'level' in emphasis
      ? emphasis.level === r.id
      : emphasis[r.id as 'high' | 'medium' | 'low'].length > 0;
  });
}

function placeMatches(entry: SearchEntry, unit: QueryUnit, place: MatchIn): boolean {
  if (place === 'role' || place === 'kind' || place === 'emphasis') {
    return profileMatches(entry, unit, place);
  }
  return entry.texts[place].some((text) => textMatches(unit.words, text));
}

/** The highest weight a unit matches in the entry, with the place; `undefined` when it matches nothing. */
export function matchUnit(entry: SearchEntry, unit: QueryUnit): UnitMatch | undefined {
  for (const place of ORDER) {
    if (placeMatches(entry, unit, place))
      return { in: place, weight: MATCH_WEIGHTS[place] };
  }
  return undefined;
}
