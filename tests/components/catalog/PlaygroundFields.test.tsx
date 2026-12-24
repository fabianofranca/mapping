import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { signal } from '@preact/signals';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../../src/i18n';
import {
  applySpecialization,
  approximateMeasurer,
  buildCatalog,
  createPerson,
  createProject,
  createStyle,
  createTag,
  findEntry,
  type Project,
} from '../../../src/model';
import { locale } from '../../../src/store/settings';
import { EditorContext, type EditorContextValue } from '../../../src/ui/EditorContext';
import { Playground } from '../../../src/ui/catalog/Playground';
import { createCatalogRenderer } from '../../../src/ui/catalog/renderer';

/** The keys the Width and Height inputs wrote into the scratch project. */
const written = vi.hoisted(() => [] as string[]);

vi.mock('../../../src/store/scratchProject', async (original) => {
  const real = await original<typeof import('../../../src/store/scratchProject')>();
  return {
    ...real,
    createScratchProject: (...args: Parameters<typeof real.createScratchProject>) => {
      const scratch = real.createScratchProject(...args);
      const write: typeof scratch.write = (key, value) => {
        written.push(key);
        scratch.write(key, value);
      };
      return { ...scratch, write };
    },
  };
});

// D2 of #5789 (decisions 17, 48 to 51): the Playground edits its scratch project with the controls of Details.

const SPEC = {
  format: 'mapping-spec',
  formatVersion: 48,
  id: 'play',
  name: 'Play',
  version: 1,
  icons: 'icons.json',
  layers: [
    {
      id: 'ui',
      name: 'Interface',
      color: '#6750A4',
      annotationTypes: [
        {
          id: 'kit',
          name: 'Kit',
          component: 'components/kit.json',
          fields: [
            { key: 'title', type: 'string' },
            { key: 'body', type: 'string' },
            { key: 'count', type: 'number' },
            { key: 'step', type: 'number', suggestions: [1, 2, 4] },
            { key: 'mode', type: 'enum', options: ['a', 'b', 'c', 'd'] },
            { key: 'level', type: 'enum', options: ['low', 'high'] },
            { key: 'due', type: 'date' },
            { key: 'tint', type: 'color' },
            { key: 'glyph', type: 'icon' },
            { key: 'who', type: 'person' },
            { key: 'topics', type: 'tagSet', set: 'topics' },
            { key: 'target', type: 'ref', accepts: { annotations: ['kit'] } },
            {
              key: 'specs',
              type: 'object',
              fields: [
                { key: 'unit', type: 'string' },
                {
                  key: 'tiers',
                  type: 'table',
                  columns: [{ key: 'name', type: 'string' }],
                },
              ],
            },
            {
              key: 'rows',
              type: 'table',
              columns: [
                { key: 'key', type: 'string' },
                { key: 'value', type: 'string' },
              ],
              customColumns: true,
              sections: true,
            },
            {
              key: 'groups',
              type: 'table',
              columns: [
                { key: 'name', type: 'string' },
                {
                  key: 'items',
                  type: 'table',
                  columns: [{ key: 'item', type: 'string' }],
                },
                {
                  key: 'price',
                  type: 'object',
                  fields: [{ key: 'amount', type: 'number' }],
                },
              ],
            },
            { key: 'width', type: 'number' },
            { key: 'height', type: 'number' },
            { key: 'areas', type: 'tagSet', set: 'areas' },
          ],
        },
        { id: 'other', name: 'Other', fields: [{ key: 'a', type: 'string' }] },
      ],
    },
  ],
};

const COMPONENT = {
  format: 'mapping-component',
  formatVersion: 4,
  id: 'kit',
  name: 'Kit',
  size: { width: 200, height: 100 },
  sizing: { width: { $field: 'width' }, height: { $field: 'height' } },
  preview: { title: 'Title', body: 'first line\nsecond line' },
  template: { type: 'frame', name: 'kit', layout: { type: 'none' } },
};

const ICONS = {
  format: 'mapping-icons',
  formatVersion: 1,
  viewBox: [24, 24],
  icons: { dot: { paths: [{ d: 'M2 2h20v20H2z', fill: true }] } },
};

const catalogOf = (spec: unknown, component: unknown) =>
  buildCatalog(
    [
      { path: 'play.spec.json', text: JSON.stringify(spec) },
      { path: 'components/kit.json', text: JSON.stringify(component) },
      { path: 'icons.json', text: JSON.stringify(ICONS) },
    ],
    { proofs: false },
  );
const catalog = catalogOf(SPEC, COMPONENT);
const entry = findEntry(catalog, 'kit')!;
const NOW = '2026-01-02T03:04:05.000Z';
const TYPE = { specId: 'play', typeId: 'kit' };

