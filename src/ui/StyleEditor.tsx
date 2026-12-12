import { useId } from 'preact/hooks';
import { t } from '../i18n';
import {
  fieldLabel,
  isLinkedField,
  SECTION_KEY,
  styleColumnsOf,
  styleState,
  styleableFields,
  type JsonValue,
  type Project,
  type SpecAnnotationType,
  type SpecField,
  type Style,
  type TableRow,
  type TypedValues,
} from '../model';
import type { IconSet } from '../model/components/icons';
import { isEmptyStored } from '../model/styleResolve';
import type { ActionResult } from '../store/history';
import { IconButton } from './controls';
import { useEditor } from './EditorContext';
import { SimpleEditor, StringEditor, type SimpleEditorProps } from './FieldEditors';
import { customTableField, type ColumnControls } from './table/ColumnMenu';
import { TableEditor } from './TableField';
import { TypedForm } from './TypedForm';

// The values of one style in the configuration window (stage #4147, TS8, decision 31): one row per field a style may
// set, edited with the Details' controls, each marked Linked or Copied (`isLinkedField`); a value the field refuses
// now is flagged (decision 13). Every change replaces the style's values (one undo entry, `setStyleValues`).

interface StyleEditorProps {
  readonly project: Project;
  readonly style: Style;
  readonly type: SpecAnnotationType;
  readonly readOnly: boolean;
  /** The library's icon set, for the `icon` fields. */
  readonly iconSet: IconSet | undefined;
}

/** The style's values with `key` set to `next` (cleared when `null`) and the values the type refuses dropped. */
function nextValues(
  style: Style,
  invalid: readonly string[],
  key: string,
  next: JsonValue | null,
): TypedValues {
  const kept = Object.entries(style.values).filter(
    ([k]) => k !== key && !invalid.includes(k),
  );
  return Object.fromEntries(next === null ? kept : [...kept, [key, next]]);
}

/** The rows of a table value (a style stores them with their `_id`). */
function rowsOf(value: JsonValue | undefined): TableRow[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (row): row is TableRow =>
      typeof row === 'object' &&
      row !== null &&
      !Array.isArray(row) &&
      typeof row._id === 'string',
  );
}

export function StyleEditor({
  project,
  style,
  type,
  readOnly,
  iconSet,
}: StyleEditorProps) {
  const { actions } = useEditor();
  const { invalidValues } = styleState(project, style);
  const write = (key: string, next: JsonValue | null): ActionResult =>
    actions.setStyleValues(style.id, nextValues(style, invalidValues, key, next));
  const fields = styleableFields(type);
  const strays = invalidValues.filter((key) => !fields.some((f) => f.key === key));
  return (
    <div class="style-fields">
      {fields.map((field) => (
        <StyleFieldRow
          key={field.key}
          field={field}
          value={style.values[field.key]}
          invalid={invalidValues.includes(field.key)}
          readOnly={readOnly}
          iconSet={iconSet}
          iconPacks={project.iconPacks}
          columns={
            field.type === 'table' && field.customColumns === true
              ? styleControls(
                  style.id,
                  field,
                  styleColumnsOf(project, style, field.key),
                  actions,
                )
              : undefined
          }
          onWrite={(next) => write(field.key, next)}
        />
      ))}
      {strays.map((key) => (
        <div class="style-field" key={key} data-testid={`style-field-${key}`}>
          <div class="style-field-head">
            <span class="style-field-label">{key}</span>
            <IconButton
              icon="close"
              size="sm"
              label={t('styleWin.clear', { field: key })}
              disabled={readOnly}
              onClick={() => write(key, null)}
            />
          </div>
          <p class="style-field-invalid" role="note">
            {t('styleWin.invalid')}
          </p>
        </div>
      ))}
    </div>
  );
}

type Actions = ReturnType<typeof useEditor>['actions'];

/** The controls of a style's `customColumns` table: the same menus as the Table window, writing `Style.columns` (decision 20 of #5100). */
function styleControls(
  styleId: string,
  field: Extract<SpecField, { type: 'table' }>,
  columns: ColumnControls['columns'],
  actions: Actions,
): ColumnControls {
  const holder = { styleId } as const;
  return {
    columns,
    sections: field.sections === true,
    onAdd: () => actions.addColumn(holder, field.key),
    onRename: (id, name) => actions.renameColumn(holder, field.key, id, name),
    onType: (id, type) => actions.retypeColumn(holder, field.key, id, type),
    onMove: (id, index) => actions.moveColumn(holder, field.key, id, index),
    onRemove: (id) => actions.removeColumn(holder, field.key, id),
    // A section row's title is a row value of the style: the table rewrites it (`TableValue`).
    onSectionTitle: () => ({ ok: true, value: undefined }),
  };
}

interface FieldRowProps {
  readonly columns?: ColumnControls | undefined;
  readonly field: SpecField;
  readonly value: JsonValue | undefined;
  readonly invalid: boolean;
  readonly readOnly: boolean;
  readonly iconSet: IconSet | undefined;
  readonly iconPacks: Project['iconPacks'];
  readonly onWrite: (next: JsonValue | null) => ActionResult;
}

