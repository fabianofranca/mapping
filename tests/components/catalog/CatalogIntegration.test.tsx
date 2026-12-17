import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../../src/i18n';
import {
  addContainer,
  applySpecialization,
  approximateMeasurer,
  buildCatalog,
  loadSpecComponents,
  type CatalogPattern,
  type Project,
} from '../../../src/model';
import { createProjectStore } from '../../../src/store/history';
import { createProjectActions } from '../../../src/store/project';
import { locale } from '../../../src/store/settings';
import { CatalogView } from '../../../src/ui/catalog/CatalogView';
import { createCatalogRenderer } from '../../../src/ui/catalog/renderer';
import { emptyProject } from '../../model/fixtures';
import { SPEC_FILE, files, spec, text } from '../../support/material3Library';

// Stage #3658, INT (decision 9): what only the meeting of the three workstreams proves, on the Material 3
// (Compose) package (C1): the patterns group (A3), the "When to use" block (B1), the ranked search (B2) and
// "New screen" (A4) together.

const catalog = buildCatalog(
  files.map((f) => ({ path: f.path, ...(f.text === undefined ? {} : { text: f.text }) })),
  { proofs: false },
);

let counter = 0;
const rasterize = vi.fn(() => `data:image/png;base64,fake${counter++}`);

beforeEach(() => {
  locale.value = 'en-US';
  rasterize.mockClear();
});
afterEach(cleanup);

function view() {
  const user = userEvent.setup();
  render(
    <CatalogView
      catalog={catalog}
      specId={spec.id}
      version={spec.version}
      layout="split"
      renderer={createCatalogRenderer(approximateMeasurer, rasterize)}
    />,
  );
  return { user };
}

const list = () => screen.getByRole('navigation', { name: t('catalog.view.components') });
const patternIds = (): string[] =>
  [...document.querySelectorAll<HTMLElement>('button[data-type-id^="pattern:"]')].map(
    (b) => b.dataset['typeId'] as string,
  );
const search = () => screen.getByRole('searchbox', { name: t('catalog.view.search') });

describe('the Catalog of Material 3 (Compose) with patterns, usage and search together', () => {
  it('lists "Screen patterns" with the six patterns, among the layers and the documents', () => {
    view();
    const headings = [...document.querySelectorAll('.catalog-layer-name')].map(
      (h) => h.textContent,
    );
    const group = headings.indexOf(t('catalog.patterns'));
    expect(group).toBeGreaterThanOrEqual(0);
    const documents = headings.indexOf(t('catalog.documents'));
    if (documents >= 0) expect(group).toBeGreaterThan(documents);
    expect(headings.indexOf(catalog.layers[0]!.name)).toBeGreaterThan(group);
    expect(patternIds().sort()).toEqual([
      'pattern:detail-compact',
      'pattern:feed',
      'pattern:list-compact',
      'pattern:list-detail',
      'pattern:supporting-pane',
      'pattern:supporting-pane-compact',
    ]);
  });

  it('`list detail` shows the ranked "Results" of components and the List-detail pattern, each in its own order', async () => {
    const { user } = view();
    await user.type(search(), 'list detail');
    const results = within(list()).queryByRole('region', {
      name: t('catalog.view.results'),
    });
    expect(results).not.toBeNull();
    const rows = within(results as HTMLElement).getAllByRole('button');
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row.querySelector('.catalog-entry-why')?.textContent).toBeTruthy();
    }
    // The pattern group stays, with the pattern the question names, and never inside the components' results.
    expect(patternIds()).toContain('pattern:list-detail');
    expect(
      within(results as HTMLElement).queryByRole('button', { name: /List-detail/i }),
    ).toBeNull();
  });

  it('`zzz` hides the patterns group and falls back to "No components found."', async () => {
    const { user } = view();
    await user.type(search(), 'zzz');
    expect(patternIds()).toEqual([]);
    expect(screen.queryByText(t('catalog.patterns'))).toBeNull();
    expect(screen.getByText(t('catalog.view.noMatch'))).toBeTruthy();
  });

  it('the `button` page shows the profile block with its declared usage, and a pattern page shows its drawing', async () => {
    view();
    const buttonItem = document.querySelector(
      'button[data-type-id$="button"], button[data-type-id*="-button"]',
    ) as HTMLElement;
    fireEvent.click(buttonItem);
    const block = await screen.findByRole('group', { name: t('catalog.usage.title') });
    expect(within(block).getByText(t('catalog.usage.profile'))).toBeTruthy();
    expect(
      within(block).getAllByText(`(${t('catalog.usage.declared')})`).length,
    ).toBeGreaterThan(0);

    fireEvent.click(
      document.querySelector('button[data-type-id="pattern:feed"]') as HTMLElement,
    );
    await waitFor(() =>
      expect(document.querySelector('.catalog-gallery img')).not.toBeNull(),
    );
    expect(document.querySelector('.catalog-page .usage-block')).not.toBeNull();
  });
});

describe('"New screen" from the Feed pattern in an editor with Material 3 applied', () => {
  const loaded = loadSpecComponents(spec, SPEC_FILE, spec.version, (path) => {
    const body = text(path);
    return body === '' ? undefined : body;
  });
  const components = new Map([[spec.id, loaded]]);
  const feed = catalog.patterns.find((p) => p.pattern.id === 'feed') as CatalogPattern;

  it('creates the screen in one undo entry', () => {
    let n = 0;
    const applied = applySpecialization(emptyProject(), spec, {
      newId: () => `LS${++n}`,
      packageSpecName: SPEC_FILE,
    });
    const base: Project = addContainer(applied, {
      id: 'I1',
      file: 'images/screen.png',
      width: 1280,
      height: 800,
    });
    const store = createProjectStore();
    let ids = 0;
    const actions = createProjectActions(store, {
      newId: () => `N${++ids}`,
      components: () => components,
      measure: () => approximateMeasurer,
    });
    store.load(base);
    const result = actions.newScreenFromPattern({
      pattern: feed,
      width: 390,
      height: 844,
      background: '#FFFFFF',
      states: false,
    });
    if (!result.ok) throw new Error(JSON.stringify(result));
    const project = () => store.committed.peek() as Project;
    expect(project().containers.length).toBe(base.containers.length + 1);
    expect(project().markings.length).toBeGreaterThan(base.markings.length + 3);
    expect(store.undo()).toBe(true);
    expect(project().containers).toHaveLength(base.containers.length);
    expect(project().markings).toHaveLength(base.markings.length);
    expect(store.canUndo.value).toBe(false);
  });
});
