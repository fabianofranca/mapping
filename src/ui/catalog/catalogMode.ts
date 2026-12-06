import { drawingAxesOf, type Catalog, type Project } from '../../model';
import type { TokenSelection } from '../../model/components/tokens';
import type { ViewDrawingMode } from '../../store/viewDrawingMode';
import { drawingModeLabel } from '../drawingModes';

// The Catalog's drawing mode (stage #4347, decision 21): a token selection (axis → entry) over the axes the
// library declares. It lives while the catalog is open and is never stored; the empty selection is the
// default entry of every axis.

/** The axes the Mode menu lists: the library's token axes with 2 or more entries (axis → entries). */
export function catalogModeAxes(
  catalog: Catalog,
): ReadonlyMap<string, readonly string[]> {
  const axes = new Map<string, readonly string[]>();
  for (const [axis, entries] of drawingAxesOf([catalog.library?.tokens])) {
    if (entries.length >= 2) axes.set(axis, entries);
  }
  return axes;
}

/** The selection without what the library does not declare and without default entries (the first). */
export function normalizeCatalogMode(
  axes: ReadonlyMap<string, readonly string[]>,
  selection: TokenSelection | undefined,
): TokenSelection {
  const out: Record<string, string> = {};
  for (const [axis, entries] of axes) {
    const entry = selection?.[axis];
    if (entry !== undefined && entry !== entries[0] && entries.includes(entry)) {
      out[axis] = entry;
    }
  }
  return out;
}

/** The image cache key of a selection: the sorted `axis=entry` pairs, `""` for the default. */
export function catalogModeKey(selection: TokenSelection): string {
  return Object.keys(selection)
    .sort()
    .map((axis) => `${axis}=${selection[axis]}`)
    .join(',');
}

/** The entry in force on an axis. */
export function catalogEntryOf(
  axes: ReadonlyMap<string, readonly string[]>,
  selection: TokenSelection,
  axis: string,
): string | undefined {
  return selection[axis] ?? axes.get(axis)?.[0];
}

/** The menu button's value: the entry in force on each listed axis, joined by ` · `. */
export function catalogModeText(
  axes: ReadonlyMap<string, readonly string[]>,
  selection: TokenSelection,
): string {
  return [...axes.keys()]
    .map((axis) => drawingModeLabel(catalogEntryOf(axes, selection, axis) ?? ''))
    .join(' · ');
}

/**
 * Where the Catalog window starts: on each axis the library lists, the person's view entry, else the
 * project's `drawingMode` entry, else nothing (the default).
 */
export function initialCatalogMode(
  axes: ReadonlyMap<string, readonly string[]>,
  project: Project | null,
  view: ViewDrawingMode,
): TokenSelection {
  const out: Record<string, string> = {};
  for (const axis of axes.keys()) {
    const entry = view.mode[axis] ?? project?.drawingMode?.[axis];
    if (entry !== undefined) out[axis] = entry;
  }
  return out;
}
