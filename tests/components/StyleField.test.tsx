import { cleanup, screen } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setFieldValue, type Project } from '../../src/model';
import { locale } from '../../src/store/settings';
import { StyleField } from '../../src/ui/StyleField';
import { addChip, addStyle, ann, chipProject } from '../model/styleFixtures';
import { annotationOf, createHarness, renderLive } from './harness';

beforeEach(() => {
  locale.value = 'en-US';
});
afterEach(cleanup);

/** A chip project with two styles of the type and the annotation A1 using `S1`. */
function project(use: string | null = 'S1'): Project {
  let p = chipProject();
  p = addStyle(p, 'S1', { tint: '#FF0000', size: 'l', label: 'Hello' }, 'Alert');
  p = addStyle(p, 'S2', { tint: '#00FF00' }, 'Calm');
  return addChip(p, 'A1', use === null ? {} : { style: use });
}

function setup(p: Project, extra: { onConfigure?: () => void; readOnly?: boolean } = {}) {
  const harness = createHarness(p);
  renderLive(harness, (live) => (
    <StyleField
      project={live}
      annotation={annotationOf(live, 'A1')}
      readOnly={extra.readOnly ?? false}
      onConfigure={extra.onConfigure}
    />
  ));
  return { harness, user: userEvent.setup() };
}

const stored = (h: { project(): Project }) => ann(h.project(), 'A1');

describe('StyleField — the Style row', () => {
  it('shows "Style: name · n changes" with the number of overrides', () => {
    const p = setFieldValue(
      setFieldValue(project(), 'A1', 'tint', '#123456'),
      'A1',
      'size',
      's',
    );
    setup(p);
    expect(screen.getByText('Style: Alert · 2 changes')).toBeTruthy();
  });

  it('says "1 change" for a single override and shows Reset and Detach', () => {
    setup(setFieldValue(project(), 'A1', 'tint', '#123456'));
    expect(screen.getByText('Style: Alert · 1 change')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reset' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Detach' })).toBeTruthy();
  });

  it('lists None and the type styles in the picker, with the current one chosen', () => {
    setup(project());
    const picker = screen.getByRole('combobox', { name: /Style/ }) as HTMLSelectElement;
    const names = [...picker.options].map((o) => o.textContent);
    expect(names).toEqual(['None', 'Alert', 'Calm']);
    expect(picker.value).toBe('S1');
  });

  it('applying a style from the picker is one undo entry', async () => {
    const { harness, user } = setup(project(null));
    expect(screen.queryByRole('button', { name: 'Detach' })).toBeNull();
    await user.selectOptions(screen.getByRole('combobox', { name: /Style/ }), 'S2');
    expect(stored(harness).style).toBe('S2');
    harness.store.undo();
    expect(stored(harness).style).toBeUndefined();
  });

  it('choosing None detaches, keeping the look, in one undo entry', async () => {
    const { harness, user } = setup(project());
    await user.selectOptions(screen.getByRole('combobox', { name: /Style/ }), '');
    expect(stored(harness).style).toBeUndefined();
    expect(stored(harness).values?.tint).toBe('#FF0000');
    harness.store.undo();
    expect(stored(harness).style).toBe('S1');
  });

  it('Detach button detaches; Reset clears every override', async () => {
    const { harness, user } = setup(
      setFieldValue(setFieldValue(project(), 'A1', 'tint', '#123456'), 'A1', 'size', 's'),
    );
    await user.click(screen.getByRole('button', { name: 'Reset' }));
    expect(stored(harness).values).toMatchObject({ tint: null, size: null });
    expect(screen.getByText('Style: Alert · 0 changes')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Detach' }));
    expect(stored(harness).style).toBeUndefined();
    expect(stored(harness).values?.tint).toBe('#FF0000');
  });

  it('offers "Configure styles…" only when the host wires it, and calls it', async () => {
    const onConfigure = vi.fn();
    const { user } = setup(project(), { onConfigure });
    const picker = screen.getByRole('combobox', { name: /Style/ });
    await user.selectOptions(
      picker,
      screen.getByRole('option', { name: 'Configure styles…' }),
    );
    expect(onConfigure).toHaveBeenCalledTimes(1);
    expect((picker as HTMLSelectElement).value).toBe('S1');
  });

  it('has no Configure entry without a handler', () => {
    setup(project());
    expect(screen.queryByRole('option', { name: 'Configure styles…' })).toBeNull();
  });

  it('is read only: the picker and buttons are disabled', () => {
    setup(project(), { readOnly: true });
    expect(
      (screen.getByRole('combobox', { name: /Style/ }) as HTMLSelectElement).disabled,
    ).toBe(true);
    expect(
      (screen.getByRole('button', { name: 'Detach' }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });
});
