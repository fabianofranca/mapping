import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { signal } from '@preact/signals';
import {
  act,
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
  type Catalog,
  type CatalogEntry,
  approximateMeasurer,
  buildCatalog,
  fittedSize,
  modelMessage,
  type Project,
} from '../../../src/model';
import { locale } from '../../../src/store/settings';
import { CatalogView, resolveCatalogLink } from '../../../src/ui/catalog/CatalogView';
import { createCatalogRenderer } from '../../../src/ui/catalog/renderer';
import { emptyProject } from '../../model/fixtures';
import { files as m3Files } from '../../support/material3Library';
import { material3Package, material3Spec } from '../../storage/packageFixture';

// B5: presentation of the Catalog (list, page, gallery, playground) over Material 3.

const files = [...material3Package()].map(([path, content]) =>
  typeof content === 'string' ? { path, text: content } : { path, binary: true },
);
const base = buildCatalog(files, { proofs: false });

let counter = 0;
const rasterize = vi.fn(() => `data:image/png;base64,fake${counter++}`);
function renderer() {
  return createCatalogRenderer(approximateMeasurer, rasterize);
}

beforeEach(() => {
  locale.value = 'en-US';
  rasterize.mockClear();
});
afterEach(cleanup);

/** Swaps fields of an entry (the catalog is plain data). */
function patched(
  catalog: Catalog,
  typeId: string,
  patch: Partial<CatalogEntry>,
): Catalog {
  return {
    ...catalog,
    layers: catalog.layers.map((layer) => ({
      ...layer,
      entries: layer.entries.map((e) => (e.type.id === typeId ? { ...e, ...patch } : e)),
    })),
  };
}

function view(
  props: Partial<Parameters<typeof CatalogView>[0]> = {},
  catalog: Catalog = base,
) {
  const user = userEvent.setup();
  const utils = render(
    <CatalogView
      catalog={catalog}
      specId="material3"
      version={1}
      layout="split"
      renderer={renderer()}
      {...props}
    />,
  );
  return { user, ...utils };
}

const entryButton = (name: string) =>
  screen.getByRole<HTMLButtonElement>('button', { name: new RegExp(`^${name}`) });

