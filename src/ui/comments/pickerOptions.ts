import type { CiteCandidate, CiteGroup } from '../../model';
import { filterPersonOptions, type PersonOption } from '../people/personOptions';

// What the composer's `@` list offers (stage #4149, MN5, decision 19): the People group first (only when the
// project has people), then the groups of citable items (Comments stage, decision 31). Pure: the editor hands in
// the people it read and the candidates the model searched.

/** A group of the list: those of the citable items, and the project's people. */
export type PickerGroup = CiteGroup | 'people';

export type PickerOption =
  | {
      readonly kind: 'cite';
      readonly group: CiteGroup;
      readonly candidate: CiteCandidate;
    }
  | {
      readonly kind: 'person';
      readonly group: 'people';
      readonly person: PersonOption;
    };

/** At most this many people are listed (the list is short by design). */
export const PEOPLE_LIMIT = 30;

/** The options for the typed `term`: the people it finds, then the citable candidates, in order. */
export function pickerOptions(
  people: readonly PersonOption[],
  term: string,
  cites: readonly CiteCandidate[],
): readonly PickerOption[] {
  const found = filterPersonOptions(people, term).slice(0, PEOPLE_LIMIT);
  return [
    ...found.map((person): PickerOption => ({ kind: 'person', group: 'people', person })),
    ...cites.map((candidate): PickerOption => ({
      kind: 'cite',
      group: candidate.group,
      candidate,
    })),
  ];
}
