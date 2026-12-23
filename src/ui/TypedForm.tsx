import { useId, useState } from 'preact/hooks';
import { t } from '../i18n';
import {
  defaultColumnValue,
  fieldLabel,
  tableRows,
  type JsonValue,
  type SpecField,
  type TableRow,
} from '../model';
import { getIn, pathText, setIn } from '../model/objectPath';
import { fieldDisplay, shownAt } from '../model/specFieldDisplay';
import type { ActionResult } from '../store/history';
import { SimpleEditor } from './FieldEditors';
import { FieldDisplayItems, FieldGroup } from './FieldGroups';
import { Icon } from './icons';
import { PersonField } from './PersonField';
import { PropertyGrid, Property } from './PropertyGrid';
import { TableEditor } from './TableField';
import { refButtonName } from './typedText';

// Form for a type's fields, without a project: the values come from outside and each edit goes out
// through `onChange`. It is the same design as the Details (SimpleEditor, TableEditor), used by
// the style window for an object's value. It does not use the store or the EditorContext.

type TableFieldDef = Extract<SpecField, { type: 'table' }>;
type ObjectFieldDef = Extract<SpecField, { type: 'object' }>;

const OK: ActionResult = { ok: true, value: undefined };

export interface TypedFormProps {
  readonly fields: readonly SpecField[];
  readonly values: Readonly<Record<string, unknown>>;
  /** An edit: the field key and the new value (`null` clears; table = all the rows). */
  readonly onChange: (key: string, value: JsonValue) => void;
  readonly readOnly?: boolean;
}

export function TypedForm({
  fields,
  values,
  onChange,
  readOnly = false,
}: TypedFormProps) {
  const display = fieldDisplay({ fields }, values, new Set<string>());
  // An edit at a path: a top-level key goes out as is; below an object the whole top value goes out, rewritten.
  const write = (path: readonly string[], value: JsonValue) => {
    const [top, ...rest] = path;
    if (top === undefined) return;
    onChange(
      top,
      rest.length === 0
        ? value
        : (setIn(values[top] as JsonValue | undefined, rest, value) as JsonValue),
    );
  };
  return (
    <PropertyGrid>
      <FieldDisplayItems
        items={display.items}
        // No `fieldGroups` here, so no group to collapse.
        isCollapsed={() => false}
        onToggle={() => undefined}
        renderField={(field) => (
          <TypedFormField
            key={field.key}
            field={field}
            path={[field.key]}
            values={values}
            schema={{ fields }}
            readOnly={readOnly}
            write={write}
          />
        )}
      />
    </PropertyGrid>
  );
}

interface FieldProps {
  readonly field: SpecField;
  /** The keys from the top-level field down to this one (its own key last). */
  readonly path: readonly string[];
  /** The type's fields: an object's inner conditions are read against them. */
  readonly schema: { readonly fields: readonly SpecField[] };
  /** The type's whole values: an object's inner conditions read the siblings from here. */
  readonly values: Readonly<Record<string, unknown>>;
  readonly readOnly: boolean;
  readonly write: (path: readonly string[], value: JsonValue) => void;
}

function TypedFormField(props: FieldProps) {
  const { field, path, values, readOnly, write } = props;
  const id = useId();
  const value = getIn(values[path[0] ?? ''] as JsonValue | undefined, path.slice(1));
  if (field.type === 'object') return <FormObject {...props} field={field} />;
  if (field.type === 'table') {
    return (
      <FormTable
        field={field}
        path={path}
        value={value}
        readOnly={readOnly}
        write={write}
      />
    );
  }
  const label = fieldLabel(field);
  return (
    <Property
      label={label}
      for={id}
      required={field.required}
      hint={field.description}
      focusKey={pathText(path)}
    >
      {field.type === 'ref' ? (
        /* Exception to Button: reference field (select look), disabled (docs/DESIGN-SYSTEM.md, "Loose buttons") */
        <button
          id={id}
          type="button"
          class="ref-control is-empty"
          disabled
          title={t('typedForm.refUnavailable')}
          aria-label={refButtonName(label, { kind: 'empty' })}
        >
          <Icon name="search" />
          <span class="ref-control-text">{t('ref.choosePlaceholder')}</span>
        </button>
      ) : field.type === 'person' ? (
        <PersonField
          id={id}
          label={label}
          value={value}
          multiple={field.multiple === true}
          readOnly={readOnly}
          onSet={(next) => {
            write(path, next);
            return OK;
          }}
        />
      ) : (
        <SimpleEditor
          id={id}
          field={field}
          value={value}
          label={label}
          readOnly={readOnly}
          onSet={(next) => {
            write(path, next);
            return OK;
          }}
        />
      )}
    </Property>
  );
}

function FormTable({
  field,
  path,
  value,
  readOnly,
  write,
}: Pick<FieldProps, 'path' | 'readOnly' | 'write'> & {
  readonly field: TableFieldDef;
  readonly value: JsonValue | undefined;
}) {
  const rows = tableRows(value);
  const emit = (next: readonly TableRow[]) => write(path, next as JsonValue);

  return (
    <TableEditor
      field={field}
      rows={rows}
      readOnly={readOnly}
      onAddRow={() => {
        const row: TableRow = {
          _id: crypto.randomUUID(),
          ...Object.fromEntries(field.columns.map((c) => [c.key, defaultColumnValue(c)])),
        };
        emit([...rows, row]);
        return true;
      }}
      onSetCell={(rowId, column, cell) => {
        emit(rows.map((r) => (r._id === rowId ? { ...r, [column]: cell } : r)));
        return OK;
      }}
      onMoveRow={(rowId, to) => {
        const from = rows.findIndex((r) => r._id === rowId);
        if (from < 0) return;
        const next = [...rows];
        const [moved] = next.splice(from, 1);
        if (moved) next.splice(to, 0, moved);
        emit(next);
      }}
      onRemoveRow={(rowId) => emit(rows.filter((r) => r._id !== rowId))}
    />
  );
}

/**
 * An `object` field of the form (decision 25 of #4557): a collapsible section with the group look, its inner fields
 * edited in place (a nested object as a nested section) and the inner `visibleWhen` hiding fields behind a "Show" line.
 * The collapse state is local (the form has no editor).
 */
function FormObject(props: FieldProps & { readonly field: ObjectFieldDef }) {
  const { field, path, values } = props;
  const [collapsed, setCollapsed] = useState(false);
  const visible = field.fields.filter((inner) =>
    shownAt(props.schema, [...path, inner.key], values),
  );
  return (
    <FieldGroup
      name={fieldLabel(field)}
      description={field.description}
      collapsed={collapsed}
      onToggle={() => setCollapsed((on) => !on)}
      object={{ nested: path.length > 1, fieldKey: pathText(path) }}
    >
      {visible.map((inner) => (
        <TypedFormField
          {...props}
          key={inner.key}
          field={inner}
          path={[...path, inner.key]}
        />
      ))}
    </FieldGroup>
  );
}
