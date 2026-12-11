import { cleanup, fireEvent, render, screen, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../../src/i18n';
import { approximateMeasurer, buildCatalog, type Catalog } from '../../../src/model';
import { locale } from '../../../src/store/settings';
import { CatalogView } from '../../../src/ui/catalog/CatalogView';
import { createCatalogRenderer } from '../../../src/ui/catalog/renderer';
import { catalogPageFiles } from '../../support/catalogPageFixture';

// Stage #4351, CP4 (#4368): the "On this page" index of the maximized component page.

const catalog = buildCatalog(
  catalogPageFiles().map((f) => ({ path: f.path, text: f.text })),
  { proofs: false },
);
let counter = 0;
const rasterize = vi.fn(() => `data:image/png;base64,fake${counter++}`);

function open(extra: Partial<Catalog> = {}, base: Catalog = catalog) {
  const user = userEvent.setup();
  render(
    <CatalogView
      catalog={{ ...base, ...extra }}
      specId="catalog-page"
      version={1}
      layout="list"
      renderer={createCatalogRenderer(approximateMeasurer, rasterize)}
    />,
  );
  return user;
}

const entry = (name: string) =>
  screen.getByRole<HTMLButtonElement>('button', { name: new RegExp(`^${name}`) });
const indexNav = () =>
  screen.queryByRole('navigation', { name: t('catalog.page.onThisPage') });
const maximize = () => screen.getByRole('button', { name: t('catalog.view.maximize') });

beforeEach(() => {
  locale.value = 'en-US';
});
afterEach(cleanup);

describe('On this page', () => {
  it('only when maximized, on a component page', async () => {
    const user = open();
    await user.click(entry('Card'));
    await screen.findByRole('dialog');
    expect(indexNav()).toBeNull();
    await user.click(maximize());
    expect(indexNav()).not.toBeNull();
    await user.click(screen.getByRole('button', { name: t('catalog.view.restore') }));
    expect(indexNav()).toBeNull();
  });

  it('lists the shown sections in page order', async () => {
    const user = open();
    await user.click(entry('Card'));
    await user.click(maximize());
    const nav = indexNav()!;
    expect(
      within(nav)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual([
      t('catalog.gallery.title'),
      t('catalog.page.document'),
      'Usage guide',
      t('catalog.page.properties'),
      t('catalog.playground.title'),
    ]);
  });

  it('lists the free section only when it has a title (stage #4355, decision 18)', async () => {
    const untitled = buildCatalog(
      catalogPageFiles(false, (spec) => {
        delete (spec.catalogPage as Record<string, unknown>).notesTitle;
      }).map((f) => ({ path: f.path, text: f.text })),
      { proofs: false },
    );
    const user = open({}, untitled);
    await user.click(entry('Card'));
    await user.click(maximize());
    const labels = within(indexNav()!)
      .getAllByRole('button')
      .map((b) => b.textContent);
    expect(labels).toEqual([
      t('catalog.gallery.title'),
      t('catalog.page.document'),
      t('catalog.page.properties'),
      t('catalog.playground.title'),
    ]);
    // The section itself is still on the page, reachable by scrolling.
    expect(
      screen.getByRole('region', { name: t('catalog.page.notesLabel') }),
    ).toBeTruthy();
  });

  it('clicking an entry moves focus to the section heading', async () => {
    const user = open();
    await user.click(entry('Card'));
    await user.click(maximize());
    await user.click(
      within(indexNav()!).getByRole('button', { name: t('catalog.page.properties') }),
    );
    const heading = screen.getByRole('heading', { name: t('catalog.page.properties') });
    expect(document.activeElement).toBe(heading);
    expect(heading.getAttribute('tabindex')).toBe('-1');
  });

  it('a page with no shown section has no index', async () => {
    const user = open();
    await user.click(entry('Bare'));
    await user.click(maximize());
    expect(indexNav()).toBeNull();
  });

  it('not on a library document nor on File formats', async () => {
    const format = {
      id: 'screen',
      name: 'Screen',
      extension: 'json',
      scope: 'project' as const,
      plugin: 'plugins/screen.js',
      pluginText: null,
      examples: [],
    };
    const user = open({
      documents: [
        { id: 'guide', name: 'Guide', docText: 'Hello', docExternal: null, topics: [] },
      ],
      formats: [format],
    });
    await user.click(entry('Guide'));
    await user.click(maximize());
    expect(indexNav()).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: t('catalog.formats') }));
    expect(
      await screen.findByRole('article', { name: t('catalog.formats.page') }),
    ).toBeTruthy();
    expect(indexNav()).toBeNull();
  });
});
