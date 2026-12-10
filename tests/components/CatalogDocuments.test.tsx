import { cleanup, render, screen, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { t } from '../../src/i18n';
import {
  type Catalog,
  type CatalogDocument,
  approximateMeasurer,
  buildCatalog,
} from '../../src/model';
import { locale } from '../../src/store/settings';
import { CatalogView } from '../../src/ui/catalog/CatalogView';
import { createCatalogRenderer } from '../../src/ui/catalog/renderer';
import { material3Package } from '../storage/packageFixture';

// Documents group of the Catalog (stage #1901, phase CX5, decision 23).

const files = [...material3Package()].map(([path, content]) =>
  typeof content === 'string' ? { path, text: content } : { path, binary: true },
);
const base: Catalog = buildCatalog(files);

const REPO_URL = 'https://gitlab.empresa.com/grupo/design-docs';
const URL_FILE = `${REPO_URL}/-/blob/main/guides/motion.md`;
const DOCS: readonly CatalogDocument[] = [
  {
    id: 'getting-started',
    name: 'Getting started',
    docText: '# Intro\n\nWelcome text. See [the button](mapping://m3-button).',
    docExternal: null,
    topics: [],
  },
  {
    id: 'guide',
    name: 'Guide',
    docText: '---\nstatus: beta\ntags: [a]\n---\n\n> [!TIP]\n> Start here.',
    docExternal: null,
    topics: [],
  },
  {
    id: 'motion',
    name: 'Motion guide',
    docText: null,
    docExternal: {
      repo: 'design-docs',
      path: 'guides/motion.md',
      repoUrl: REPO_URL,
      url: URL_FILE,
    },
    topics: [],
  },
];

beforeEach(() => {
  locale.value = 'en-US';
});
afterEach(cleanup);

function view(documents: readonly CatalogDocument[]) {
  const user = userEvent.setup();
  render(
    <CatalogView
      catalog={{ ...base, documents }}
      specId="material3"
      version={1}
      layout="split"
      renderer={createCatalogRenderer(
        approximateMeasurer,
        () => 'data:image/png;base64,x',
      )}
    />,
  );
  return { user };
}

const list = () => screen.getByRole('navigation', { name: t('catalog.view.components') });
const docButton = (name: string) =>
  within(list()).getByRole<HTMLButtonElement>('button', { name: new RegExp(`^${name}`) });

describe('Documents group', () => {
  it('sits above the layers and lists the documents by name', () => {
    view(DOCS);
    const group = within(list()).getByRole('region', { name: t('catalog.documents') });
    expect(
      within(group)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Getting started', 'Guide', 'Motion guide']);
    const firstLayer = base.layers[0];
    const layerSection = within(list()).getByRole('region', { name: firstLayer?.name });
    expect(
      group.compareDocumentPosition(layerSection) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('is filtered by the search box and hidden when nothing matches', async () => {
    const { user } = view(DOCS);
    const search = screen.getByRole('searchbox', { name: t('catalog.view.search') });
    await user.type(search, 'motion');
    const group = within(list()).getByRole('region', { name: t('catalog.documents') });
    expect(
      within(group)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Motion guide']);
    await user.clear(search);
    await user.type(search, 'button');
    expect(
      within(list()).queryByRole('region', { name: t('catalog.documents') }),
    ).toBeNull();
  });

  it('does not exist without documents', () => {
    view([]);
    expect(
      within(list()).queryByRole('region', { name: t('catalog.documents') }),
    ).toBeNull();
    expect(screen.queryByText(t('catalog.documents'))).toBeNull();
  });
});

describe('document page', () => {
  it('shows name, id and the markdown text; a mapping:// link opens the type page', async () => {
    const { user } = view(DOCS);
    await user.click(docButton('Getting started'));
    const page = screen.getByRole('article', { name: 'Getting started' });
    expect(within(page).getByText('getting-started')).toBeTruthy();
    expect(within(page).getByText(/Welcome text/)).toBeTruthy();
    expect(docButton('Getting started').getAttribute('aria-current')).toBe('true');
    await user.click(within(page).getByRole('link', { name: 'the button' }));
    expect(screen.getByRole('article', { name: 'Button' })).toBeTruthy();
    expect(screen.queryByRole('article', { name: 'Getting started' })).toBeNull();
    expect(docButton('Getting started').getAttribute('aria-current')).toBeNull();
  });

  it('a library document shows the front matter row and its callout', async () => {
    const { user } = view(DOCS);
    await user.click(docButton('Guide'));
    const page = screen.getByRole('article', { name: 'Guide' });
    const row = page.querySelector('.markdown-front') as HTMLElement;
    expect(row.textContent).toContain('beta');
    expect(
      row.getAttribute('data-tone') ?? row.children[0]?.getAttribute('data-tone'),
    ).toBe('warning');
    const tip = within(page).getByRole('note');
    expect(tip.getAttribute('data-kind')).toBe('tip');
    expect(tip.textContent).toContain('Start here.');
  });

  it('an external document shows the link to the file', async () => {
    const { user } = view(DOCS);
    await user.click(docButton('Motion guide'));
    const page = screen.getByRole('article', { name: 'Motion guide' });
    const links = within(page).getAllByRole('link');
    expect(links.some((a) => a.getAttribute('href') === URL_FILE)).toBe(true);
  });
});

describe('document topics (stage #3637, B3, decision 13)', () => {
  const TOPIC_DOCS: readonly CatalogDocument[] = [
    {
      id: 'spacing-guide',
      name: 'Spacing guide',
      docText: 'Text.',
      docExternal: null,
      topics: ['spacing', 'typography'],
    },
    {
      id: 'plain',
      name: 'Plain',
      docText: 'Text.',
      docExternal: null,
      topics: [],
    },
  ];

  it('shows the topics of a document by their names in the UI language', async () => {
    const { user } = view(TOPIC_DOCS);
    await user.click(docButton('Spacing guide'));
    const page = screen.getByRole('article', { name: 'Spacing guide' });
    const topics = within(page).getByRole('list', { name: t('catalog.documentTopics') });
    expect(
      within(topics)
        .getAllByRole('listitem')
        .map((i) => i.textContent),
    ).toEqual([t('design.topic.spacing'), t('design.topic.typography')]);
  });

  it('follows the language', async () => {
    locale.value = 'pt-BR';
    const { user } = view(TOPIC_DOCS);
    await user.click(docButton('Spacing guide'));
    const page = screen.getByRole('article', { name: 'Spacing guide' });
    expect(page.textContent).toContain(t('design.topic.spacing'));
    expect(t('design.topic.spacing')).not.toBe('Spacing');
  });

  it('shows nothing for a document without topics', async () => {
    const { user } = view(TOPIC_DOCS);
    await user.click(docButton('Plain'));
    const page = screen.getByRole('article', { name: 'Plain' });
    expect(
      within(page).queryByRole('list', { name: t('catalog.documentTopics') }),
    ).toBeNull();
  });
});
