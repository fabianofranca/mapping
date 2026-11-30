// The suggestion list in the multiline editor (stage #3166, CP4, decision 10): completion rules, `suggestions` and
// `linkedRef` in the textarea of the Details field, with the keyboard of the textarea.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { typeOfAnnotation } from '../../src/model';
import type { SpecCompletion } from '../../src/model/specCompletion';
import { locale } from '../../src/store/settings';
import { StringEditor } from '../../src/ui/FieldEditors';
import { TypedField } from '../../src/ui/TypedFields';
import { R1, build, type Raw } from '../model/refColumnFixtures';
import { annotationOf, createHarness, renderLive, type Harness } from './harness';

beforeEach(() => {
  locale.value = 'en-US';
});
afterEach(cleanup);

const COMPLETION: SpecCompletion = {
  rules: [
    { after: '<(\\w*)', items: ['div', 'a', 'span', 'p'], insert: '$item>$0</$item>' },
  ],
};
const FIELD = {
  key: 'markup',
  type: 'string' as const,
  suggestions: ['zzz', 'Alpha'],
  completion: COMPLETION,
};

const options = () => screen.queryAllByRole('option').map((o) => o.textContent);
const user = () => userEvent.setup();

function mount(
  value: string,
  { field = FIELD, readOnly = false }: { field?: object; readOnly?: boolean } = {},
) {
  const onSet = vi.fn(() => ({ ok: true as const }));
  render(
    <StringEditor
      field={field as never}
      value={value}
      label="Markup"
      readOnly={readOnly}
      onSet={onSet as never}
    />,
  );
  const area = () => screen.getByLabelText<HTMLTextAreaElement>('Markup');
  return { onSet, area };
}

/** Focuses the textarea with the caret at the end (a click lands there in jsdom, but be explicit). */
async function focusEnd(area: HTMLTextAreaElement, u = user()) {
  await u.click(area);
  area.setSelectionRange(area.value.length, area.value.length);
  return u;
}

