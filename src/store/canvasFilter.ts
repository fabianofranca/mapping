import { z } from 'zod';
import { readSetting, writeSetting } from '../utils/safeStorage';
import type { EditorUi } from './ui';

// The canvas filter (the eye; stage #3181): what the canvas shows, the same in View and in Edit.
// The choice is UI state: it does not go to `mapping.json` nor into undo. It is kept per project
// copy, in this browser (`ProjectStorage.copyId`), following the model of the review resume
// (`review.ts`): a versioned blob in `localStorage`, validated with zod, the most recent copies.
// Without `copyId`, it only applies to the session.

export interface CanvasFilter {
  /** The name above the container and the outline of the container without a file (the background stays). */
  readonly containers: boolean;
  /** The photos' bitmap. */
  readonly images: boolean;
  /** The border and halo of the markings. */
  readonly outline: boolean;
  /** The header with the name inside the marking. */
  readonly names: boolean;
  /** The arrows. */
  readonly arrows: boolean;
  /**
   * Ids of the specializations (`layer.spec.specId`) whose drawings are unchecked. Storing the
   * unchecked ones (and not the checked ones) makes a new specialization start checked; ids that
   * no longer exist have no effect.
   */
  readonly hiddenDrawings: ReadonlySet<string>;
}

type FilterFlag = 'containers' | 'images' | 'outline' | 'names' | 'arrows';

const NO_DRAWINGS: ReadonlySet<string> = new Set();

/** The start: everything checked. */
export const FILTER_START: CanvasFilter = {
  containers: true,
  images: true,
  outline: true,
  names: true,
  arrows: true,
  hiddenDrawings: NO_DRAWINGS,
};

/** True when something is unchecked: a flag is off or a specialization's drawings are hidden. */
export function isFiltered(filter: CanvasFilter): boolean {
  return (
    !filter.containers ||
    !filter.images ||
    !filter.outline ||
    !filter.names ||
    !filter.arrows ||
    filter.hiddenDrawings.size > 0
  );
}

/** Changes the given items; the rest stays. */
export function setCanvasFilter(
  ui: EditorUi,
  patch: Partial<Pick<CanvasFilter, FilterFlag>>,
): void {
  ui.canvasFilter.value = { ...ui.canvasFilter.peek(), ...patch };
}

/** Unchecks the specialization's drawings if they were checked, and checks them if they were unchecked. */
export function toggleDrawings(ui: EditorUi, specId: string): void {
  const current = ui.canvasFilter.peek();
  const hidden = new Set(current.hiddenDrawings);
  if (!hidden.delete(specId)) hidden.add(specId);
  ui.canvasFilter.value = { ...current, hiddenDrawings: hidden };
}

// ---------------------------------------------------------------------------
// Persistence per project copy

const KEY = 'mapping.viewShow';
const VERSION = 2;
/** Project copies with a stored choice (the most recent ones). */
const MAX_COPIES = 20;

const copySchema = z.object({
  containers: z.boolean(),
  images: z.boolean(),
  outline: z.boolean(),
  names: z.boolean(),
  arrows: z.boolean(),
  hiddenDrawings: z.array(z.string()),
});
type StoredCopy = z.infer<typeof copySchema>;

type Blob = Readonly<Record<string, StoredCopy>>;

/** Reads the copies from `localStorage`; corrupted text, another version or an invalid copy disappear. */
function readCopies(): Blob {
  const text = readSetting(KEY);
  if (text === null) return {};
  try {
    const parsed = z
      .object({ v: z.literal(VERSION), copies: z.record(z.string(), z.unknown()) })
      .safeParse(JSON.parse(text));
    if (!parsed.success) return {};
    const copies: Record<string, StoredCopy> = {};
    for (const [scope, value] of Object.entries(parsed.data.copies)) {
      const copy = copySchema.safeParse(value);
      if (copy.success) copies[scope] = copy.data;
    }
    return copies;
  } catch {
    return {};
  }
}

function toStored(show: CanvasFilter): StoredCopy {
  return {
    containers: show.containers,
    images: show.images,
    outline: show.outline,
    names: show.names,
    arrows: show.arrows,
    hiddenDrawings: [...show.hiddenDrawings],
  };
}

function fromStored(copy: StoredCopy): CanvasFilter {
  return {
    containers: copy.containers,
    images: copy.images,
    outline: copy.outline,
    names: copy.names,
    arrows: copy.arrows,
    hiddenDrawings: new Set(copy.hiddenDrawings),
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
