// Completion rules in the single-line field (stage #3166, CP3): the rules of decisions 5 to 9 on the three
// surfaces that wire `SimpleEditor` (Details and Playground field, table cell, the style window's form).
import { cleanup, render, screen } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SpecCompletion } from '../../src/model/specCompletion';
import { locale } from '../../src/store/settings';
import { SimpleEditor, StringEditor } from '../../src/ui/FieldEditors';
import { TableEditor } from '../../src/ui/TableField';
import { TypedForm } from '../../src/ui/TypedForm';

beforeEach(() => {
  locale.value = 'en-US';
});
afterEach(cleanup);

// The `markup` field of the fixture of CP5: a class value, the attributes of a tag and the tags.
const COMPLETION: SpecCompletion = {
  rules: [
    { after: '\\sclass="(?:[^"]*\\s)?(\\w*)', items: ['btn', 'card'] },
    {
      after: '<(?<tag>\\w+)[^>]*\\s(\\w*)',
      itemsBy: 'tag',
      items: { a: ['href', 'target'], '*': ['class', 'id'] },
      insert: '$item="$0"',
    },
    { after: '<(\\w*)', items: ['div', 'a', 'span', 'p'], insert: '$item>$0</$item>' },
  ],
};
const SUGGESTIONS = ['zzz', 'Alpha'];
const FIELD = {
  key: 'markup',
  type: 'string' as const,
  suggestions: SUGGESTIONS,
  completion: COMPLETION,
};

const options = () => screen.queryAllByRole('option').map((o) => o.textContent);

interface Surface {
  readonly name: string;
  /** Mounts the field and gives the saves it made (each one the text that was saved). */
  readonly mount: (readOnly?: boolean) => {
    saved: () => unknown[];
    input: HTMLInputElement;
  };
}

const surfaces: Surface[] = [
  {
    name: 'Details field',
    mount: (readOnly = false) => {
      const onSet = vi.fn(() => ({ ok: true as const }));
      render(
        <StringEditor
          field={FIELD as never}
          value=""
          label="Markup"
          readOnly={readOnly}
          onSet={onSet as never}
        />,
      );
      return {
        saved: () => onSet.mock.calls.map((c) => (c as unknown[])[0]),
        input: screen.getByLabelText<HTMLInputElement>('Markup'),
      };
    },
  },
  {
    name: 'table cell',
    mount: (readOnly = false) => {
      const onSetCell = vi.fn(() => ({ ok: true as const }));
      render(
        <TableEditor
          field={
            {
              key: 'rows',
              type: 'table',
              rowLabel: 'name',
              columns: [
                { key: 'name', type: 'string' },
                { ...FIELD, key: 'markup' },
              ],
            } as never
          }
          rows={[{ _id: 'r1', name: 'a', markup: '' }]}
          readOnly={readOnly}
          onAddRow={() => true}
          onSetCell={onSetCell as never}
          onMoveRow={() => undefined}
          onRemoveRow={() => undefined}
        />,
      );
      return {
        saved: () => onSetCell.mock.calls.map((c) => (c as unknown[])[2]),
        input: screen
          .getAllByRole(readOnly ? 'textbox' : 'combobox')
          .at(-1) as HTMLInputElement,
      };
    },
  },
  {
    name: 'Catalog form',
    mount: (readOnly = false) => {
      const onChange = vi.fn();
      render(
        <TypedForm
          fields={[FIELD as never]}
          values={{}}
          onChange={onChange}
          readOnly={readOnly}
        />,
      );
      return {
        saved: () => onChange.mock.calls.map((c) => (c as unknown[])[1]),
        input: screen.getByLabelText<HTMLInputElement>('markup'),
      };
    },
  },
];

