import { cleanup, render, screen, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../../src/i18n';
import { approximateMeasurer, buildCatalog } from '../../../src/model';
import { locale } from '../../../src/store/settings';
import { CatalogPage } from '../../../src/ui/catalog/CatalogPage';
import { createCatalogRenderer } from '../../../src/ui/catalog/renderer';
import { catalogPageFiles } from '../../support/catalogPageFixture';

// Stage #4351, CP3: the page follows `catalogPageLayout` (sections in the library's order, empty
// ones hidden, header parts, the Mode selector's place).

function build(withoutKey: boolean) {
  return buildCatalog(
    catalogPageFiles(withoutKey).map((f) => ({ path: f.path, text: f.text })),
    { proofs: false },
  );
}

let counter = 0;
const rasterize = vi.fn(() => `data:image/png;base64,fake${counter++}`);

function show(
  typeId: string,
  withoutKey = false,
  catalogOverride?: ReturnType<typeof build>,
) {
  const catalog = catalogOverride ?? build(withoutKey);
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
    />,
  );
}

// The id line lives in the header; the usage block (stage #3658) may show the same word as a kind.
const headerOf = () => document.querySelector<HTMLElement>('.catalog-page-header')!;

const regionNames = () =>
  screen
    .queryAllByRole('region')
    .map(
      (r) =>
        r.getAttribute('aria-label') ??
        document.getElementById(r.getAttribute('aria-labelledby')!)!.textContent,
    );

// The six empty-state texts that left the page (decision 13), in en-US.
const SIX_TEXTS = [
  'This component has no document.',
  'This component has no properties.',
  'No platform declared for this component.',
  'No source declared for this component.',
  'This component has no examples or preview.',
  'This type has no component to draw.',
];
const expectNoSixTexts = () => {
  for (const text of SIX_TEXTS) expect(screen.queryByText(text)).toBeNull();
};

beforeEach(() => {
  locale.value = 'en-US';
  rasterize.mockClear();
});
afterEach(cleanup);

describe('with catalogPage', () => {
  it('Card: Gallery, Document, Usage guide, Properties and Playground, only the notice in the header', () => {
    show('card');
    expect(regionNames()).toEqual([
      t('catalog.gallery.title'),
      t('catalog.page.document'),
      'Usage guide',
      t('catalog.page.properties'),
      t('catalog.playground.title'),
    ]);
    expect(within(headerOf()).queryByText('card', { selector: 'code' })).toBeNull();
    expect(screen.queryByText('A card with a title.')).toBeNull();
    expect(screen.getByText(/The dark surface is not final/)).toBeTruthy();
    expectNoSixTexts();
  });

  it('Chip: Gallery, Properties and Playground', () => {
    show('chip');
    expect(regionNames()).toEqual([
      t('catalog.gallery.title'),
      t('catalog.page.properties'),
      t('catalog.playground.title'),
    ]);
  });

  it('Bare: the header only, none of the six texts', () => {
    show('bare');
    expect(regionNames()).toEqual([]);
    expect(screen.getByRole('heading', { name: 'Bare' })).toBeTruthy();
    expectNoSixTexts();
  });

  it('Text block: Document and Properties, no Mode selector', () => {
    show('text-block');
    expect(regionNames()).toEqual([
      t('catalog.page.document'),
      t('catalog.page.properties'),
    ]);
    expect(screen.queryByRole('button', { name: /Mode/ })).toBeNull();
  });
});

describe('without catalogPage', () => {
  it('Card: the six sections in today’s order, with the id line and the description', () => {
    show('card', true);
    // `notes` follows `doc` in the default order, and with no `catalogPage` it has no title.
    expect(regionNames()).toEqual([
      t('catalog.page.document'),
      t('catalog.page.notesLabel'),
      t('catalog.page.properties'),
      t('catalog.page.code'),
      t('catalog.page.sources'),
      t('catalog.gallery.title'),
      t('catalog.playground.title'),
    ]);
    expect(within(headerOf()).getByText('card', { selector: 'code' })).toBeTruthy();
    expect(screen.getByText('A card with a title.')).toBeTruthy();
  });

  it('Bare: no section and none of the six texts', () => {
    show('bare', true);
    expect(regionNames()).toEqual([]);
    expectNoSixTexts();
  });
});

describe('the Mode selector', () => {
  const modeButton = () => screen.queryByRole('button', { name: /Mode/ });

  it('sits in the Gallery’s heading for Card', () => {
    show('card');
    const heading = screen.getByRole('heading', { name: t('catalog.gallery.title') });
    expect(heading.parentElement!.contains(modeButton())).toBe(true);
  });

  it('with the Playground first, sits in the Playground’s heading', () => {
    const catalog = build(false);
    const spec = { ...catalog.spec!, catalogPage: { sections: ['playground', 'doc'] } };
    show('card', false, { ...catalog, spec } as typeof catalog);
    const heading = screen.getByRole('heading', { name: t('catalog.playground.title') });
    expect(heading.parentElement!.contains(modeButton())).toBe(true);
    expect(screen.queryAllByRole('button', { name: /Mode/ })).toHaveLength(1);
  });
});

describe('not mounted', () => {
  it('a hidden Gallery draws no image', () => {
    const catalog = build(false);
    const spec = { ...catalog.spec!, catalogPage: { sections: ['doc'] } };
    show('card', false, { ...catalog, spec } as typeof catalog);
    expect(rasterize).not.toHaveBeenCalled();
  });
});
