import {
  act,
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/preact';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addAnnotation,
  addTypedAnnotation,
  applySpecialization,
  buildMergeProposal,
  createMarking,
  createTag,
  LAYER_PALETTE,
  mergeProjects,
  parseSpecText,
  setFieldValue,
  specFiles,
  type JsonValue,
  type Project,
  type Proposal,
} from '../../../src/model';
import { locale } from '../../../src/store/settings';
import { emptyProject } from '../../model/fixtures';
import { showReviewPanel, type ReviewHarness } from './reviewHarness';

// Edit of a merge conflict with the field's own control, on a draft (stage #5731, decisions 75 to 83).

vi.mock('../../../src/canvas/PreviewHost', () => ({
  PreviewHost: () => <div class="preview-host-stub" />,
}));

beforeEach(() => {
  locale.value = 'en-US';
  localStorage.clear();
});
afterEach(cleanup);

const SPEC = 'tests/fixtures/merge-fields/merge-fields.spec.json';

function specText(): string {
  const spec = JSON.parse(readFileSync(SPEC, 'utf8')) as {
    layers: { annotationTypes: { fields: unknown[] }[] }[];
  };
  spec.layers[0]!.annotationTypes[0]!.fields.push(
    { key: 'tone', type: 'enum', options: ['a', 'b', 'c', 'd'] },
    { key: 'owners', type: 'person', multiple: true },
  );
  return JSON.stringify(spec);
}

function baseProject(): Project {
  const parsed = parseSpecText(specText());
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  let p = applySpecialization(emptyProject(), parsed.spec, { newId: () => 'LUI' });
  for (const id of ['M1', 'M2']) {
    p = createMarking(p, {
      id,
      containerId: null,
      rect: { x: 0, y: 0, width: 100, height: 50 },
    });
  }
  for (const [id, name] of [
    ['T1', 'one'],
    ['T2', 'two'],
    ['T3', 'three'],
  ] as const) {
    p = createTag(p, { id, set: 'topics', name, color: '#1E88E5' });
  }
  p = addTypedAnnotation(p, {
    id: 'A1',
    markingId: 'M1',
    layerId: 'LUI',
    type: { specId: 'merge-fields', typeId: 'all' },
  });
  p = setFieldValue(p, 'A1', 'text', 'base');
  return addAnnotation(p, {
    id: 'F1',
    markingId: 'M2',
    layerId: p.layers.find((l) => !l.spec)?.id ?? 'L1',
    name: 'Free',
    entries: [
      { id: 'FE1', key: 'first', value: 'v' },
      { id: 'FE2', key: 'second', value: 'w' },
    ],
  });
}

function conflict(
  key: string,
  base: JsonValue,
  ours: JsonValue,
  theirs: JsonValue,
): { project: Project; proposal: Proposal } {
  const start =
    base === null ? baseProject() : setFieldValue(baseProject(), 'A1', key, base);
  const result = mergeProjects(
    start,
    setFieldValue(start, 'A1', key, ours),
    setFieldValue(start, 'A1', key, theirs),
  );
  if ('refused' in result) throw new Error('merge refused');
  const proposal = {
    ...buildMergeProposal(result, { id: 'P1', createdAt: '2026-11-29T12:00:00.000Z' }),
    baseRevision: 3,
  };
  return { project: result.project, proposal };
}

const show = (s: { project: Project; proposal: Proposal }) =>
  showReviewPanel(
    {
      project: s.project,
      proposals: [s.proposal],
      files: Object.fromEntries(specFiles(s.project)),
    },
    { level: 'item', id: 'M1' },
  );

const decisions = (h: ReviewHarness) =>
  Object.values(h.review.derived.proposal.value?.decisions ?? {});
const tag = () => document.querySelector('.merge-value-tag')?.textContent;
const editor = () => document.querySelector<HTMLElement>('[data-merge-edit]');
const editLine = () => screen.getAllByRole('radio')[2]!;
const openEdit = () => act(() => editLine().click());
const button = (name: string) =>
  within(editor()!).getByRole<HTMLButtonElement>('button', { name });
