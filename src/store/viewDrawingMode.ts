import { z } from 'zod';
import { declaredDrawingAxes, type DrawingModeMap, type Project } from '../model';
import { readSetting, writeSetting } from '../utils/safeStorage';
import type { EditorUi } from './ui';

// The person's view of the drawing mode (stage #4347, decisions 11 to 14 and 19): which entry of each
// token axis the canvas draws the components with, for this person and in this browser. It sits on top
// of the project's `drawingMode` and under a container's pin. UI state: it never goes to
// `mapping.json`, into undo or through the session, and the MCP keeps rendering the project's mode.

/** What the person picked: only the axes where they differ from the project, and the axis picked last. */
export interface ViewDrawingMode {
  readonly mode: DrawingModeMap;
  /** The axis last picked in the popover; the shortcut cycles it (decision 19). */
  readonly lastAxis: string | null;
}

const NO_MODE: DrawingModeMap = Object.freeze({});

/** The start: no choice of its own, the project's mode is what shows. */
export const VIEW_DRAWING_START: ViewDrawingMode = {
  mode: NO_MODE,
  lastAxis: null,
};

/** The project's effective entry of an axis: its `drawingMode` entry, else the axis's first entry. */
function projectEntry(
  p: Project,
  axis: string,
  entries: readonly string[],
): string | undefined {
  return p.drawingMode?.[axis] ?? entries[0];
}

/** What `withViewDrawingMode` reads per project: the declared axes, then each view's result. */
interface Memo {
  readonly axes: ReadonlyMap<string, readonly string[]>;
  readonly reads: WeakMap<DrawingModeMap, DrawingModeMap>;
  readonly shown: WeakMap<DrawingModeMap, Project>;
}

const memos = new WeakMap<Project, Memo>();

function memoOf(p: Project): Memo {
  let memo = memos.get(p);
  if (memo === undefined) {
    memo = { axes: declaredDrawingAxes(p), reads: new WeakMap(), shown: new WeakMap() };
    memos.set(p, memo);
  }
  return memo;
}

/** The declared axes of the project, memoized by project object. */
export function viewAxesOf(p: Project): ReadonlyMap<string, readonly string[]> {
  return memoOf(p).axes;
}

function sanitize(p: Project, memo: Memo, mode: DrawingModeMap): DrawingModeMap {
  const kept: Record<string, string> = {};
  for (const [axis, entry] of Object.entries(mode)) {
    const entries = memo.axes.get(axis);
    if (entries === undefined || !entries.includes(entry)) continue;
    if (projectEntry(p, axis, entries) === entry) continue;
    kept[axis] = entry;
  }
  return Object.keys(kept).length === 0 ? NO_MODE : kept;
}

/**
 * The part of the person's view the shown project honors (decision 14): an axis or entry that the
 * project's specializations do not declare is dropped, and so is an axis whose entry equals the
 * project's effective one. Nothing is written for that. Memoized by project and view.
 */
export function readViewDrawingMode(p: Project, view: ViewDrawingMode): DrawingModeMap {
  if (view.mode === NO_MODE) return NO_MODE;
  const memo = memoOf(p);
  let read = memo.reads.get(view.mode);
  if (read === undefined) {
    read = sanitize(p, memo, view.mode);
    memo.reads.set(view.mode, read);
  }
  return read;
}

/**
 * `p` as the person sees it (decision 13): the view's entries over the project's `drawingMode`, the
 * containers untouched so a pin still wins. `p` itself when the view adds nothing. The same object for
 * the same project and view, so `projectIndex` of it is built once per project version.
 */
export function withViewDrawingMode(p: Project, view: ViewDrawingMode): Project;
export function withViewDrawingMode(
  p: Project | null,
  view: ViewDrawingMode,
): Project | null;
export function withViewDrawingMode(
  p: Project | null,
  view: ViewDrawingMode,
): Project | null {
  if (p === null || view.mode === NO_MODE) return p;
  const read = readViewDrawingMode(p, view);
  if (read === NO_MODE) return p;
  const memo = memoOf(p);
  let shown = memo.shown.get(view.mode);
  if (shown === undefined) {
    shown = { ...p, drawingMode: { ...p.drawingMode, ...read } };
    memo.shown.set(view.mode, shown);
  }
  return shown;
}

function withoutAxis(mode: DrawingModeMap, axis: string): DrawingModeMap {
  return Object.fromEntries(Object.entries(mode).filter(([key]) => key !== axis));
}

