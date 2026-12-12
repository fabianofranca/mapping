import { editedBySomeoneElse, type AuthorStamp, type Authored } from '../authorship';
import { MENTION_TEXT_PREFIX } from '../mentionGrammar';
import {
  formatMention,
  mentionFaceOf,
  storedNameFace,
  type MentionFace,
  type PeopleLookup,
} from '../mentions';
import { normalizeEmail } from '../threadUsers';
import type { FieldValue } from './componentFormat';
import { AUTHOR_PREFIX, EDITOR_PREFIX } from './expressions';

// The names live in `expressions.ts` (the parser reads them without loading the people code).
// The `$author.*` and `$editor.*` pseudo-fields (stage #4196, AU5, decisions 20 to 22): who created a marking and who last
// edited it, as reserved drawing values any library can read. Pure: no DOM; the date is in the local time zone of the
// machine that draws (as `src/model/backups.ts` does), so the app and the MCP draw the same text.

export interface AuthorshipValues {
  /** The reserved values; a key is absent when its value is unknown. */
  readonly values: Readonly<Record<string, FieldValue>>;
  /** The faces of the people named, for the reserved `$mentionFaces` (the chip of a bare `$author.mention`). */
  readonly faces: readonly MentionFace[];
}

const NOTHING: AuthorshipValues = { values: {}, faces: [] };
const pad = (n: number): string => String(n).padStart(2, '0');

/** `YYYY-MM-DD` of an ISO instant in the machine's local time zone; empty for an instant that does not parse. */
function localDate(at: string): string {
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Writes one stamp's values under `prefix` (`$author.` or `$editor.`), the person's face last into `faces`. */
function stampValues(
  prefix: string,
  stamp: AuthorStamp,
  people: PeopleLookup,
  out: Record<string, FieldValue>,
  faces: MentionFace[],
): void {
  const date = localDate(stamp.at);
  if (date !== '') out[`${prefix}date`] = date;
  const by = stamp.by;
  if (by === undefined) return;
  const face = people.has(normalizeEmail(by.email))
    ? mentionFaceOf(people, by.email)
    : storedNameFace(by.email, by.name);
  out[`${prefix}name`] = face.name;
  out[`${prefix}mention`] = `@${face.name}`;
  // The stored text of the mention, which a bare `{ "$field": "$author.mention" }` run item draws as a chip.
  out[`${MENTION_TEXT_PREFIX}${prefix}mention`] = formatMention(face.email);
  if (!faces.some((f) => f.email === face.email)) faces.push(face);
}

/**
 * The authorship values of a marking or an arrow (decision 20): the creator's name, mention and date, and the last
 * edit's only when `editedBySomeoneElse` holds (without `edited.by` its date stays, its name and mention are absent).
 * The name is the profile's current one in `people`, else the stored one. Nothing is returned without the stamps or
 * without an item (a preview has none).
 */
export function authorshipDrawingValues(
  item: Authored | undefined,
  people: PeopleLookup = new Map(),
): AuthorshipValues {
  if (item === undefined || (item.created === undefined && item.edited === undefined))
    return NOTHING;
  const values: Record<string, FieldValue> = {};
  const faces: MentionFace[] = [];
  if (item.created !== undefined)
    stampValues(AUTHOR_PREFIX, item.created, people, values, faces);
  if (item.edited !== undefined && editedBySomeoneElse(item))
    stampValues(EDITOR_PREFIX, item.edited, people, values, faces);
  return { values, faces };
}
