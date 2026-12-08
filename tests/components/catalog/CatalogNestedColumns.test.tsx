import { cleanup, render, screen, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { approximateMeasurer, buildCatalog } from '../../../src/model';
import { locale } from '../../../src/store/settings';
import { CatalogPage } from '../../../src/ui/catalog/CatalogPage';
import { createCatalogRenderer } from '../../../src/ui/catalog/renderer';

// Stage #4119, NT1: the properties table of the Catalog page lists a nested table column under its
// parent, one level deeper each time (`data-depth` and the key's inline padding).

const SPEC = {
  format: 'mapping-spec',
  formatVersion: 34,
  id: 'nested-columns',
  name: 'Nested columns',
  version: 1,
  layers: [
    {
      id: 'ui',
      name: 'Interface',
      color: '#6750A4',
      annotationTypes: [
        {
          id: 'picker',
          name: 'Picker',
          fields: [
            {
              key: 'variations',
              type: 'table',
              columns: [
                {
                  key: 'options',
                  type: 'table',
                  columns: [
                    { key: 'value', type: 'string' },
                    { key: 'state', type: 'enum', options: ['available', 'selected'] },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
  ],
};

const catalog = buildCatalog(
  [{ path: 'nested-columns.spec.json', text: JSON.stringify(SPEC) }],
  { proofs: false },
);

beforeEach(() => {
  locale.value = 'en-US';
});
afterEach(cleanup);

describe('Catalog page: nested table columns', () => {
  it('lists variations, options and value in order, each one level deeper', () => {
    const entry = catalog.layers
      .flatMap((l) => l.entries)
      .find((e) => e.type.id === 'picker')!;
    render(
      <CatalogPage
        catalog={catalog}
        entry={entry}
        specId="nested-columns"
        version={1}
        renderer={createCatalogRenderer(approximateMeasurer, () => 'data:,')}
        mode={{}}
        onModeChange={() => undefined}
      />,
    );
    const table = document.querySelector<HTMLTableElement>('table.catalog-props')!;
    const rows = within(table).getAllByRole('row').slice(1);
    const summary = rows.map((row) => [
      row.querySelector('code')!.textContent,
      row.getAttribute('data-depth'),
      row.querySelector('code')!.style.paddingInlineStart,
    ]);
    expect(summary).toEqual([
      ['variations', '0', 'calc(var(--space-3) * 0)'],
      ['options', '1', 'calc(var(--space-3) * 1)'],
      ['value', '2', 'calc(var(--space-3) * 2)'],
      ['state', '2', 'calc(var(--space-3) * 2)'],
    ]);
    expect(screen.getByText('available, selected')).toBeTruthy();
  });
});