describe('list', () => {
  it('lists the 17 components per layer, with the container icon and without size', () => {
    view();
    const list = screen.getByRole('navigation', { name: t('catalog.view.components') });
    // 17 components and the "Design rules" entry (B2)
    expect(within(list).getAllByRole('button').length).toBe(18);
    const column = entryButton('Column');
    expect(
      within(column).getByRole('img', { name: t('library.container') }),
    ).toBeTruthy();
    expect(column.querySelector('.badge')).toBeNull();
    expect(column.getAttribute('aria-label') ?? column.textContent).toContain(
      t('library.container'),
    );
    expect(within(column).queryByText('380 × 200')).toBeNull();
    expect(list.textContent).not.toMatch(/\d+ × \d+/);
    const button = entryButton('Button');
    expect(
      within(button).queryByRole('img', { name: t('library.container') }),
    ).toBeNull();
  });

  it('the "Design rules" entry of a library without file formats sits in no "File formats" region (R134.26)', () => {
    view();
    const list = screen.getByRole('navigation', { name: t('catalog.view.components') });
    expect(within(list).queryByRole('region', { name: t('catalog.formats') })).toBeNull();
    const rules = within(list).getByRole('region', { name: t('catalog.design') });
    expect(within(rules).getByRole('button', { name: t('catalog.design') })).toBeTruthy();
  });

  it('text search filters and warns when nothing matches', async () => {
    const { user } = view();
    const search = screen.getByRole('searchbox', { name: t('catalog.view.search') });
    await user.type(search, 'card');
    const list = screen.getByRole('navigation', { name: t('catalog.view.components') });
    expect(
      within(list)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual([expect.stringContaining('Card')]);
    await user.clear(search);
    await user.type(search, 'zzzz');
    expect(screen.getByText(t('catalog.view.noMatch'))).toBeTruthy();
  });

  it('text with ranked matches: one "Results" section in rank order, each with name, layer and reason', async () => {
    const { user } = view();
    await user.type(
      screen.getByRole('searchbox', { name: t('catalog.view.search') }),
      'chip',
    );
    const list = screen.getByRole('navigation', { name: t('catalog.view.components') });
    const results = within(list).getByRole('region', { name: t('catalog.view.results') });
    const items = within(results).getAllByRole('button');
    expect(items[0]!.getAttribute('data-type-id')).toBe('m3-chip');
    const first = items[0]!;
    expect(within(first).getByText('Chip')).toBeTruthy();
    expect(first.querySelector('.catalog-entry-layer')?.textContent).not.toBe('');
    expect(first.querySelector('.catalog-entry-why')?.textContent).toBe(
      `${t('catalog.view.in.name')}: chip`,
    );
    // The layers give way to the section: no layer heading is left.
    expect(list.querySelectorAll('section.catalog-layer').length).toBe(1);
    // The formats item stays hidden while there is text.
    expect(within(list).queryByText(t('catalog.formats'))).toBeNull();
  });

  it('the arrow keys move through the results', async () => {
    const { user } = view();
    await user.type(
      screen.getByRole('searchbox', { name: t('catalog.view.search') }),
      'action',
    );
    const list = screen.getByRole('navigation', { name: t('catalog.view.components') });
    const items = within(list).getAllByRole('button');
    expect(items.length).toBeGreaterThan(1);
    items[0]!.focus();
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(items[1]);
    await user.keyboard('{ArrowUp}');
    expect(document.activeElement).toBe(items[0]);
  });

  it('nothing ranked: the list is the filter by name, grouped by layer as before', async () => {
    const { user } = view();
    await user.type(
      screen.getByRole('searchbox', { name: t('catalog.view.search') }),
      'hi',
    );
    const list = screen.getByRole('navigation', { name: t('catalog.view.components') });
    expect(
      within(list).queryByRole('region', { name: t('catalog.view.results') }),
    ).toBeNull();
    expect(list.querySelectorAll('.catalog-layer-name').length).toBeGreaterThan(0);
    expect(list.querySelector('.catalog-entry-why')).toBeNull();
    expect(within(list).getByText('Chip')).toBeTruthy();
  });

  it('documents keep the name filter next to the results', async () => {
    const catalog: Catalog = {
      ...base,
      documents: [
        {
          id: 'guide',
          name: 'Chip guide',
          docText: 'Hello',
          docExternal: null,
          topics: [],
        },
        { id: 'other', name: 'Other', docText: 'Hello', docExternal: null, topics: [] },
      ],
    };
    const { user } = view({}, catalog);
    await user.type(
      screen.getByRole('searchbox', { name: t('catalog.view.search') }),
      'chip',
    );
    const list = screen.getByRole('navigation', { name: t('catalog.view.components') });
    expect(list.querySelector('[data-type-id="doc:guide"]')).toBeTruthy();
    expect(list.querySelector('[data-type-id="doc:other"]')).toBeNull();
    expect(list.querySelector('[data-type-id="m3-chip"]')).toBeTruthy();
  });

  it('choosing an item opens its page (the first one comes open in the split)', async () => {
    const { user } = view();
    expect(screen.getByRole('article', { name: 'Top app bar' })).toBeTruthy();
    await user.click(entryButton('Chip'));
    expect(screen.getByRole('article', { name: 'Chip' })).toBeTruthy();
    expect(entryButton('Chip').getAttribute('aria-current')).toBe('true');
  });

  it('arrows move the focus between the items', async () => {
    const { user } = view();
    const buttons = within(
      screen.getByRole('navigation', { name: t('catalog.view.components') }),
    ).getAllByRole('button');
    buttons[0]?.focus();
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(buttons[1]);
    await user.keyboard('{ArrowUp}');
    expect(document.activeElement).toBe(buttons[0]);
  });

  it('initialTypeId opens the type page', () => {
    view({ initialTypeId: 'm3-fab' });
    expect(screen.getByRole('article', { name: 'FAB' })).toBeTruthy();
  });
});

describe('page', () => {
  it('the title of a container carries the container icon, without a pill', () => {
    view({ initialTypeId: 'm3-column' });
    const page = screen.getByRole('article', { name: 'Column' });
    expect(within(page).getByRole('img', { name: t('library.container') })).toBeTruthy();
    expect(page.querySelector('.catalog-page-title .badge')).toBeNull();
    view({ initialTypeId: 'm3-fab' });
    const fab = screen.getByRole('article', { name: 'FAB' });
    expect(within(fab).queryByRole('img', { name: t('library.container') })).toBeNull();
  });

  it('shows the properties table generated from the fields', () => {
    view({ initialTypeId: 'm3-button' });
    const section = screen.getByRole('region', { name: t('catalog.page.properties') });
    const table = within(section).getByRole('table');
    const row = within(table).getByText('variant').closest('tr') as HTMLElement;
    expect(within(row).getByText(t('catalog.page.type.enum'))).toBeTruthy();
    expect(row.textContent).toContain('filled');
    expect(within(table).getByText('label')).toBeTruthy();
  });

  it('table columns appear nested', () => {
    const catalog = patched(base, 'm3-card', {
      fields: [
        {
          key: 'rows',
          label: 'Rows',
          type: 'table',
          required: true,
          columns: [{ key: 'cell', label: 'Cell', type: 'string', required: false }],
        },
      ],
    });
    view({ initialTypeId: 'm3-card' }, catalog);
    const cell = screen.getByText('cell').closest('tr') as HTMLElement;
    expect(cell.getAttribute('data-depth')).toBe('1');
  });

  it('shows the document in markdown', () => {
    view({ initialTypeId: 'm3-button' });
    const section = screen.getByRole('region', { name: t('catalog.page.document') });
    expect(section.querySelector('.markdown')).toBeTruthy();
  });

  it('with no document, the Document section is not shown', () => {
    view({ initialTypeId: 'm3-button' }, patched(base, 'm3-button', { docText: null }));
    expect(screen.queryByRole('region', { name: t('catalog.page.document') })).toBeNull();
  });

  it('a markdown image does not become <img>', () => {
    const catalog = patched(base, 'm3-button', {
      docText: '![x](https://example.com/a.png)\n\n<img src="x">',
    });
    view({ initialTypeId: 'm3-button' }, catalog);
    const section = screen.getByRole('region', { name: t('catalog.page.document') });
    expect(section.querySelector('img')).toBeNull();
  });

  it('warns when the component did not load', () => {
    const catalog = patched(base, 'm3-button', {
      component: null,
      componentProblem: modelMessage(
        'catalog.fileMissing',
        { path: 'x.json' },
        'missing file (x.json)',
      ),
      previewValues: null,
    });
    view({ initialTypeId: 'm3-button' }, catalog);
    expect(
      screen.getByText(
        t('catalog.page.componentProblem', { problem: 'missing file (x.json)' }),
      ),
    ).toBeTruthy();
    expect(
      screen.queryByRole('region', { name: t('catalog.playground.title') }),
    ).toBeNull();
  });

  it('in en-US the problem of a missing component comes out in English (#945)', () => {
    locale.value = 'en-US';
    const component = base.layers
      .flatMap((l) => l.entries)
      .find((e) => e.type.id === 'm3-button')?.type.component;
    expect(component).toBeTruthy();
    const missing = files.filter((f) => !f.path.endsWith(String(component)));
    expect(missing.length).toBe(files.length - 1);
    view({ initialTypeId: 'm3-button' }, buildCatalog(missing));
    const page = screen.getByText(/The component did not load/);
    expect(page.textContent).toMatch(/missing file/);
    // pt-BR kept: asserts that no Portuguese text leaks into en-US
    expect(page.textContent).not.toMatch(/arquivo ausente/);
  });

  // pt-BR kept: locale switching test (starts in pt-BR, switches to en-US and back)
  it('switching the language with the page open switches the missing component notice, without remounting the view (#1256, R8.3) (pt-BR)', async () => {
    locale.value = 'pt-BR';
    const component = base.layers
      .flatMap((l) => l.entries)
      .find((e) => e.type.id === 'm3-button')?.type.component;
    expect(component).toBeTruthy();
    const missing = files.filter((f) => !f.path.endsWith(String(component)));
    view({ initialTypeId: 'm3-button' }, buildCatalog(missing));
    const alert = (): string =>
      document.querySelector('.catalog-page .field-error[role="alert"]')?.textContent ??
      '';
    // pt-BR kept: the Portuguese notice is the object of the test
    expect(alert()).toBe(
      `O componente não carregou: arquivo ausente (${String(component)})`,
    );

    locale.value = 'en-US';
    await waitFor(() =>
      expect(alert()).toBe(
        `The component did not load: missing file (${String(component)})`,
      ),
    );
    // pt-BR kept: asserts that no Portuguese text leaks into en-US
    expect(alert()).not.toMatch(/arquivo ausente|não carregou/);

    locale.value = 'pt-BR';
    // pt-BR kept: switching back to pt-BR
    await waitFor(() => expect(alert()).toMatch(/^O componente não carregou/));
  });

  it('sources appear grouped by system', () => {
    view({ initialTypeId: 'm3-button' });
    const section = screen.getByRole('region', { name: t('catalog.page.sources') });
    expect(within(section).getAllByRole('heading', { level: 4 }).length).toBeGreaterThan(
      0,
    );
  });
});

describe('code', () => {
  const code = [
    {
      platform: { id: 'android', name: 'Android', language: 'Kotlin' },
      symbol: 'MyButton',
      path: 'app/ui/MyButton.kt',
      params: { onClick: 'lambda' },
      values: { variant: { filled: 'Filled' } },
      notes: 'Uses the default theme.',
    },
  ];

  it('with no project the path is plain text', () => {
    view({ initialTypeId: 'm3-button' }, patched(base, 'm3-button', { code }));
    const section = screen.getByRole('region', { name: t('catalog.page.code') });
    expect(within(section).getByText('MyButton')).toBeTruthy();
    expect(within(section).getByText('app/ui/MyButton.kt').closest('a')).toBeNull();
    expect(within(section).getByText('Uses the default theme.')).toBeTruthy();
    expect(within(section).getByText('onClick')).toBeTruthy();
  });

  it.each(['pt-BR', 'en-US'] as const)(
    'the arrow between the parameter and the value comes from t() and stays out of the reading (%s)',
    (lang) => {
      locale.value = lang;
      view({ initialTypeId: 'm3-button' }, patched(base, 'm3-button', { code }));
      const section = screen.getByRole('region', { name: t('catalog.page.code') });
      const term = within(section).getByText('onClick').closest('dt');
      const arrow = term?.querySelector('span[aria-hidden="true"]');
      expect(arrow?.textContent).toBe(t('catalog.page.codeParamsArrow'));
      expect(arrow?.textContent).toBe('→');
    },
  );

  // CL1 / D5: the code notes are inline Markdown, like the Document: no literal backticks.
  it('the notes render the inline Markdown (code), without stray backticks', () => {
    const noted = [
      {
        ...code[0]!,
        notes: '`handler` binds to the screen and `content = { Text(<label>) }`.',
      },
    ];
    view({ initialTypeId: 'm3-button' }, patched(base, 'm3-button', { code: noted }));
    const section = screen.getByRole('region', { name: t('catalog.page.code') });
    expect(section.textContent).not.toContain('`');
    expect(within(section).getByText('handler').tagName).toBe('CODE');
    expect(within(section).getByText('content = { Text(<label>) }')).toBeTruthy();
  });

  /** Project with the `material3` specialization declaring `android` with this `repo`. */
  function projectWithRepo(repo: { url: string; urlTemplate?: string }): Project {
    const spec = {
      ...material3Spec(),
      formatVersion: 5 as const,
      platforms: [{ id: 'android', name: 'Android', repo }],
    };
    return {
      ...emptyProject(),
      specializations: [
        { id: 'material3', version: 1, file: 'specs/material3.json', spec },
      ],
    };
  }

  it('with a project whose specialization declares the urlTemplate in the repo, the path becomes a link', () => {
    const project = projectWithRepo({
      url: 'https://git.example/repo',
      urlTemplate: 'https://git.example/repo/{path}',
    });
    view({ initialTypeId: 'm3-button', project }, patched(base, 'm3-button', { code }));
    const section = screen.getByRole('region', { name: t('catalog.page.code') });
    const link = within(section).getByText('app/ui/MyButton.kt').closest('a');
    expect(link?.getAttribute('href')).toBe(
      'https://git.example/repo/app/ui/MyButton.kt',
    );
  });

  it('repo without urlTemplate (or only the local clone in the project) makes no link', () => {
    const project = {
      ...projectWithRepo({ url: 'https://git.example/repo' }),
      platformRepos: { android: { localPath: '../..' } },
    };
    view({ initialTypeId: 'm3-button', project }, patched(base, 'm3-button', { code }));
    const section = screen.getByRole('region', { name: t('catalog.page.code') });
    expect(within(section).getByText('app/ui/MyButton.kt').closest('a')).toBeNull();
  });

  const withVariants = [
    {
      ...code[0]!,
      variants: {
        field: 'variant',
        fieldLabel: 'Variant',
        cases: [
          { value: 'outlined', symbol: 'MyOutlinedButton', path: 'app/ui/MyOutlined.kt' },
          { value: 'text', symbol: 'MyTextButton' },
        ],
      },
    },
  ];

  it('with variants, the base stays and the value → symbol table appears below', () => {
    view(
      { initialTypeId: 'm3-button' },
      patched(base, 'm3-button', { code: withVariants }),
    );
    const section = screen.getByRole('region', { name: t('catalog.page.code') });
    expect(within(section).getByText('MyButton')).toBeTruthy();
    const table = within(section).getByRole('table', {
      name: t('catalog.page.codeVariants', { field: 'Variant' }),
    });
    expect(
      within(table)
        .getAllByRole('row')
        .map((row) => row.textContent),
    ).toEqual([
      `${t('catalog.page.variantValue')}${t('catalog.page.variantSymbol')}`,
      'outlinedMyOutlinedButton app/ui/MyOutlined.kt',
      'textMyTextButton',
    ]);
    // With no project, the case path is plain text.
    expect(within(table).getByText('app/ui/MyOutlined.kt').closest('a')).toBeNull();
  });

  it('the case path becomes a link through the specialization repo', () => {
    const project = projectWithRepo({
      url: 'https://git.example/repo',
      urlTemplate: 'https://git.example/repo/{path}',
    });
    view(
      { initialTypeId: 'm3-button', project },
      patched(base, 'm3-button', { code: withVariants }),
    );
    const section = screen.getByRole('region', { name: t('catalog.page.code') });
    const link = within(section).getByText('app/ui/MyOutlined.kt').closest('a');
    expect(link?.getAttribute('href')).toBe(
      'https://git.example/repo/app/ui/MyOutlined.kt',
    );
  });

  it('the new texts exist in English', () => {
    locale.value = 'en-US';
    view(
      { initialTypeId: 'm3-button' },
      patched(base, 'm3-button', { code: withVariants }),
    );
    expect(screen.getByRole('table', { name: 'Variants (Variant)' })).toBeTruthy();
    expect(screen.getByText('Symbol')).toBeTruthy();
  });
});

describe('gallery', () => {
  it('generates one static image per example plus the preview, with the name as alt', () => {
    view({ initialTypeId: 'm3-button' });
    const gallery = screen.getByRole('region', { name: t('catalog.gallery.title') });
    const images = within(gallery).getAllByRole('img');
    expect(images).toHaveLength(4);
    expect(
      images.every((img) => img.getAttribute('src')?.startsWith('data:image/png')),
    ).toBe(true);
    expect(images[0]?.getAttribute('alt')).toBe(t('catalog.gallery.preview'));
    const entry = base.layers[0]?.entries.find((e) => e.type.id === 'm3-button');
    expect(images[1]?.getAttribute('alt')).toBe(entry?.examples[0]?.name);
  });

  describe('drawing warnings', () => {
    // The test rasterizer warns as `renderSceneToDataUrl` does after drawing.
    const warning = { code: 'unknown-node', params: { type: 'STICKY' } } as const;
    const warningRenderer = () =>
      createCatalogRenderer(approximateMeasurer, (_root, options) => {
        options.onWarnings?.([warning]);
        return 'data:image/png;base64,fake';
      });

    it('come out in the app language: in en-US there is no Portuguese text', () => {
      view({ initialTypeId: 'm3-button', renderer: warningRenderer() });
      const gallery = screen.getByRole('region', { name: t('catalog.gallery.title') });
      const text = gallery.textContent ?? '';
      expect(text).toContain('Node not drawn (STICKY): only its box is shown');
      // pt-BR kept: asserts that no Portuguese text leaks into en-US
      expect(text).not.toContain('nó não desenhado');
      // pt-BR kept: asserts that no Portuguese text leaks into en-US
      expect(text).not.toContain('Nó não desenhado');
    });

    // pt-BR kept: the object is the Portuguese text of the warning
    it('in pt-BR they come out in Portuguese', () => {
      locale.value = 'pt-BR';
      view({ initialTypeId: 'm3-button', renderer: warningRenderer() });
      const gallery = screen.getByRole('region', { name: t('catalog.gallery.title') });
      expect(gallery.textContent).toContain('Nó não desenhado (STICKY): só a caixa');
    });
  });

  it('uses the cache: reopening the same page does not rasterize again', async () => {
    const engine = renderer();
    const { user } = view({ initialTypeId: 'm3-button', renderer: engine });
    const galleryCalls = () => rasterize.mock.calls.length;
    await user.click(entryButton('Chip'));
    await user.click(entryButton('Button'));
    // A late rasterization of the first visits must not count as a new one (loaded runners).
    let last = -1;
    await waitFor(() => {
      const now = galleryCalls();
      const stable = now === last;
      last = now;
      expect(stable).toBe(true);
    });
    const after = galleryCalls();
    await user.click(entryButton('Chip'));
    await user.click(entryButton('Button'));
    // The playground rasterizes again; the gallery does not: at most 2 more calls (one per page).
    expect(galleryCalls() - after).toBeLessThanOrEqual(2);
  });

  it('a remote image that finishes loading (images epoch) rasterizes the gallery again', () => {
    const imagesEpoch = signal(0);
    const engine = createCatalogRenderer(approximateMeasurer, rasterize, imagesEpoch);
    view({ initialTypeId: 'm3-button', renderer: engine });
    const gallery = () =>
      screen.getByRole('region', { name: t('catalog.gallery.title') });
    const srcs = () =>
      within(gallery())
        .getAllByRole('img')
        .map((i) => i.getAttribute('src'));
    const before = srcs();
    const calls = rasterize.mock.calls.length;
    act(() => {
      imagesEpoch.value += 1;
    });
    const after = srcs();
    expect(rasterize.mock.calls.length).toBeGreaterThan(calls);
    expect(after).not.toEqual(before);
  });

  it('a remote image that fails rasterizes the gallery again and lists the warning with the origin (DX7)', () => {
    const imagesEpoch = signal(0);
    // The loader's `epoch` also rises on a failure; from then on the drawing warns, as
    // `renderScene` does for a `failed` image.
    const engine = createCatalogRenderer(
      approximateMeasurer,
      (_root, options) => {
        if (imagesEpoch.peek() > 0) {
          options.onWarnings?.([
            { code: 'remote-image-failed', params: { origin: 'https://example.com' } },
          ]);
        }
        return `data:image/png;base64,${imagesEpoch.peek()}`;
      },
      imagesEpoch,
    );
    view({ initialTypeId: 'm3-button', renderer: engine });
    const gallery = () =>
      screen.getByRole('region', { name: t('catalog.gallery.title') });
    expect(gallery().textContent).not.toContain('https://example.com');
    act(() => {
      imagesEpoch.value += 1;
    });
    expect(gallery().textContent).toContain(
      'The remote image from https://example.com did not load',
    );
  });

  it('a package image that finishes decoding (its epoch) rasterizes the gallery again, with the resolver and the specialization', () => {
    const resolve = vi.fn(() => ({ state: 'loading' as const }));
    const source = {
      resolve,
      subscribe: () => () => undefined,
      drop: () => undefined,
      clear: () => undefined,
      size: 0,
      bytes: 0,
    };
    const engine = createCatalogRenderer(approximateMeasurer, rasterize);
    const { rerender } = view({
      initialTypeId: 'm3-button',
      renderer: engine,
      images: { source, epoch: 0 },
    });
    const options = rasterize.mock.calls.at(-1) as unknown as [
      unknown,
      { specId?: string; packageImage?: (spec: string, asset: string) => unknown },
    ];
    expect(options[1].specId).toBe('material3');
    expect(options[1].packageImage?.('material3', 'images/a.png')).toEqual({
      state: 'loading',
    });
    expect(resolve).toHaveBeenCalledWith('material3', 'images/a.png');
    const calls = rasterize.mock.calls.length;
    rerender(
      <CatalogView
        catalog={base}
        specId="material3"
        version={1}
        layout="split"
        renderer={engine}
        initialTypeId="m3-button"
        images={{ source, epoch: 1 }}
      />,
    );
    expect(rasterize.mock.calls.length).toBeGreaterThan(calls);
  });

  it('an example that does not draw shows the reason', () => {
    const catalog = patched(base, 'm3-button', {
      examples: [{ name: 'Broken', mode: 'system', system: 'none', file: 'x.json' }],
    });
    view({ initialTypeId: 'm3-button' }, catalog);
    expect(screen.getByText(t('catalog.gallery.unavailable'))).toBeTruthy();
    expect(screen.getByText('Broken')).toBeTruthy();
  });
});

describe('playground', () => {
  const stage = () => screen.getByRole('region', { name: t('catalog.playground.title') });

  // F1 of #4038: a State change of the List item (a `provide`/`inherit` library) must redraw.
  it('a State change redraws the List item with the new values', async () => {
    const dir = 'tests/fixtures/provide-inherit';
    const names = [
      'provide-inherit.spec.json',
      ...['surface', 'list-item', 'radio', 'toggle', 'glyph'].map(
        (n) => `components/${n}.json`,
      ),
    ];
    const catalog = buildCatalog(
      names.map((path) => ({ path, text: readFileSync(join(dir, path), 'utf8') })),
    );
    const roots: unknown[] = [];
    const urls: string[] = [];
    const recording = createCatalogRenderer(approximateMeasurer, (root) => {
      roots.push(JSON.stringify(root));
      const url = `data:image/png;base64,state${urls.length}`;
      urls.push(url);
      return url;
    });
    const { user } = view({ initialTypeId: 'list-item', renderer: recording }, catalog);
    await waitFor(() => expect(within(stage()).getByRole('img')).toBeTruthy());
    const settled = () => roots.length;
    const seen = new Set<unknown>([roots.at(-1)]);
    for (const state of ['disabled', 'skeleton']) {
      const before = within(stage()).getByRole('img').getAttribute('src');
      const calls = settled();
      await user.click(within(stage()).getByRole('button', { name: state }));
      await waitFor(() => expect(settled()).toBeGreaterThan(calls));
      await waitFor(() =>
        expect(within(stage()).getByRole('img').getAttribute('src')).not.toBe(before),
      );
      const drawn = roots.at(-1);
      expect(seen.has(drawn)).toBe(false);
      seen.add(drawn);
    }
  });

  it('editing a field redraws', async () => {
    const { user } = view({ initialTypeId: 'm3-button' });
    await waitFor(() => expect(within(stage()).getByRole('img')).toBeTruthy());
    const before = within(stage()).getByRole('img').getAttribute('src');
    const label = within(stage()).getByRole<HTMLInputElement>('textbox', {
      name: /label/i,
    });
    await user.clear(label);
    await user.type(label, 'New text{Enter}');
    await waitFor(() =>
      expect(within(stage()).getByRole('img').getAttribute('src')).not.toBe(before),
    );
  });

  const buttonEntry = () => {
    const entry = base.layers
      .flatMap((l) => l.entries)
      .find((e) => e.type.id === 'm3-button');
    if (entry === undefined) throw new Error('no button');
    return entry;
  };
  const widthField = () =>
    within(stage()).getByLabelText<HTMLInputElement>(t('catalog.playground.width'));
  const heightField = () =>
    within(stage()).getByLabelText<HTMLInputElement>(t('catalog.playground.height'));
  const autoWidthOf = (label: string) =>
    String(
      fittedSize(
        buttonEntry(),
        { ...buttonEntry().previewValues, label },
        approximateMeasurer,
      ).width,
    );

  it('the width starts automatic and follows the text', async () => {
    const { user } = view({ initialTypeId: 'm3-button' });
    expect(widthField().value).toBe(autoWidthOf('Label'));
    expect(heightField().value).toBe('40');
    expect(within(stage()).getByText(t('catalog.playground.autoWidth'))).toBeTruthy();
    const label = within(stage()).getByRole<HTMLInputElement>('textbox', {
      name: /label/i,
    });
    await user.clear(label);
    await user.type(label, 'Confirm purchase{Enter}');
    await waitFor(() => expect(widthField().value).toBe(autoWidthOf('Confirm purchase')));
    expect(Number(widthField().value)).toBeGreaterThan(120);
    expect(heightField().value).toBe('40');
    await waitFor(() =>
      expect(within(stage()).queryByText(/content larger than the box/)).toBeNull(),
    );
  });

  it('typing a width makes it manual and limited', async () => {
    const { user } = view({ initialTypeId: 'm3-button' });
    await user.clear(widthField());
    await user.type(widthField(), '9999{Enter}');
    await waitFor(() => expect(widthField().value).toBe('480'));
    expect(within(stage()).queryByText(t('catalog.playground.autoWidth'))).toBeNull();
    await user.clear(widthField());
    await user.type(widthField(), '1{Enter}');
    await waitFor(() =>
      expect(widthField().value).toBe(String(buttonEntry().component?.minSize?.width)),
    );
    await user.clear(widthField());
    await user.type(widthField(), '200{Enter}');
    await waitFor(() => expect(widthField().value).toBe('200'));
    const label = within(stage()).getByRole<HTMLInputElement>('textbox', {
      name: /label/i,
    });
    await user.clear(label);
    await user.type(label, 'Confirm purchase{Enter}');
    await waitFor(() => expect(label.value).toBe('Confirm purchase'));
    expect(widthField().value).toBe('200');
  });

  it('Restore values goes back to the initial and to automatic', async () => {
    const { user } = view({ initialTypeId: 'm3-button' });
    const label = within(stage()).getByRole<HTMLInputElement>('textbox', {
      name: /label/i,
    });
    await user.clear(label);
    await user.type(label, 'Confirm purchase{Enter}');
    await user.clear(widthField());
    await user.type(widthField(), '200{Enter}');
    await waitFor(() => expect(widthField().value).toBe('200'));
    await user.click(
      within(stage()).getByRole('button', { name: t('catalog.playground.reset') }),
    );
    await waitFor(() => expect(widthField().value).toBe(autoWidthOf('Label')));
    expect(label.value).toBe('Label');
    expect(within(stage()).getByText(t('catalog.playground.autoWidth'))).toBeTruthy();
  });
});

describe('navigation', () => {
  it('opening another component takes the scroll to the top (full screen)', async () => {
    const { user, container } = view({ initialTypeId: 'm3-button' });
    const detail = container.querySelector<HTMLElement>('.catalog-detail');
    if (detail === null) throw new Error('no detail');
    detail.scrollTop = 500;
    await user.click(entryButton('Chip'));
    await waitFor(() => expect(detail.scrollTop).toBe(0));
  });

  it('opening another component takes the scroll to the top (dialog)', async () => {
    const catalog = patched(base, 'm3-card', {
      docText: '[go](mapping://material3/m3-chip)',
    });
    const { user } = view({ layout: 'list' }, catalog);
    await user.click(entryButton('Card'));
    const dialog = await screen.findByRole('dialog');
    const body = dialog.querySelector<HTMLElement>('.dialog-body');
    if (body === null) throw new Error('no body');
    body.scrollTop = 500;
    await user.click(within(dialog).getByRole('link', { name: 'go' }));
    await waitFor(() => expect(body.scrollTop).toBe(0));
    expect(within(dialog).getByRole('article', { name: 'Chip' })).toBeTruthy();
  });

  it('an unknown destination warns in a status region inside the scrolling area', async () => {
    const markdown = '[broken](mapping://material3/does-not-exist)';
    const catalog = patched(base, 'm3-button', { docText: markdown });
    const { user, container } = view({ initialTypeId: 'm3-button' }, catalog);
    await user.click(screen.getByRole('link', { name: 'broken' }));
    const notice = await screen.findByRole('status');
    expect(notice.textContent).toContain('mapping://material3/does-not-exist');
    expect(notice.classList.contains('catalog-notice')).toBe(true);
    expect(container.querySelector('.catalog-detail')?.contains(notice)).toBe(true);
  });
});

describe('layout list', () => {
  it('only the list; choosing opens the page in a dialog', async () => {
    const { user } = view({ layout: 'list' });
    expect(screen.queryByRole('article')).toBeNull();
    await user.click(entryButton('Card'));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('article', { name: 'Card' })).toBeTruthy();
    await user.click(
      within(dialog).getByRole('button', { name: t('catalog.view.close') }),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});

describe('layout list: maximize (CP4, #4368)', () => {
  const maximize = () =>
    within(screen.getByRole('dialog')).getByRole('button', {
      name: t('catalog.view.maximize'),
    });
  const restore = () =>
    within(screen.getByRole('dialog')).getByRole('button', {
      name: t('catalog.view.restore'),
    });
  const dialogClass = () => screen.getByRole('dialog').classList;

  it('Maximize switches the button and the size; Restore switches back', async () => {
    const { user } = view({ layout: 'list' });
    await user.click(entryButton('Card'));
    await screen.findByRole('dialog');
    expect(dialogClass().contains('dialog-lg')).toBe(true);
    await user.click(maximize());
    expect(dialogClass().contains('dialog-max')).toBe(true);
    expect(dialogClass().contains('dialog-lg')).toBe(false);
    await user.click(restore());
    expect(dialogClass().contains('dialog-lg')).toBe(true);
    expect(maximize()).toBeTruthy();
  });

  it('navigating to another component keeps the size', async () => {
    const catalog = patched(base, 'm3-card', {
      docText: '[go](mapping://material3/m3-chip)',
    });
    const { user } = view({ layout: 'list' }, catalog);
    await user.click(entryButton('Card'));
    const dialog = await screen.findByRole('dialog');
    await user.click(maximize());
    await user.click(within(dialog).getByRole('link', { name: 'go' }));
    expect(within(dialog).getByRole('article', { name: 'Chip' })).toBeTruthy();
    expect(dialogClass().contains('dialog-max')).toBe(true);
  });

  it('without a notice, the index offset stays unset even while validating', async () => {
    const { user } = view({ layout: 'list', validating: true });
    await user.click(entryButton('Card'));
    const dialog = await screen.findByRole('dialog');
    const content = dialog.querySelector<HTMLElement>('.catalog-dialog-content');
    if (content === null) throw new Error('no dialog content');
    expect(screen.getAllByRole('status').length).toBeGreaterThan(0);
    expect(content.querySelector('.catalog-notice')).toBeNull();
    expect(content.style.getPropertyValue('--catalog-notice-offset')).toBe('');
  });

  it('closing and reopening starts at the normal size', async () => {
    const { user } = view({ layout: 'list' });
    await user.click(entryButton('Card'));
    await screen.findByRole('dialog');
    await user.click(maximize());
    await user.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: t('catalog.view.close'),
      }),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await user.click(entryButton('Card'));
    await screen.findByRole('dialog');
    expect(dialogClass().contains('dialog-lg')).toBe(true);
    expect(dialogClass().contains('dialog-max')).toBe(false);
  });

  it('the button is also on a library document and on File formats', async () => {
    const format = {
      id: 'screen',
      name: 'Screen',
      extension: 'json',
      scope: 'project' as const,
      plugin: 'plugins/screen.js',
      pluginText: null,
      examples: [],
    };
    const catalog: Catalog = {
      ...base,
      documents: [
        { id: 'guide', name: 'Guide', docText: 'Hello', docExternal: null, topics: [] },
      ],
      formats: [format],
    };
    const { user } = view({ layout: 'list' }, catalog);
    await user.click(entryButton('Guide'));
    await screen.findByRole('dialog');
    expect(maximize()).toBeTruthy();
    await user.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: t('catalog.view.close'),
      }),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await user.click(screen.getByRole('button', { name: t('catalog.formats') }));
    await screen.findByRole('dialog');
    expect(maximize()).toBeTruthy();
  });

  it('a dialog that disappears without closing does not leave the next one maximized', async () => {
    const { user, rerender } = view({ layout: 'list' });
    await user.click(entryButton('Card'));
    await screen.findByRole('dialog');
    await user.click(maximize());
    // The selected type leaves the catalog (e.g. a reload): the dialog stops rendering without `closeDialog`.
    const without: Catalog = {
      ...base,
      layers: base.layers.map((layer) => ({
        ...layer,
        entries: layer.entries.filter((e) => e.type.id !== 'm3-card'),
      })),
    };
    rerender(
      <CatalogView
        catalog={without}
        specId="material3"
        version={1}
        layout="list"
        renderer={renderer()}
      />,
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await user.click(entryButton('Chip'));
    await screen.findByRole('dialog');
    expect(dialogClass().contains('dialog-lg')).toBe(true);
    expect(dialogClass().contains('dialog-max')).toBe(false);
  });

  it('the split layout has no maximize button', () => {
    view({ initialTypeId: 'm3-button' });
    expect(screen.queryByRole('button', { name: t('catalog.view.maximize') })).toBeNull();
  });
});

