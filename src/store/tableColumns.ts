import { z } from 'zod';
import { tokenValue } from '../theme/tokens';
import { readSetting, writeSetting } from '../utils/safeStorage';

// Widths of the table grid columns (decision 11 of #4118): UI state per type and field, in
// `localStorage` (`mapping.tableColumns`, behind try/catch in `safeStorage`), never in
// `mapping.json` nor in the undo history. The Table window and the Catalog Playground share the
// width of the same type and field.

const STORAGE_KEY = 'mapping.tableColumns';

/** At most this many keys are kept; the least recently written goes first. */
export const MAX_COLUMN_KEYS = 500;

/** Number from a length token (`--size-table-col-min: 64px` → 64). */
function px(token: string): number {
  return Number.parseInt(tokenValue(token, 'light'), 10);
}

export const COLUMN_MIN = px('size-table-col-min');
export const COLUMN_MAX = px('size-table-col-max');

export interface ColumnWidthTarget {
  readonly specId: string;
  readonly typeId: string;
  readonly fieldKey: string;
  /** Sub-table columns from the field down to the grid (empty for the field's own grid). */
  readonly path?: readonly string[];
  readonly column: string;
}

/** What a grid knows of its columns' keys: the type and the sub-table path (the field and the column vary). */
export type TableWidthScope = Pick<ColumnWidthTarget, 'specId' | 'typeId' | 'path'>;

/** `<specId>/<typeId>/<field key>[.<sub-column>…]/<column key>`. */
export function columnWidthKey(target: ColumnWidthTarget): string {
  const field = [target.fieldKey, ...(target.path ?? [])].join('.');
  return `${target.specId}/${target.typeId}/${field}/${target.column}`;
}

export function clampColumnWidth(width: number): number {
  return Math.round(Math.min(COLUMN_MAX, Math.max(COLUMN_MIN, width)));
}

const stored = z.object({
  v: z.literal(1),
  widths: z.record(z.string(), z.number().finite()),
});

/** Insertion order is the write order: the first key is the least recently written. */
function readWidths(): Map<string, number> {
  const text = readSetting(STORAGE_KEY);
  if (text === null) return new Map();
  try {
    const parsed = stored.safeParse(JSON.parse(text));
    if (!parsed.success) return new Map();
    return new Map(
      Object.entries(parsed.data.widths).map(([k, w]) => [k, clampColumnWidth(w)]),
    );
  } catch {
    // Corrupted value: no widths.
    return new Map();
  }
}

const widths = readWidths();

/** The saved width of a column, or `null` (the column then starts from its content). */
export function columnWidth(key: string): number | null {
  return widths.get(key) ?? null;
}

/** All saved widths (a copy), oldest write first. */
export function allColumnWidths(): Record<string, number> {
  return Object.fromEntries(widths);
}

/** Saves the clamped width; the 501st key drops the least recently written one. */
export function setColumnWidth(key: string, width: number): void {
  if (!Number.isFinite(width)) return;
  widths.delete(key);
  widths.set(key, clampColumnWidth(width));
  while (widths.size > MAX_COLUMN_KEYS) {
    const oldest = widths.keys().next().value;
    if (oldest === undefined) break;
    widths.delete(oldest);
  }
  writeSetting(STORAGE_KEY, JSON.stringify({ v: 1, widths: Object.fromEntries(widths) }));
}

/** Forgets a saved width (a fit to content that leaves no stored value). */
export function clearColumnWidth(key: string): void {
  if (!widths.delete(key)) return;
  writeSetting(STORAGE_KEY, JSON.stringify({ v: 1, widths: Object.fromEntries(widths) }));
}
