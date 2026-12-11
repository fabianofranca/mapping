import { cleanup, render, screen, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../../src/i18n';
import { approximateMeasurer, buildCatalog } from '../../../src/model';
import { locale } from '../../../src/store/settings';
import { CatalogPage } from '../../../src/ui/catalog/CatalogPage';
import { createCatalogRenderer } from '../../../src/ui/catalog/renderer';
import { catalogPageFiles } from '../../support/catalogPageFixture';

// Stage #3658, B1 (decisions 22 and 23): the "When to use" block under the header of the component
// page, whatever `catalogPage` says.

type Spec = Record<string, unknown>;
type TypeJson = Record<string, unknown> & { id: string };

function editTypes(edit: (types: TypeJson[]) => void) {
  return (spec: Spec) => {
    const layers = spec.layers as { annotationTypes: TypeJson[] }[];
    edit(layers.flatMap((l) => l.annotationTypes));
  };
}

const withUsage = editTypes((types) => {
  const card = types.find((x) => x.id === 'card')!;
  card.usage = {
    when: 'A grouped block of content.',
    whenNot: 'A single value; use a text block.',
    aliases: ['panel', 'tile'],
    emphasis: 'low',
    related: ['chip'],
  };
});

function show(typeId: string, edit?: (spec: Spec) => void, onLink = vi.fn()) {
  const catalog = buildCatalog(
    catalogPageFiles(false, edit).map((f) => ({ path: f.path, text: f.text })),
    { proofs: false },
  );
  const entry = catalog.layers
    .flatMap((l) => l.entries)
    .find((e) => e.type.id === typeId)!;
  render(
    <CatalogPage
      catalog={catalog}
      entry={entry}
      specId="catalog-page"
      version={1}
      renderer={createCatalogRenderer(
        approximateMeasurer,
        () => 'data:image/png;base64,x',
      )}
      mode={{}}
      onModeChange={() => undefined}
      onLink={onLink}
      index
    />,
  );
}

afterEach(cleanup);

describe('the "When to use" block', () => {
  it('shows under the header, before the first section, with the parts the type has', () => {
    locale.value = 'en-US';
    show('card', withUsage);
    const block = screen.getByRole('group', { name: t('catalog.usage.title') });
    const header = document.querySelector('.catalog-page-header')!;
    expect(
      header.compareDocumentPosition(block) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    const firstSection = document.querySelector('.catalog-section')!;
    expect(
      block.compareDocumentPosition(firstSection) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(within(block).getByText('A grouped block of content.')).toBeTruthy();
    expect(within(block).getByText('A single value; use a text block.')).toBeTruthy();
    expect(within(block).getByText(t('catalog.usage.when'))).toBeTruthy();
    expect(within(block).getByText(t('catalog.usage.whenNot'))).toBeTruthy();
    expect(within(block).getByText('panel, tile')).toBeTruthy();
    expect(within(block).getByText(t('catalog.usage.profile'))).toBeTruthy();
    expect(within(block).getByText(`(${t('catalog.usage.declared')})`)).toBeTruthy();
  });

  it('a related type is a link that opens its page', async () => {
    const user = userEvent.setup();
    const onLink = vi.fn();
    show('card', withUsage, onLink);
    const block = screen.getByRole('group', { name: t('catalog.usage.title') });
    await user.click(within(block).getByRole('link', { name: 'Chip' }));
    expect(onLink).toHaveBeenCalledExactlyOnceWith('mapping://chip');
  });

  it('is not a section: not in the index and not in the regions', () => {
    show('card', withUsage);
    expect(screen.queryByRole('link', { name: t('catalog.usage.title') })).toBeNull();
    expect(
      screen.queryAllByRole('region').some((r) => r.textContent === 'When to use'),
    ).toBe(false);
    expect(document.querySelector('.catalog-section .usage-block')).toBeNull();
  });

  it('shows with `header: []` and with no sections', () => {
    show('card', (spec) => {
      withUsage(spec);
      (spec.catalogPage as Spec).header = [];
    });
    expect(screen.getByRole('group', { name: t('catalog.usage.title') })).toBeTruthy();
  });

  it('a type with neither usage nor a profile shows no block', () => {
    show('bare');
    expect(screen.queryByRole('group', { name: t('catalog.usage.title') })).toBeNull();
  });
});
