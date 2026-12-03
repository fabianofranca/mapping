import {
  batch,
  computed,
  effect,
  signal,
  type ReadonlySignal,
  type Signal,
} from '@preact/signals';
import { z } from 'zod';
import type { Perspective, Project } from '../model';
import type { RootPlacement } from '../model/perspectivePlace';
import { readSetting, writeSetting } from '../utils/safeStorage';
import type { ProjectStore } from './history';

// Perspectives in the store (stage #659, PE2). CONTRACT shared by the fronts of the phase:
// the session creates the state (`createPerspectiveState`), the project actions read the open
// perspective through `openId()`, the review keeps the switch free and the derived state builds the project in view.
//
// - The review (stage #2802, PP4) opens on Full with the switch free. Like the pages, it hands the
//   Proposed view's preview over (`setProposed`): a perspective only the proposal creates can be
//   opened, that choice is never kept (`mapping.openPerspective`) and, when the preview goes away,
//   the perspective that was open before comes back with no notice.
// - The open perspective is UI state (it does not enter undo); `null` = Main. It is kept
//   in this browser by `project.id` (localStorage, through `safeStorage`).
// - The "For everyone" and the "Only me" ones stay together in `project.perspectives` IN MEMORY (so
//   undo, the gestures, the reconciliation on settle and the operations apply to both). The
//   "Only me" ones are those with an id in `localIds`: the session removes them from what it writes to `mapping.json`
//   (`fileProject`) and keeps them in IndexedDB by `project.id`.

/** Where the root created outside Main ended up in it (for the Details notice, PE3). */
export interface ArrivalInfo {
  readonly root: string;
  /** The source perspective. */
  readonly from: string;
  readonly kind: RootPlacement['kind'];
  /** The reference root (`near`/`occupied`), or `null` in the arrival area. */
  readonly referenceId: string | null;
}

/** Notice of a forced switch to Main. */
export type PerspectiveNotice =
  /** The open perspective disappeared (deleted here, in another browser or in an external reload). */
  | { readonly kind: 'removed'; readonly name: string }
  /** The review of a proposal opened Main. */
  | { readonly kind: 'review' }
  /** The Proposed view lacks the open perspective (the proposal deletes it), so it shows Main. */
  | { readonly kind: 'deletedInProposal'; readonly name: string }
  /** Going to an item that the perspective `name` does not show opened Main (`reveal.ts`, stage #883). */
  | { readonly kind: 'outside'; readonly name: string };

export interface PerspectiveState {
  /** The open perspective (`null` = Main). Write only through `open`. */
  readonly id: ReadonlySignal<string | null>;
  /** The open id without tracking (for the actions, inside operations). */
  openId(): string | null;
  /**
   * Opens the perspective (`null` = Main). Refuses (returns `false`) an id the project does not have
   * (in the review's Proposed view: nor the preview, nor a perspective the proposal deletes). It does
   * not enter undo; keeps the choice in this browser, except a perspective only the proposal creates.
   */
  open(id: string | null): boolean;
  /**
   * Opens Main in memory only (the choice kept in this browser stays), with the `review` notice if
   * another perspective was open. The review does it when it opens and when going to an item the
   * open perspective hides. Returns whether a perspective was open.
   */
  openForReview(): boolean;
  /**
   * The review hands over the project the Proposed view shows ("as it would be"), or `null` in the
   * Current view and outside the review. Its perspectives become openable; when it goes away a
   * perspective only it had stops being the open one and the one before comes back, with no notice.
   */
  setProposed(project: Project | null): void;
  /** The perspectives of the view being shown: the preview's in the Proposed view, then the ones the proposal deletes. */
  readonly perspectives: ReadonlySignal<readonly Perspective[]>;
  /** The ids of the perspectives only the proposal creates (empty outside the review's Proposed view). */
  readonly createdByProposal: ReadonlySignal<ReadonlySet<string>>;
  /** The ids of the perspectives the proposal renames or whose roots it changes. */
  readonly changedByProposal: ReadonlySignal<ReadonlySet<string>>;
  /** The ids of the perspectives the proposal deletes. */
  readonly deletedByProposal: ReadonlySignal<ReadonlySet<string>>;
  /** Last notice of a forced switch to Main; the interface shows it and clears it. */
  readonly notice: Signal<PerspectiveNotice | null>;
  /** The arrivals of the last operation that created roots outside Main (empty if none). */
  readonly arrivals: Signal<readonly ArrivalInfo[]>;
  /** Ids of the "Only me" perspectives (the others in `project.perspectives` are "For everyone"). */
  readonly localIds: ReadonlySignal<ReadonlySet<string>>;
  /** There is IndexedDB for the "Only me" ones (without it, the option is disabled, decision 14). */
  readonly localAvailable: boolean;
}

