import { signal } from '@preact/signals';
import { cleanup, render, screen, waitFor, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../src/i18n';
import { approximateMeasurer, buildCatalog } from '../../src/model';
import type { LibraryReport } from '../../src/model/library';
import { locale } from '../../src/store/settings';
import { hideToolWindow } from '../../src/store/toolWindows';
import { CatalogWindow } from '../../src/ui/CatalogWindow';
import { EditorContext } from '../../src/ui/EditorContext';
import { material3Package } from '../storage/packageFixture';
import { libraryHarness, type LibraryHarness } from './libraryHarness';

// B5: the Catalog window inside the project (Components and Palette tabs).

// The page drawing uses Konva, which jsdom does not run: the rasterizer is fake.
vi.mock('../../src/ui/catalog/renderer', async (original) => {
  const real = await original<typeof import('../../src/ui/catalog/renderer')>();
  return {
    ...real,
    defaultCatalogRenderer: () =>
      real.createCatalogRenderer(approximateMeasurer, () => 'data:image/png;base64,fake'),
  };
});

beforeEach(() => {
  locale.value = 'en-US';
});
afterEach(() => {
  cleanup();
  hideToolWindow('catalog');
});

function renderWindow(harness: LibraryHarness, onOpenSpecs = vi.fn()) {
  render(
    <EditorContext.Provider value={harness.context}>
      <CatalogWindow onOpenSpecs={onOpenSpecs} />
    </EditorContext.Provider>,
  );
  return { user: userEvent.setup(), onOpenSpecs };
}

/** Opens the Button page (the list opens the page in a dialog). */
async function openButtonPage(user: ReturnType<typeof userEvent.setup>) {
  const entry = await screen.findByRole('button', { name: /^Button/ });
  await user.click(entry);
  return screen.findByRole('dialog');
}

describe('Catalog window', () => {
  it('has the Components (default) and Palette tabs', async () => {
    const harness = await libraryHarness();
    const { user } = renderWindow(harness);
    const components = screen.getByRole('tab', { name: t('catalog.window.components') });
    const palette = screen.getByRole('tab', { name: t('catalog.window.palette') });
    expect(components.getAttribute('aria-selected')).toBe('true');
    // The catalogs are read when the tab opens: the Material 3 components appear.
    expect(await screen.findByRole('button', { name: /^Button/ })).toBeTruthy();

    await user.click(palette);
    expect(palette.getAttribute('aria-selected')).toBe('true');
    expect(
      screen.getByRole<HTMLButtonElement>('button', {
        name: new RegExp(`^${t('library.add')}.*: Button$`),
      }),
    ).toBeTruthy();
  });

  it('Add to container, on the component page, creates the marking with the annotation', async () => {
    const harness = await libraryHarness();
    const { user } = renderWindow(harness);
    const before = harness.project().markings.length;
    const dialog = await openButtonPage(user);
    await user.click(
      within(dialog).getByRole('button', { name: t('catalog.page.addToContainer') }),
    );

    const project = harness.project();
    expect(project.markings).toHaveLength(before + 1);
    const created = project.markings.at(-1);
    expect(created?.containerId).toBe('I1');
    expect(project.annotations.find((a) => a.markingId === created?.id)?.type).toEqual({
      specId: 'material3',
      typeId: 'm3-button',
    });
    expect(harness.ui.selection.value).toEqual({ kind: 'marking', id: created?.id });
  });

  it('with no container under the center, Add stays enabled (goes to the canvas)', async () => {
    const harness = await libraryHarness();
    harness.canvas.viewportCenter.mockReturnValue({ x: -5000, y: -5000 });
    const { user } = renderWindow(harness);
    const dialog = await openButtonPage(user);
    const add = within(dialog).getByRole<HTMLButtonElement>('button', {
      name: t('catalog.page.addToContainer'),
    });
    expect(add.disabled).toBe(false);
  });

  it('read-only: Add to container disabled', async () => {
    const harness = await libraryHarness({ readOnly: true });
    const { user } = renderWindow(harness);
    const dialog = await openButtonPage(user);
    const add = within(dialog).getByRole<HTMLButtonElement>('button', {
      name: t('catalog.page.addToContainer'),
    });
    expect(add.disabled).toBe(true);
    expect(add.title).toBe(t('library.readOnly'));
  });

  it('no package applied: empty state with a shortcut to the Specializations', async () => {
    const harness = await libraryHarness({ apply: false });
    const { user, onOpenSpecs } = renderWindow(harness);
    expect(screen.getByText(t('library.empty'))).toBeTruthy();
    await user.click(screen.getByRole('button', { name: t('library.openSpecs') }));
    expect(onOpenSpecs).toHaveBeenCalledOnce();
  });

  it('does not read the catalogs until the Components tab mounts', async () => {
    const harness = await libraryHarness();
    expect(harness.context.session.catalogs.entries.peek()).toBeNull();
    const { user } = renderWindow(harness);
    await screen.findByRole('button', { name: /^Button/ });
    expect(harness.context.session.catalogs.entries.peek()).toHaveLength(1);
    await user.click(screen.getByRole('tab', { name: t('catalog.window.palette') }));
  });

  it('invalidating (external reload) reads again and keeps the catalog of an unchanged package', async () => {
    const harness = await libraryHarness();
    renderWindow(harness);
    await screen.findByRole('button', { name: /^Button/ });
    const { catalogs } = harness.context.session;
    const first = catalogs.entries.peek();
    const stamp = catalogs.stamp.peek();
    catalogs.invalidate();
    expect(catalogs.stamp.peek()).toBe(stamp + 1);
    await catalogs.whenIdle();
    await waitFor(() => expect(catalogs.entries.peek()).toHaveLength(1));
    // Same version and same files: the library keeps its catalog (the open view does not reset).
    expect(catalogs.entries.peek()?.[0]).toBe(first?.[0]);
  });
});

// CK3 (#4339): the window asks for the proofs of the library it shows, and the line follows them.
describe('Catalog window proofs (CK3)', () => {
  type Status = 'pending' | 'running' | 'done' | 'failed';
  const files = [...material3Package()].map(([path, content]) =>
    typeof content === 'string' ? { path, text: content } : { path, binary: true },
  );
  const catalog = buildCatalog(files, { proofs: false });
  const clean: LibraryReport = {
    ...catalog.report,
    issues: [],
    errors: [],
    warnings: [],
  };

  /** Two fake libraries over the real context; `prove` records the ids. */
  function fakeCatalogs(harness: LibraryHarness) {
    const first = signal<{ status: Status; report: LibraryReport }>({
      status: 'running',
      report: clean,
    });
    const second = signal<{ status: Status; report: LibraryReport }>({
      status: 'done',
      report: clean,
    });
    const prove = vi.fn();
    const entries = signal([
      { specId: 'material3', name: 'Material 3', version: 1, catalog, proofs: first },
      { specId: 'other', name: 'Other', version: 1, catalog, proofs: second },
    ]);
    const real = harness.context.session;
    const fake = {
      entries,
      key: signal('material3@1,other@1'),
      stamp: signal(0),
      request: vi.fn(),
      invalidate: vi.fn(),
      prove,
    };
    const session = Object.create(real, { catalogs: { value: fake } });
    const context = { ...harness.context, session };
    return { first, prove, context };
  }

  function renderFake(harness: LibraryHarness, context: unknown) {
    render(
      <EditorContext.Provider value={context as typeof harness.context}>
        <CatalogWindow onOpenSpecs={vi.fn()} />
      </EditorContext.Provider>,
    );
    return userEvent.setup();
  }

  const line = () => screen.getByRole('region', { name: t('catalog.view.validation') });

  it('proves the shown library, and the other one after switching', async () => {
    const harness = await libraryHarness();
    const { prove, context } = fakeCatalogs(harness);
    const user = renderFake(harness, context);
    await screen.findByRole('button', { name: /^Button/ });
    expect(prove).toHaveBeenCalledWith('material3');
    await user.selectOptions(
      screen.getByRole('combobox', { name: t('catalog.window.spec') }),
      'other',
    );
    expect(prove).toHaveBeenLastCalledWith('other');
  });

  it('the line follows the proofs of the entry while the list stays usable', async () => {
    const harness = await libraryHarness();
    const { first, context } = fakeCatalogs(harness);
    renderFake(harness, context);
    expect(await screen.findByRole('button', { name: /^Button/ })).toBeTruthy();
    expect(line().getAttribute('data-validating')).toBe('true');
    expect(within(line()).getByRole('status').textContent).toBe(
      t('catalog.view.validating'),
    );
    first.value = { status: 'done', report: clean };
    await waitFor(() => expect(line().getAttribute('data-validating')).toBe('false'));
    expect(within(line()).queryByRole('status')).toBeNull();
    expect(line().textContent).toContain(t('catalog.view.valid'));
  });
});
