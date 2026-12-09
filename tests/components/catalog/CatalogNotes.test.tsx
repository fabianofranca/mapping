import { cleanup, render, screen, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../../src/i18n';
import { approximateMeasurer, buildCatalog } from '../../../src/model';
import { locale } from '../../../src/store/settings';
import { CatalogPage } from '../../../src/ui/catalog/CatalogPage';
import { createCatalogRenderer } from '../../../src/ui/catalog/renderer';
import { catalogPageFiles } from '../../support/catalogPageFixture';

// Stage #4355, FN4 (decisions 17 and 18): the free section on the component page, with or
// without a title.

type Edit = (spec: Record<string, unknown>) => void;

function build(edit?: Edit) {
  return buildCatalog(
    catalogPageFiles(false, edit).map((f) => ({ path: f.path, text: f.text })),
    { proofs: false },
  );
}

let counter = 0;
const rasterize = vi.fn(() => `data:image/png;base64,fake${counter++}`);

function show(typeId: string, edit?: Edit, onLink: (href: string) => void = vi.fn()) {
  const catalog = build(edit);
  const entry = catalog.layers
    .flatMap((l) => l.entries)
    .find((e) => e.type.id === typeId)!;
  return render(
    <CatalogPage
      catalog={catalog}
      entry={entry}
      specId="catalog-page"
      version={1}
      renderer={createCatalogRenderer(approximateMeasurer, rasterize)}
      mode={{}}
      onModeChange={() => undefined}
      onLink={onLink}
    />,
  );
}

const withoutTitle: Edit = (spec) => {
  delete (spec.catalogPage as Record<string, unknown>).notesTitle;
};
const withoutNotesInSections: Edit = (spec) => {
  (spec.catalogPage as Record<string, unknown>).sections = [
    'gallery',
    'doc',
    'props',
    'playground',
  ];
};

beforeEach(() => {
  locale.value = 'en-US';
});
afterEach(cleanup);

describe('the free section', () => {
  it('Card: an h3 "Usage guide" right after the Document', () => {
    show('card');
    const headings = screen
      .getAllByRole('heading', { level: 3 })
      .map((h) => h.textContent);
    expect(headings).toEqual([
      t('catalog.gallery.title'),
      t('catalog.page.document'),
      'Usage guide',
      t('catalog.page.properties'),
      t('catalog.playground.title'),
    ]);
    const region = screen.getByRole('region', { name: 'Usage guide' });
    // Named by its heading.
    expect(region.getAttribute('aria-labelledby')).toBe(
      screen.getByRole('heading', { name: 'Usage guide' }).id,
    );
    expect(region.getAttribute('aria-label')).toBeNull();
  });

  it('shows every block of the Card fixture', () => {
    show('card');
    const region = screen.getByRole('region', { name: 'Usage guide' });
    const row = region.querySelector('.markdown-front') as HTMLElement;
    expect(row.textContent).toContain('stable');
    expect(row.textContent).toContain('container');
    expect(
      within(region)
        .getAllByRole('note')
        .map((n) => n.getAttribute('data-kind')),
    ).toEqual(['note', 'tip', 'important', 'warning', 'caution', 'do', 'dont']);
    expect(region.querySelectorAll('.markdown-pair')).toHaveLength(1);
    expect(region.querySelectorAll('.markdown-facts > li')).toHaveLength(3);
    expect(region.querySelectorAll('li.markdown-task')).toHaveLength(2);
    expect(region.querySelectorAll('.markdown-cards a')).toHaveLength(2);
  });

  it('the Chip card opens Chip’s page through onLink; the https card is external', async () => {
    const user = userEvent.setup();
    const onLink = vi.fn();
    show('card', undefined, onLink);
    const region = screen.getByRole('region', { name: 'Usage guide' });
    await user.click(within(region).getByRole('link', { name: /Chip/ }));
    expect(onLink).toHaveBeenCalledExactlyOnceWith('mapping://chip');
    const external = within(region).getByRole('link', { name: /Design guide/ });
    expect(external.getAttribute('target')).toBe('_blank');
    expect(external.getAttribute('rel')).toBe('noopener noreferrer');
  });

  it('without notesTitle: a region named "Usage notes", no heading and no empty row', () => {
    show('card', withoutTitle);
    const region = screen.getByRole('region', { name: t('catalog.page.notesLabel') });
    expect(region.getAttribute('aria-label')).toBe('Usage notes');
    expect(region.getAttribute('aria-labelledby')).toBeNull();
    // No heading of the section itself (the document's own `#` headings do not count).
    expect(
      region.querySelector(':scope > h3, :scope > .catalog-gallery-heading'),
    ).toBeNull();
    expect(region.firstElementChild?.classList.contains('markdown')).toBe(true);
    // The other sections keep theirs.
    expect(
      screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent),
    ).toEqual([
      t('catalog.gallery.title'),
      t('catalog.page.document'),
      t('catalog.page.properties'),
      t('catalog.playground.title'),
    ]);
  });

  it('is translated', () => {
    locale.value = 'pt-BR';
    show('card', withoutTitle);
    expect(screen.getByRole('region', { name: 'Notas de uso' })).toBeTruthy();
  });

  it('a type without notes has no free section', () => {
    show('chip');
    expect(screen.queryByRole('region', { name: 'Usage guide' })).toBeNull();
    expect(
      screen.queryByRole('region', { name: t('catalog.page.notesLabel') }),
    ).toBeNull();
    show('text-block');
    expect(screen.queryByRole('region', { name: 'Usage guide' })).toBeNull();
  });

  it('with notes left out of sections, the section is hidden', () => {
    show('card', withoutNotesInSections);
    expect(screen.queryByRole('region', { name: 'Usage guide' })).toBeNull();
    expect(screen.queryByText(/Cards group related content/)).toBeNull();
  });
});