let drawings = 0;
const renderer = () =>
  createCatalogRenderer(approximateMeasurer, () => `data:,${drawings++}`);

beforeEach(() => {
  locale.value = 'en-US';
  localStorage.clear();
});
afterEach(cleanup);

function emptyOpen(): Project {
  return applySpecialization(createProject({ name: 'open', now: NOW }), catalog.spec!);
}

function ownOpen(): Project {
  let p = emptyOpen();
  p = createTag(p, { id: 'T1', set: 'topics', name: 'Alpha' });
  return createStyle(p, { id: 'S1', type: TYPE, name: 'Mine', values: {} });
}

function mount(project: Project | null = null, library = catalog) {
  const user = userEvent.setup();
  const view = render(
    <Playground
      catalog={library}
      entry={library === catalog ? entry : findEntry(library, 'kit')!}
      renderer={renderer()}
      specId="play"
      project={project}
    />,
  );
  const form = view.container.querySelector<HTMLElement>('.catalog-playground-form')!;
  return { user, form, view };
}

const stageImage = () => screen.getByRole('img', { name: /Drawing of Kit/ });

/** Runs `change` and waits for the drawing to be redone. */
async function redraws(change: () => Promise<unknown>): Promise<void> {
  await waitFor(() => expect(stageImage()).toBeTruthy());
  const before = stageImage().getAttribute('src');
  await change();
  await waitFor(() => expect(stageImage().getAttribute('src')).not.toBe(before));
}

const property = (form: HTMLElement, key: string) =>
  form.querySelector<HTMLElement>(`.props-value[data-field="${key}"]`)!;

const tableOf = (form: HTMLElement, key: string) =>
  form.querySelector<HTMLElement>(`[data-playground-table="${key}"]`)!;

/** The options of the open list: the person picker's or the tag field's (selects have options too). */
const listed = (name: string) =>
  within(screen.getByRole('listbox', { name })).getAllByRole('option');

const people = () => listed(t('person.picker'));
const tagOptions = () => listed(t('tags.options', { name: 'topics' }));

const sizeInput = (name: 'width' | 'height') =>
  screen.getByLabelText<HTMLInputElement>(t(`catalog.playground.${name}`));