describe('the list in the textarea', () => {
  it('"<" on the second line opens the tags, and Enter inserts <div></div> without adding a line', async () => {
    const { area, onSet } = mount('a\n');
    expect(area().tagName).toBe('TEXTAREA');
    const u = await focusEnd(area());
    await u.keyboard('<d');
    expect(options()).toEqual(['div']);
    await u.keyboard('{Enter}');
    expect(area().value).toBe('a\n<div></div>');
    expect(area().value.split('\n')).toHaveLength(2);
    expect(area().selectionStart).toBe('a\n<div>'.length);
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(onSet).not.toHaveBeenCalled();
  });

  it('with the list closed, Enter breaks the line', async () => {
    const { area, onSet } = mount('a\n');
    const u = await focusEnd(area());
    await u.keyboard('b');
    expect(screen.queryByRole('listbox')).toBeNull();
    await u.keyboard('{Enter}');
    expect(area().value).toBe('a\nb\n');
    expect(onSet).not.toHaveBeenCalled();
  });

  it('↓ with the list closed moves the caret and opens nothing', async () => {
    const { area } = mount('a\n');
    const u = await focusEnd(area());
    await u.keyboard('<');
    await u.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).toBeNull();
    await u.keyboard('{ArrowDown}');
    expect(screen.queryByRole('listbox')).toBeNull();
    await u.keyboard('{ArrowUp}');
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('↑/↓ move in the open list, and Enter picks the active one', async () => {
    const { area } = mount('a\n');
    const u = await focusEnd(area());
    await u.keyboard('<');
    expect(options()).toEqual(['div', 'a', 'span', 'p']);
    await u.keyboard('{ArrowDown}{ArrowDown}');
    expect(screen.getAllByRole('option')[2]?.getAttribute('aria-selected')).toBe('true');
    await u.keyboard('{ArrowUp}');
    expect(screen.getAllByRole('option')[1]?.getAttribute('aria-selected')).toBe('true');
    await u.keyboard('{Enter}');
    expect(area().value).toBe('a\n<a></a>');
  });

  it('Ctrl+Space opens the list', async () => {
    const { area } = mount('a\n<');
    const u = await focusEnd(area());
    expect(screen.queryByRole('listbox')).toBeNull();
    await u.keyboard('{Control>} {/Control}');
    expect(options()).toEqual(['div', 'a', 'span', 'p']);
  });

  it('a click on an empty field opens the list', async () => {
    const { area } = mount('a\n');
    const u = await focusEnd(area());
    await u.keyboard('{Control>}a{/Control}{Delete}');
    expect(area().value).toBe('');
    expect(screen.queryByRole('listbox')).toBeNull();
    await u.click(area());
    expect(options()).toEqual(['zzz', 'Alpha']);
  });

  it('Tab closes the list without picking and keeps the text', async () => {
    const { area, onSet } = mount('a\n');
    const u = await focusEnd(area());
    await u.keyboard('<d');
    expect(options()).toEqual(['div']);
    await u.tab();
    expect(screen.queryByRole('listbox')).toBeNull();
    // Leaving the field saves what was typed, untouched by the list.
    expect(onSet).toHaveBeenCalledWith('a\n<d');
  });

  it('←, →, Home and End close the list', async () => {
    for (const key of ['{ArrowLeft}', '{ArrowRight}', '{Home}', '{End}']) {
      cleanup();
      const { area } = mount('a\n');
      const u = await focusEnd(area());
      await u.keyboard('<d');
      expect(screen.queryByRole('listbox')).not.toBeNull();
      await u.keyboard(key);
      expect(screen.queryByRole('listbox'), key).toBeNull();
      expect(area().value).toBe('a\n<d');
    }
  });

  it('Esc closes the list and the next Esc reverts the draft', async () => {
    const { area, onSet } = mount('a\n');
    const u = await focusEnd(area());
    await u.keyboard('<d');
    await u.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(area().value).toBe('a\n<d');
    await u.keyboard('{Escape}');
    expect(area().value).toBe('a\n');
    await u.tab();
    expect(onSet).not.toHaveBeenCalled();
  });

  it('a key during an IME composition is ignored', async () => {
    const { area } = mount('a\n');
    const u = await focusEnd(area());
    await u.keyboard('<');
    expect(screen.queryByRole('listbox')).not.toBeNull();
    fireEvent.keyDown(area(), { key: 'Enter', isComposing: true });
    expect(area().value).toBe('a\n<');
    fireEvent.keyDown(area(), { key: 'Escape', isComposing: true });
    expect(screen.queryByRole('listbox')).not.toBeNull();
  });

  it('the fallback suggestions list in the textarea', async () => {
    const { area } = mount('a\n', {
      field: { key: 'markup', type: 'string', suggestions: ['zzz', 'Alpha'] },
    });
    const u = await focusEnd(area());
    await u.keyboard('zz');
    expect(options()).toEqual(['zzz']);
    await u.keyboard('{Enter}');
    expect(area().value).toBe('a\nzzz');
  });
});

describe('a stale list and the mouse', () => {
  it('a caret moved out of the word closes the word list instead of replacing another word', async () => {
    const { area } = mount('foo\n', {
      field: { key: 'markup', type: 'string', suggestions: ['String', 'Int'] },
    });
    const u = await focusEnd(area());
    await u.keyboard('In');
    expect(options()).toEqual(['Int', 'String']);
    // The caret moves with no key (a mouse click) into "foo", while the list is still open.
    area().setSelectionRange(1, 1);
    await u.keyboard('{Enter}');
    expect(area().value).toBe('foo\nIn');
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('a click on an option picks it', async () => {
    const { area } = mount('a\n');
    const u = await focusEnd(area());
    await u.keyboard('<');
    await u.click(screen.getByRole('option', { name: 'span' }));
    expect(area().value).toBe('a\n<span></span>');
    expect(document.activeElement).toBe(area());
  });
});

describe('the attributes of the textarea (decision 10)', () => {
  it('keeps the textbox role and wires the listbox with aria-activedescendant', async () => {
    const { area } = mount('a\n');
    expect(area().getAttribute('role')).toBeNull();
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(area().getAttribute('aria-autocomplete')).toBe('list');
    expect(area().getAttribute('autocomplete')).toBe('off');
    const u = await focusEnd(area());
    await u.keyboard('<');
    const listbox = screen.getByRole('listbox');
    expect(listbox.getAttribute('aria-label')).toBe('Suggestions');
    expect(area().getAttribute('aria-controls')).toBe(listbox.id);
    const first = screen.getAllByRole('option')[0] as HTMLElement;
    expect(area().getAttribute('aria-activedescendant')).toBe(first.id);
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(area().getAttribute('aria-expanded')).toBeNull();
  });

  it('the list is at least as wide as the textarea and sits after it', async () => {
    const { area } = mount('a\n');
    const u = await focusEnd(area());
    await u.keyboard('<');
    const listbox = screen.getByRole('listbox');
    expect(listbox.style.minWidth).toBe(`${area().offsetWidth}px`);
  });

  it('a field with nothing to list has the usual textarea', () => {
    const { area } = mount('a\n', { field: { key: 'markup', type: 'string' } });
    expect(area().getAttribute('aria-autocomplete')).toBeNull();
    expect(area().getAttribute('aria-controls')).toBeNull();
  });

  it('read-only shows no list and no attributes', async () => {
    const { area } = mount('a\n<', { readOnly: true });
    expect(area().disabled).toBe(true);
    expect(area().getAttribute('aria-autocomplete')).toBeNull();
    expect(area().getAttribute('aria-controls')).toBeNull();
    expect(screen.queryByRole('listbox')).toBeNull();
  });
});

describe('the textarea stays the same element', () => {
  it('keeps the focus and the draft when the list becomes available while typing', async () => {
    const onSet = vi.fn(() => ({ ok: true as const }));
    const props = { label: 'Markup', readOnly: false, onSet: onSet as never };
    const { rerender } = render(
      <StringEditor
        {...props}
        field={{ key: 'markup', type: 'string' } as never}
        value={'a\n'}
      />,
    );
    const first = screen.getByLabelText<HTMLTextAreaElement>('Markup');
    const u = await focusEnd(first);
    await u.keyboard('x');
    rerender(<StringEditor {...props} field={FIELD as never} value={'a\n'} />);
    const second = screen.getByLabelText<HTMLTextAreaElement>('Markup');
    expect(second).toBe(first);
    expect(document.activeElement).toBe(second);
  });
});

describe('the Shift+Enter switch', () => {
  it('opens the textarea with the list closed until the next input', async () => {
    const { area } = mount('', { field: { ...FIELD, suggestions: undefined } });
    const u = user();
    await u.click(area());
    await u.keyboard('x <');
    expect(screen.queryByRole('listbox')).not.toBeNull();
    await u.keyboard('{Shift>}{Enter}{/Shift}');
    act(() => {
      fireEvent.change(screen.getByLabelText('Markup'));
    });
    expect(screen.getByLabelText('Markup').tagName).toBe('TEXTAREA');
    expect(screen.queryByRole('listbox')).toBeNull();
    await u.keyboard('<');
    expect(options()).toEqual(['div', 'a', 'span', 'p']);
  });

  it('Enter still saves a short value when the list is closed', async () => {
    // A long single-line value opens the textarea; with no break, Enter saves.
    const long = 'x'.repeat(70);
    const { area, onSet } = mount(long);
    const u = await focusEnd(area());
    await u.keyboard('y{Enter}');
    expect(onSet).toHaveBeenCalledWith(`${long}y`);
  });

  it('removes the trailing line break on save', async () => {
    const { area, onSet } = mount('a\nb');
    const u = await focusEnd(area());
    await u.keyboard('{Enter}');
    await u.tab();
    expect(onSet).toHaveBeenCalledWith('a\nb');
  });
});

describe('linkedRef in the textarea', () => {
  function setup(initial = 'a\n') {
    const harness = createHarness(
      build(1, (raw: Raw) => {
        raw.formatVersion = 8;
        raw.layers[1].annotationTypes[0].fields.push({
          key: 'kind',
          label: 'Kind',
          type: 'string',
          suggestions: ['String', 'Int', 'cpf'],
          linkedRef: 'principal',
        });
      }),
    );
    harness.actions.setFieldValue('AL', 'kind', initial);
    renderLive(harness, (p) => {
      const annotation = annotationOf(p, 'AL');
      const field = typeOfAnnotation(p, annotation)?.type.fields.find(
        (f) => f.key === 'kind',
      );
      if (!field) throw new Error('no kind field');
      return (
        <TypedField
          field={field}
          project={p}
          annotation={annotation}
          readOnly={false}
          onGoToAnnotation={() => undefined}
        />
      );
    });
    return harness;
  }
  const values = (h: Harness) => annotationOf(h.project(), 'AL').values ?? {};

  it('a pick writes the text and the ref together, in one undo entry', async () => {
    const harness = setup();
    const area = screen.getByLabelText<HTMLTextAreaElement>('Kind');
    expect(area.tagName).toBe('TEXTAREA');
    const u = await focusEnd(area);
    await u.keyboard('cp');
    expect(options()).toEqual(['cpfModelo']);
    await u.keyboard('{Enter}');
    expect(area.value).toBe('a\ncpf');
    // Choosing does not save.
    expect(values(harness).kind).toBe('a\n');
    expect(values(harness).principal).toBeFalsy();
    await u.tab();
    expect(values(harness).kind).toBe('a\ncpf');
    expect(values(harness).principal).toEqual(R1);
    expect(harness.store.undo()).toBe(true);
    expect(values(harness).kind).toBe('a\n');
    expect(values(harness).principal ?? null).toBeNull();
  });

  it('Enter saves the pick of a text with no line break, text and ref in one undo entry', async () => {
    const long = `${'x'.repeat(70)} `;
    const harness = setup(long);
    const area = screen.getByLabelText<HTMLTextAreaElement>('Kind');
    expect(area.tagName).toBe('TEXTAREA');
    const u = await focusEnd(area);
    await u.keyboard('cp{Enter}');
    expect(area.value).toBe(`${long}cpf`);
    expect(values(harness).kind).toBe(long);
    // The list is closed now and the text has no break: this Enter saves.
    await u.keyboard('{Enter}');
    expect(values(harness).kind).toBe(`${long}cpf`);
    expect(values(harness).principal).toEqual(R1);
    expect(harness.store.undo()).toBe(true);
    expect(values(harness).kind).toBe(long);
    expect(values(harness).principal ?? null).toBeNull();
  });

  it('Esc twice discards the pick and the ref', async () => {
    const harness = setup();
    const area = screen.getByLabelText<HTMLTextAreaElement>('Kind');
    const u = await focusEnd(area);
    await u.keyboard('cp{Enter}');
    expect(area.value).toBe('a\ncpf');
    await u.keyboard('{Escape}');
    expect(area.value).toBe('a\n');
    await u.tab();
    expect(values(harness).principal ?? null).toBeNull();
  });
});
