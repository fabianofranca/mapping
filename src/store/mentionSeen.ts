import { signal } from '@preact/signals';
import { z } from 'zod';
import { normalizeEmail } from '../model';
import { readSetting, writeSetting } from '../utils/safeStorage';

// The seen state of the "Mentions to you" inbox, per device (stage #4149, MN6, decision 21): for each project copy
// (`ProjectStorage.copyId`, like `threadReads`) and each person email, the `text` and `assigned` items this device has
// found: `first` is when it first found one (the "when" its row shows; the project does not record authorship) and
// `seen` is `null` or the instant the person saw it. A versioned, validated `localStorage` blob, always through
// `safeStorage`; it never goes into the project or `mapping.json`. A `message` item has no entry here: its seen
// state is the conversation's `lastReadAt` (`store/threadReads.ts`). An unknown version, corrupt text or a wrong
// format are discarded (everything reads as new), not migrated.
//
// An absence never forgets (stage #4752, decision 4): a key the inbox no longer lists keeps its entry, so a close, a
// load or an assignment that leaves and comes back cannot reset what was seen; only the limit drops entries, the
// least recently found first. A `text` entry carries `sig`, the signature of the text it was seen with
// (`model/mentionInbox.ts`): a different one makes it new again (decision 5). An entry without `sig` (written before
// it existed) adopts the current one and stays as it was (decision 6).

const SEEN_KEY = 'mapping.mentionSeen';
const SEEN_VERSION = 1;
/** Keys remembered per copy and person (the most recently found). */
export const MAX_KEYS = 1000;
/** Project copies remembered (the most recently touched). */
export const MAX_COPIES = 20;

export interface SeenEntry {
  /** When this device first found the item (ISO 8601). */
  readonly first: string;
  /** When the person saw it, or `null` while it is new. */
  readonly seen: string | null;
  /** The signature of the text the entry was found with (a `text` item only); absent on older entries. */
  readonly sig?: string;
}

type Entries = Readonly<Record<string, SeenEntry>>;
/** Copy → person email → item key → entry. */
type Blob = Readonly<Record<string, Readonly<Record<string, Entries>>>>;

const blobSchema = z.object({
  v: z.literal(SEEN_VERSION),
  seen: z.record(
    z.string(),
    z.record(
      z.string(),
      z.record(
        z.string(),
        z.object({
          first: z.string(),
          seen: z.string().nullable(),
          sig: z.string().optional(),
        }),
      ),
    ),
  ),
});

function parseBlob(raw: string | null): Blob {
  if (raw === null || raw === '') return {};
  try {
    const parsed = blobSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data.seen : {};
  } catch {
    return {};
  }
}

const state = signal<Blob>(parseBlob(readSetting(SEEN_KEY)));

/** What this device found for the person in the copy. Reading it in a `computed` follows the writes. */
export function seenEntries(copyId: string, email: string): Entries {
  return state.value[copyId]?.[normalizeEmail(email)] ?? NO_ENTRIES;
}

const NO_ENTRIES: Entries = {};

/**
 * Applies `change` to the person's entries over the blob re-read from the storage (another tab may have written
 * since our read, and merging by key does not erase its marks). With no readable storage it starts from what the
 * session already knows. The touched copy goes to the end and the limits drop the oldest.
 */
function update(
  copyId: string,
  email: string,
  change: (entries: Entries) => Entries,
): void {
  const raw = readSetting(SEEN_KEY);
  const base = raw === null ? state.peek() : parseBlob(raw);
  const person = normalizeEmail(email);
  const copy = base[copyId] ?? {};
  const changed = change(copy[person] ?? NO_ENTRIES);
  const others = Object.entries(base).filter(([id]) => id !== copyId);
  const next: Blob = Object.fromEntries(
    [
      ...others,
      [
        copyId,
        {
          ...copy,
          [person]: Object.fromEntries(Object.entries(changed).slice(-MAX_KEYS)),
        },
      ] as const,
    ].slice(-MAX_COPIES),
  );
  state.value = next;
  writeSetting(SEEN_KEY, JSON.stringify({ v: SEEN_VERSION, seen: next }));
}

/** An item the person has now, and whether it appeared through an operation of this session (it is then seen at once). */
export interface FoundKey {
  readonly key: string;
  readonly bySession: boolean;
  /** The signature of a `text` item (`MentionItem.signature`); empty or absent on the other kinds. */
  readonly sig?: string;
}

const withSig = (entry: SeenEntry, sig: string): SeenEntry =>
  sig === '' ? entry : { ...entry, sig };

/** The entry for a key found now, given what the device knew of it (`undefined` for a key it had not found). */
function foundEntry(known: SeenEntry | undefined, f: FoundKey, now: string): SeenEntry {
  const sig = f.sig ?? '';
  if (known === undefined) {
    return withSig({ first: now, seen: f.bySession ? now : null }, sig);
  }
  // An entry without a signature (or an item without one) never changes; the first one adopts what it finds now.
  if (sig === '' || known.sig === sig) return known;
  if (known.sig === undefined) return { ...known, sig };
  return withSig({ first: now, seen: f.bySession ? now : null }, sig);
}

/**
 * Records what the person's inbox holds now: a key this device had not found gets `first` = `now` (and `seen` = `now`
 * when it came through this session's own operation); a key already known keeps its entry, unless its text signature
 * changed (new again, `first` = `now`, or seen at once through this session); a key no longer present keeps its
 * entry. When it writes, the present keys move to the end, so the limit drops the ones not found for the longest.
 * Nothing is written when nothing changes.
 */
export function syncFound(
  copyId: string,
  email: string,
  found: readonly FoundKey[],
  now: string,
): void {
  const known = seenEntries(copyId, email);
  // Beyond the limit the oldest are not remembered at all (the same ones every time), so a resync never re-adds what
  // `update` would drop again.
  const kept = found.slice(-MAX_KEYS);
  if (kept.every((f) => foundEntry(known[f.key], f, now) === known[f.key])) return;
  update(copyId, email, (current) => {
    const present = new Set(kept.map((f) => f.key));
    return Object.fromEntries([
      ...Object.entries(current).filter(([key]) => !present.has(key)),
      ...kept.map((f) => [f.key, foundEntry(current[f.key], f, now)] as const),
    ]);
  });
}

/** Marks the keys seen at `now`. Never goes back: a key already seen keeps its date; an unknown key is recorded. */
export function markKeysSeen(
  copyId: string,
  email: string,
  keys: readonly string[],
  now: string,
): void {
  const known = seenEntries(copyId, email);
  if (keys.every((key) => known[key]?.seen != null)) return;
  update(copyId, email, (entries) => {
    const next: Record<string, SeenEntry> = { ...entries };
    for (const key of keys) {
      const entry = next[key];
      if (entry?.seen != null) continue;
      next[key] = { ...entry, first: entry?.first ?? now, seen: now };
    }
    return next;
  });
}
