import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../../src/i18n';
import {
  approximateMeasurer,
  buildCatalog,
  modelMessage,
  type Catalog,
  type CatalogPattern,
} from '../../../src/model';
import { locale } from '../../../src/store/settings';
import { CatalogView } from '../../../src/ui/catalog/CatalogView';
import { createCatalogRenderer } from '../../../src/ui/catalog/renderer';
import {
  SCREEN_LIBRARIES,
  libraryFiles,
  type ScreenLibrary,
} from '../../support/screenLibraries';

// A3 (stage #3658, decisions 17 and 18): the "Screen patterns" group of the Catalog list and the pattern page,
// over the `ui` fixture library (two patterns: `team-list` for compact and medium, `team-list-wide` for expanded).

const UI = SCREEN_LIBRARIES.find((l) => l.id === 'ui') as ScreenLibrary;
const catalog = buildCatalog(libraryFiles(UI), { proofs: false });

let counter = 0;
const rasterize = vi.fn(() => `data:image/png;base64,fake${counter++}`);
const renderer = () => createCatalogRenderer(approximateMeasurer, rasterize);

beforeEach(() => {
  locale.value = 'en-US';
  rasterize.mockClear();
});
afterEach(cleanup);

interface Options {
  readonly catalog?: Catalog;
  readonly layout?: 'split' | 'list';
  readonly containerClasses?: Readonly<Record<string, string>>;
}

function view(options: Options = {}) {
  return render(
    <CatalogView
      catalog={options.catalog ?? catalog}
      specId="ui"
      version={1}
      layout={options.layout ?? 'split'}
      renderer={renderer()}
      {...(options.containerClasses === undefined
        ? {}
        : { containerClasses: options.containerClasses })}
    />,
  );
}

const patternItems = (): string[] =>
  [...document.querySelectorAll<HTMLElement>('button[data-type-id^="pattern:"]')].map(
    (b) => b.dataset['typeId'] as string,
  );

const openPattern = (id: string) =>
  fireEvent.click(
    document.querySelector(`button[data-type-id="pattern:${id}"]`) as Element,
  );

describe('the "Screen patterns" group', () => {
  it('sits after Documents and before the layers, with the two patterns', () => {
    view();
    const headings = [...document.querySelectorAll('.catalog-layer-name')].map(
      (h) => h.textContent,
    );
    const patterns = headings.indexOf(t('catalog.patterns'));
    expect(patterns).toBeGreaterThanOrEqual(0);
    const documents = headings.indexOf(t('catalog.documents'));
    if (documents >= 0) expect(patterns).toBeGreaterThan(documents);
    const firstLayer = catalog.layers[0]?.name ?? '';
    expect(headings.indexOf(firstLayer)).toBeGreaterThan(patterns);
    expect(patternItems()).toEqual(['pattern:team-list', 'pattern:team-list-wide']);
  });

  it('is absent from a library without patterns', () => {
    view({ catalog: { ...catalog, patterns: [] } });
    expect(screen.queryByText(t('catalog.patterns'))).toBeNull();
    expect(patternItems()).toEqual([]);
  });

  it('puts the patterns that do not apply under "For other classes", not hidden', () => {
    view({ containerClasses: { window: 'compact' } });
    const group = screen.getByRole('region', { name: t('catalog.patterns') });
    const other = within(group).getByRole('region', {
      name: t('catalog.patterns.other'),
    });
    expect(
      within(other)
        .getAllByRole('button')
        .map((b) => b.dataset['typeId']),
    ).toEqual(['pattern:team-list-wide']);
    const all = [...group.querySelectorAll<HTMLElement>('button[data-type-id]')];
    expect(all.map((b) => b.dataset['typeId'])).toEqual([
      'pattern:team-list',
      'pattern:team-list-wide',
    ]);
  });

  it('is one group without classes', () => {
    view();
    expect(screen.queryByText(t('catalog.patterns.other'))).toBeNull();
  });

  it('lists only the patterns the search keeps, and hides the group when none match', () => {
    view();
    const search = screen.getByRole('searchbox');
    fireEvent.input(search, { target: { value: 'members' } });
    expect(patternItems()).toEqual(['pattern:team-list']);
    fireEvent.input(search, { target: { value: 'zzzqqq' } });
    expect(patternItems()).toEqual([]);
    expect(screen.queryByText(t('catalog.patterns'))).toBeNull();
  });
});

describe('the pattern page', () => {
  it('shows what the library wrote and the drawings of the tree and the states', async () => {
    view();
    openPattern('team-list');
    const page = await screen.findByRole('article', { name: 'Team list' });
    expect(
      within(page).getByRole('heading', { level: 2, name: 'Team list' }),
    ).toBeTruthy();
    expect(within(page).getByText('ui/team-list')).toBeTruthy();
    expect(within(page).getByText(/searchable list of people/)).toBeTruthy();
    expect(within(page).getByText(t('catalog.usage.when'))).toBeTruthy();
    const usage = within(page.querySelector('.usage-block') as HTMLElement);
    expect(usage.getByText(/lists the members of a team, finds one/)).toBeTruthy();
    expect(within(page).getByText(t('catalog.usage.whenNot'))).toBeTruthy();
    expect(
      within(page).getByText(/without search or without a main action/),
    ).toBeTruthy();
    expect(within(page).getByText(t('catalog.usage.aliases'))).toBeTruthy();
    expect(within(page).getByText(/members, people list/)).toBeTruthy();
    expect(within(page).getByText(t('catalog.pattern.appliesIn'))).toBeTruthy();
    expect(within(page).getByText(/Window: Compact, Medium/)).toBeTruthy();
    await waitFor(() => expect(page.querySelectorAll('img').length).toBe(4));
    for (const name of ['Empty', 'Loading', 'Error']) {
      expect(within(page).getByText(name)).toBeTruthy();
    }
    expect(within(page).getByText(t('catalog.page.document'))).toBeTruthy();
    expect(
      within(page).getByRole('heading', { name: 'What each part is for' }),
    ).toBeTruthy();
  });

  it('opens in the dialog titled with the pattern name in the list layout', async () => {
    view({ layout: 'list' });
    openPattern('team-list-wide');
    const dialog = await screen.findByRole('dialog', { name: 'Team list, wide' });
    expect(within(dialog).getByText('ui/team-list-wide')).toBeTruthy();
  });

  it('shows the problem and no drawing when the file does not load', async () => {
    const broken: CatalogPattern = {
      ...(catalog.patterns[0] as CatalogPattern),
      file: null,
      problem: modelMessage('pattern-file', {}, 'the file is missing'),
    };
    view({ catalog: { ...catalog, patterns: [broken] } });
    openPattern('team-list');
    const page = await screen.findByRole('article', { name: 'Team list' });
    expect(within(page).getByRole('alert').textContent).toContain('the file is missing');
    expect(page.querySelectorAll('img').length).toBe(0);
  });

  it('moves between list items with the arrow keys, patterns included', () => {
    view();
    const [first, second] = [
      ...document.querySelectorAll<HTMLButtonElement>('button[data-type-id^="pattern:"]'),
    ] as [HTMLButtonElement, HTMLButtonElement];
    first.focus();
    fireEvent.keyDown(first, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(second);
    fireEvent.keyDown(second, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(first);
  });
});
