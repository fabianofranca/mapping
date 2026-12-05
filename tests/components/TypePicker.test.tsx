import { cleanup, render, screen, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SpecAnnotationType, SpecLayerGroup, Style } from '../../src/model';
import { locale } from '../../src/store/settings';
import { TypePicker } from '../../src/ui/TypePicker';
import { noticeSpec } from './noticeFixtures';

beforeEach(() => {
  locale.value = 'en-US';
});
afterEach(cleanup);

const type = (id: string, name: string, groups?: string[]): SpecAnnotationType =>
  ({ id, name, fields: [], ...(groups ? { groups } : {}) }) as SpecAnnotationType;

const groups: SpecLayerGroup[] = [
  { id: 'nav', name: 'Navigation' },
  { id: 'data', name: 'Data' },
];
const types = [
  type('onClick', 'Click', ['nav']),
  type('track', 'Track', ['data']),
  type('misc', 'Misc'),
  type('action', 'Action', ['nav']),
];

describe('TypePicker', () => {
  it('focuses the search field on open, with the total in label and placeholder', () => {
    render(<TypePicker types={types} groups={groups} onChoose={vi.fn()} />);
    const field = screen.getByRole('searchbox', { name: 'Search among 4 types' });
    expect(document.activeElement).toBe(field);
    expect(field.getAttribute('placeholder')).toBe('Search among 4 types');
  });

  it('with a single type, the search field is singular (pt-BR and en-US)', () => {
    locale.value = 'pt-BR';
    const { unmount } = render(
      <TypePicker types={[types[0]!]} groups={groups} onChoose={vi.fn()} />,
    );
    // pt-BR kept: the singular of the pt-BR search label is the object of the test
    expect(screen.getByRole('searchbox', { name: 'Buscar entre 1 tipo' })).toBeTruthy();
    unmount();
    locale.value = 'en-US';
    render(<TypePicker types={[types[0]!]} groups={groups} onChoose={vi.fn()} />);
    expect(screen.getByRole('searchbox', { name: 'Search among 1 type' })).toBeTruthy();
  });

  it('group headings in order and "Other" last', () => {
    render(<TypePicker types={types} groups={groups} onChoose={vi.fn()} />);
    const headings = screen
      .getAllByRole('heading', { level: 3 })
      .map((h) => h.textContent);
    expect(headings).toEqual(['Navigation', 'Data', 'Other']);
  });

  it('without groups, there are no headings', () => {
    render(<TypePicker types={types} onChoose={vi.fn()} />);
    expect(screen.queryAllByRole('heading', { level: 3 })).toHaveLength(0);
    expect(screen.getAllByText(/./, { selector: 'strong' })).toHaveLength(4);
  });

  it('search without accents or case filters and hides the groups without results', async () => {
    render(<TypePicker types={types} groups={groups} onChoose={vi.fn()} />);
    await userEvent.setup().keyboard('ACTION');
    expect(screen.getByText('Action', { selector: 'strong' })).toBeTruthy();
    expect(screen.queryByText('Track', { selector: 'strong' })).toBeNull();
    const headings = screen
      .getAllByRole('heading', { level: 3 })
      .map((h) => h.textContent);
    expect(headings).toEqual(['Navigation']);
  });

  it('no result shows "No type matching"', async () => {
    render(<TypePicker types={types} groups={groups} onChoose={vi.fn()} />);
    await userEvent.setup().keyboard('zzz');
    expect(screen.getByText('No type matching "zzz"')).toBeTruthy();
  });

  it('choosing a type calls onChoose with it', async () => {
    const onChoose = vi.fn();
    render(<TypePicker types={types} groups={groups} onChoose={onChoose} />);
    await userEvent.setup().click(screen.getByText('Track', { selector: 'strong' }));
    expect(onChoose).toHaveBeenCalledWith(types[1]);
  });

  it('the notice badge stays on the item', () => {
    const notice = noticeSpec().layers[0]?.annotationTypes ?? [];
    render(<TypePicker types={notice} onChoose={vi.fn()} />);
    const option = screen
      .getByText('Gone', { selector: 'strong' })
      .closest('button') as HTMLElement;
    expect(within(option).getByRole('img')).toBeTruthy();
  });

  it('a type whose only notice is on a field has no badge', () => {
    const plain = (noticeSpec().layers[0]?.annotationTypes ?? []).find(
      (x) => x.id === 'plain',
    );
    if (!plain) throw new Error('no plain');
    const onField = {
      ...plain,
      fields: [
        {
          key: 'name',
          type: 'string' as const,
          notices: [{ kind: 'removed' as const, message: 'gone' }],
        },
      ],
    };
    render(<TypePicker types={[onField]} onChoose={vi.fn()} />);
    const option = screen
      .getByText('Plain', { selector: 'strong' })
      .closest('button') as HTMLElement;
    expect(within(option).queryByRole('img')).toBeNull();
  });
});

describe('TypePicker — styles of a type (stage #4147, TS7, decision 30)', () => {
  const styleOf = (id: string, name: string, typeId: string): Style => ({
    id,
    name,
    type: { specId: 's', typeId },
    values: {},
  });
  const all = [styleOf('S1', 'Event', 'track'), styleOf('S2', 'Click', 'track')];
  const stylesOf = (t: SpecAnnotationType) => all.filter((s) => s.type.typeId === t.id);

  it('lists "Type · Style" under the type and chooses with the style', async () => {
    const onChoose = vi.fn();
    render(<TypePicker types={types} stylesOf={stylesOf} onChoose={onChoose} />);
    expect(screen.getByText('Track · Event')).toBeTruthy();
    expect(screen.getByText('Track · Click')).toBeTruthy();
    await userEvent.click(screen.getByText('Track · Event'));
    expect(onChoose).toHaveBeenCalledWith(types[1], all[0]);
  });

  it('choosing the type itself passes no style', async () => {
    const onChoose = vi.fn();
    render(<TypePicker types={types} stylesOf={stylesOf} onChoose={onChoose} />);
    await userEvent.click(screen.getByText('Track'));
    expect(onChoose).toHaveBeenCalledWith(types[1]);
  });

  it('a search keeps the styles of the types that match', async () => {
    render(<TypePicker types={types} stylesOf={stylesOf} onChoose={vi.fn()} />);
    await userEvent.type(screen.getByRole('searchbox'), 'misc');
    expect(screen.queryByText('Track · Event')).toBeNull();
  });
});
