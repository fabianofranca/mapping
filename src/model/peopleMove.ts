import type { Person } from './people';
import { peopleDirectory, personFor, type PeopleDirectory } from './peopleDirectory';

// The move plan (stage #4378, decision 15): what happens to each readable profile of a project's own
// `people/` when the project starts using a shared folder. Pure: it plans, the session executes
// (copies, updates and deletes, with the photos).

/** An own profile and the team profile it matches. */
export interface PeopleMatch {
  readonly own: Person;
  readonly team: Person;
}

export interface PeopleMovePlan {
  /** No match: the profile goes to the shared folder as it is (same id and text, with its photo). */
  readonly copy: readonly Person[];
  /** The own profile is newer: the team profile takes its name, email, role, color and photo. */
  readonly update: readonly PeopleMatch[];
  /** The team profile is newer or tied (or another own profile won): the own file goes, the team's stays. */
  readonly drop: readonly PeopleMatch[];
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** The newest `updatedAt` first (compared as instants), then the smaller `id`. */
function compareNewest(a: Person, b: Person): number {
  return Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || compareText(a.id, b.id);
}

/** The team profile with the same id, else the one that answers the own profile's email. */
function matchOf(
  own: Person,
  byId: ReadonlyMap<string, Person>,
  directory: PeopleDirectory,
): Person | null {
  return byId.get(own.id) ?? personFor(directory, own.email);
}

/**
 * Every readable own profile lands in exactly one of `copy`, `update` or `drop`, each list in id
 * order. The match is the team profile with the same id, else the one that answers the email (case
 * and spaces ignored). A match: the newer `updatedAt` wins (a tie keeps the team's), and when several
 * own profiles match the same team profile only the newest may `update`. Own duplicates with no match
 * are all copied.
 */
export function planPeopleMove(
  own: readonly Person[],
  team: readonly Person[],
): PeopleMovePlan {
  const byId = new Map(team.map((p) => [p.id, p]));
  const directory = peopleDirectory(team, []);
  const sorted = [...own].sort((a, b) => compareText(a.id, b.id));
  const matches = new Map<Person, Person>();
  const winners = new Map<Person, Person>();
  for (const p of sorted) {
    const match = matchOf(p, byId, directory);
    if (!match) continue;
    matches.set(p, match);
    const leader = winners.get(match);
    if (!leader || compareNewest(p, leader) < 0) winners.set(match, p);
  }
  const copy: Person[] = [];
  const update: PeopleMatch[] = [];
  const drop: PeopleMatch[] = [];
  for (const p of sorted) {
    const match = matches.get(p);
    if (!match) copy.push(p);
    else if (
      winners.get(match) === p &&
      Date.parse(p.updatedAt) > Date.parse(match.updatedAt)
    ) {
      update.push({ own: p, team: match });
    } else drop.push({ own: p, team: match });
  }
  return { copy, update, drop };
}