describe('Add to container', () => {
  it('calls the callback with the type id', async () => {
    const onAddToScreen = vi.fn();
    const { user } = view({ initialTypeId: 'm3-button', onAddToScreen });
    await user.click(
      screen.getByRole('button', { name: t('catalog.page.addToContainer') }),
    );
    expect(onAddToScreen).toHaveBeenCalledWith('m3-button');
  });

  it('disabled shows the reason in the title', () => {
    view({
      initialTypeId: 'm3-button',
      onAddToScreen: vi.fn(),
      addDisabledReason: 'Select a screen',
    });
    const button = screen.getByRole<HTMLButtonElement>('button', {
      name: t('catalog.page.addToContainer'),
    });
    expect(button.disabled).toBe(true);
    expect(button.title).toBe('Select a screen');
  });

  it('with no callback there is no button', () => {
    view({ initialTypeId: 'm3-button' });
    expect(
      screen.queryByRole('button', { name: t('catalog.page.addToContainer') }),
    ).toBeNull();
  });
});

describe('links mapping://', () => {
  it('resolves specId/typeId, only typeId and rejects the rest', () => {
    expect(resolveCatalogLink(base, 'material3', 'mapping://material3/m3-card')).toBe(
      'm3-card',
    );
    expect(resolveCatalogLink(base, 'material3', 'mapping://m3-card')).toBe('m3-card');
    expect(resolveCatalogLink(base, 'material3', 'mapping://other/m3-card')).toBeNull();
    expect(
      resolveCatalogLink(base, 'material3', 'mapping://material3/does-not-exist'),
    ).toBeNull();
  });

  it('clicking a link navigates; an unknown destination warns without navigating', async () => {
    const catalog = patched(base, 'm3-button', {
      docText: '[card](mapping://material3/m3-card) and [ghost](mapping://material3/xx)',
    });
    const { user } = view({ initialTypeId: 'm3-button' }, catalog);
    await user.click(screen.getByRole('link', { name: 'ghost' }));
    expect(screen.getByRole('status').textContent).toContain('mapping://material3/xx');
    expect(screen.getByRole('article', { name: 'Button' })).toBeTruthy();
    await user.click(screen.getByRole('link', { name: 'card' }));
    expect(screen.getByRole('article', { name: 'Card' })).toBeTruthy();
    expect(screen.queryByRole('status')).toBeNull();
  });
});