describe.each(surfaces)('completion rules in the $name', ({ mount }) => {
  it('"<" opens the tags with an empty prefix', async () => {
    const { input } = mount();
    const user = userEvent.setup();
    await user.click(input);
    // The click on the empty field has no rule yet: the fallback list opens.
    expect(options()).toEqual(SUGGESTIONS);
    await user.keyboard('<');
    expect(options()).toEqual(['div', 'a', 'span', 'p']);
    expect(input.getAttribute('aria-expanded')).toBe('true');
  });

  it('"<d" + Enter gives <div></div> with the cursor inside, and saves nothing', async () => {
    const { input, saved } = mount();
    const user = userEvent.setup();
    await user.click(input);
    await user.keyboard('<d{Enter}');
    expect(input.value).toBe('<div></div>');
    expect(input.selectionStart).toBe(5);
    expect(saved()).toEqual([]);
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('lists the attributes of the tag, in order (P4: its own list, then "*")', async () => {
    const { input } = mount();
    const user = userEvent.setup();
    await user.click(input);
    await user.keyboard('<a ');
    expect(options()).toEqual(['href', 'target', 'class', 'id']);
    await user.clear(input);
    await user.keyboard('<span ');
    expect(options()).toEqual(['class', 'id']);
  });

  it('picking "class" reopens the list inside class=""; confirming is one save', async () => {
    const { input, saved } = mount();
    const user = userEvent.setup();
    await user.click(input);
    await user.keyboard('<a cl{Enter}');
    expect(input.value).toBe('<a class=""');
    expect(input.selectionStart).toBe(10);
    expect(options()).toEqual(['btn', 'card']);
    await user.keyboard('{Enter}');
    expect(input.value).toBe('<a class="btn"');
    expect(saved()).toEqual([]);
    // The list is closed now: this Enter confirms, and it is the only save.
    await user.keyboard('{Enter}');
    expect(saved()).toEqual(['<a class="btn"']);
  });

  it('with no matching rule it falls back to the suggestions', async () => {
    const { input } = mount();
    const user = userEvent.setup();
    await user.click(input);
    await user.keyboard('zz');
    expect(options()).toEqual(['zzz']);
  });

  it('a matching rule with an empty filtered list is closed, with no fallback', async () => {
    const { input } = mount();
    const user = userEvent.setup();
    await user.click(input);
    // The word "zz" would match the suggestion "zzz", but the rule of the tags matched and has none.
    await user.keyboard('<zz');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(input.getAttribute('aria-expanded')).toBe('false');
  });

  it('read-only shows no list', async () => {
    const { input } = mount(true);
    const user = userEvent.setup();
    await user.click(input);
    await user.keyboard('<');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(input.getAttribute('role')).not.toBe('combobox');
  });
});

describe('a stale list is never applied', () => {
  it('a pick after the caret moved out of the rule context closes the list and keeps the text', async () => {
    const onSet = vi.fn(() => ({ ok: true as const }));
    render(
      <StringEditor
        field={FIELD as never}
        value=""
        label="Markup"
        readOnly={false}
        onSet={onSet as never}
      />,
    );
    const input = screen.getByLabelText<HTMLInputElement>('Markup');
    const user = userEvent.setup();
    await user.click(input);
    await user.keyboard('x <d');
    expect(options()).toEqual(['div']);
    // A mouse click moves the caret with no key: the list is still open for the old position.
    input.setSelectionRange(0, 0);
    await user.click(screen.getByRole('option', { name: 'div' }));
    expect(input.value).toBe('x <d');
    expect(screen.queryByRole('listbox')).toBeNull();
  });
});

describe('completion rules with linkedRef', () => {
  const linkedField = { key: 'type', type: 'string' as const, completion: COMPLETION };

  function mountLinked() {
    const onSet = vi.fn(() => ({ ok: true as const }));
    const onSetLinked = vi.fn(() => ({ ok: true as const }));
    render(
      <SimpleEditor
        field={linkedField as never}
        value=""
        label="Type"
        readOnly={false}
        onSet={onSet as never}
        linked={{
          items: [{ label: 'Account', id: 'm1' }],
          onSetLinked: onSetLinked as never,
        }}
      />,
    );
    return { onSet, onSetLinked, input: screen.getByLabelText<HTMLInputElement>('Type') };
  }

  it('without a matching rule the targets list and the ref is written with the text', async () => {
    const { onSetLinked, input } = mountLinked();
    const user = userEvent.setup();
    await user.click(input);
    await user.keyboard('Acc');
    expect(options()).toEqual(['Account']);
    await user.keyboard('{Enter}{Enter}');
    expect(onSetLinked).toHaveBeenCalledWith('Account', 'm1');
  });

  it('with a matching rule the targets stay out and no ref is written', async () => {
    const { onSet, onSetLinked, input } = mountLinked();
    const user = userEvent.setup();
    await user.click(input);
    await user.keyboard('<');
    expect(options()).toEqual(['div', 'a', 'span', 'p']);
    await user.keyboard('{Enter}{Enter}');
    expect(onSetLinked).not.toHaveBeenCalled();
    expect(onSet).toHaveBeenCalledWith('<div></div>');
  });
});

describe('Style window form field', () => {
  it('lists by a rule (a field of the form without a project)', async () => {
    const onChange = vi.fn();
    render(
      <TypedForm
        fields={[{ key: 'body', type: 'string', completion: COMPLETION } as never]}
        values={{}}
        onChange={onChange}
        readOnly={false}
      />,
    );
    const user = userEvent.setup();
    await user.click(screen.getByLabelText('body'));
    await user.keyboard('<s');
    expect(options()).toEqual(['span']);
  });
});
