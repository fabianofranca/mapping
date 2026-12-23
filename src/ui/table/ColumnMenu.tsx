import { useState } from 'preact/hooks';
import { t } from '../../i18n';
import {
  countRows,
  isSectionRow,
  type JsonValue,
  type ResolvedColumn,
  type SpecField,
  type TableColumnType,
} from '../../model';
import type { ActionResult } from '../../store/history';
import { ActionMenu, type ActionMenuItem } from '../ActionMenu';
import { Button, Select, TextField } from '../controls';
import { Dialog } from '../Dialog';

// The column controls of a `customColumns` table in the Table window (stage #5100, A4, decision 19; board 4): "+ Coluna",
// the menu of each column header (rename, type, move, delete) and the helpers of the section rows. The pure side lives
// here so a test can read it without drawing.

type TableFieldDef = Extract<SpecField, { type: 'table' }>;

/** What the grid needs to edit a table's columns and sections (absent: the table is as the spec declares it). */
export interface ColumnControls {
  /** The columns the table resolves to, in order (the grid draws these). */
  readonly columns: readonly ResolvedColumn[];
  /** The columns cannot change (a conflict's draft, decision 88): no "+ Column" nor header menus. */
  readonly locked?: boolean;
  /** Section rows are allowed (`sections: true`). */
  readonly sections: boolean;
  readonly onAdd: () => ActionResult;
  readonly onRename: (id: string, name: string) => ActionResult;
  readonly onType: (id: string, type: TableColumnType) => ActionResult;
  readonly onMove: (id: string, index: number) => ActionResult;
  readonly onRemove: (id: string) => ActionResult;
  /** Edits a section row's title. */
  readonly onSectionTitle: (rowId: string, title: string) => ActionResult;
}

const TYPES: readonly {
  readonly id: TableColumnType;
  readonly key: Parameters<typeof t>[0];
}[] = [
  { id: 'string', key: 'typed.columnTypeString' },
  { id: 'number', key: 'typed.columnTypeNumber' },
  { id: 'boolean', key: 'typed.columnTypeBoolean' },
];

/** The table `field` as the grid draws it: the resolved columns in place of the declared ones (a `boolean` shows as text). */
export function customTableField(
  field: TableFieldDef,
  columns: readonly ResolvedColumn[],
): TableFieldDef {
  return {
    ...field,
    columns: columns.map((c) => ({
      key: c.id,
      type: c.type === 'number' ? ('number' as const) : ('string' as const),
      label: c.name,
      ...(c.fixed ? { fixed: true } : {}),
      ...(c.required ? { required: true } : {}),
    })),
  };
}

/** Where a column can go: the start, or after each other column; `index` counts in the list without the column. */
export function movePositions(
  columns: readonly ResolvedColumn[],
  columnId: string,
): readonly { readonly label: string; readonly index: number }[] {
  const others = columns.filter((c) => c.id !== columnId);
  return [
    { label: t('typed.columnMoveStart'), index: 0 },
    ...others.map((c, i) => ({
      label: t('typed.columnMoveAfter', { name: c.name }),
      index: i + 1,
    })),
  ];
}

interface MenuHandlers {
  readonly readOnly: boolean;
  /** How many data rows have a value in the column (a confirmation is asked when above zero). */
  readonly valueCount: number;
  readonly onRename: () => void;
  readonly onType: (type: TableColumnType) => void;
  readonly onMove: () => void;
  readonly onRemove: () => void;
}

/** The items of a column's menu: a `fixed` column keeps only Move; the last column cannot be deleted. */
export function columnMenuItems(
  column: ResolvedColumn,
  columns: readonly ResolvedColumn[],
  h: MenuHandlers,
): readonly ActionMenuItem[] {
  const locked = h.readOnly || column.fixed;
  const fixedHint = column.fixed ? t('typed.columnFixed') : undefined;
  const last = columns.length <= 1;
  return [
    {
      label: t('typed.columnRename'),
      disabled: locked,
      ...(fixedHint ? { title: fixedHint } : {}),
      onSelect: h.onRename,
    },
    ...TYPES.map((type): ActionMenuItem => ({
      label: `${t('typed.columnType')}: ${t(type.key)}`,
      checked: column.type === type.id,
      disabled: locked,
      ...(fixedHint ? { title: fixedHint } : {}),
      onSelect: () => h.onType(type.id),
    })),
    { label: t('typed.columnMove'), disabled: h.readOnly || last, onSelect: h.onMove },
    {
      label: t('typed.columnRemove'),
      danger: true,
      disabled: locked || last,
      ...(fixedHint
        ? { title: fixedHint }
        : last
          ? { title: t('typed.columnLast') }
          : {}),
      onSelect: h.onRemove,
    },
  ];
}