describe('validation', () => {
  it('with no problems shows the valid package message', () => {
    const clean: Catalog = {
      ...base,
      report: { ...base.report, issues: [], errors: [], warnings: [] },
    };
    view({}, clean);
    const summary = screen.getByRole('region', { name: t('catalog.view.validation') });
    expect(summary.textContent).toContain(t('catalog.view.valid'));
  });

  it('a long list of warnings starts collapsed and expands', async () => {
    // The repository package has few warnings: here the list is long on purpose.
    const warnings = Array.from({ length: 8 }, (_, i) => ({
      file: 'material3.spec.json',
      path: `layers[0].annotationTypes[${i}]`,
      message: `test warning ${i}`,
      severity: 'warning' as const,
    }));
    const long: Catalog = {
      ...base,
      report: { ...base.report, issues: warnings, errors: [], warnings },
    };
    const { user } = view({}, long);
    const summary = screen.getByRole('region', { name: t('catalog.view.validation') });
    expect(within(summary).queryByRole('group')).toBeNull();
    await user.click(
      within(summary).getByRole('button', { name: t('catalog.view.showIssues') }),
    );
    expect(
      within(summary).getByRole('group', { name: t('library.issues') }),
    ).toBeTruthy();
  });

  it('a package with errors warns, lists the problems and still navigates', async () => {
    const broken = new Map(files.map((f) => [f.path, f]));
    broken.set('components/m3-button.json', {
      path: 'components/m3-button.json',
      text: '{ not json',
    });
    const catalog = buildCatalog([...broken.values()]);
    expect(catalog.report.errors.length).toBeGreaterThan(0);
    const { user } = view({}, catalog);
    const summary = screen.getByRole('region', { name: t('catalog.view.validation') });
    expect(within(summary).getByText(t('catalog.view.hasErrors'))).toBeTruthy();
    await user.click(
      within(summary).getByRole('button', { name: t('catalog.view.showIssues') }),
    );
    expect(
      within(summary).getByRole('group', { name: t('library.issues') }),
    ).toBeTruthy();
    await user.click(entryButton('Card'));
    expect(screen.getByRole('article', { name: 'Card' })).toBeTruthy();
    fireEvent.click(
      within(summary).getByRole('button', { name: t('catalog.view.hideIssues') }),
    );
    expect(
      within(summary).queryByRole('group', { name: t('library.issues') }),
    ).toBeNull();
  });

  it('a package with no readable specialization renders empty without throwing', () => {
    view({}, buildCatalog([{ path: 'x.json', text: '{}' }]));
    expect(screen.getByText(t('catalog.view.empty'))).toBeTruthy();
  });
});

