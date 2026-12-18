import { cleanup, render, screen, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { t } from '../../../src/i18n';
import { approximateMeasurer, buildCatalog } from '../../../src/model';
import type { LibraryDesign } from '../../../src/model/design/audit';
import { locale } from '../../../src/store/settings';
import { CatalogView } from '../../../src/ui/catalog/CatalogView';
import { createCatalogRenderer } from '../../../src/ui/catalog/renderer';
import { material3Package } from '../../storage/packageFixture';

// Stage #5441, phase C2 (decision 29): the Catalog opened from the home screen shows the library's design findings:
// a count on the validation line and a Design section on each component page that has findings.

const files = [...material3Package()].map(([path, content]) =>
  typeof content === 'string' ? { path, text: content } : { path, binary: true },
);
const catalog = buildCatalog(files, { proofs: false });

const design: LibraryDesign = {
  types: 17,
  findings: [
    {
      type: 'm3-button',
      cases: ['preview', 'example:Outlined'],
      modes: ['light', 'dark'],
      check: 'contrast-parts-low',
      rule: 'color.non-text-contrast',
      severity: 'must',
      measured: { ratio: 1.17, part: 'border' },
      expected: { minRatio: 3 },
      hint: 'Use a darker outline.',
    },
    {
      type: 'm3-card',
      cases: ['variant:elevated'],
      modes: [],
      check: 'text-too-small',
      rule: 'typography.min-size',
      severity: 'should',
      measured: { size: 11 },
      expected: { minSize: 12 },
      hint: 'Raise the text size.',
    },
  ],
};

beforeEach(() => {
  locale.value = 'en-US';
});
afterEach(cleanup);

function view(extra: { design?: LibraryDesign; initialTypeId?: string } = {}) {
  const user = userEvent.setup();
  render(
    <CatalogView
      catalog={catalog}
      specId="material3"
      version={1}
      layout="split"
      renderer={createCatalogRenderer(
        approximateMeasurer,
        () => 'data:image/png;base64,x',
      )}
      {...extra}
    />,
  );
  return user;
}

describe('the library design findings in the Catalog', () => {
  it('counts the findings on the validation line', () => {
    view({ design, initialTypeId: 'm3-button' });
    const line = screen.getByRole('region', { name: t('catalog.view.validation') });
    expect(line.textContent).toContain(t('catalog.view.designCount', { count: 2 }));
  });

  it('says nothing about design without the audit (the project Catalog window)', () => {
    view({ initialTypeId: 'm3-button' });
    expect(screen.queryByText(/design finding/i)).toBeNull();
    expect(
      screen.queryByRole('region', { name: t('catalog.libraryDesign.title') }),
    ).toBeNull();
  });

  it('shows a Design section on the page of a type that has findings', () => {
    view({ design, initialTypeId: 'm3-button' });
    const section = screen.getByRole('region', {
      name: t('catalog.libraryDesign.title'),
    });
    expect(within(section).getByText('color.non-text-contrast')).toBeTruthy();
    expect(
      within(section).getByText(t('catalog.libraryDesign.severity.must')),
    ).toBeTruthy();
    expect(section.textContent).toContain('ratio');
    expect(section.textContent).toContain('1.17');
    expect(section.textContent).toContain('minRatio');
    expect(section.textContent).toContain('preview, example:Outlined');
    expect(section.textContent).toContain('light, dark');
    expect(section.textContent).toContain('Use a darker outline.');
    // only this type's finding, not the card's
    expect(section.textContent).not.toContain('typography.min-size');
  });

  it('has no Design section on a type without findings', () => {
    view({ design, initialTypeId: 'm3-chip' });
    expect(
      screen.queryByRole('region', { name: t('catalog.libraryDesign.title') }),
    ).toBeNull();
  });
});
