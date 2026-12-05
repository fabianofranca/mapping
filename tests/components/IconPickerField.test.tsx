import { cleanup, render, screen, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IconSet } from '../../src/model/components/icons';
import { locale } from '../../src/store/settings';
import { IconPickerField } from '../../src/ui/IconPickerField';

beforeEach(() => {
  locale.value = 'en-US';
});
afterEach(cleanup);

const path = { d: 'M0 0L10 10', stroke: true as const, width: 2 };
const SET: IconSet = {
  viewBox: [24, 24],
  icons: {
    check: { paths: [path] },
    close: { paths: [path] },
    'chevron-down': { paths: [path] },
  },
};

function setup(value: string | null = null, required = false) {
  const onSet = vi.fn(() => ({ ok: true as const, value: undefined }));
  render(
    <IconPickerField
      label="glyph"
      value={value}
      iconSet={SET}
      required={required}
      readOnly={false}
      onSet={onSet}
    />,
  );
  return { onSet, user: userEvent.setup() };
}

describe('IconPickerField', () => {
  it('the button shows the current value and opens a grid of the set', async () => {
    const { user } = setup('check');
    const trigger = screen.getByRole('button', { name: /glyph/ });
    expect(trigger.textContent).toContain('check');
    await user.click(trigger);
    const dialog = screen.getByRole('dialog', { name: 'glyph' });
    // the 3 icons and the None entry
    expect(within(dialog).getAllByRole('option')).toHaveLength(4);
  });

  it('picking an icon commits its name and closes', async () => {
    const { onSet, user } = setup();
    await user.click(screen.getByRole('button', { name: /glyph/ }));
    await user.click(screen.getByRole('option', { name: 'close' }));
    expect(onSet).toHaveBeenCalledTimes(1);
    expect(onSet).toHaveBeenCalledWith('close');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('None clears an optional field', async () => {
    const { onSet, user } = setup('check');
    await user.click(screen.getByRole('button', { name: /glyph/ }));
    await user.click(screen.getByRole('option', { name: 'None' }));
    expect(onSet).toHaveBeenCalledWith(null);
  });

  it('a required field has no None entry', async () => {
    const { user } = setup('check', true);
    await user.click(screen.getByRole('button', { name: /glyph/ }));
    expect(screen.queryByRole('option', { name: 'None' })).toBeNull();
  });

  it('the search filters the grid', async () => {
    const { user } = setup();
    await user.click(screen.getByRole('button', { name: /glyph/ }));
    await user.type(screen.getByRole('searchbox'), 'chev');
    const names = screen.getAllByRole('option').map((o) => o.getAttribute('aria-label'));
    expect(names).toEqual(['None', 'chevron-down']);
  });

  it('keyboard: arrows move, Enter picks, Escape closes and returns the focus', async () => {
    const { onSet, user } = setup();
    const trigger = screen.getByRole('button', { name: /glyph/ });
    await user.click(trigger);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);
    await user.click(trigger);
    await user.keyboard('{ArrowDown}{ArrowDown}{Enter}');
    expect(onSet).toHaveBeenCalledTimes(1);
  });

  it('keyboard: Left and Right edit the search text instead of leaving the box', async () => {
    const { user } = setup();
    await user.click(screen.getByRole('button', { name: /glyph/ }));
    const search = screen.getByRole('searchbox');
    await user.type(search, 'chev{ArrowLeft}{ArrowRight}');
    expect(document.activeElement).toBe(search);
  });

  it('a `<pack>:<name>` value shows as text', () => {
    setup('brand:bolt');
    expect(screen.getByRole('button', { name: /glyph/ }).textContent).toContain(
      'brand:bolt',
    );
  });
});