// CK3 (#4339): the proofs run after the list is shown; the validation line says it is still
// checking and the list, the search, the page and Add never wait for it.
describe('validation while the proofs run (CK3)', () => {
  const noIssues = { ...base.report, issues: [], errors: [], warnings: [] };
  const warning = {
    file: 'material3.spec.json',
    path: 'layers[0].annotationTypes[0]',
    message: 'known warning',
    severity: 'warning' as const,
  };
  const known = { ...base.report, issues: [warning], errors: [], warnings: [warning] };
  const line = () => screen.getByRole('region', { name: t('catalog.view.validation') });

  it('with no issues known never says the package is valid', () => {
    view({ report: noIssues, validating: true });
    expect(line().getAttribute('data-validating')).toBe('true');
    expect(within(line()).getByRole('status').textContent).toBe(
      t('catalog.view.validating'),
    );
    expect(line().textContent).not.toContain(t('catalog.view.valid'));
  });

  it('with known issues shows the summary, the status and the issues', () => {
    view({ report: known, validating: true });
    expect(line().textContent).toContain(
      t('catalog.view.summary', { errors: 0, warnings: 1 }),
    );
    expect(within(line()).getByRole('status').textContent).toBe(
      t('catalog.view.validating'),
    );
    expect(within(line()).getByText('known warning')).toBeTruthy();
  });

  it('failed proofs never read as a valid package', () => {
    view({ report: noIssues, validating: false, proofsFailed: true });
    expect(line().textContent).not.toContain(t('catalog.view.valid'));
    expect(line().textContent).toContain(t('catalog.view.proofsFailed'));
  });

  it('not validating with a report shows the usual line and no status', () => {
    view({ report: noIssues, validating: false });
    expect(line().getAttribute('data-validating')).toBe('false');
    expect(line().textContent).toContain(t('catalog.view.valid'));
    expect(within(line()).queryByRole('status')).toBeNull();
    cleanup();
    view({ report: known });
    expect(line().textContent).toContain(
      t('catalog.view.summary', { errors: 0, warnings: 1 }),
    );
    expect(within(line()).queryByRole('status')).toBeNull();
  });

  it('the report prop overrides the catalog report', () => {
    view({ report: known });
    expect(line().textContent).toContain(
      t('catalog.view.summary', { errors: 0, warnings: 1 }),
    );
  });

  it('search, page and Add to container do not wait', async () => {
    const onAddToScreen = vi.fn();
    const { user } = view({ report: noIssues, validating: true, onAddToScreen });
    await user.type(screen.getByRole('searchbox'), 'card');
    expect(screen.queryByRole('button', { name: /^Button/ })).toBeNull();
    await user.click(entryButton('Card'));
    expect(screen.getByRole('article', { name: 'Card' })).toBeTruthy();
    await user.click(
      screen.getByRole('button', { name: t('catalog.page.addToContainer') }),
    );
    expect(onAddToScreen).toHaveBeenCalledWith('m3-card');
  });
});