const save = () => act(() => button('Save').click());
const cancel = () => act(() => button('Cancel').click());

const input = () => editor()!.querySelector<HTMLInputElement>('input, textarea')!;
const commit = (value: string) => {
  fireEvent.input(input(), { target: { value } });
  fireEvent.change(input(), { target: { value } });
};
const press = (name: string | RegExp, root: HTMLElement = editor()!) =>
  act(() => within(root).getByRole('button', { name }).click());
const pickPerson = (email: string) => {
  press('Add person');
  fireEvent.input(screen.getByRole('textbox', { name: /Filter/ }), {
    target: { value: email },
  });
  act(() => screen.getByRole('option', { name: `Use ${email}` }).click());
};
const chips = () =>
  [...editor()!.querySelectorAll('.tag-chip-name')].map((c) => c.textContent);
const people = () => editor()!.querySelector('.person-field')!.textContent;
const pressedColor = () =>
  editor()!.querySelector('.color-dot[aria-pressed="true"]')?.getAttribute('aria-label');

const [OURS_COLOR, THEIRS_COLOR, MINE_COLOR] = LAYER_PALETTE as unknown as string[];
const LONG = 'a long text that goes well beyond the sixty characters of one line';

interface Case {
  readonly name: string;
  readonly key: string;
  readonly base?: JsonValue;
  readonly ours: JsonValue;
  readonly theirs: JsonValue;
  /** Changes the control to the person's own value. */
  readonly edit: () => void;
  /** What the control shows. */
  readonly shows: () => unknown;
  readonly before: unknown;
  readonly after: unknown;
  /** What it shows when reopened, when the saved value reads otherwise than what was typed. */
  readonly reopened?: unknown;
  readonly stored: JsonValue;
}

const CASES: readonly Case[] = [
  {
    name: 'text',
    key: 'text',
    base: 'base',
    ours: 'ours',
    theirs: 'theirs',
    edit: () => commit('mine'),
    shows: () => input().value,
    before: 'ours',
    after: 'mine',
    stored: 'mine',
  },
  {
    name: 'long text',
    key: 'text',
    base: 'base',
    ours: `${LONG} (ours)`,
    theirs: `${LONG} (theirs)`,
    edit: () => {
      fireEvent.input(input(), { target: { value: `${LONG} (mine)` } });
      fireEvent.blur(input());
    },
    shows: () => [input().tagName, input().value],
    before: ['TEXTAREA', `${LONG} (ours)`],
    after: ['TEXTAREA', `${LONG} (mine)`],
    stored: `${LONG} (mine)`,
  },
  {
    name: 'number',
    key: 'count',
    ours: 1,
    theirs: 2,
    edit: () => fireEvent.input(input(), { target: { value: '7,5' } }),
    shows: () => input().value,
    before: '1',
    after: '7,5',
    reopened: '7.5',
    stored: 7.5,
  },
  {
    name: 'date',
    key: 'due',
    ours: '2026-01-02',
    theirs: '2026-03-04',
    edit: () => commit('2026-05-06'),
    shows: () => [input().type, input().value],
    before: ['date', '2026-01-02'],
    after: ['date', '2026-05-06'],
    stored: '2026-05-06',
  },
  {
    name: 'segmented options',
    key: 'size',
    ours: 'small',
    theirs: 'big',
    // Tapping the chosen option clears the field.
    edit: () => press('small'),
    shows: () => editor()!.querySelector('[aria-pressed="true"]')?.textContent ?? null,
    before: 'small',
    after: null,
    stored: null,
  },
  {
    name: 'list of options',
    key: 'tone',
    ours: 'a',
    theirs: 'b',
    edit: () =>
      fireEvent.change(editor()!.querySelector('select')!, { target: { value: 'd' } }),
    shows: () => editor()!.querySelector('select')!.value,
    before: 'a',
    after: 'd',
    stored: 'd',
  },
  {
    name: 'color',
    key: 'tint',
    ours: OURS_COLOR!,
    theirs: THEIRS_COLOR!,
    edit: () => press(MINE_COLOR!),
    shows: pressedColor,
    before: OURS_COLOR,
    after: MINE_COLOR,
    stored: MINE_COLOR!,
  },
  {
    name: 'icon',
    key: 'glyph',
    ours: 'star',
    theirs: 'home',
    edit: () => commit('check'),
    shows: () => input().value,
    before: 'star',
    after: 'check',
    stored: 'check',
  },
  {
    name: 'person',
    key: 'owner',
    ours: 'ana@example.com',
    theirs: 'bia@example.com',
    edit: () => pickPerson('caio@example.com'),
    shows: () => people()?.includes('caio@example.com'),
    before: false,
    after: true,
    stored: 'caio@example.com',
  },
  {
    name: 'many people',
    key: 'owners',
    ours: ['ana@example.com'],
    theirs: ['bia@example.com'],
    edit: () => pickPerson('caio@example.com'),
    shows: () => [
      people()?.includes('ana@example.com'),
      people()?.includes('caio@example.com'),
    ],
    before: [true, false],
    after: [true, true],
    stored: ['ana@example.com', 'caio@example.com'],
  },
  {
    name: 'tags',
    key: 'topics',
    ours: ['T1'],
    theirs: ['T2'],
    edit: () => {
      fireEvent.focus(input());
      act(() => within(editor()!).getByRole('option', { name: 'three' }).click());
    },
    shows: chips,
    before: ['one'],
    after: ['one', 'three'],
    stored: ['T1', 'T3'],
  },
  {
    name: 'reference',
    key: 'link',
    ours: { annotationId: 'F1', entryId: 'FE1' },
    theirs: { annotationId: 'F1', entryId: 'FE2' },
    edit: () => press('Clear'),
    shows: () => editor()!.querySelector('.ref-control')!.classList.contains('is-empty'),
    before: false,
    after: true,
    stored: null,
  },
  {
    name: 'object',
    key: 'box',
    ours: { width: 2 },
    theirs: { width: 3 },
    edit: () => fireEvent.input(input(), { target: { value: '9' } }),
    shows: () => input().value,
    before: '2',
    after: '9',
    stored: { width: 9 },
  },
];

