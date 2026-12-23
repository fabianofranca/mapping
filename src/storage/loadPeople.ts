import { messagePath } from '../model/quotedName';
import { parsePersonText, personFilePath, type Person } from '../model';
import { mapLimit } from '../utils/mapLimit';
import { reportError } from '../utils/report';
import { FOLDER_CONCURRENCY } from './folderConcurrency';
import type { PeopleStorage } from './types';

// Reading the people (`people/<id>.json`): on opening the project and on each check. An invalid
// file does not bring anything down: it becomes a problem listed apart (the profile vanishes from
// the list, the rest goes on), and its text is kept to come back identical in the zip. A storage
// without the people methods is a project with no people, with no error.

/** A person file read: the person, the exact text and the stamp (folder only). */
export interface LoadedPerson {
  readonly person: Person;
  readonly text: string;
  readonly stamp: string | null;
}

/** A person file that could not be read: the file id and the errors. */
export interface PersonProblem {
  readonly id: string;
  readonly errors: readonly string[];
}

export interface LoadedPeople {
  readonly people: readonly LoadedPerson[];
  readonly problems: readonly PersonProblem[];
  /** Text of the invalid files (path → text), kept to export without loss. */
  readonly problemTexts?: ReadonlyMap<string, string>;
}

export const NO_PEOPLE: LoadedPeople = { people: [], problems: [] };

export type ReadPersonResult =
  | ({ readonly ok: true } & LoadedPerson)
  | {
      readonly ok: false;
      /** The file does not exist (any more), or the storage has no people. */
      readonly missing: boolean;
      readonly errors: readonly string[];
      /** The text read, when the file exists but is invalid. */
      readonly text: string | null;
    };

/** Validates the text of a person file. The file's `id` must be the one in the name. */
export function parsePersonFile(
  id: string,
  text: string,
  stamp: string | null,
): ReadPersonResult {
  const parsed = parsePersonText(text);
  if (!parsed.ok) return { ok: false, missing: false, errors: parsed.errors, text };
  if (parsed.person.id !== id) {
    return {
      ok: false,
      missing: false,
      errors: [`id: must be "${id}" (the file name), but is "${parsed.person.id}"`],
      text,
    };
  }
  return { ok: true, person: parsed.person, text, stamp };
}

/**
 * Reads and validates a person file. Never throws: a read that fails is an invalid file (with the
 * error) and a file that does not exist is `missing`.
 */
export async function readPerson(
  storage: PeopleStorage,
  id: string,
  stamp: string | null = null,
): Promise<ReadPersonResult> {
  if (!storage.readPerson) return { ok: false, missing: true, errors: [], text: null };
  let text: string | null;
  try {
    text = await storage.readPerson(id);
  } catch (e) {
    reportError('people.read', e);
    return {
      ok: false,
      missing: false,
      errors: [e instanceof Error ? e.message : String(e)],
      text: null,
    };
  }
  if (text === null) return { ok: false, missing: true, errors: [], text: null };
  return parsePersonFile(id, text, stamp);
}

/** Path of the person file, the key of the invalid texts. */
export const personProblemPath = personFilePath;

/**
 * Records a read problem in the Diagnostics (one line per file). `prefix` is the declared path of
 * a shared folder (`../../shared`), put before the file so the line says where the profile is
 * (`../../shared/people/bad.json: …`); the project's own `people/` has none.
 */
export function reportPersonProblem(problem: PersonProblem, prefix = ''): void {
  const where = prefix === '' ? '' : `${prefix.replace(/\/+$/, '')}/`;
  reportError(
    'people.invalid',
    `${messagePath(where + personFilePath(problem.id))}: ${problem.errors.join('; ')}`,
  );
}

async function listIds(storage: PeopleStorage): Promise<readonly string[]> {
  if (!storage.listPeople) return [];
  try {
    return await storage.listPeople();
  } catch (e) {
    reportError('people.list', e);
    return [];
  }
}

/** The stamps of the folder in a single pass (id → stamp); empty where it is not implemented. */
async function stampsOf(
  storage: PeopleStorage,
): Promise<ReadonlyMap<string, string | null>> {
  if (!storage.stampPeople) return new Map();
  try {
    return await storage.stampPeople();
  } catch (e) {
    reportError('people.stamp', e);
    return new Map();
  }
}

/**
 * Reads the people from storage. An invalid file goes to the problems and to the Diagnostics;
 * `prefix` is the shared folder's declared path (see `reportPersonProblem`).
 */
export async function loadPeople(
  storage: PeopleStorage,
  prefix = '',
  /** `false` reads without recording the problems in Diagnostics (a reading that is not the open's). */
  report = true,
): Promise<LoadedPeople> {
  const ids = await listIds(storage);
  if (ids.length === 0) return NO_PEOPLE;
  const stamps = await stampsOf(storage);
  const reads = await mapLimit(ids, FOLDER_CONCURRENCY, (id) =>
    readPerson(storage, id, stamps.get(id) ?? null),
  );
  const people: LoadedPerson[] = [];
  const problems: PersonProblem[] = [];
  const problemTexts = new Map<string, string>();
  ids.forEach((id, i) => {
    const read = reads[i] as ReadPersonResult;
    if (read.ok) {
      people.push(read);
      return;
    }
    if (read.missing) return;
    const problem = { id, errors: read.errors };
    problems.push(problem);
    if (report) reportPersonProblem(problem, prefix);
    if (read.text !== null) problemTexts.set(personProblemPath(id), read.text);
  });
  return { people, problems, problemTexts };
}
