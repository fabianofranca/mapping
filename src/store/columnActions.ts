import { t } from '../i18n';
import {
  addColumn,
  addSectionRow,
  moveColumn,
  removeColumn,
  renameColumn,
  resetColumns,
  retypeColumn,
  setColumnCell,
  setSectionTitle,
  type ColumnHolder,
  type JsonValue,
  type TableColumnType,
} from '../model';
import { PROJECT_WIDE } from './history';
import type { ActionResult, ProjectStore } from './history';

// Column and section actions of a `customColumns` table (stage #5100, A4, decisions 16, 17 and 19): the Table window,
// the Details and the style editor call them; each one is exactly one undo entry. A change to a style's list reaches
// every annotation that follows it, so it runs project-wide like the other style actions.

export interface ColumnActions {
  /** Adds a column "Column N" (text, the base word translated) at the end of the holder's list. */
  addColumn(holder: ColumnHolder, fieldKey: string): ActionResult;
  renameColumn(
    holder: ColumnHolder,
    fieldKey: string,
    columnId: string,
    name: string,
  ): ActionResult;
  retypeColumn(
    holder: ColumnHolder,
    fieldKey: string,
    columnId: string,
    type: TableColumnType,
  ): ActionResult;
  /** Moves the column to `index` (counted in the list without it). */
  moveColumn(
    holder: ColumnHolder,
    fieldKey: string,
    columnId: string,
    index: number,
  ): ActionResult;
  removeColumn(holder: ColumnHolder, fieldKey: string, columnId: string): ActionResult;
  /** The field of the annotation follows its style's columns again (drops its own list). */
  resetColumns(annotationId: string, fieldKey: string): ActionResult;
  /** One cell of a custom-columns table, typed by its column. */
  setColumnCell(
    annotationId: string,
    fieldKey: string,
    rowId: string,
    columnId: string,
    value: JsonValue,
  ): ActionResult;
  /** Adds a section row after `afterRowId` (at the end without it); returns its id. */
  addSection(
    annotationId: string,
    fieldKey: string,
    title: string,
    afterRowId?: string,
  ): ActionResult<string>;
  setSectionTitle(
    annotationId: string,
    fieldKey: string,
    rowId: string,
    title: string,
  ): ActionResult;
}

export interface ColumnActionDeps {
  readonly store: ProjectStore;
  readonly newId: () => string;
}

export function createColumnActions({ store, newId }: ColumnActionDeps): ColumnActions {
  const scopeOf = (holder: ColumnHolder) =>
    holder.styleId === undefined ? undefined : PROJECT_WIDE;
  return {
    addColumn: (holder, fieldKey) =>
      store.apply(
        (p) =>
          addColumn(p, holder, fieldKey, {
            newId,
            nameBase: t('typed.columnDefaultName'),
          }),
        scopeOf(holder),
      ),
    renameColumn: (holder, fieldKey, columnId, name) =>
      store.apply(
        (p) => renameColumn(p, holder, fieldKey, columnId, name),
        scopeOf(holder),
      ),
    retypeColumn: (holder, fieldKey, columnId, type) =>
      store.apply(
        (p) => retypeColumn(p, holder, fieldKey, columnId, type),
        scopeOf(holder),
      ),
    moveColumn: (holder, fieldKey, columnId, index) =>
      store.apply(
        (p) => moveColumn(p, holder, fieldKey, columnId, index),
        scopeOf(holder),
      ),
    removeColumn: (holder, fieldKey, columnId) =>
      store.apply((p) => removeColumn(p, holder, fieldKey, columnId), scopeOf(holder)),
    resetColumns: (annotationId, fieldKey) =>
      store.apply((p) => resetColumns(p, annotationId, fieldKey)),
    setColumnCell: (annotationId, fieldKey, rowId, columnId, value) =>
      store.apply((p) =>
        setColumnCell(p, annotationId, fieldKey, rowId, columnId, value),
      ),
    addSection: (annotationId, fieldKey, title, afterRowId) => {
      const id = newId();
      const result = store.apply((p) =>
        addSectionRow(p, annotationId, fieldKey, id, title, afterRowId),
      );
      return result.ok ? { ok: true, value: id } : result;
    },
    setSectionTitle: (annotationId, fieldKey, rowId, title) =>
      store.apply((p) => setSectionTitle(p, annotationId, fieldKey, rowId, title)),
  };
}