/** The entry the person sees on `axis` now: their own, else the project's effective one. */
export function viewEntryOf(
  p: Project,
  view: ViewDrawingMode,
  axis: string,
): string | undefined {
  const entries = viewAxesOf(p).get(axis) ?? [];
  return readViewDrawingMode(p, view)[axis] ?? projectEntry(p, axis, entries);
}

/** The project's effective entry of `axis`: its `drawingMode` entry, else the axis's first entry. */
export function projectEntryOf(p: Project, axis: string): string | undefined {
  return projectEntry(p, axis, viewAxesOf(p).get(axis) ?? []);
}

/**
 * The view after the person picks `entry` on `axis` (decision 18): the axis is cleared when the entry is
 * the project's own, and `lastAxis` becomes the axis. It leaves the other axes as they are.
 */
export function viewWithEntry(
  p: Project,
  view: ViewDrawingMode,
  axis: string,
  entry: string,
): ViewDrawingMode {
  const others = withoutAxis(view.mode, axis);
  const mode = entry === projectEntryOf(p, axis) ? others : { ...others, [axis]: entry };
  return {
    mode: Object.keys(mode).length === 0 ? VIEW_DRAWING_START.mode : mode,
    lastAxis: axis,
  };
}

/** The view without `axis` (decision 10: the project's default of that axis changed). Same object when it holds nothing there. */
export function viewWithoutAxis(view: ViewDrawingMode, axis: string): ViewDrawingMode {
  if (!Object.hasOwn(view.mode, axis)) return view;
  const others = withoutAxis(view.mode, axis);
  return {
    mode: Object.keys(others).length === 0 ? VIEW_DRAWING_START.mode : others,
    lastAxis: view.lastAxis,
  };
}

/** The axes the shortcut can cycle: declared, with two or more entries. */
export function cyclable(p: Project): ReadonlyMap<string, readonly string[]> {
  return new Map([...viewAxesOf(p)].filter(([, entries]) => entries.length >= 2));
}

/**
 * The entry the shortcut moves to (decision 19): the next (`step` 1) or previous (-1) entry of
 * `lastAxis`, or of the first listed axis when there is none or it is no longer declared; it wraps
 * around. It starts from the entry the person sees now. `null` without a declared axis of 2+ entries.
 */
export function nextViewEntry(
  p: Project,
  view: ViewDrawingMode,
  step: 1 | -1,
): { readonly axis: string; readonly entry: string } | null {
  const axes = cyclable(p);
  const axis =
    view.lastAxis !== null && axes.has(view.lastAxis)
      ? view.lastAxis
      : axes.keys().next().value;
  if (axis === undefined) return null;
  const entries = axes.get(axis) ?? [];
  const now = viewEntryOf(p, view, axis);
  const at = Math.max(0, entries.indexOf(now ?? ''));
  const entry = entries[(at + step + entries.length) % entries.length];
  return entry === undefined ? null : { axis, entry };
}

// ---------------------------------------------------------------------------
// Persistence per project copy (decision 12)

const KEY = 'mapping.viewDrawingMode';
const VERSION = 1;
/** Project copies with a stored choice (the most recent ones). */
const MAX_COPIES = 20;

const copySchema = z.object({
  mode: z.record(z.string(), z.string()),
  lastAxis: z.string().nullable(),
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

/** The blob with this copy's choice last (the most recent) and only the most recent ones. */
function withCopy(copies: Blob, scope: string, copy: StoredCopy): Blob {
  const others = Object.entries(copies).filter(([key]) => key !== scope);
  return Object.fromEntries([...others, [scope, copy]].slice(-MAX_COPIES));
}

/**
 * Applies this project copy's stored view and starts storing each change. Without `copyId`
 * (`undefined` or empty) nothing is read or written: the choice only applies to the session. Returns
 * whoever stops storing. A History view (`session.remember` false) never calls it.
 */
export function attachViewDrawingModePersistence(
  ui: EditorUi,
  copyId: string | undefined,
): () => void {
  if (copyId === undefined || copyId === '') return () => undefined;
  const saved = readCopies()[copyId];
  if (saved !== undefined) ui.viewDrawingMode.value = saved;
  let first = true;
  return ui.viewDrawingMode.subscribe((view) => {
    // The first call is the current value (already stored or the start): only changes write.
    if (first) {
      first = false;
      return;
    }
    const blob = withCopy(readCopies(), copyId, {
      mode: view.mode,
      lastAxis: view.lastAxis,
    });
    writeSetting(KEY, JSON.stringify({ v: VERSION, copies: blob }));
  });
}
