import type { SpecColumn, SpecSimpleColumn, TableRow } from '../../model';
import { clampColumnWidth } from '../../store/tableColumns';
import { tokenValue } from '../../theme/tokens';

// The width a table column takes from its content (decision 11 of #4118): the header label with
// its required mark and the cell texts, plus the room around them, clamped to the tokens. The
// measure is injected: the app measures with an offscreen 2D context, the tests with a fixed one.

/** Width in px of a text, in the font of the grid. */
export type TextMeasure = (text: string) => number;

/** Number from a length token (`--space-2: 8px` → 8). */
function px(token: string): number {
  return Number.parseInt(tokenValue(token, 'light'), 10);
}

/** Cell padding, the control's own padding and the two borders around a text. */
export const CELL_PADDING = 2 * px('space-0-5') + 2 * px('space-2') + 2 * px('space-px');

/** The header's own padding, plus the room of the resize handle. */
export const HEADER_PADDING = 2 * px('space-1-5');

/** What the column menu takes beside the header label, in a column that has one. */
export const HEADER_MENU = px('size-control-lg') + px('space-0-5');

/** What a select's arrow takes beside the text (an `enum` column). */
export const SELECT_ARROW = px('size-icon') + px('space-2');

/**
 * What the arrow of a `number` column with `suggestions` takes beside the text: the input's right padding
 * (`.number-suggestions > .input`) less the one `CELL_PADDING` already counts.
 */
export const NUMBER_ARROW = px('size-control') + px('space-0-5') - px('space-2');

/** The room a column's cell control takes beside its text. */
export function arrowRoom(column: SpecColumn): number {
  if (column.type === 'enum') return SELECT_ARROW;
  return column.type === 'number' && column.suggestions !== undefined ? NUMBER_ARROW : 0;
}

export interface ColumnFitInput {
  readonly label: string;
  readonly required: boolean;
  /** The texts of the column's cells. */
  readonly cells: readonly string[];
  /** Extra room on the cell texts (the select's arrow). */
  readonly extra?: number;
  /** The required mark's text, appended to the label. */
  readonly requiredMark?: string;
  /** Extra room beside the label (the column menu). */
  readonly headerExtra?: number;
}

/** The fitted width: the widest of the header and the cells, clamped. */
export function fitWidth(
  measure: TextMeasure,
  input: ColumnFitInput,
  measureHeader: TextMeasure = measure,
): number {
  const mark = input.required ? (input.requiredMark ?? ' *') : '';
  const header =
    measureHeader(`${input.label}${mark}`) + HEADER_PADDING + (input.headerExtra ?? 0);
  let widest = header;
  for (const text of input.cells) {
    widest = Math.max(widest, measure(text) + CELL_PADDING + (input.extra ?? 0));
  }
  // Rounded up: a fraction of a pixel less already ends the text in an ellipsis.
  return clampColumnWidth(Math.ceil(widest));
}

/** The text a cell of a simple column shows. */
export function defaultCellText(row: TableRow, column: SpecSimpleColumn): string {
  const value = row[column.key];
  if (value === undefined || value === null) return '';
  return typeof value === 'string' ? value : String(value);
}

/** The cell texts of an `enum` column: the options (the widest one decides), not the values. */
export function enumTexts(column: Extract<SpecSimpleColumn, { type: 'enum' }>): string[] {
  return [...column.options];
}

/**
 * The cell texts of a column. A `ref` column shows what the grid's `cellText` gives it (its label
 * in the project); without it the column has no cell text.
 */
export function columnTexts(
  rows: readonly TableRow[],
  column: SpecColumn,
  cellText?: (row: TableRow, column: SpecColumn) => string | undefined,
): string[] {
  if (column.type === 'enum') return enumTexts(column);
  return rows.map(
    (row) =>
      cellText?.(row, column) ??
      (column.type === 'ref' || column.type === 'table' || column.type === 'object' // OB7
        ? ''
        : defaultCellText(row, column)),
  );
}

/** The elements of a grid whose fonts the header label and the cell texts are drawn in. */
export const HEADER_TEXT = '.grid-head-label';
export const CELL_TEXT = '.grid-cell-value .input';

/**
 * The measure of the app: an offscreen 2D context with the computed font of the grid's first
 * element matching `selector` (the grid's own without one). Without a context (a test
 * environment) a text is a fixed width per character.
 */
export function canvasMeasure(grid: Element | null, selector: string): TextMeasure {
  const FALLBACK_PER_CHAR = 7;
  let context: OffscreenCanvasRenderingContext2D | null = null;
  try {
    if (typeof OffscreenCanvas !== 'undefined') {
      context = new OffscreenCanvas(1, 1).getContext('2d');
    }
  } catch {
    // No canvas: the fallback measure applies.
  }
  if (!context) return (text) => text.length * FALLBACK_PER_CHAR;
  const drawn = grid?.querySelector(selector) ?? grid;
  if (drawn) context.font = getComputedStyle(drawn).font;
  const ctx = context;
  return (text) => ctx.measureText(text).width;
}
