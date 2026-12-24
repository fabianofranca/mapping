// The arrow and the list of a `number` field with `suggestions` (stage #5789, B2; decisions 33 to 35).
import { cleanup, fireEvent, render, screen } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { useState } from 'preact/hooks';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addComponentMarking, type JsonValue } from '../../src/model';
import { approximateMeasurer } from '../../src/model/components/instantiate';
import { locale } from '../../src/store/settings';
import type { EditDraft } from '../../src/store/editDraft';
import { SimpleEditor } from '../../src/ui/FieldEditors';
import { DraftContext } from '../../src/ui/fieldActions';
import { notesCatalog, notesProject, NOTES_SPEC_ID } from '../model/notesFixtures';
import { annotationOf, createHarness, renderLive } from './harness';

beforeEach(() => {
  locale.value = 'en-US';
});
afterEach(cleanup);

const SIZES = [10, 12, 14, 16, 20, 24, 32, 48, 64];
const FIELD = {
  key: 'size',
  label: 'Size',
  type: 'number',
  suggestions: SIZES,
  default: 14,
};

function setup(
  props: {
    initial?: JsonValue;
    readOnly?: boolean;
    field?: object;
    draft?: boolean;
  } = {},
) {
  const onSet = vi.fn((value: JsonValue) => ({ ok: true as const, value }));
  function Controlled() {
    const [value, setValue] = useState<JsonValue | undefined>(props.initial);
    const control = (
      <SimpleEditor
        field={(props.field ?? FIELD) as never}
        value={value}
        label="Size"
        readOnly={props.readOnly ?? false}
        onSet={
          ((next: JsonValue) => {
            onSet(next);
            setValue(next);
            return { ok: true };
          }) as never
        }
      />
    );
    if (!props.draft) return control;
    const draft = { report: () => undefined } as unknown as EditDraft;
    return <DraftContext.Provider value={draft}>{control}</DraftContext.Provider>;
  }
  render(
    <>
      <Controlled />
      <button type="button">after</button>
    </>,
  );
  const input = screen.getByLabelText<HTMLInputElement>('Size');
  return { input, onSet, user: userEvent.setup() };
}

const arrow = () =>
  screen.getByRole<HTMLButtonElement>('button', { name: 'Show values' });
const list = () => screen.queryByRole('listbox');
const options = () => screen.queryAllByRole('option');
const labels = () =>
  options().map((o) => o.querySelector('.suggestion-label')?.textContent);
const selected = () =>
  options()
    .filter((o) => o.getAttribute('aria-selected') === 'true')
    .map((o) => o.querySelector('.suggestion-label')?.textContent);
const activeLabel = (input: HTMLInputElement) => {
  const id = input.getAttribute('aria-activedescendant');
  return id
    ? document.getElementById(id)?.querySelector('.suggestion-label')?.textContent
    : null;
};