/** One field: its name, the Linked/Copied mark, Clear and the editor. */
function StyleFieldRow({
  field,
  value,
  invalid,
  readOnly,
  iconSet,
  iconPacks,
  columns,
  onWrite,
}: FieldRowProps) {
  const id = useId();
  const label = fieldLabel(field);
  const linked = isLinkedField(field);
  const isSet = !isEmptyStored(value);
  return (
    <div class="style-field" data-testid={`style-field-${field.key}`}>
      <div class="style-field-head">
        <label class="style-field-label" for={id}>
          {label}
        </label>
        <span
          class="style-mark"
          title={linked ? t('styleWin.linkedTip') : t('styleWin.copiedTip')}
        >
          {linked ? t('styleWin.linked') : t('styleWin.copied')}
        </span>
        {(isSet || invalid) && (
          <IconButton
            icon="close"
            size="sm"
            label={t('styleWin.clear', { field: label })}
            disabled={readOnly}
            onClick={() => onWrite(null)}
          />
        )}
      </div>
      {field.type === 'table' ? (
        <TableValue
          field={field}
          value={value}
          readOnly={readOnly}
          columns={columns}
          onWrite={onWrite}
        />
      ) : field.type === 'object' ? (
        <ObjectValue field={field} value={value} readOnly={readOnly} onWrite={onWrite} />
      ) : (
        <ValueEditor
          id={id}
          field={field as SimpleEditorProps['field']}
          value={value}
          label={label}
          readOnly={readOnly}
          invalid={invalid}
          iconSet={iconSet}
          iconPacks={iconPacks}
          onWrite={onWrite}
        />
      )}
      {invalid && (
        <p class="style-field-invalid" role="note">
          {t('styleWin.invalid')}
        </p>
      )}
    </div>
  );
}

function ValueEditor({
  field,
  onWrite,
  ...rest
}: Omit<SimpleEditorProps, 'onSet'> & {
  readonly onWrite: (next: JsonValue | null) => ActionResult;
}) {
  const Editor = field.type === 'string' ? StringEditor : SimpleEditor;
  return <Editor field={field} {...rest} onSet={(next) => onWrite(next)} />;
}

interface ObjectValueProps {
  readonly field: Extract<SpecField, { type: 'object' }>;
  readonly value: JsonValue | undefined;
  readonly readOnly: boolean;
  readonly onWrite: (next: JsonValue | null) => ActionResult;
}

/** An object's inner fields in the style (decision 25 of #4557): the form edits the whole value, each edit one write. */
function ObjectValue({ field, value, readOnly, onWrite }: ObjectValueProps) {
  return (
    <TypedForm
      fields={[field]}
      values={{ [field.key]: value }}
      readOnly={readOnly}
      onChange={(_key, next) => onWrite(next)}
    />
  );
}

interface TableValueProps {
  readonly field: Extract<SpecField, { type: 'table' }>;
  readonly value: JsonValue | undefined;
  readonly readOnly: boolean;
  readonly columns?: ColumnControls | undefined;
  readonly onWrite: (next: JsonValue | null) => ActionResult;
}

/** A table's rows in the style: add, edit a cell, move and remove (each one write of the whole value). */
function TableValue({ field, value, readOnly, columns, onWrite }: TableValueProps) {
  const rows = rowsOf(value);
  const write = (next: readonly TableRow[]) => onWrite(next.length === 0 ? null : next);
  const controls: ColumnControls | undefined = columns && {
    ...columns,
    onSectionTitle: (rowId, title) =>
      title.trim() === ''
        ? { ok: false, error: 'section-title-empty' }
        : write(
            rows.map((row) =>
              row._id === rowId ? { ...row, [SECTION_KEY]: title.trim() } : row,
            ),
          ),
  };
  return (
    <TableEditor
      field={controls ? customTableField(field, controls.columns) : field}
      {...(controls
        ? {
            columnControls: controls,
            editColumns: true,
            onAddSection: (afterRowId?: string) => {
              const id = crypto.randomUUID();
              const at = rows.findIndex((r) => r._id === afterRowId) + 1;
              const section = { _id: id, [SECTION_KEY]: t('typed.sectionNewTitle') };
              const spot = afterRowId === undefined || at === 0 ? rows.length : at;
              return write([...rows.slice(0, spot), section, ...rows.slice(spot)]).ok
                ? id
                : undefined;
            },
          }
        : {})}
      rows={rows}
      readOnly={readOnly}
      onAddRow={() => write([...rows, { _id: crypto.randomUUID() }]).ok}
      onSetCell={(rowId, column, cell) =>
        write(
          rows.map((row) =>
            row._id === rowId
              ? withStyleCell(row, column, cell, controls !== undefined)
              : row,
          ),
        )
      }
      onMoveRow={(rowId, to) => {
        const from = rows.findIndex((row) => row._id === rowId);
        const moved = rows[from];
        if (moved === undefined) return;
        const rest = rows.filter((row) => row._id !== rowId);
        write([...rest.slice(0, to), moved, ...rest.slice(to)]);
      }}
      onRemoveRow={(rowId) => write(rows.filter((row) => row._id !== rowId))}
    />
  );
}

/** A cell written into a style row; a custom column's empty cell drops its key, like the annotation's own rows. */
function withStyleCell(
  row: TableRow,
  column: string,
  cell: JsonValue,
  custom: boolean,
): TableRow {
  if (custom && (cell === '' || cell === null)) {
    return Object.fromEntries(
      Object.entries(row).filter(([key]) => key !== column),
    ) as TableRow;
  }
  return { ...row, [column]: cell };
}