/** The open perspective in `p` (`null` = Main or an id that `p` does not have). */
export function openPerspectiveIn(p: Project, id: string | null): Perspective | null {
  if (id === null) return null;
  return p.perspectives.find((x) => x.id === id) ?? null;
}

/** `p` as it goes to the file: without the "Only me" perspectives (the same object if there are none). */
export function fileProject(p: Project, localIds: ReadonlySet<string>): Project {
  if (localIds.size === 0 || !p.perspectives.some((x) => localIds.has(x.id))) return p;
  return { ...p, perspectives: p.perspectives.filter((x) => !localIds.has(x.id)) };
}

// ---------------------------------------------------------------------------
// The open perspective, kept in this browser

const OPEN_KEY = 'mapping.openPerspective';
const OPEN_VERSION = 1;
/** Projects with the open perspective kept (the most recent ones), in the mold of `canvasFilter`. */
const MAX_PROJECTS = 20;

const openSchema = z.object({ id: z.string().min(1), name: z.string() });
type StoredOpen = z.infer<typeof openSchema>;
type OpenBlob = Readonly<Record<string, StoredOpen>>;

/** Reads the blob from `localStorage`; corrupted text, another version or an invalid entry vanish. */
function readOpenBlob(): OpenBlob {
  const text = readSetting(OPEN_KEY);
  if (text === null) return {};
  try {
    const parsed = z
      .object({ v: z.literal(OPEN_VERSION), open: z.record(z.string(), z.unknown()) })
      .safeParse(JSON.parse(text));
    if (!parsed.success) return {};
    const out: Record<string, StoredOpen> = {};
    for (const [scope, value] of Object.entries(parsed.data.open)) {
      const entry = openSchema.safeParse(value);
      if (entry.success) out[scope] = entry.data;
    }
    return out;
  } catch {
    return {};
  }
}

/** Keeps this project's choice (`null` erases it: Main is the start). */
function writeOpen(projectId: string, entry: StoredOpen | null): void {
  const others = Object.entries(readOpenBlob()).filter(([key]) => key !== projectId);
  const next = entry === null ? others : [...others, [projectId, entry] as const];
  writeSetting(
    OPEN_KEY,
    JSON.stringify({
      v: OPEN_VERSION,
      open: Object.fromEntries(next.slice(-MAX_PROJECTS)),
    }),
  );
}

// ---------------------------------------------------------------------------
// The state

/** The perspectives state plus what the session and the actions need internally. */
export interface PerspectiveStateHandle extends PerspectiveState {
  /** Replaces the set of "Only me" ones (the session, after an external reload). */
  setLocalIds(ids: ReadonlySet<string>): void;
  /** Marks/unmarks a perspective as "Only me". */
  setLocal(id: string, local: boolean): void;
  /** Stops observing the project (closing the session). */
  dispose(): void;
}

