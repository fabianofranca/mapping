import { cleanup, render, screen, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { approximateMeasurer, buildCatalog } from '../../../src/model';
import { locale } from '../../../src/store/settings';
import { CatalogPage } from '../../../src/ui/catalog/CatalogPage';
import { createCatalogRenderer } from '../../../src/ui/catalog/renderer';

// Stage #4557, OB1 (decision 21): the properties table of the Catalog page lists the inner fields of an
// `object` under it, one level deeper each time (`data-depth` and the key's inline padding), also for an
// object column of a table and an object inside an object.

const SPEC = {
  format: 'mapping-spec',
  formatVersion: 35,
  id: 'object-fields',
  name: 'Object fields',
  version: 1,
  layers: [
    {
      id: 'ui',
      name: 'Interface',
      color: '#6750A4',
      annotationTypes: [
        {
          id: 'avatar',
          name: 'Avatar',
          fields: [
            { key: 'title', type: 'string' },
            {
              key: 'variant',
              type: 'object',
              fields: [
                { key: 'kind', type: 'enum', options: ['initial', 'photo'] },
                {
                  key: 'form',
                  type: 'object',
                  fields: [{ key: 'name', type: 'string', required: true }],
                },
              ],
            },
            {
              key: 'items',
              type: 'table',
              columns: [
                {
                  key: 'price',
                  type: 'object',
                  fields: [{ key: 'amount', type: 'number' }],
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
  [{ path: 'object-fields.spec.json', text: JSON.stringify(SPEC) }],
  { proofs: false },
);

beforeEach(() => {
  locale.value = 'en-US';
});
afterEach(cleanup);

describe('Catalog page: object fields', () => {
  it('lists the inner fields under their object, one level deeper each time', () => {
    const entry = catalog.layers
      .flatMap((l) => l.entries)
      .find((e) => e.type.id === 'avatar')!;
    render(
      <CatalogPage
        catalog={catalog}
        entry={entry}
        specId="object-fields"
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
      ['title', '0', 'calc(var(--space-3) * 0)'],
      ['variant', '0', 'calc(var(--space-3) * 0)'],
      ['kind', '1', 'calc(var(--space-3) * 1)'],
      ['form', '1', 'calc(var(--space-3) * 1)'],
      ['name', '2', 'calc(var(--space-3) * 2)'],
      ['items', '0', 'calc(var(--space-3) * 0)'],
      ['price', '1', 'calc(var(--space-3) * 1)'],
      ['amount', '2', 'calc(var(--space-3) * 2)'],
    ]);
    expect(screen.getAllByText('object')).toHaveLength(3);
    expect(screen.getByText('initial, photo')).toBeTruthy();
  });
});
