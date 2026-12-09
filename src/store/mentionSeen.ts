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
      z.record(z.string(), z.object({ first: z.string(), seen: z.string().nullable() })),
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
}

/**
 * Records what the person's inbox holds now: a key this device had not found gets `first` = `now` (and `seen` = `now`
 * when it came through this session's own operation); a key already known keeps its entry; a key no longer present
 * is dropped. Nothing is written when nothing changes.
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
  const present = new Set(kept.map((f) => f.key));
  const added = kept.filter((f) => !(f.key in known));
  const dropped = Object.keys(known).filter((key) => !present.has(key));
  if (added.length === 0 && dropped.length === 0) return;
  update(copyId, email, (entries) => {
    const next: Record<string, SeenEntry> = {};
    for (const f of kept) {
      next[f.key] = entries[f.key] ?? {
        first: now,
        seen: f.bySession ? now : null,
      };
    }
    return next;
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
      next[key] = { first: entry?.first ?? now, seen: now };
    }
    return next;
  });
}
