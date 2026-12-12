// Stage #5100, CL2 (finding 1.1, R126.3): "+ Section" opens the title input with the default text selected,
// so typing replaces it ("Plan", not "New sectionPlan").
import { cleanup, render, screen } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { useState } from 'preact/hooks';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { locale } from '../../src/store/settings';
import { TableEditor } from '../../src/ui/TableField';

beforeEach(() => {
  locale.value = 'en-US';
});
afterEach(cleanup);

const FIELD = {
  key: 'rows',
  type: 'table' as const,
  columns: [{ key: 'name', type: 'string' as const }],
};
const COLUMNS = [
  { id: 'name', name: 'Name', type: 'string', fixed: false, required: false },
];

function Host({ onTitle }: { readonly onTitle: (title: string) => void }) {
  const [rows, setRows] = useState<Record<string, unknown>[]>([{ _id: 'r1', name: 'a' }]);
  const ok = () => ({ ok: true as const });
  return (
    <TableEditor
      field={FIELD as never}
      rows={rows as never}
      readOnly={false}
      editColumns
      columnControls={
        {
          columns: COLUMNS,
          sections: true,
          onAdd: ok,
          onRename: ok,
          onType: ok,
          onMove: ok,
          onRemove: ok,
          onSectionTitle: (id: string, title: string) => {
            onTitle(title);
            setRows((rs) =>
              rs.map((r) => (r._id === id ? { ...r, _section: title } : r)),
            );
            return { ok: true as const };
          },
        } as never
      }
      onAddRow={() => true}
      onAddSection={() => {
        setRows((rs) => [...rs, { _id: 's1', _section: 'New section' }]);
        return 's1';
      }}
      onSetCell={() => ({ ok: true, value: undefined })}
      onMoveRow={() => undefined}
      onRemoveRow={() => undefined}
    />
  );
}

describe('+ Section title input', () => {
  it('opens with the default text selected: typing replaces it', async () => {
    const titles: string[] = [];
    render(<Host onTitle={(x) => titles.push(x)} />);
    await userEvent.click(screen.getByRole('button', { name: '+ Section' }));
    const input = screen.getByLabelText<HTMLInputElement>('Section title');
    expect(input).toBe(document.activeElement);
    expect(input.selectionStart).toBe(0);
    expect(input.selectionEnd).toBe('New section'.length);
    await userEvent.keyboard('Plan{Enter}');
    expect(titles.at(-1)).toBe('Plan');
  });

  it('Enter with no typing keeps the default title', async () => {
    const titles: string[] = [];
    render(<Host onTitle={(x) => titles.push(x)} />);
    await userEvent.click(screen.getByRole('button', { name: '+ Section' }));
    await userEvent.keyboard('{Enter}');
    expect(screen.getByLabelText<HTMLInputElement>('Section title').value).toBe(
      'New section',
    );
  });
});