describe('Edit of each field type', () => {
  it.each(CASES)(
    '$name: the control of Details; only Save changes the field above',
    async (c) => {
      const h = await show(conflict(c.key, c.base ?? null, c.ours, c.theirs));
      openEdit();
      expect(c.shows()).toEqual(c.before);
      c.edit();
      expect(c.shows()).toEqual(c.after);
      expect(tag()).toBe('No choice');
      cancel();
      expect(editor()).toBeNull();
      expect(tag()).toBe('No choice');
      expect(decisions(h)).toEqual([]);

      openEdit();
      expect(c.shows()).toEqual(c.before);
      c.edit();
      save();
      await waitFor(() => expect(tag()).toBe('Edited'));
      expect(editor()).toBeNull();
      expect(decisions(h)[0]?.value).toEqual(c.stored);
      openEdit();
      expect(c.shows()).toEqual(c.reopened ?? c.after);
    },
  );
});

describe('the draft', () => {
  it('shows "Invalid number" while typing and disables Save', async () => {
    await show(conflict('count', null, 1, 2));
    openEdit();
    fireEvent.input(input(), { target: { value: 'abc' } });
    const message = within(editor()!).getByRole('alert');
    expect(message.textContent).toBe('Type a number (use a dot or comma for decimals).');
    expect(input().getAttribute('aria-describedby')).toBe(message.id);
    expect(input().value).toBe('abc');
    expect(button('Save').disabled).toBe(true);
    fireEvent.input(input(), { target: { value: '4' } });
    expect(within(editor()!).queryByRole('alert')).toBeNull();
    expect(button('Save').disabled).toBe(false);
  });

  it('offers only the tags that exist, with "Search"', async () => {
    await show(conflict('topics', null, ['T1'], ['T2']));
    openEdit();
    expect(input().placeholder).toBe('Search');
    fireEvent.focus(input());
    const options = () =>
      within(editor()!)
        .queryAllByRole('option')
        .map((o) => o.textContent);
    expect(options()).toEqual(['two', 'three']);
    fireEvent.input(input(), { target: { value: 'zzz' } });
    expect(options()).toEqual([]);
    expect(editor()!.textContent).toContain('No matching tag');
    fireEvent.keyDown(input(), { key: 'Enter' });
    expect(chips()).toEqual(['one']);
  });

  it('stays while the review is open, and choosing a side drops it', async () => {
    const h = await show(conflict('text', 'base', 'ours', 'theirs'));
    openEdit();
    commit('half done');
    act(() => h.review.select({ level: 'item', id: 'M2' }));
    act(() => h.review.select({ level: 'item', id: 'M1' }));
    expect(input().value).toBe('half done');
    act(() => screen.getAllByRole('radio')[1]!.click());
    await waitFor(() => expect(tag()).toBe('Theirs'));
    expect(editor()).toBeNull();
    openEdit();
    // With Theirs chosen the control still starts with ours.
    expect(input().value).toBe('ours');
    act(() => {
      h.review.close();
    });
    expect(h.review.drafts.value.size).toBe(0);
  });

  it('focuses the control, Esc cancels and the line gets the focus back', async () => {
    const h = await show(conflict('size', null, 'small', 'big'));
    openEdit();
    expect(editor()!.contains(document.activeElement)).toBe(true);
    fireEvent.keyDown(document.activeElement!, { key: '1' });
    expect(decisions(h)).toEqual([]);
    expect(editor()).not.toBeNull();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(editor()).toBeNull();
    expect(document.activeElement).toBe(editLine());
  });

  it('a date left half-typed keeps the message when `change` comes with no value', async () => {
    await show(conflict('due', null, '2026-01-02', '2026-03-04'));
    openEdit();
    Object.defineProperty(input(), 'validity', { value: { badInput: true } });
    fireEvent.input(input(), { target: { value: '' } });
    fireEvent.change(input(), { target: { value: '' } });
    expect(within(editor()!).getByRole('alert')).toBeTruthy();
    expect(button('Save').disabled).toBe(true);
  });

  it('a bulk choice keeps the unsaved edit open', async () => {
    const h = await show(conflict('text', 'base', 'ours', 'theirs'));
    openEdit();
    commit('half done');
    const id = [...h.review.derived.conflictIds.value][0]!;
    await act(async () => {
      await h.review.decideMany([{ level: 'change', id }], 'accepted');
    });
    await waitFor(() => expect(tag()).toBe('Theirs'));
    expect(h.review.drafts.value.has(id)).toBe(true);
    expect(input().value).toBe('half done');
  });

  it('a short text keeps its one line when the typed value grows long', async () => {
    await show(conflict('text', 'base', 'ours', 'theirs'));
    openEdit();
    commit(LONG);
    fireEvent.blur(input());
    expect([input().tagName, input().value]).toEqual(['INPUT', LONG]);
  });

  it.each([
    ['owner', 'ana@example.com', 'bia@example.com'],
    ['owners', ['ana@example.com'], ['bia@example.com']],
  ] as const)(
    'on a filled %s the focus goes to "Add person", not to a remove button',
    async (key, ours, theirs) => {
      await show(conflict(key, null, ours as JsonValue, theirs as JsonValue));
      openEdit();
      expect(document.activeElement).toBe(button('Add person'));
    },
  );

  it('a blank name cannot be saved', async () => {
    const base = baseProject();
    const rename = (name: string): Project => ({
      ...base,
      markings: base.markings.map((m) => (m.id === 'M1' ? { ...m, name } : m)),
    });
    const result = mergeProjects(base, rename('ours'), rename('theirs'));
    if ('refused' in result) throw new Error('merge refused');
    await show({
      project: result.project,
      proposal: {
        ...buildMergeProposal(result, {
          id: 'P1',
          createdAt: '2026-11-29T12:00:00.000Z',
        }),
        baseRevision: 3,
      },
    });
    openEdit();
    fireEvent.input(input(), { target: { value: '  ' } });
    expect(within(editor()!).getByRole('alert').textContent).toBe(
      'A name cannot be blank.',
    );
    expect(button('Save').disabled).toBe(true);
  });
});
