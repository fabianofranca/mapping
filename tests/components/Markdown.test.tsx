import { act, cleanup, render, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../src/i18n';
import { locale } from '../../src/store/settings';
import { EditorContext } from '../../src/ui/EditorContext';
import { Markdown } from '../../src/ui/markdown/Markdown';
import { sampleProject } from '../model/fixtures';
import { createHarness } from './harness';
import { ANA, addProfile } from './peopleFieldSetup';

beforeEach(() => {
  locale.value = 'en-US';
});
afterEach(cleanup);

const DOC = [
  '# Title',
  '',
  'Text with **strong**, *italic* and `code`.',
  '',
  '- a',
  '  - b',
  '1. one',
  '',
  '| A | B |',
  '| :-- | --: |',
  '| 1 | 2 |',
  '',
  '```ts',
  'const x = 1;',
  '```',
  '',
  '[doc](mapping://material3/button) [web](http://evil.example) [js](javascript:alert(1)) [go](#title)',
  '',
  '<script>alert(1)</script> <img src=x onerror=alert(1)> ![alt](http://evil.example/a.png)',
].join('\n');

describe('Markdown', () => {
  it('renders the elements of the subset', () => {
    const { container } = render(<Markdown text={DOC} />);
    expect(container.querySelector('h1')?.textContent).toBe('Title');
    expect(container.querySelector('strong')?.textContent).toBe('strong');
    expect(container.querySelector('em')?.textContent).toBe('italic');
    expect(container.querySelector('ul ul')).toBeTruthy();
    expect(container.querySelector('ol')).toBeTruthy();
    expect(container.querySelectorAll('thead th')).toHaveLength(2);
    expect(container.querySelectorAll('tbody td')).toHaveLength(2);
    expect(container.querySelector('pre code')?.textContent).toBe('const x = 1;');
  });

  it('never creates script or img; only absolute http(s) becomes a link; HTML appears as text', () => {
    const { container } = render(<Markdown text={DOC} onLink={vi.fn()} />);
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('img')).toBeNull();
    for (const a of container.querySelectorAll('a')) {
      expect(a.getAttribute('href')).not.toMatch(/^(javascript|data):/i);
    }
    expect(container.textContent).toContain('<script>alert(1)</script>');
    expect(container.textContent).toContain('<img src=x onerror=alert(1)>');
    expect(container.textContent).toContain('alt');
    expect(container.textContent).toContain('web');
    expect(container.textContent).toContain('js');
  });

  it('onLink only for mapping://', async () => {
    const user = userEvent.setup();
    const onLink = vi.fn();
    const { container } = render(<Markdown text={DOC} onLink={onLink} />);
    const links = [...container.querySelectorAll('a')];
    expect(links).toHaveLength(3);
    await user.click(links.find((a) => a.textContent === 'doc') as HTMLElement);
    expect(onLink).toHaveBeenCalledExactlyOnceWith('mapping://material3/button');
    await user.click(links.find((a) => a.textContent === 'go') as HTMLElement);
    expect(onLink).toHaveBeenCalledTimes(1);
  });

  it('absolute http(s) link opens in another tab, with safe rel; relative ones and anchors stay text', async () => {
    const user = userEvent.setup();
    const onLink = vi.fn();
    const { container } = render(
      <Markdown
        text="[a](https://example.com/x) [b](http://example.com) [rel](other.md) [ftp](ftp://x.com/a)"
        onLink={onLink}
      />,
    );
    const links = [...container.querySelectorAll('a')];
    expect(links.map((a) => a.getAttribute('href'))).toEqual([
      'https://example.com/x',
      'http://example.com',
    ]);
    for (const a of links) {
      expect(a.getAttribute('target')).toBe('_blank');
      expect(a.getAttribute('rel')).toBe('noopener noreferrer');
    }
    expect(container.textContent).toContain('rel');
    expect(container.textContent).toContain('ftp');
    await user.click(links[0] as HTMLElement);
    expect(onLink).not.toHaveBeenCalled();
  });

  it('without onLink, the absolute link stays a link and mapping:// becomes text', () => {
    const { container } = render(
      <Markdown text="[doc](mapping://a/b) [w](https://x.io)" />,
    );
    expect(container.querySelectorAll('a')).toHaveLength(1);
    expect(container.textContent).toBe('doc w');
  });

  it('without onLink, the mapping:// link becomes text', () => {
    const { container } = render(<Markdown text="[doc](mapping://a/b)" />);
    expect(container.querySelector('a')).toBeNull();
    expect(container.textContent).toBe('doc');
  });

  it('anchor focuses the heading of its own document, without colliding between instances', async () => {
    const user = userEvent.setup();
    const text = '[go](#end)\n\n# End';
    const { container } = render(
      <div>
        <Markdown text={text} />
        <Markdown text={text} />
      </div>,
    );
    const ids = [...container.querySelectorAll('h1')].map((h) => h.id);
    expect(new Set(ids).size).toBe(2);
    const second = container.querySelectorAll('.markdown')[1] as HTMLElement;
    await user.click(second.querySelector('a') as HTMLElement);
    expect(document.activeElement).toBe(second.querySelector('h1'));
  });

  it('nonexistent anchor becomes text', () => {
    const { container } = render(<Markdown text="[go](#nothing)" />);
    expect(container.querySelector('a')).toBeNull();
  });

  it('renders the quote (> ) as a blockquote, without the stray sign and without raw HTML', () => {
    const { container } = render(
      <Markdown text={'> `onClick` binds to the logic.\n> Continues.'} />,
    );
    const quote = container.querySelector('blockquote');
    expect(quote?.querySelector('code')?.textContent).toBe('onClick');
    expect(quote?.textContent).not.toContain('>');
  });
});

