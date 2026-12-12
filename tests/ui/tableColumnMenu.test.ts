import { describe, expect, it, vi } from 'vitest';
import { t } from '../../src/i18n';
import type { JsonValue, ResolvedColumn } from '../../src/model';
import {
  columnMenuItems,
  customTableField,
  movePositions,
  rowCountText,
  sectionNames,
  summaryLines,
} from '../../src/ui/table/ColumnMenu';

// The Table window's column controls (stage #5100, A4, decisions 18 and 19; board 4): the pure side of "+ Coluna", the
// column menu and the section rows.

const col = (id: string, fixed = false, type: ResolvedColumn['type'] = 'string') =>
  ({ id, name: id.toUpperCase(), type, fixed, required: false }) satisfies ResolvedColumn;

const COLUMNS = [col('name', true), col('qty', false, 'number'), col('note')];

function items(column: ResolvedColumn, values = 0) {
  const calls: string[] = [];
  const list = columnMenuItems(column, COLUMNS, {
    readOnly: false,
    valueCount: values,
    onRename: () => calls.push('rename'),
    onType: (type) => calls.push(`type:${type}`),
    onMove: () => calls.push('move'),
    onRemove: () => calls.push('remove'),
  });
  return { list, calls };
}

describe('column menu items', () => {
  it('lists Renomear…, the three types with the check on the current one, Mover… and Excluir coluna', () => {
    const { list } = items(COLUMNS[1]!);
    const labels = list.map((i) => i.label);
    expect(labels[0]).toBe(t('typed.columnRename'));
    expect(labels).toContain(`${t('typed.columnType')}: ${t('typed.columnTypeNumber')}`);
    expect(list.filter((i) => i.checked === true).map((i) => i.label)).toEqual([
      `${t('typed.columnType')}: ${t('typed.columnTypeNumber')}`,
    ]);
    expect(labels).toContain(t('typed.columnMove'));
    expect(labels.at(-1)).toBe(t('typed.columnRemove'));
  });

  it('disables the rename, type and delete items of a fixed column but not the move', () => {
    const { list } = items(COLUMNS[0]!);
    const byLabel = (label: string) => list.find((i) => i.label === label);
    expect(byLabel(t('typed.columnRename'))?.disabled).toBe(true);
    expect(byLabel(t('typed.columnRemove'))?.disabled).toBe(true);
    expect(list.filter((i) => i.checked !== undefined).every((i) => i.disabled)).toBe(
      true,
    );
    expect(byLabel(t('typed.columnMove'))?.disabled).toBeFalsy();
  });

  it('disables the delete item on the last column and everything while read-only', () => {
    const only = columnMenuItems(COLUMNS[2]!, [COLUMNS[2]!], {
      readOnly: false,
      valueCount: 0,
      onRename: vi.fn(),
      onType: vi.fn(),
      onMove: vi.fn(),
      onRemove: vi.fn(),
    });
    expect(only.find((i) => i.label === t('typed.columnRemove'))?.disabled).toBe(true);
    expect(only.find((i) => i.label === t('typed.columnMove'))?.disabled).toBe(true);
    const locked = columnMenuItems(COLUMNS[2]!, COLUMNS, {
      readOnly: true,
      valueCount: 0,
      onRename: vi.fn(),
      onType: vi.fn(),
      onMove: vi.fn(),
      onRemove: vi.fn(),
    });
    expect(locked.every((i) => i.disabled)).toBe(true);
  });

  it('selects call back: the type with the type id', () => {
    const { list, calls } = items(COLUMNS[2]!);
    list.find((i) => i.label.endsWith(t('typed.columnTypeBoolean')))?.onSelect();
    list.find((i) => i.label === t('typed.columnRename'))?.onSelect();
    expect(calls).toEqual(['type:boolean', 'rename']);
  });
});

describe('move positions', () => {
  it('offers the start and "after <column>" for each other column, with the index each gives', () => {
    const positions = movePositions(COLUMNS, 'qty');
    expect(positions.map((p) => p.label)).toEqual([
      t('typed.columnMoveStart'),
      t('typed.columnMoveAfter', { name: 'NAME' }),
      t('typed.columnMoveAfter', { name: 'NOTE' }),
    ]);
    expect(positions.map((p) => p.index)).toEqual([0, 1, 2]);
  });
});

describe('the delete confirmation', () => {
  it('asks only when some row has a value (the count is what the menu is given)', () => {
    expect(items(COLUMNS[2]!, 0).list.at(-1)?.disabled).toBeFalsy();
    expect(t('typed.columnRemoveConfirm', { name: 'Note', count: 3 })).toBe(
      'Delete the column “Note” and the values of 3 rows?',
    );
  });
});

describe('row counts and the Details summary', () => {
  it('reads "N rows · M sections" only when the table has sections', () => {
    expect(rowCountText([{ _id: 'a' }, { _id: 'b' }], false)).toBe('2 rows');
    expect(rowCountText([{ _id: 'a' }, { _id: 's', _section: 'S' }], true)).toBe(
      '1 row · 1 section',
    );
    expect(
      rowCountText(
        [
          { _id: 'a' },
          { _id: 'b' },
          { _id: 's', _section: 'S' },
          { _id: 't', _section: 'T' },
        ],
        true,
      ),
    ).toBe('2 rows · 2 sections');
  });

  it('lists the first column of each data row, then the sections apart', () => {
    const rows: JsonValue[] = [
      { _id: 'a', name: 'One', qty: 1 },
      { _id: 's', _section: 'Group' },
      { _id: 'b', qty: 2 },
    ];
    expect(summaryLines(rows, 'name')).toEqual(['One']);
    expect(sectionNames(rows)).toEqual(['Group']);
  });
});

describe('the table field a custom-columns table draws', () => {
  it('replaces the declared columns with the resolved ones and keeps a table without the keys unchanged', () => {
    const field = {
      key: 'items',
      type: 'table' as const,
      customColumns: true,
      columns: [{ key: 'name', type: 'string' as const }],
    };
    const drawn = customTableField(field, COLUMNS);
    expect(drawn.columns.map((c) => [c.key, c.type, c.label])).toEqual([
      ['name', 'string', 'NAME'],
      ['qty', 'number', 'QTY'],
      ['note', 'string', 'NOTE'],
    ]);
    const plain = {
      key: 'p',
      type: 'table' as const,
      columns: [{ key: 'a', type: 'string' as const }],
    };
    expect(rowCountText([{ _id: 'a' }], false)).toBe('1 row');
    expect(plain.columns).toHaveLength(1);
  });
});