describe('library notices on the component page (stage #2085)', () => {
  const avisos = buildCatalog([
    {
      path: 'avisos-demo.json',
      text: readFileSync(
        join(__dirname, '../../e2e/fixtures/avisos-demo.spec.json'),
        'utf8',
      ),
    },
  ]);
  const open = async (name: string) => {
    const utils = view({ specId: 'avisos-demo' }, avisos);
    await utils.user.click(entryButton(name));
    return utils;
  };

  it('the list badge carries only the type own notices (CP1, #3302)', async () => {
    await open('Card');
    // Simple's only notice is on the field `draft`: no badge in the list.
    expect(entryButton('Simple').querySelector('.notice-badge')).toBeNull();
    expect(entryButton('Card').querySelector('.notice-pending')).not.toBeNull();
    expect(entryButton('Legacy').querySelector('.notice-removed')).not.toBeNull();
  });

  it('the Card page shows the type block with since and the source, and the field and column lines', async () => {
    await open('Card');
    const page = screen.getByRole('article', { name: 'Card' });
    const block = within(page).getByRole('note', {
      name: 'Notice Pending: The contract accepts avatar; the SDK does not yet.',
    });
    expect(block.textContent).toContain('2026-11-04');
    expect(block.querySelector('.notice-ref')?.textContent).toBe('contract/card.md');
    const row = (key: string) =>
      within(page).getByText(key, { selector: 'code' }).closest('tr') as HTMLElement;
    expect(
      within(row('style')).getByRole('note', { name: 'Notice Deprecated: Use variant.' }),
    ).toBeTruthy();
    expect(
      within(row('variant')).getByRole('note', {
        name: 'Notice Diverges: The sources disagree on the default.',
      }),
    ).toBeTruthy();
    // The column row already is the column: no "Column x:" prefix.
    const label = within(row('label')).getByRole('note', {
      name: 'Notice Pending: Column not in the SDK yet.',
    });
    expect(label.textContent).not.toContain('label:');
    expect(within(row('items')).queryByRole('note')).toBeNull();
  });

  it('the Simple page shows only the line on draft', async () => {
    await open('Simple');
    const page = screen.getByRole('article', { name: 'Simple' });
    const notes = within(page).getAllByRole('note');
    expect(notes).toHaveLength(1);
    expect(notes[0]!.closest('tr')?.textContent).toContain('draft');
  });
});