describe('Markdown › lineBreaks', () => {
  it('without the option, a simple break becomes a space', () => {
    const { container } = render(<Markdown text={'line 1\nline 2'} />);
    expect(container.querySelectorAll('br').length).toBe(0);
    expect(container.querySelector('p')?.textContent).toBe('line 1 line 2');
  });

  it('with lineBreaks, a simple break becomes <br/>', () => {
    const { container } = render(<Markdown text={'line 1\nline 2'} lineBreaks />);
    expect(container.querySelectorAll('p br').length).toBe(1);
    expect(container.querySelector('p')?.textContent).toBe('line 1line 2');
  });
});

// Stage #4355, FN4 (decisions 15 and 16): the `catalog` prop renders the Catalog blocks.
describe('Markdown › catalog', () => {
  const CALLOUTS = [
    ['NOTE', 'Note', 'info'],
    ['TIP', 'Tip', 'help'],
    ['IMPORTANT', 'Important', 'note'],
    ['WARNING', 'Warning', 'warning'],
    ['CAUTION', 'Caution', 'error'],
    ['DO', 'Do', 'check'],
    ['DONT', "Don't", 'close'],
  ] as const;

  it('the front matter row: status badge with its tone, tags as plain chips, the date', () => {
    const text = '---\ntags: [a, b]\nstatus: Stable\nupdated: 2026-12-08\n---\n\nBody';
    const { container } = render(<Markdown text={text} catalog />);
    const row = container.querySelector('.markdown-front') as HTMLElement;
    expect([...row.children].map((c) => c.textContent)).toEqual([
      'Stable',
      'a',
      'b',
      t('catalog.markdown.updated', { date: '2026-12-08' }),
    ]);
    expect(row.children[0]?.getAttribute('data-tone')).toBe('success');
    // Tags are not the filter button.
    expect(row.querySelector('button, .chip')).toBeNull();
    expect(container.querySelector('p')?.textContent).toBe('Body');
  });

  it.each([
    ['stable', 'success'],
    ['Beta', 'warning'],
    ['EXPERIMENTAL', 'warning'],
    ['deprecated', 'danger'],
    ['draft', 'neutral'],
    ['constructor', 'neutral'],
  ])('the status %s has the %s tone', (status, tone) => {
    const { container } = render(
      <Markdown text={`---\nstatus: ${status}\n---\n\nx`} catalog />,
    );
    expect(
      container
        .querySelector('.markdown-front > :first-child')
        ?.getAttribute('data-tone'),
    ).toBe(tone);
  });

  it('without a front matter, there is no row; with an empty one, none either', () => {
    expect(
      render(<Markdown text="Body" catalog />).container.querySelector('.markdown-front'),
    ).toBeNull();
    cleanup();
    const { container } = render(
      <Markdown text={'---\nfoo: bar\n---\n\nBody'} catalog />,
    );
    expect(container.querySelector('.markdown-front')).toBeNull();
    expect(container.textContent).toBe('Body');
  });

  it.each(CALLOUTS)(
    'the [!%s] callout has role note, its label in strong and its icon',
    (marker, label, icon) => {
      const { container } = render(
        <Markdown text={`> [!${marker}]\n> The **text** here.`} catalog />,
      );
      const callout = within(container as HTMLElement).getByRole('note');
      expect(callout.getAttribute('data-kind')).toBe(marker.toLowerCase());
      const title = callout.querySelector('.markdown-callout-title') as HTMLElement;
      expect(title.querySelector('strong')?.textContent).toBe(label);
      expect(title.querySelector('[data-icon] > svg.icon')).toBeTruthy();
      expect(title.querySelector('[data-icon]')?.getAttribute('data-icon')).toBe(icon);
      expect(callout.textContent).toContain('The text here.');
      expect(container.querySelector('blockquote')).toBeNull();
    },
  );

  it('the labels are translated', () => {
    const english = t('catalog.markdown.callout.dont');
    locale.value = 'pt-BR';
    const { container } = render(<Markdown text={'> [!DONT]\n> x'} catalog />);
    const label = container.querySelector('.markdown-callout-title strong')?.textContent;
    expect(label).toBe(t('catalog.markdown.callout.dont'));
    expect(label).not.toBe(english);
  });

  it('do and don’t in a row are one pair of two callouts', () => {
    const { container } = render(
      <Markdown text={'> [!DO]\n> Good.\n\n> [!DONT]\n> Bad.'} catalog />,
    );
    const pair = container.querySelector('.markdown-pair') as HTMLElement;
    expect(
      within(pair)
        .getAllByRole('note')
        .map((n) => n.getAttribute('data-kind')),
    ).toEqual(['do', 'dont']);
  });

  it('the facts block is a list of cards: value, label and hint', () => {
    const { container } = render(
      <Markdown text={'```facts\nRadius | 12 | Medium\nWidth | 160\n```'} catalog />,
    );
    const cards = [...container.querySelectorAll('.markdown-facts > li')];
    expect(cards).toHaveLength(2);
    expect(cards[0]?.querySelector('.markdown-fact-value')?.textContent).toBe('12');
    expect(cards[0]?.querySelector('.markdown-fact-label')?.textContent).toBe('Radius');
    expect(cards[0]?.querySelector('.markdown-fact-hint')?.textContent).toBe('Medium');
    expect(cards[1]?.querySelector('.markdown-fact-hint')).toBeNull();
    expect(container.querySelector('pre')).toBeNull();
  });

  it('a malformed facts block stays a code block', () => {
    const { container } = render(
      <Markdown text={'```facts\nonly one cell\n```'} catalog />,
    );
    expect(container.querySelector('.markdown-facts')).toBeNull();
    expect(container.querySelector('pre code')?.textContent).toBe('only one cell');
  });

  it('the checklist: no bullet, a box with hidden Done / To do text, nothing to toggle', () => {
    const { container } = render(
      <Markdown text={'- [x] Done item\n- [ ] Open item\n- plain'} catalog />,
    );
    const items = [...container.querySelectorAll('li')];
    expect(items[0]?.classList.contains('markdown-task')).toBe(true);
    expect(items[0]?.querySelector('.markdown-check svg.icon')).toBeTruthy();
    expect(items[0]?.querySelector('.visually-hidden')?.textContent).toBe(
      t('catalog.markdown.done'),
    );
    expect(items[1]?.querySelector('.markdown-check svg')).toBeNull();
    expect(items[1]?.querySelector('.visually-hidden')?.textContent).toBe(
      t('catalog.markdown.todo'),
    );
    expect(items[1]?.textContent).toContain('Open item');
    expect(items[2]?.classList.contains('markdown-task')).toBe(false);
    expect(container.querySelector('input, button, [role="checkbox"]')).toBeNull();
  });

  describe('link cards', () => {
    const TEXT = '- [Chip](mapping://chip)\n- [Guide](https://example.com/design/cards)';

    it('a mapping:// card calls onLink and says Component; an https:// card opens a new tab and shows its host', async () => {
      const user = userEvent.setup();
      const onLink = vi.fn();
      const { container } = render(<Markdown text={TEXT} onLink={onLink} catalog />);
      const cards = [
        ...container.querySelectorAll<HTMLAnchorElement>('.markdown-cards a'),
      ];
      expect(cards).toHaveLength(2);
      expect(cards[0]?.querySelector('.markdown-card-sub')?.textContent).toBe(
        t('catalog.markdown.component'),
      );
      await user.click(cards[0] as HTMLElement);
      expect(onLink).toHaveBeenCalledExactlyOnceWith('mapping://chip');
      expect(cards[1]?.getAttribute('href')).toBe('https://example.com/design/cards');
      expect(cards[1]?.getAttribute('target')).toBe('_blank');
      expect(cards[1]?.getAttribute('rel')).toBe('noopener noreferrer');
      expect(cards[1]?.querySelector('.markdown-card-sub')?.textContent).toBe(
        'example.com',
      );
      await user.click(cards[1] as HTMLElement);
      expect(onLink).toHaveBeenCalledTimes(1);
    });

    it('without onLink the mapping:// card is not a link', () => {
      const { container } = render(<Markdown text={TEXT} catalog />);
      expect(container.querySelectorAll('.markdown-cards a')).toHaveLength(1);
      expect(container.textContent).toContain('Chip');
    });
  });

  it('javascript: stays text, never a link or a card', () => {
    const { container } = render(
      <Markdown text="- [bad](javascript:alert(1))" onLink={vi.fn()} catalog />,
    );
    expect(container.querySelector('a')).toBeNull();
    expect(container.querySelector('.markdown-cards')).toBeNull();
    expect(container.textContent).toContain('bad');
  });

  it('without catalog, the same text renders as before', () => {
    const text =
      '---\nstatus: stable\n---\n\n> [!NOTE]\n> x\n\n```facts\nA | 1\n```\n\n- [x] done';
    const { container } = render(<Markdown text={text} />);
    for (const cls of [
      '.markdown-front',
      '.markdown-callout',
      '.markdown-facts',
      '.markdown-task',
    ]) {
      expect(container.querySelector(cls)).toBeNull();
    }
    expect(container.querySelector('blockquote')).toBeTruthy();
    expect(container.querySelector('pre code[data-lang="facts"]')).toBeTruthy();
    expect(container.textContent).toContain('[x] done');
    expect(container.querySelector('hr, [role="note"]')).toBeNull();
  });
});

