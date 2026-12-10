import { computed, effect, untracked, type ReadonlySignal } from '@preact/signals';
import {
  mentionInbox,
  peopleDirectory,
  personColorFor,
  personFor,
  projectIndex,
  type Person,
  type PersonColor,
  type MentionItem,
  type Project,
  type Thread,
} from '../model';
import type { Identity } from './identity';
import type { ProjectSession } from './session';
import { markKeysSeen, seenEntries, syncFound, type SeenEntry } from './mentionSeen';
import { lastReadAt, markThreadRead, threadReads } from './threadReads';
import type { EditorUi } from './ui';

// "Mentions to you" for the open project (stage #4149, MN6, decisions 20 to 22): the current person's items
// (`model/mentionInbox.ts`) with the seen state of this device (`store/mentionSeen.ts` for a field item, the
// conversation's `lastReadAt` for a message), the count of new ones, and what marks them seen. The seen state is UI
// state of this browser: it never touches the project or its undo.

/** An item with its state on this device. */
export interface MentionRow {
  readonly item: MentionItem;
  readonly isNew: boolean;
  /** The message's `at`, or for a field item the instant this device first found it (ISO 8601). */
  readonly when: string;
}

export interface MentionInbox {
  /** The current person's email; `null` with no current person or no memory on this device (the inbox is then empty). */
  readonly email: ReadonlySignal<string | null>;
  /** Every item, newest first. */
  readonly rows: ReadonlySignal<readonly MentionRow[]>;
  readonly newItems: ReadonlySignal<readonly MentionRow[]>;
  readonly earlierItems: ReadonlySignal<readonly MentionRow[]>;
  readonly newCount: ReadonlySignal<number>;
  /** The annotations with a `text` item (a `mentions` field that names the person), seen or not: the List filter "Mentions me". */
  readonly textAnnotations: ReadonlySignal<ReadonlySet<string>>;
  /** The annotations with an `assigned` item (a `person` field that holds the person): the List filter "I'm responsible". */
  readonly assignedAnnotations: ReadonlySignal<ReadonlySet<string>>;
  /** The markings with a new `text` or `assigned` item: the canvas draws a ring around each until it is seen. */
  readonly ringMarkings: ReadonlySignal<ReadonlySet<string>>;
  /** The current person's color (their profile's, else the one derived from the email), for the ring. */
  readonly colorName: ReadonlySignal<PersonColor>;
  /** Marks the items with these keys seen (a message item marks its conversation read up to its last message). */
  markSeen(keys: readonly string[]): void;
  /** Marks every new item seen. */
  markAllSeen(): void;
  /** Stops following the selection and the project. */
  dispose(): void;
}

export interface MentionInboxSources {
  /** The project in view (without gesture previews): the items are read from it. */
  readonly project: ReadonlySignal<Project | null>;
  /** The project store's revision: `0` right after a load (the files), above it after this session's operations. */
  readonly revision: ReadonlySignal<number>;
  readonly threads: ReadonlySignal<readonly Thread[]>;
  /** The current person (`session.who.effective`). */
  readonly identity: ReadonlySignal<Identity | null>;
  /**
   * The project copy where the seen state is kept; `null` (no copy, or a History view that keeps no memory) means
   * no inbox: there is nowhere to remember what was seen.
   */
  readonly copyId: string | null;
  readonly ui: Pick<EditorUi, 'selection'>;
  /** The project's profiles, for the person's color; without them the color derives from the email. */
  readonly people?: ReadonlySignal<readonly Person[]>;
  readonly now?: () => string;
}

const NO_IDS: ReadonlySet<string> = new Set();

const byNewest = (a: MentionRow, b: MentionRow): number =>
  Date.parse(b.when) - Date.parse(a.when);

/** Is the message item read: its conversation was read at or after it. */
function messageSeen(copyId: string, item: MentionItem): boolean {
  const read = lastReadAt(copyId, item.threadId ?? '');
  return read !== null && Date.parse(read) >= Date.parse(item.at ?? '');
}

/**
 * Is a field item new: the device has not found it, nobody saw it, or its text changed after it was seen (the entry's
 * signature differs; an entry without one adopts the current signature at the next sync and stays as it was).
 */
function entryIsNew(entry: SeenEntry | undefined, item: MentionItem): boolean {
  if (entry === undefined || entry.seen === null) return true;
  return item.signature !== '' && entry.sig !== undefined && entry.sig !== item.signature;
}