describe('file formats', () => {
  const format = {
    id: 'screen',
    name: 'Screen',
    extension: 'json',
    scope: 'project' as const,
    plugin: 'plugins/screen.js',
    pluginText: null,
    examples: [],
  };
  const withFormats: Catalog = { ...base, formats: [format] };

  it('shows the "File formats" item after the layers only when the library declares formats', () => {
    view();
    expect(screen.queryByRole('button', { name: t('catalog.formats') })).toBeNull();
    cleanup();
    view({}, withFormats);
    const list = screen.getByRole('navigation', { name: t('catalog.view.components') });
    const buttons = within(list).getAllByRole('button');
    expect(buttons.at(-1)).toBe(
      screen.getByRole('button', { name: t('catalog.formats') }),
    );
  });

  it('opens the formats page from the item', async () => {
    const { user } = view({}, withFormats);
    await user.click(screen.getByRole('button', { name: t('catalog.formats') }));
    expect(screen.getByRole('article', { name: t('catalog.formats.page') })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Screen' })).toBeTruthy();
    expect(
      screen
        .getByRole('button', { name: t('catalog.formats') })
        .getAttribute('aria-current'),
    ).toBe('true');
  });

  it('counts the format problems in the validation line, after the validation ones', () => {
    view(
      {
        extraIssues: [
          {
            file: 'material3.spec.json',
            path: 'fileFormats[0]',
            message: 'plugin-failed: boom',
            severity: 'error',
          },
        ],
      },
      withFormats,
    );
    const line = screen.getByRole('alert');
    expect(line.textContent).toContain(
      t('catalog.view.summary', {
        errors: base.report.errors.length + 1,
        warnings: base.report.warnings.length,
      }),
    );
  });
});

// CP6 (#3307) and VM3 (#4364, decision 21 of #4347): the preview draws in a mode of the library, chosen
// with the Mode menu (one list per token axis of 2 or more entries), on that mode's surface.
describe('Mode menu (CP6, decision 21 of #4347)', { timeout: 30_000 }, () => {
  const material3 = buildCatalog(m3Files, { proofs: false });
  const drawn: string[] = [];
  const modeRenderer = () =>
    createCatalogRenderer(approximateMeasurer, (root) => {
      drawn.push(JSON.stringify(root));
      return `data:image/png;base64,mode${counter++}`;
    });
  const trigger = () => screen.queryByRole('button', { name: /^Mode: / });
  const frames = () =>
    [
      ...document.querySelectorAll<HTMLElement>(
        '.catalog-image-frame:not(.catalog-image-frame-empty)',
      ),
    ].map((frame) => frame.style.backgroundColor);
  const withTokens = (tokens: Record<string, unknown>) =>
    ({
      ...material3,
      library: material3.library && { ...material3.library, tokens },
    }) as Catalog;
  // Two axes: `theme` (4 entries, each with its own surface) and `contrast` (2).
  const themed = withTokens({
    axes: {
      theme: ['light', 'dark', 'sepia', 'ocean'],
      contrast: ['standard', 'high'],
    },
    values: {
      surface: {
        $axis: 'theme',
        light: '#FEF7FF',
        dark: '#141218',
        sepia: '#F4ECD8',
        ocean: '#0B3C5D',
      },
    },
  });
  const open = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(trigger()!);
    return screen.getByRole('listbox', { name: t('catalog.mode.label') });
  };
  const selected = (list: HTMLElement) =>
    [...list.querySelectorAll('[aria-selected="true"]')].map((o) => o.textContent);

  beforeEach(() => {
    drawn.length = 0;
  });

  it('shows one list per axis of 2 or more entries, none for a library without one', async () => {
    const { user } = view({ initialTypeId: 'text', renderer: modeRenderer() }, themed);
    const list = await open(user);
    const groups = within(list).getAllByRole('group');
    expect(groups.map((g) => g.getAttribute('aria-label'))).toEqual([
      'theme',
      'contrast',
    ]);
    expect(within(groups[0]!).getAllByRole('option')).toHaveLength(4);
    expect(within(groups[1]!).getAllByRole('option')).toHaveLength(2);
    // No "project default" tag, no pin note, no "Use the project's default".
    expect(screen.queryByText(t('drawingView.projectTag'))).toBeNull();
    expect(
      screen.queryByRole('button', { name: t('drawingView.useProject') }),
    ).toBeNull();
    cleanup();
    // A `modes` library is one axis: one list, with no axis title.
    view({ initialTypeId: 'text', renderer: modeRenderer() }, material3);
    expect(trigger()?.textContent).toContain('Light');
    cleanup();
    const single = withTokens({ axes: { theme: ['light'] }, values: {} });
    view({ initialTypeId: 'text', renderer: modeRenderer() }, single);
    expect(trigger()).toBeNull();
    cleanup();
    view({ initialTypeId: 'button', renderer: modeRenderer() });
    expect(trigger()).toBeNull();
  });

  it('names light and dark Light and Dark; another entry by its name', async () => {
    const { user } = view({ initialTypeId: 'text', renderer: modeRenderer() }, material3);
    const list = await open(user);
    expect(
      within(list)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Light', 'Dark']);
  });

  it('starts at the default entry of each axis, on its surface', async () => {
    const { user } = view({ initialTypeId: 'text', renderer: modeRenderer() }, themed);
    expect(trigger()?.textContent).toContain('Light · standard');
    const list = await open(user);
    expect(selected(list)).toEqual(['Light', 'standard']);
    expect(new Set(frames())).toEqual(new Set(['rgb(254, 247, 255)']));
  });

  it('choosing redraws the Gallery and the Playground, frame surface included', async () => {
    const { user } = view({ initialTypeId: 'text', renderer: modeRenderer() }, themed);
    const list = await open(user);
    await user.click(within(list).getByRole('option', { name: /sepia/ }));
    await waitFor(() => expect(trigger()?.textContent).toContain('sepia · standard'));
    const gallery = screen.getByRole('region', { name: t('catalog.gallery.title') });
    const playground = screen.getByRole('region', {
      name: t('catalog.playground.title'),
    });
    for (const region of [gallery, playground]) {
      const frame = region.querySelector<HTMLElement>('.catalog-image-frame')!;
      await waitFor(() => expect(frame.style.backgroundColor).toBe('rgb(244, 236, 216)'));
    }
  });

  it('keeps the choice when another component opens, and resets when the catalog closes', async () => {
    const { user, unmount } = view(
      { initialTypeId: 'text', renderer: modeRenderer() },
      themed,
    );
    const list = await open(user);
    await user.click(within(list).getByRole('option', { name: /ocean/ }));
    await user.click(entryButton('Button'));
    expect(trigger()?.textContent).toContain('ocean · standard');
    expect(new Set(frames())).toEqual(new Set(['rgb(11, 60, 93)']));
    unmount();
    view({ initialTypeId: 'text', renderer: modeRenderer() }, themed);
    expect(trigger()?.textContent).toContain('Light · standard');
  });

  it('starts from initialMode, and ignores an axis or entry the library does not declare', () => {
    view(
      {
        initialTypeId: 'text',
        renderer: modeRenderer(),
        initialMode: { theme: 'dark', contrast: 'extreme', gone: 'x' },
      },
      themed,
    );
    expect(trigger()?.textContent).toContain('Dark · standard');
    expect(new Set(frames())).toEqual(new Set(['rgb(20, 18, 24)']));
  });

  it('two selections are two image cache entries', async () => {
    const engine = modeRenderer();
    const get = vi.spyOn(engine.cache, 'get');
    const { user } = view({ initialTypeId: 'text', renderer: engine }, themed);
    const list = await open(user);
    await user.click(within(list).getByRole('option', { name: /Dark/ }));
    await waitFor(() => expect(trigger()?.textContent).toContain('Dark · standard'));
    const modes = new Set(get.mock.calls.map(([key]) => key.mode));
    // The default selection is "", the other one its sorted `axis=entry` string.
    expect(modes).toEqual(new Set(['', 'theme=dark']));
  });

  it('a placeholder frame (nothing drawn) keeps the app surface, so its muted text stays readable', () => {
    const failing = createCatalogRenderer(approximateMeasurer, () => {
      throw new Error('no canvas');
    });
    view({ initialTypeId: 'text', renderer: failing }, material3);
    const missing = screen.getAllByText(t('catalog.gallery.unavailable'));
    expect(missing.length).toBeGreaterThan(0);
    for (const span of missing) {
      const frame = span.closest<HTMLElement>('.catalog-image-frame')!;
      expect(frame.classList.contains('catalog-image-frame-empty')).toBe(true);
      expect(frame.style.backgroundColor).toBe('');
    }
  });

  it('a library with no tokens has a fixed light frame', () => {
    view({ initialTypeId: 'button', renderer: modeRenderer() });
    expect(new Set(frames())).toEqual(new Set(['var(--color-preview-surface)']));
  });
});

describe('Design rules entry (B2, decision 12 of #3637)', () => {
  it('shows the entry when the specialization loaded, after the formats entry position', () => {
    view();
    const list = screen.getByRole('navigation', { name: t('catalog.view.components') });
    const buttons = within(list).getAllByRole('button');
    expect(buttons.at(-1)).toBe(
      screen.getByRole('button', { name: t('catalog.design') }),
    );
  });

  it('is not shown when the specialization did not load', () => {
    view({}, buildCatalog([], { proofs: false }));
    expect(screen.queryByRole('button', { name: t('catalog.design') })).toBeNull();
  });

  it('opens the page, and aria-current follows it like the formats entry', async () => {
    const { user } = view();
    const entry = screen.getByRole('button', { name: t('catalog.design') });
    expect(entry.getAttribute('aria-current')).toBeNull();
    await user.click(entry);
    expect(screen.getByRole('article', { name: t('catalog.design.page') })).toBeTruthy();
    expect(
      screen
        .getByRole('button', { name: t('catalog.design') })
        .getAttribute('aria-current'),
    ).toBe('true');
    const first = document.querySelector<HTMLElement>(
      'button[data-type-id]:not([data-type-id="design:"])',
    );
    expect(first?.getAttribute('aria-current')).toBeNull();
  });
});
