import type { SpecField } from '../model';
import type { FieldContext } from './FieldEditors';
import { BoundTable } from './table/BoundTable';

type TableFieldDef = Extract<SpecField, { type: 'table' }>;

/** `table` field of the Details: the shared `BoundTable` with the field's head. */
export function TableField({
  field,
  ...ctx
}: FieldContext & { readonly field: TableFieldDef }) {
  return <BoundTable field={field} chrome="field" {...ctx} />;
}

export type { RefCellContext } from './table/TableGrid';
export { TableEditor, type TableEditorProps } from './table/TableEditor';