/** The count in the table's head: "N rows", plus "· M sections" in a table that allows them. */
export function rowCountText(rows: readonly JsonValue[], sections: boolean): string {
  const { rows: data, sections: groups } = countRows(rows);
  const rowText = data === 1 ? t('typed.rowsOne') : t('typed.rowsMany', { count: data });
  if (!sections) return rowText;
  const sectionText =
    groups === 1 ? t('typed.sectionsOne') : t('typed.sectionsMany', { count: groups });
  return `${rowText} · ${sectionText}`;
}

/** The names of the data rows: each one's cell of the first column, those with no text left out (decision 18). */
export function summaryLines(
  rows: readonly JsonValue[],
  firstColumnId: string | undefined,
): readonly string[] {
  if (firstColumnId === undefined) return [];
  const names: string[] = [];
  for (const row of rows) {
    if (typeof row !== 'object' || row === null || Array.isArray(row)) continue;
    if (isSectionRow(row as never)) continue;
    const cell = (row as Record<string, JsonValue>)[firstColumnId];
    if (cell !== undefined && cell !== null && cell !== '') names.push(String(cell));
  }
  return names;
}

/** The titles of the section rows, in order. */
export function sectionNames(rows: readonly JsonValue[]): readonly string[] {
  return rows.flatMap((row) =>
    typeof row === 'object' &&
    row !== null &&
    !Array.isArray(row) &&
    isSectionRow(row as never)
      ? [String((row as Record<string, JsonValue>)._section)]
      : [],
  );
}

type Open = 'rename' | 'move' | 'remove' | null;

/** The menu on a column header and the dialogs its items open. */
export function ColumnMenu({
  column,
  controls,
  readOnly,
  valueCount,
}: {
  readonly column: ResolvedColumn;
  readonly controls: ColumnControls;
  readonly readOnly: boolean;
  readonly valueCount: number;
}) {
  const [open, setOpen] = useState<Open>(null);
  const close = () => setOpen(null);
  const items = columnMenuItems(column, controls.columns, {
    readOnly,
    valueCount,
    onRename: () => setOpen('rename'),
    onType: (type) => controls.onType(column.id, type),
    onMove: () => setOpen('move'),
    onRemove: () => (valueCount > 0 ? setOpen('remove') : controls.onRemove(column.id)),
  });
  if (controls.locked) return null;
  return (
    <>
      <ActionMenu
        label={t('typed.columnActions', { name: column.name })}
        icon="more"
        items={items}
      />
      {open === 'rename' && (
        <RenameDialog column={column} controls={controls} onClose={close} />
      )}
      {open === 'move' && (
        <MoveDialog column={column} controls={controls} onClose={close} />
      )}
      {open === 'remove' && (
        <Dialog
          title={t('typed.columnRemoveTitle')}
          alert
          onCancel={close}
          actions={
            <>
              <Button onClick={close}>{t('common.cancel')}</Button>
              <Button
                variant="danger"
                onClick={() => {
                  controls.onRemove(column.id);
                  close();
                }}
              >
                {t('common.delete')}
              </Button>
            </>
          }
        >
          <p>
            {t('typed.columnRemoveConfirm', { name: column.name, count: valueCount })}
          </p>
        </Dialog>
      )}
    </>
  );
}

function RenameDialog({
  column,
  controls,
  onClose,
}: {
  readonly column: ResolvedColumn;
  readonly controls: ColumnControls;
  readonly onClose: () => void;
}) {
  const [name, setName] = useState(column.name);
  const [invalid, setInvalid] = useState(false);
  const save = () => {
    if (controls.onRename(column.id, name).ok) onClose();
    else setInvalid(true);
  };
  return (
    <Dialog
      title={t('typed.columnRenameTitle')}
      onCancel={onClose}
      actions={
        <>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" onClick={save}>
            {t('typed.columnRenameOk')}
          </Button>
        </>
      }
    >
      <TextField
        label={t('typed.columnNameLabel')}
        value={name}
        invalid={invalid}
        autofocus
        onInput={(e) => {
          setName(e.currentTarget.value);
          setInvalid(false);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') save();
        }}
      />
      {invalid && (
        <p class="field-error" role="alert">
          {t('typed.columnNameInvalid')}
        </p>
      )}
    </Dialog>
  );
}

function MoveDialog({
  column,
  controls,
  onClose,
}: {
  readonly column: ResolvedColumn;
  readonly controls: ColumnControls;
  readonly onClose: () => void;
}) {
  const positions = movePositions(controls.columns, column.id);
  const [index, setIndex] = useState(0);
  return (
    <Dialog
      title={t('typed.columnMoveTitle', { name: column.name })}
      onCancel={onClose}
      actions={
        <>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button
            variant="primary"
            onClick={() => {
              controls.onMove(column.id, index);
              onClose();
            }}
          >
            {t('typed.columnMoveOk')}
          </Button>
        </>
      }
    >
      <Select
        label={t('typed.columnMovePosition')}
        value={String(index)}
        onChange={(e) => setIndex(Number(e.currentTarget.value))}
      >
        {positions.map((p) => (
          <option key={p.index} value={String(p.index)}>
            {p.label}
          </option>
        ))}
      </Select>
    </Dialog>
  );
}