describe('Playground fields: the controls of Details', () => {
  it('draws text, long text and numbers with and without a list', async () => {
    const { user, form } = mount();
    const title = within(property(form, 'title')).getByRole<HTMLInputElement>('textbox');
    expect(title.closest('.string-editor')).not.toBeNull();
    expect(property(form, 'body').querySelector('textarea')).not.toBeNull();
    for (const key of ['count', 'step']) {
      // `step` declares `suggestions`: the number field with a list.
      const role = key === 'step' ? 'combobox' : 'textbox';
      const input = within(property(form, key)).getByRole(role);
      expect(input.getAttribute('inputmode')).toBe('decimal');
      await redraws(() => user.type(input, '4{Enter}'));
    }
    await redraws(() => user.type(title, ' more{Enter}'));
  });

  it('draws options, date, color and icon', async () => {
    const { user, form } = mount();
    const mode = within(property(form, 'mode')).getByRole('combobox');
    await redraws(() => user.selectOptions(mode, 'c'));
    const level = property(form, 'level');
    await redraws(() => user.click(within(level).getByRole('button', { name: 'high' })));
    expect(property(form, 'due').querySelector('input[type="date"]')).not.toBeNull();
    expect(property(form, 'tint').querySelector('.color-input')).not.toBeNull();
    const glyph = within(property(form, 'glyph')).getByRole('button', {
      name: `glyph: ${t('typed.iconNone')}`,
    });
    await user.click(glyph);
    await redraws(() => user.click(screen.getByRole('option', { name: 'dot' })));
  });

  it('a person field picks one of the two sample people', async () => {
    const { user, form } = mount();
    const who = property(form, 'who');
    await user.click(within(who).getByRole('button', { name: t('person.add') }));
    const options = people();
    expect(options.map((o) => o.textContent)).toEqual([
      expect.stringContaining('@example.org'),
      expect.stringContaining('@example.org'),
    ]);
    await redraws(() => user.click(options[0]!));
    expect(who.textContent).toContain(t('catalog.playground.sample.personOne'));
  });

  it('a tag set offers the three sample tags and a new one, with no Configure', async () => {
    const { user, form } = mount();
    const input = within(property(form, 'topics')).getByRole('combobox');
    await user.click(input);
    expect(tagOptions().map((o) => o.textContent)).toEqual([
      t('catalog.playground.sample.tagOne'),
      t('catalog.playground.sample.tagTwo'),
      t('catalog.playground.sample.tagThree'),
    ]);
    await redraws(() => user.type(input, 'Brand new{Enter}'));
    expect(property(form, 'topics').textContent).toContain('Brand new');
    await user.click(input);
    expect(screen.queryByRole('option', { name: t('tags.configure') })).toBeNull();
  });

  it('Style applies and detaches, with no Configure entry', async () => {
    const { user, form } = mount();
    const picker = within(property(form, '$style')).getByRole('combobox');
    const names = within(picker)
      .getAllByRole('option')
      .map((o) => o.textContent);
    expect(names).toEqual([t('style.none'), t('catalog.playground.sample.style')]);
    await redraws(() => user.selectOptions(picker, t('catalog.playground.sample.style')));
    const detach = within(form).getByRole('button', { name: t('style.detach') });
    await redraws(() => user.click(detach));
    expect((picker as HTMLSelectElement).value).toBe('');
  });

  it('a reference is disabled with no project', () => {
    const { form } = mount();
    const button = property(form, 'target').querySelector<HTMLButtonElement>(
      'button.ref-control',
    )!;
    expect(button.disabled).toBe(true);
  });

  it('a reference is enabled with a project', () => {
    const { form } = mount(emptyOpen());
    const button = property(form, 'target').querySelector<HTMLButtonElement>(
      'button.ref-control',
    )!;
    expect(button.disabled).toBe(false);
  });

  it('has no field, object or row menu', async () => {
    const { user, form } = mount(emptyOpen());
    await user.click(
      within(tableOf(form, 'rows')).getByRole('button', { name: t('typed.addRow') }),
    );
    expect(
      within(form).queryByRole('button', {
        name: t('cite.fieldActions', { name: 'title' }),
      }),
    ).toBeNull();
    expect(
      within(form).queryByRole('button', {
        name: t('cite.fieldActions', { name: 'specs' }),
      }),
    ).toBeNull();
    expect(
      within(form).queryByRole('button', {
        name: t('typed.rowActions', { row: t('typed.row', { n: 1 }) }),
      }),
    ).toBeNull();
  });

  it('an object is a section with its fields, its table edited in place', async () => {
    const { user, form } = mount();
    const unit = within(property(form, 'specs.unit')).getByRole('textbox');
    await redraws(() => user.type(unit, 'px{Enter}'));
    const tiers = tableOf(form, 'specs.tiers');
    await redraws(() =>
      user.click(within(tiers).getByRole('button', { name: t('typed.addRow') })),
    );
    const cell = within(tiers).getByRole('textbox');
    await redraws(() => user.type(cell, 'small{Enter}'));
    expect((cell as HTMLInputElement).value).toBe('small');
  });

  it('a table is edited in place, with + Row, + Column and + Section', async () => {
    const { user, form } = mount();
    const rows = tableOf(form, 'rows');
    await redraws(() =>
      user.click(within(rows).getByRole('button', { name: t('typed.addRow') })),
    );
    await redraws(() =>
      user.click(within(rows).getByRole('button', { name: t('typed.addColumn') })),
    );
    expect(rows.textContent).toContain('Column');
    await redraws(() =>
      user.click(within(rows).getByRole('button', { name: t('typed.addSection') })),
    );
    expect(
      within(rows).getByRole('textbox', { name: t('typed.sectionTitle') }),
    ).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('a row of a table opens its sub-table and its object pane', async () => {
    const { user, form } = mount();
    const groups = tableOf(form, 'groups');
    await user.click(within(groups).getByRole('button', { name: t('typed.addRow') }));
    const amount = await within(groups).findByRole('textbox', { name: 'amount' });
    await redraws(() => user.type(amount, '7{Enter}'));
    await user.click(
      within(groups).getByRole('button', { name: t('typed.rowsMany', { count: 0 }) }),
    );
    const panes = groups.querySelectorAll<HTMLElement>('.table-pane');
    const inner = panes[panes.length - 1]!;
    await redraws(() =>
      user.click(within(inner).getByRole('button', { name: t('typed.addRow') })),
    );
    expect(within(inner).getByRole('textbox')).toBeTruthy();
  });

  it('does not list the size fields, and Width and Height write them', async () => {
    const { user, form } = mount();
    expect(property(form, 'width')).toBeNull();
    expect(property(form, 'height')).toBeNull();
    await user.clear(sizeInput('width'));
    await redraws(() => user.type(sizeInput('width'), '300{Enter}'));
    expect(sizeInput('width').value).toBe('300');
  });
});

describe('Playground samples', () => {
  it('a project with its own styles and tags shows no sample of them', async () => {
    const { user, form } = mount(ownOpen());
    const picker = within(property(form, '$style')).getByRole('combobox');
    expect(
      within(picker)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual([t('style.none'), 'Mine']);
    await user.click(within(property(form, 'topics')).getByRole('combobox'));
    expect(tagOptions().map((o) => o.textContent)).toEqual(['Alpha']);
  });

  it('a project with its own people shows them, and no sample person', async () => {
    const user = userEvent.setup();
    const bob = createPerson({
      id: crypto.randomUUID(),
      name: 'Bob Stone',
      email: 'bob@example.com',
      at: NOW,
    });
    // The session of the editor the Playground sits in: all it reads of it is the people.
    const host = {
      session: {
        people: { list: signal([bob]), photoUrl: () => null },
        threads: { list: signal([]) },
      },
    } as unknown as EditorContextValue;
    const view = render(
      <EditorContext.Provider value={host}>
        <Playground
          catalog={catalog}
          entry={entry}
          renderer={renderer()}
          specId="play"
          project={emptyOpen()}
        />
      </EditorContext.Provider>,
    );
    const form = view.container.querySelector<HTMLElement>('.catalog-playground-form')!;
    await user.click(
      within(property(form, 'who')).getByRole('button', { name: t('person.add') }),
    );
    expect(people().map((o) => o.textContent)).toEqual([
      expect.stringContaining('bob@example.com'),
    ]);
  });
});

describe('Playground: review findings', () => {
  it('Width writes only the field the axis lands on', async () => {
    const width = {
      $switch: 'level',
      cases: { high: { $field: 'count' } },
      default: { $field: 'width' },
    };
    const library = catalogOf(SPEC, {
      ...COMPONENT,
      sizing: { ...COMPONENT.sizing, width },
    });
    const { user } = mount(null, library);
    written.length = 0;
    await user.clear(sizeInput('width'));
    await user.type(sizeInput('width'), '300{Enter}');
    expect(written).toEqual(['width']);
  });

  it('lists a size field neither Width nor Height can write with the values drawn', async () => {
    const library = catalogOf(SPEC, {
      ...COMPONENT,
      sizing: {
        width: {
          $switch: 'level',
          cases: { high: { $field: 'count' } },
          default: { $field: 'width' },
        },
        height: { $mul: [{ $field: 'height' }, 2] },
      },
    });
    const { form } = mount(null, library);
    // `width` is what Width writes now; the `height` computation and the branch not taken have no input.
    expect(property(form, 'width')).toBeNull();
    expect(property(form, 'height')).not.toBeNull();
    expect(property(form, 'count')).not.toBeNull();
  });

  it('Esc that closes an open list is consumed, so the Catalog stays open', async () => {
    const { user, form } = mount();
    const tags = within(property(form, 'topics')).getByRole('combobox');
    await user.click(tags);
    expect(fireEvent.keyDown(tags, { key: 'Escape' })).toBe(false);
    await user.click(
      within(property(form, 'who')).getByRole('button', { name: t('person.add') }),
    );
    expect(fireEvent.keyDown(people()[0]!, { key: 'Escape' })).toBe(false);
    await user.click(
      within(property(form, 'glyph')).getByRole('button', {
        name: `glyph: ${t('typed.iconNone')}`,
      }),
    );
    const icon = screen.getByRole('option', { name: 'dot' });
    expect(fireEvent.keyDown(icon, { key: 'Escape' })).toBe(false);
  });

  it('a style of another type and a tag of one set keep the other samples', async () => {
    let open = createTag(emptyOpen(), { id: 'T1', set: 'topics', name: 'Alpha' });
    const other = { specId: 'play', typeId: 'other' };
    open = createStyle(open, { id: 'S2', type: other, name: 'Theirs', values: {} });
    const { user, form } = mount(open);
    const picker = within(property(form, '$style')).getByRole('combobox');
    expect(
      within(picker)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual([t('style.none'), t('catalog.playground.sample.style')]);
    await user.click(within(property(form, 'areas')).getByRole('combobox'));
    expect(listed(t('tags.options', { name: 'areas' }))).toHaveLength(3);
  });

  it('an example style with a tag value is offered without it', () => {
    const spec = structuredClone(SPEC);
    Object.assign(spec.layers[0]!.annotationTypes[0]!, {
      styles: [{ name: 'Tagged', values: { title: 'x', topics: ['some'] } }],
    });
    const { form } = mount(null, catalogOf(spec, COMPONENT));
    expect(property(form, '$style').textContent).toContain('Tagged');
  });

  it('a table inside an object is named by its own key, not the dotted one', () => {
    const { form } = mount();
    expect(tableOf(form, 'specs.tiers').textContent).toContain('tiers');
    expect(tableOf(form, 'specs.tiers').textContent).not.toContain('specs.tiers');
  });
});