describe('a number field with suggestions', () => {
  it.each([
    ['↓', '{ArrowDown}'],
    ['Alt+↓', '{Alt>}{ArrowDown}{/Alt}'],
    ['Ctrl+Space', '{Control>} {/Control}'],
  ])('%s opens the list', async (_, keys) => {
    const { input, user } = setup({ initial: 16 });
    await user.click(input);
    expect(list()).toBeNull();
    await user.keyboard(keys);
    expect(list()).not.toBeNull();
    expect(input.getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(input);
  });

  it('the arrow opens and closes it; focus and typing do not', async () => {
    const { input, user } = setup();
    await user.click(input);
    await user.type(input, '1');
    expect(list()).toBeNull();
    await user.click(arrow());
    expect(list()).not.toBeNull();
    await user.click(arrow());
    expect(list()).toBeNull();
  });

  it('lists every number in the written order, whatever is typed', async () => {
    const { input, user } = setup();
    await user.type(input, '4');
    await user.click(arrow());
    expect(labels()).toEqual(SIZES.map(String));
  });

  it('marks the current value and the default', async () => {
    const { input, user } = setup({ initial: 20 });
    await user.click(arrow());
    expect(selected()).toEqual(['20']);
    expect(activeLabel(input)).toBe('20');
    expect(options()[2]?.textContent).toBe('14default');
    expect(options()[4]?.textContent).toBe('20');
  });

  it('the default word is padrão in pt-BR', async () => {
    locale.value = 'pt-BR';
    const { user } = setup();
    await user.click(screen.getByRole('button', { name: 'Mostrar valores' }));
    expect(options()[2]?.textContent).toBe('14padrão');
  });

  it('empty: the default is the active item and nothing is highlighted', async () => {
    const { input, user } = setup();
    await user.click(arrow());
    expect(selected()).toEqual([]);
    expect(activeLabel(input)).toBe('14');
    await user.keyboard('{Enter}');
    expect(list()).toBeNull();
  });

  it('↑ and ↓ move and Enter writes a number and closes', async () => {
    const { input, onSet, user } = setup({ initial: 14 });
    await user.click(input);
    await user.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}{ArrowUp}');
    expect(selected()).toEqual(['16']);
    await user.keyboard('{Enter}');
    expect(onSet.mock.calls).toEqual([[16]]);
    expect(list()).toBeNull();
    expect(input.value).toBe('16');
    expect(document.activeElement).toBe(input);
  });

  it('a click writes the number, and drops what was typed and not saved', async () => {
    const { input, onSet, user } = setup({ initial: 14 });
    await user.clear(input);
    await user.type(input, '19');
    onSet.mockClear();
    await user.click(arrow());
    await user.click(screen.getByRole('option', { name: '24' }));
    expect(onSet.mock.calls).toEqual([[24]]);
    expect(input.value).toBe('24');
    await user.click(screen.getByRole('button', { name: 'after' }));
    expect(onSet.mock.calls).toEqual([[24]]);
    expect(list()).toBeNull();
  });

  it('Esc closes the list and keeps the field and its typed text', async () => {
    const outer = vi.fn();
    document.addEventListener('keydown', outer);
    const { input, onSet, user } = setup({ initial: 14 });
    await user.type(input, '0');
    await user.keyboard('{ArrowDown}');
    outer.mockClear();
    await user.keyboard('{Escape}');
    document.removeEventListener('keydown', outer);
    expect(list()).toBeNull();
    expect(input.value).toBe('140');
    expect(outer).not.toHaveBeenCalled();
    expect(onSet).not.toHaveBeenCalled();
  });

  it('a number outside the list stays', async () => {
    const { input, onSet, user } = setup();
    await user.type(input, '18{Enter}');
    expect(onSet).toHaveBeenCalledWith(18);
    expect(input.value).toBe('18');
    expect(input.getAttribute('aria-invalid')).toBe('false');
    expect(screen.queryByRole('alert')).toBeNull();
    await user.click(arrow());
    expect(selected()).toEqual([]);
  });

  it('a typed number outside the list opens with no active item: Enter keeps it', async () => {
    const { input, onSet, user } = setup({ initial: 14 });
    await user.clear(input);
    await user.type(input, '18{Enter}');
    onSet.mockClear();
    await user.click(input);
    await user.keyboard('{ArrowDown}');
    expect(activeLabel(input)).toBeNull();
    await user.keyboard('{Enter}');
    expect(input.value).toBe('18');
    expect(onSet).not.toHaveBeenCalledWith(14);
    await user.click(input);
    // ↓ opens with none, and the next ↓ gives the first number.
    await user.keyboard('{ArrowDown}{ArrowDown}');
    expect(activeLabel(input)).toBe('10');
  });

  it.each([undefined, 14])(
    'a number typed and not saved stays on ↓ then Enter (stored %s)',
    async (initial) => {
      const { input, onSet, user } = setup({ initial });
      await user.clear(input);
      await user.type(input, '18');
      await user.keyboard('{ArrowDown}');
      expect(activeLabel(input)).toBeNull();
      expect(selected()).toEqual([]);
      await user.keyboard('{Enter}');
      expect(input.value).toBe('18');
      expect(onSet.mock.calls).toEqual([[18]]);
    },
  );

  it('typing while the list is open moves the active item to the typed number', async () => {
    const { input, onSet, user } = setup();
    await user.click(input);
    await user.keyboard('{ArrowDown}{ArrowDown}');
    await user.keyboard('18');
    expect(activeLabel(input)).toBeNull();
    expect(selected()).toEqual([]);
    await user.keyboard('{Enter}');
    expect(onSet.mock.calls).toEqual([[18]]);
    await user.clear(input);
    await user.click(arrow());
    await user.type(input, '24');
    expect(activeLabel(input)).toBe('24');
    expect(selected()).toEqual(['24']);
  });

  it('read-only, the arrow is disabled and no key opens', () => {
    const { input } = setup({ readOnly: true });
    expect(arrow().disabled).toBe(true);
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(list()).toBeNull();
  });

  it('in a draft the pick is written and shown', async () => {
    const { input, onSet, user } = setup({ initial: 14, draft: true });
    await user.click(arrow());
    await user.click(screen.getByRole('option', { name: '32' }));
    expect(onSet).toHaveBeenLastCalledWith(32);
    expect(input.value).toBe('32');
  });

  it('a number field with no suggestions has no arrow', () => {
    const { input } = setup({ field: { key: 'n', label: 'Size', type: 'number' } });
    expect(screen.queryByRole('button', { name: 'Show values' })).toBeNull();
    expect(input.getAttribute('role')).toBeNull();
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(list()).toBeNull();
  });

  it('a pick is one undo entry', async () => {
    const project = addComponentMarking(
      notesProject(),
      notesCatalog(),
      {
        markingId: 'X1',
        annotationId: 'AX1',
        containerId: null,
        parentId: null,
        specId: NOTES_SPEC_ID,
        typeId: 'text',
        rect: { x: 0, y: 0, width: 200, height: 40 },
        values: { text: 'Title', size: 14 },
      },
      approximateMeasurer,
    );
    const harness = createHarness(project);
    const size = () => annotationOf(harness.project(), 'AX1').values?.size;
    renderLive(harness, (live) => (
      <SimpleEditor
        field={FIELD as never}
        value={annotationOf(live, 'AX1').values?.size}
        label="Size"
        readOnly={false}
        onSet={(v) => harness.actions.setFieldValue('AX1', 'size', v)}
      />
    ));
    const user = userEvent.setup();
    await user.click(arrow());
    await user.click(screen.getByRole('option', { name: '48' }));
    expect(size()).toBe(48);
    harness.store.undo();
    expect(size()).toBe(14);
  });
});
