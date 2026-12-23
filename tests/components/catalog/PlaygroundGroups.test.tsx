import { cleanup, render, screen, waitFor, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { t } from '../../../src/i18n';
import { approximateMeasurer, buildCatalog, findEntry } from '../../../src/model';
import { locale } from '../../../src/store/settings';
import { Playground } from '../../../src/ui/catalog/Playground';
import { createCatalogRenderer } from '../../../src/ui/catalog/renderer';

// D3 of #5789 (decision 53, the points of #3085): the Playground over the `card` of the field-display fixture,
// a type with a component, two conditional field groups, a table, tags, an icon, mentions and a number with a list.

const DIR = 'tests/fixtures/field-display';
const file = (path: string) => ({ path, text: readFileSync(join(DIR, path), 'utf8') });
const FILES = [
  file('field-display.spec.json'),
  file('icons.json'),
  ...readdirSync(join(DIR, 'components')).map((name) => file(`components/${name}`)),
];
const catalog = buildCatalog(FILES, { proofs: false });

/** Every scene the Playground sent to the rasterizer, as text. */
let drawings: string[] = [];
const renderer = () =>
  createCatalogRenderer(approximateMeasurer, (...args) => {
    drawings.push(JSON.stringify(args[0]));
    return `data:,${drawings.length}`;
  });

beforeEach(() => {
  locale.value = 'en-US';
  localStorage.clear();
  drawings = [];
});
afterEach(cleanup);

function mount() {
  const user = userEvent.setup();
  const view = render(
    <Playground
      catalog={catalog}
      entry={findEntry(catalog, 'card')!}
      renderer={renderer()}
      specId="field-display"
    />,
  );
  const form = view.container.querySelector<HTMLElement>('.catalog-playground-form')!;
  return { user, form };
}

const image = () => screen.getByRole('img', { name: /Drawing of Card/ });
const lastDrawing = () => drawings[drawings.length - 1]!;

async function redraws(change: () => Promise<unknown>): Promise<void> {
  await waitFor(() => expect(image()).toBeTruthy());
  const before = image().getAttribute('src');
  await change();
  await waitFor(() => expect(image().getAttribute('src')).not.toBe(before));
}

const property = (form: HTMLElement, key: string) =>
  form.querySelector<HTMLElement>(`.props-value[data-field="${key}"]`);

const table = (form: HTMLElement) =>
  form.querySelector<HTMLElement>('[data-playground-table="rows"]');

const groupToggle = (form: HTMLElement, name: string) =>
  within(form).queryByRole('button', {
    name: t('typed.fieldGroup.toggle', { name }),
  });

const variant = (form: HTMLElement, option: string) =>
  within(property(form, 'variant')!).getByRole('button', { name: option });

describe('Playground: field groups and conditions (#3085)', () => {
  it('shows the groups as Details does, open, and closes and opens one', async () => {
    const { user, form } = mount();
    const content = groupToggle(form, 'Content')!;
    expect(content.getAttribute('aria-expanded')).toBe('true');
    expect(groupToggle(form, 'Data')!.getAttribute('aria-expanded')).toBe('true');
    expect(property(form, 'note')).not.toBeNull();
    await user.click(content);
    expect(content.getAttribute('aria-expanded')).toBe('false');
    expect(property(form, 'note')).toBeNull();
    expect(property(form, 'topics')).toBeNull();
    expect(table(form)).not.toBeNull();
    await user.click(content);
    expect(property(form, 'note')).not.toBeNull();
  });

  it('a failing condition takes the group and its fields, which come back with their values', async () => {
    const { user, form } = mount();
    const step = () =>
      within(property(form, 'step')!).getByRole<HTMLInputElement>('combobox');
    await user.type(step(), '4{Enter}');
    await redraws(() => user.click(variant(form, 'simple')));
    expect(groupToggle(form, 'Content')).toBeNull();
    expect(groupToggle(form, 'Data')).toBeNull();
    for (const key of ['note', 'topics', 'step', 'glyph'])
      expect(property(form, key)).toBeNull();
    expect(table(form)).toBeNull();
    await redraws(() => user.click(variant(form, 'rich')));
    expect(step().value).toBe('4');
  });

  it('has no hidden-fields line, open or with a failing condition', async () => {
    const { user, form } = mount();
    const line = () => form.textContent!.match(/hidden field/);
    expect(line()).toBeNull();
    await user.click(variant(form, 'simple'));
    expect(line()).toBeNull();
    expect(within(form).queryByRole('button', { name: /^Show/ })).toBeNull();
  });

  it('the field that commands the condition redraws the preview', async () => {
    const { user, form } = mount();
    await waitFor(() => expect(lastDrawing()).toContain('Ask '));
    await redraws(() => user.click(variant(form, 'simple')));
    expect(lastDrawing()).not.toContain('Ask ');
  });

  it('the number with a list opens it and picks a value', async () => {
    const { user, form } = mount();
    const step = property(form, 'step')!;
    await user.click(within(step).getByRole('button', { name: 'Show values' }));
    const options = screen
      .getAllByRole('option')
      .filter((o) => o.closest('[role="listbox"]'));
    expect(options.map((o) => o.textContent)).toEqual(
      expect.arrayContaining(['1', '2', '4']),
    );
    await redraws(() => user.click(screen.getByRole('option', { name: '2' })));
  });

  it('draws the table, the tags and a mention', async () => {
    const { user, form } = mount();
    // The mention is drawn as @Name, from the two sample people.
    await waitFor(() =>
      expect(lastDrawing()).toContain(`@${t('catalog.playground.sample.personOne')}`),
    );
    expect(lastDrawing()).toContain('Key one');
    const tags = within(property(form, 'topics')!).getByRole('combobox');
    await user.click(tags);
    await redraws(() =>
      user.click(
        screen.getByRole('option', { name: t('catalog.playground.sample.tagTwo') }),
      ),
    );
    expect(lastDrawing()).toContain(t('catalog.playground.sample.tagTwo'));
    await redraws(() =>
      user.click(within(table(form)!).getByRole('button', { name: t('typed.addRow') })),
    );
  });
});
