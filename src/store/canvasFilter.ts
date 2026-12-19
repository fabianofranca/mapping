import { z } from 'zod';
import { readSetting, writeSetting } from '../utils/safeStorage';
import type { EditorUi } from './ui';

// The canvas filter (the eye; stage #3181): what the canvas shows, the same in View and in Edit.
// The choice is UI state: it does not go to `mapping.json` nor into undo. It is kept per project
// copy, in this browser (`ProjectStorage.copyId`), following the model of the review resume
// (`review.ts`): a versioned blob in `localStorage`, validated with zod, the most recent copies.
// Without `copyId`, it only applies to the session.

export interface CanvasFilter {
  /** The whole container: photo or background, name, outline and the container's ⚠. */
  readonly containers: boolean;
  /** The markings' outline, halo, name header, ⚠ and mention ring. */
  readonly markings: boolean;
  /** The arrows. */
  readonly arrows: boolean;
  /** The comment pins (the draft pin of a conversation being written always shows). */
  readonly comments: boolean;
  /** The notice pills and the arrival strip. */
  readonly notices: boolean;
  /**
   * Ids of the specializations (`layer.spec.specId`) whose drawings are unchecked. Storing the
   * unchecked ones (and not the checked ones) makes a new specialization start checked; ids that
   * no longer exist have no effect.
   */
  readonly hiddenDrawings: ReadonlySet<string>;
  /** Ids of the layers whose marker is unchecked; a new layer starts checked. */
  readonly hiddenMarkers: ReadonlySet<string>;
}

type FilterFlag = 'containers' | 'markings' | 'arrows' | 'comments' | 'notices';

const NO_IDS: ReadonlySet<string> = new Set();

/** The start: everything checked. */
export const FILTER_START: CanvasFilter = {
  containers: true,
  markings: true,
  arrows: true,
  comments: true,
  notices: true,
  hiddenDrawings: NO_IDS,
  hiddenMarkers: NO_IDS,
};

/** True when something is unchecked: a flag is off or a specialization's drawings or a layer's marker is hidden. */
export function isFiltered(filter: CanvasFilter): boolean {
  return (
    !filter.containers ||
    !filter.markings ||
    !filter.arrows ||
    !filter.comments ||
    !filter.notices ||
    filter.hiddenDrawings.size > 0 ||
    filter.hiddenMarkers.size > 0
  );
}

/** Changes the given items; the rest stays. */
export function setCanvasFilter(
  ui: EditorUi,
  patch: Partial<Pick<CanvasFilter, FilterFlag>>,
): void {
  ui.canvasFilter.value = { ...ui.canvasFilter.peek(), ...patch };
}

function toggled(set: ReadonlySet<string>, id: string): ReadonlySet<string> {
  const next = new Set(set);
  if (!next.delete(id)) next.add(id);
  return next;
}

/** Unchecks the specialization's drawings if they were checked, and checks them if they were unchecked. */
export function toggleDrawings(ui: EditorUi, specId: string): void {
  const current = ui.canvasFilter.peek();
  ui.canvasFilter.value = {
    ...current,
    hiddenDrawings: toggled(current.hiddenDrawings, specId),
  };
}

/** Unchecks the layer's marker if it was checked, and checks it if it was unchecked. */
export function toggleMarkers(ui: EditorUi, layerId: string): void {
  const current = ui.canvasFilter.peek();
  ui.canvasFilter.value = {
    ...current,
    hiddenMarkers: toggled(current.hiddenMarkers, layerId),
  };
}

// ---------------------------------------------------------------------------
// Persistence per project copy

const KEY = 'mapping.viewShow';
const VERSION = 3;
/** Project copies with a stored choice (the most recent ones). */
const MAX_COPIES = 20;

const copySchema = z.object({
  containers: z.boolean(),
  markings: z.boolean(),
  arrows: z.boolean(),
  comments: z.boolean(),
  notices: z.boolean(),
  hiddenDrawings: z.array(z.string()),
  hiddenMarkers: z.array(z.string()),
});
type StoredCopy = z.infer<typeof copySchema>;

// Version 2 (before the layer markers): read once as decision 27 of #5127 says.
const copySchemaV2 = z.object({
  containers: z.boolean(),
  images: z.boolean(),
  outline: z.boolean(),
  names: z.boolean(),
  arrows: z.boolean(),
  hiddenDrawings: z.array(z.string()),
});

function fromV2(copy: z.infer<typeof copySchemaV2>): StoredCopy {
  return {
    containers: copy.containers || copy.images,
    markings: copy.outline || copy.names,
    arrows: copy.arrows,
    comments: true,
    notices: true,
    hiddenDrawings: copy.hiddenDrawings,
    hiddenMarkers: [],
  };
}

type Blob = Readonly<Record<string, StoredCopy>>;

function readCopy(version: number, value: unknown): StoredCopy | null {
  if (version === 2) {
    const old = copySchemaV2.safeParse(value);
    return old.success ? fromV2(old.data) : null;
  }
  const copy = copySchema.safeParse(value);
  return copy.success ? copy.data : null;
}

/** Reads the copies from `localStorage`; corrupted text, an unknown version or an invalid copy disappear. */
function readCopies(): Blob {
  const text = readSetting(KEY);
  if (text === null) return {};
  try {
    const parsed = z
      .object({
        v: z.union([z.literal(VERSION), z.literal(2)]),
        copies: z.record(z.string(), z.unknown()),
      })
      .safeParse(JSON.parse(text));
    if (!parsed.success) return {};
    const copies: Record<string, StoredCopy> = {};
    for (const [scope, value] of Object.entries(parsed.data.copies)) {
      const copy = readCopy(parsed.data.v, value);
      if (copy !== null) copies[scope] = copy;
    }
    return copies;
  } catch {
    return {};
  }
}

function toStored(show: CanvasFilter): StoredCopy {
  return {
    containers: show.containers,
    markings: show.markings,
    arrows: show.arrows,
    comments: show.comments,
    notices: show.notices,
    hiddenDrawings: [...show.hiddenDrawings],
    hiddenMarkers: [...show.hiddenMarkers],
  };
}

function fromStored(copy: StoredCopy): CanvasFilter {
  return {
    containers: copy.containers,
    markings: copy.markings,
    arrows: copy.arrows,
    comments: copy.comments,
    notices: copy.notices,
    hiddenDrawings: new Set(copy.hiddenDrawings),
    hiddenMarkers: new Set(copy.hiddenMarkers),
  };
}

/** The blob with this copy's choice last (the most recent) and only the most recent ones. */
function withCopy(copies: Blob, scope: string, copy: StoredCopy): Blob {
  const others = Object.entries(copies).filter(([key]) => key !== scope);
  return Object.fromEntries([...others, [scope, copy]].slice(-MAX_COPIES));
}

/**
 * Applies this project copy's stored choice and starts storing each change. Without
 * `copyId` (`undefined` or empty), nothing is read or written: the choice only applies to the session.
 * Returns whoever stops storing.
 */
export function attachCanvasFilterPersistence(
  ui: EditorUi,
  copyId: string | undefined,
): () => void {
  if (copyId === undefined || copyId === '') return () => undefined;
  const saved = readCopies()[copyId];
  if (saved !== undefined) ui.canvasFilter.value = fromStored(saved);
  let first = true;
  return ui.canvasFilter.subscribe((show) => {
    // The first call is the current value (already stored or the start): only changes write.
    if (first) {
      first = false;
      return;
    }
    const blob = withCopy(readCopies(), copyId, toStored(show));
    writeSetting(KEY, JSON.stringify({ v: VERSION, copies: blob }));
  });
}