// Stage #4149, MN5, decision 19: a conversation message draws `@[email]` outside code as the person's chip.
describe('Markdown › mentions', () => {
  async function drawn(text: string, rename?: string) {
    const h = createHarness(sampleProject());
    const ana = await addProfile(h, ANA);
    const view = render(
      <EditorContext.Provider value={h.context}>
        <Markdown text={text} lineBreaks mentions />
      </EditorContext.Provider>,
    );
    if (rename !== undefined) {
      await act(async () => {
        await h.context.session.people.update(ana.id, { name: rename });
      });
    }
    return view.container;
  }

  it('draws the chip with the current name', async () => {
    const container = await drawn('Hi @[ana@example.com], **please** look');
    const chip = container.querySelector('.mention-chip');
    expect(chip?.querySelector('.mention-chip-name')?.textContent).toBe('Ana Souza');
    expect(container.textContent).not.toContain('@[');
    expect(container.querySelector('strong')?.textContent).toBe('please');
  });

  it('a renamed profile changes the chip', async () => {
    const container = await drawn('Hi @[ana@example.com]', 'Ana Maria');
    expect(container.querySelector('.mention-chip-name')?.textContent).toBe('Ana Maria');
  });

  it('an unknown email draws a chip with the email', async () => {
    const container = await drawn('cc @[zed@example.com]');
    expect(container.querySelector('.mention-chip-name')?.textContent).toBe(
      'zed@example.com',
    );
  });

  it('inside inline code and in a code block it is text', async () => {
    const container = await drawn(
      'use `@[ana@example.com]` here\n\n```\n@[ana@example.com]\n```',
    );
    expect(container.querySelector('.mention-chip')).toBeNull();
    expect(container.querySelector('code')?.textContent).toBe('@[ana@example.com]');
    expect(container.querySelector('pre code')?.textContent).toContain(
      '@[ana@example.com]',
    );
  });

  it('without the prop (a Catalog document) the text stays as written', () => {
    const { container } = render(<Markdown text="@[ana@example.com]" />);
    expect(container.querySelector('.mention-chip')).toBeNull();
    expect(container.textContent).toBe('@[ana@example.com]');
  });
});
