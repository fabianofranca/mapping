import { cleanup, render } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JsonValue, Project } from '../../../src/model';
import type { IconSet } from '../../../src/model/components/icons';
import type { SpecField } from '../../../src/model/spec';
import { locale } from '../../../src/store/settings';
import { ValueLook, stacksValue } from '../../../src/ui/review/ValueLook';
import { TAGS } from '../../support/tagProject';
import { sampleProject } from '../../model/fixtures';

// The look of a value in a merge conflict (stage #5731, decisions 70 and 72).

vi.mock('../../../src/ui/people/usePeople', () => ({
  usePeople: () => ({
    faceOf: (email: string) =>
      email === 'ana@x.com'
        ? { email, name: 'Ana', initials: 'AN', color: 'blue', photoUrl: 'blob:ana' }
        : { email, name: email, initials: 'ZZ', color: 'teal', photoUrl: null },
  }),
}));

beforeEach(() => {
  locale.value = 'en-US';
});
afterEach(cleanup);

const project = (): Project => ({ ...sampleProject(), tags: [...TAGS] });

const ICONS: IconSet = {
  viewBox: [24, 24],
  icons: { star: { paths: [{ d: 'M0 0L4 4' }] } },
} as IconSet;

const FIELDS = {
  string: { key: 'title', type: 'string' },
  number: { key: 'size', type: 'number' },
  date: { key: 'due', type: 'date' },
  enum: { key: 'state', type: 'enum', options: ['open', 'closed'] },
  color: { key: 'tint', type: 'color' },
  icon: { key: 'glyph', type: 'icon' },
  person: { key: 'owner', type: 'person', multiple: true },
  tagSet: { key: 'topics', type: 'tagSet', set: 'topics' },
  ref: { key: 'target', type: 'ref', accepts: {} },
  table: { key: 'rows', type: 'table', columns: [] },
  object: {
    key: 'variant',
    type: 'object',
    fields: [
      { key: 'url', type: 'string', label: 'Address' },
      { key: 'tint', type: 'color' },
      { key: 'note', type: 'string' },
    ],
  },
} as unknown as Record<string, SpecField>;

function look(
  name: string | null,
  value: JsonValue | undefined,
  sides?: readonly (JsonValue | undefined)[],
): HTMLElement {
  const { container } = render(
    <ValueLook
      field={name === null ? null : (FIELDS[name] as SpecField)}
      value={value}
      projects={[project()]}
      iconSet={ICONS}
      {...(sides === undefined ? {} : { sides })}
    />,
  );
  return container.firstElementChild as HTMLElement;
}

describe('ValueLook', () => {
  it('shows text and number as they are', () => {
    expect(look('string', 'Hello there').textContent).toBe('Hello there');
    expect(look('number', 12.5).textContent).toBe('12.5');
    expect(look(null, 'A name').textContent).toBe('A name');
    expect(look(null, { id: 'E1', key: 'tipo', value: 'risco' }).textContent).toBe(
      'risco',
    );
  });

  it('shows a date in the UI language', () => {
    expect(look('date', '2026-03-04').textContent).toBe('Mar 4, 2026');
    cleanup();
    locale.value = 'pt-BR';
    const expected = new Intl.DateTimeFormat('pt-BR', {
      dateStyle: 'medium',
      timeZone: 'UTC',
    }).format(new Date('2026-03-04T00:00:00Z'));
    expect(look('date', '2026-03-04').textContent).toBe(expected);
  });

  it('shows a date it cannot read as stored', () => {
    expect(look('date', 'soon').textContent).toBe('soon');
  });

  it('shows the option of an enum', () => {
    expect(look('enum', 'closed').textContent).toBe('closed');
  });

  it('shows a color dot and its code', () => {
    const el = look('color', '#D32F2F');
    expect(el.textContent).toBe('#D32F2F');
    const dot = el.querySelector<HTMLElement>('.value-look-dot');
    expect(dot?.style.background).not.toBe('');
  });

  it('shows the drawing and the name of an icon', () => {
    const el = look('icon', 'star');
    expect(el.textContent).toBe('star');
    expect(el.querySelector('svg path')).not.toBeNull();
  });

  it('shows people by photo or avatar and name, an unknown one by the email', () => {
    const el = look('person', ['ana@x.com', 'who@y.com']);
    expect(el.querySelectorAll('.mention-chip')).toHaveLength(2);
    expect(el.textContent).toContain('Ana');
    expect(el.querySelector('img')?.getAttribute('src')).toBe('blob:ana');
    expect(el.textContent).toContain('who@y.com');
  });

  it('shows tags as colored chips, and "unknown tag" instead of an id with no tag', () => {
    const el = look('tagSet', ['T1', 'T9']);
    const chips = el.querySelectorAll('.tag-chip');
    expect([...chips].map((c) => c.textContent)).toEqual(['Navigation', 'unknown tag']);
    expect(chips[1]?.classList.contains('tag-chip-unknown')).toBe(true);
    expect(el.textContent).not.toContain('T9');
  });

  it('shows a reference as an arrow and the target name', () => {
    const el = look('ref', { annotationId: 'A1', entryId: 'E1' });
    expect(el.querySelector('.icon')).not.toBeNull();
    expect(el.textContent).toContain('Amassado.tipo');
  });

  it('shows a broken reference', () => {
    expect(look('ref', { annotationId: 'gone' }).textContent).toBe('(broken reference)');
  });

  it('shows the row count of a table', () => {
    expect(look('table', [{ _id: 'r1' }, { _id: 'r2' }]).textContent).toBe('2 rows');
  });

  it('shows the filled subfields of an object as label: value', () => {
    const el = look('object', { url: 'a.png', tint: '#D32F2F', note: '' });
    const lines = el.querySelectorAll('.value-look-subfield');
    expect([...lines].map((l) => l.textContent)).toEqual([
      'Address: a.png',
      'tint: #D32F2F',
    ]);
  });

  it.each([
    ['string', ''],
    ['string', null],
    ['string', undefined],
    ['person', []],
    ['tagSet', []],
    ['table', []],
    ['object', { url: '' }],
    ['ref', null],
  ] as const)('shows an empty %s as "empty", muted', (name, value) => {
    const el = look(name, value as JsonValue);
    expect(el.textContent).toBe('empty');
    expect(el.classList.contains('muted')).toBe(true);
  });

  it('cuts a long text to what changed when given the other sides', () => {
    const long = (w: string) =>
      `one two three four five six ${w} eight nine ten eleven twelve thirteen`;
    const el = look('string', long('OURS'), [long('OURS'), long('THEIRS')]);
    expect(el.textContent).toBe('… three four five six OURS eight nine ten eleven …');
    expect(el.getAttribute('title')).toBe(long('OURS'));
  });

  it('shows a long text whole without the other sides', () => {
    const text = 'x '.repeat(50).trim();
    expect(look('string', text).textContent).toBe(text);
  });
});

describe('stacksValue', () => {
  it('puts long or broken text, person and object below the label', () => {
    expect(stacksValue(FIELDS.string as SpecField, 'x'.repeat(61))).toBe(true);
    expect(stacksValue(null, 'a\nb')).toBe(true);
    expect(stacksValue(FIELDS.person as SpecField, 'ana@x.com')).toBe(true);
    expect(stacksValue(FIELDS.object as SpecField, { url: 'a' })).toBe(true);
    expect(stacksValue(FIELDS.string as SpecField, 'short')).toBe(false);
    expect(stacksValue(FIELDS.color as SpecField, '#D32F2F')).toBe(false);
    expect(stacksValue(FIELDS.person as SpecField, null)).toBe(false);
  });
});