export function createMentionInbox(sources: MentionInboxSources): MentionInbox {
  const { copyId, ui } = sources;
  const now = sources.now ?? (() => new Date().toISOString());

  const email = computed(() =>
    copyId === null ? null : (sources.identity.value?.email.trim() ?? null) || null,
  );

  const items = computed((): readonly MentionItem[] => {
    const p = sources.project.value;
    const me = email.value;
    return p === null || me === null ? [] : mentionInbox(p, sources.threads.value, me);
  });

  const rows = computed((): readonly MentionRow[] => {
    const me = email.value;
    if (me === null || copyId === null) return [];
    // Reading both makes the rows follow what `markSeen` writes.
    void threadReads.value;
    const entries = seenEntries(copyId, me);
    return items.value
      .map((item): MentionRow => {
        if (item.kind === 'message') {
          return { item, isNew: !messageSeen(copyId, item), when: item.at ?? '' };
        }
        const entry = entries[item.key];
        return { item, isNew: entryIsNew(entry, item), when: entry?.first ?? now() };
      })
      .sort(byNewest);
  });

  const annotationsOf = (kinds: readonly string[]) =>
    computed((): ReadonlySet<string> => {
      const ids = items.value
        .filter((item) => kinds.includes(item.kind) && item.annotationId !== null)
        .map((item) => item.annotationId as string);
      return ids.length === 0 ? NO_IDS : new Set(ids);
    });
  const textAnnotations = annotationsOf(['text']);
  const assignedAnnotations = annotationsOf(['assigned']);

  const newItems = computed(() => rows.value.filter((row) => row.isNew));
  const earlierItems = computed(() => rows.value.filter((row) => !row.isNew));
  const newCount = computed(() => newItems.value.length);

  const ringMarkings = computed((): ReadonlySet<string> => {
    const p = sources.project.value;
    if (p === null) return NO_IDS;
    const { annotations } = projectIndex(p);
    const ids = new Set<string>();
    for (const { item } of newItems.value) {
      const annotation =
        item.annotationId === null ? undefined : annotations.get(item.annotationId);
      if (annotation) ids.add(annotation.markingId);
    }
    return ids.size === 0 ? NO_IDS : ids;
  });

  const colorName = computed((): PersonColor => {
    const me = email.value;
    const profile =
      me === null || !sources.people
        ? null
        : personFor(peopleDirectory(sources.people.value, sources.threads.value), me);
    return profile?.color ?? personColorFor(me);
  });

  // Records what the device finds. A field item that appears while the same person works in this session, through a
  // store action or accepting a proposal (the project changed and its revision is above zero), is seen at once; one
  // that comes with the files (opening, a reload: revision zero) or with a change of person is new.
  let lastProject: Project | null = null;
  let lastEmail: string | null = null;
  const stopSync = effect(() => {
    const found = items.value;
    const me = email.value;
    const p = sources.project.value;
    const revision = sources.revision.value;
    untracked(() => {
      // Without a project (closed, or not loaded yet) `found` is empty by absence, not by removal: syncing would wipe the marks.
      if (me !== null && copyId !== null && p !== null) {
        const bySession =
          lastEmail === me && lastProject !== null && p !== lastProject && revision !== 0;
        syncFound(
          copyId,
          me,
          found
            .filter((item) => item.kind !== 'message')
            .map((item) => ({ key: item.key, bySession, sig: item.signature })),
          now(),
        );
      }
      lastProject = p;
      lastEmail = me;
    });
  });

  /** The conversation of a message item is read up to its last message (opening it marks it read the same way). */
  function markConversationRead(copy: string, item: MentionItem): void {
    const thread = sources.threads.peek().find((t) => t.id === item.threadId);
    const last = thread?.messages.at(-1)?.at;
    markThreadRead(copy, item.threadId ?? '', last ?? item.at ?? now());
  }

  function markSeen(keys: readonly string[]): void {
    const me = email.peek();
    if (me === null || copyId === null || keys.length === 0) return;
    const wanted = new Set(keys);
    const picked = items.peek().filter((item) => wanted.has(item.key));
    const fields = picked.filter((item) => item.kind !== 'message');
    markKeysSeen(
      copyId,
      me,
      fields.map((item) => item.key),
      now(),
    );
    for (const item of picked) {
      if (item.kind === 'message') markConversationRead(copyId, item);
    }
  }

  // Selecting a marking or an arrow marks the field items of its annotations seen.
  const stopSelection = effect(() => {
    const selection = ui.selection.value;
    if (selection === null || selection.kind === 'image') return;
    untracked(() => {
      const p = sources.project.peek();
      if (p === null) return;
      const annotations = projectIndex(p).annotations;
      const keys = newItems
        .peek()
        .filter(({ item }) => {
          if (item.annotationId === null) return false;
          return annotations.get(item.annotationId)?.markingId === selection.id;
        })
        .map(({ item }) => item.key);
      markSeen(keys);
    });
  });

  return {
    email,
    rows,
    newItems,
    earlierItems,
    newCount,
    textAnnotations,
    assignedAnnotations,
    ringMarkings,
    colorName,
    markSeen,
    markAllSeen: () => markSeen(newItems.peek().map(({ item }) => item.key)),
    dispose() {
      stopSync();
      stopSelection();
    },
  };
}

/** The mention inbox of an open project, with its memory in this browser (none in a History view: `remember` false). */
export function createSessionMentionInbox(
  session: ProjectSession,
  ui: Pick<EditorUi, 'selection'>,
): MentionInbox {
  return createMentionInbox({
    project: session.store.committed,
    revision: session.store.revision,
    threads: session.threads.list,
    identity: session.who.effective,
    copyId: session.remember ? (session.storage.copyId ?? null) : null,
    ui,
    people: session.people.list,
  });
}