export interface PerspectiveStateDeps {
  readonly store: ProjectStore;
  /** `project.id` of the open project: keys the kept choice. */
  readonly projectId: string;
  /** There is IndexedDB for the "Only me" ones. */
  readonly localAvailable: boolean;
  /** Ids of the "Only me" ones that the session already merged into the project on opening. */
  readonly localIds?: ReadonlySet<string>;
  /**
   * Keeps the open perspective in this browser (default `true`). With `false` (a History view) the
   * kept choice is neither read nor written: the state starts at Main and leaves nothing behind.
   */
  readonly remember?: boolean;
}

/** The name of the perspective `id` in `p`, or `null` if `p` does not have it. */
function nameOf(p: Project | null, id: string): string | null {
  return p?.perspectives.find((x) => x.id === id)?.name ?? null;
}

const hasPerspective = (p: Project | null, id: string): boolean => nameOf(p, id) !== null;

const NO_IDS: ReadonlySet<string> = new Set();

/** Same roots, at the same positions. */
function sameItems(a: Perspective, b: Perspective): boolean {
  if (a.items.length !== b.items.length) return false;
  const at = new Map(a.items.map((i) => [i.root, i]));
  return b.items.every((i) => {
    const before = at.get(i.root);
    return before !== undefined && before.x === i.x && before.y === i.y;
  });
}

interface ProposalDiff {
  readonly created: ReadonlySet<string>;
  readonly changed: ReadonlySet<string>;
  readonly deleted: ReadonlySet<string>;
}

const NO_DIFF: ProposalDiff = { created: NO_IDS, changed: NO_IDS, deleted: NO_IDS };

/** What the preview does to the committed perspectives: the ones it creates, renames or moves, and deletes. */
// A perspective's layers are not compared: a proposal never carries or changes them (stage #2802, "Out").
function diffOf(base: Project | null, view: Project | null): ProposalDiff {
  if (base === null || view === null) return NO_DIFF;
  const before = new Map(base.perspectives.map((x) => [x.id, x]));
  const after = new Map(view.perspectives.map((x) => [x.id, x]));
  const created = new Set<string>();
  const changed = new Set<string>();
  for (const [id, next] of after) {
    const prev = before.get(id);
    if (prev === undefined) created.add(id);
    else if (prev.name !== next.name || !sameItems(prev, next)) changed.add(id);
  }
  const deleted = new Set([...before.keys()].filter((id) => !after.has(id)));
  return { created, changed, deleted };
}

/** The view's perspectives, then the committed ones the view lacks. */
function listOf(base: Project | null, view: Project | null): readonly Perspective[] {
  const committed = base?.perspectives ?? [];
  if (view === null) return committed;
  const kept = new Set(view.perspectives.map((x) => x.id));
  const gone = committed.filter((x) => !kept.has(x.id));
  return gone.length === 0 ? view.perspectives : [...view.perspectives, ...gone];
}

/**
 * Creates the perspectives state of a session. The open one is born from the choice kept for the
 * `project.id` (if the perspective disappeared, opens Main with the `removed` notice); an `effect`
 * over the confirmed project takes to Main, with the notice, whoever was in a perspective that
 * ceased to exist (deleted here, undone or in an external reload).
 */
