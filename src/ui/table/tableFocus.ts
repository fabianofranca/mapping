import { revealTableRow, type TableFocus } from '../../store/tableWindow';
import type { TableLocation } from '../../store/tableNavigation';
import type { Project } from '../../model';
import type { EditorContextValue } from '../EditorContext';
import { showAndFocusToolWindow, windowElement } from '../toolWindowLayout';

// The ways into the Table window (decision 14 of #4118): they select the item, set the location
// (`revealTableRow`) and open the window with the focus on the row's cell, not on the tab.

const CONTROLS = 'input, select, textarea';

/** The control inside a cell: the text field or select first, else its button (a reference). */
function controlOf(cell: Element): HTMLElement | null {
  return cell.querySelector<HTMLElement>(CONTROLS) ?? cell.querySelector('button');
}

/** The field of the side pane with the focus key, or `undefined`. */
function paneField(root: ParentNode, focusKey: string): Element | undefined {
  return [...root.querySelectorAll<HTMLElement>('[data-table-aside] [data-focus]')].find(
    (el) => el.dataset['focus'] === focusKey,
  );
}

/**
 * The cell the focus goes to: the `column`'s cell of the row (the grid's `data-focus`), or the
 * row's first cell. `null` while the row is not drawn.
 */
export function findTableCell(
  root: ParentNode,
  fieldKey: string,
  rowId: string,
  column: string | null,
): HTMLElement | null {
  const row = [...root.querySelectorAll<HTMLElement>('[data-row-id]')].find(
    (el) => el.dataset['rowId'] === rowId,
  );
  if (!row) return null;
  // A subfield of an object cell (`price.amount`) lives in the side pane, not in a cell of the row (decision 28 of #4557).
  const inPane =
    column === null ? undefined : paneField(root, `${fieldKey}:${rowId}:${column}`);
  if (inPane) return controlOf(inPane);
  const cells = [...row.querySelectorAll<HTMLElement>('[data-cell-value]')];
  const wanted = column === null ? undefined : `${fieldKey}:${rowId}:${column}`;
  const cell = cells.find((c) => c.dataset['focus'] === wanted) ?? cells[0];
  return cell ? controlOf(cell) : null;
}

/** The target `showAndFocusToolWindow` reads once the window is drawn. */
export function tableCellTarget(
  location: TableLocation,
  column: string | null,
): (() => HTMLElement | null) | undefined {
  const { rowId, fieldKey } = location;
  if (rowId === null) return undefined;
  return () => {
    const win = windowElement('table');
    return win ? findTableCell(win, fieldKey, rowId, column) : null;
  };
}

/**
 * Opens the Table window at `location` (a row, with the focus on its cell or on `column`'s; or the
 * field, with no row) and selects the item. `false` when the annotation is gone.
 */
export function openTableAt(
  editor: EditorContextValue,
  project: Project,
  location: TableLocation,
  column: string | null = null,
): boolean {
  const focus: TableFocus | null = location.rowId === null ? null : { column };
  if (!revealTableRow(editor.ui, project, location, focus)) return false;
  showAndFocusToolWindow('table', tableCellTarget(location, column));
  return true;
}