export function createPerspectiveState(
  deps: PerspectiveStateDeps,
): PerspectiveStateHandle {
  const { store, projectId } = deps;
  const remember = deps.remember ?? true;
  const keep = (entry: StoredOpen | null): void => {
    if (remember) writeOpen(projectId, entry);
  };
  /** The kept choice of the committed project (`null` = Main). */
  const chosen = signal<string | null>(null);
  /** The project the review's Proposed view shows; `null` outside it. */
  const proposed = signal<Project | null>(null);
  /** The perspective of `proposed` the person opened that the committed project lacks; never kept. */
  const proposedChoice = signal<string | null>(null);
  const notice = signal<PerspectiveNotice | null>(null);
  const arrivals = signal<readonly ArrivalInfo[]>([]);
  const localIds = signal<ReadonlySet<string>>(deps.localIds ?? new Set());
  /** The name of the open one the last time the project had it (for the `removed` notice). */
  let knownName = '';

  const saved = remember ? readOpenBlob()[projectId] : undefined;
  if (saved !== undefined) {
    const name = nameOf(store.committed.peek(), saved.id);
    if (name !== null) {
      chosen.value = saved.id;
      knownName = name;
    } else {
      notice.value = { kind: 'removed', name: saved.name };
      keep(null);
    }
  }

  // Never a perspective the project in view lacks: the review's choice of one only the preview has,
  // else the kept choice; and when the preview deletes that one, Main (the effect below says so).
  const openId = computed((): string | null => {
    const view = proposed.value;
    const extra = proposedChoice.value;
    if (extra !== null && hasPerspective(view, extra)) return extra;
    const open = chosen.value;
    return view !== null && open !== null && !hasPerspective(view, open) ? null : open;
  });

  const stop = effect(() => {
    const p = store.committed.value;
    const id = chosen.peek();
    if (p === null || id === null) return;
    const name = nameOf(p, id);
    if (name === null) {
      batch(() => {
        chosen.value = null;
        notice.value = { kind: 'removed', name: knownName };
      });
      keep(null);
    } else if (name !== knownName) {
      knownName = name;
      keep({ id, name });
    }
  });

  // The Proposed view lacks the open perspective: tell it once while it stays that way.
  let announcedDeleted = false;
  const stopDeleted = effect(() => {
    const view = proposed.value;
    const open = chosen.value;
    const gone = view !== null && open !== null && !hasPerspective(view, open);
    if (gone && !announcedDeleted) {
      notice.value = {
        kind: 'deletedInProposal',
        name: nameOf(store.committed.peek(), open) ?? knownName,
      };
    }
    announcedDeleted = gone;
  });

  const diff = computed(() => diffOf(store.committed.value, proposed.value));

  /** Opens a perspective the committed project lacks: only the preview's, never kept. */
  const openFromPreview = (id: string): boolean => {
    if (!hasPerspective(proposed.peek(), id)) return false;
    proposedChoice.value = id;
    return true;
  };

  return {
    id: openId,
    openId: () => openId.peek(),
    open(id) {
      if (id === null) {
        batch(() => {
          chosen.value = null;
          proposedChoice.value = null;
        });
        knownName = '';
        keep(null);
        return true;
      }
      const name = nameOf(store.committed.peek(), id);
      if (name === null) return openFromPreview(id);
      const view = proposed.peek();
      if (view !== null && !hasPerspective(view, id)) return false;
      knownName = name;
      batch(() => {
        chosen.value = id;
        proposedChoice.value = null;
      });
      keep({ id, name });
      return true;
    },
    openForReview() {
      // Only the in-memory choice changes: the kept one returns when the app reopens.
      let changed = false;
      batch(() => {
        if (chosen.peek() === null && proposedChoice.peek() === null) return;
        changed = true;
        chosen.value = null;
        proposedChoice.value = null;
        notice.value = { kind: 'review' };
      });
      return changed;
    },
    setProposed(project) {
      batch(() => {
        proposed.value = project;
        const extra = proposedChoice.peek();
        if (extra !== null && !hasPerspective(project, extra))
          proposedChoice.value = null;
      });
    },
    perspectives: computed(() => listOf(store.committed.value, proposed.value)),
    createdByProposal: computed(() => diff.value.created),
    changedByProposal: computed(() => diff.value.changed),
    deletedByProposal: computed(() => diff.value.deleted),
    notice,
    arrivals,
    localIds,
    localAvailable: deps.localAvailable,
    setLocalIds(ids) {
      localIds.value = ids;
    },
    setLocal(id, local) {
      const next = new Set(localIds.peek());
      if (local) next.add(id);
      else next.delete(id);
      localIds.value = next;
    },
    dispose() {
      stop();
      stopDeleted();
    },
  };
}
