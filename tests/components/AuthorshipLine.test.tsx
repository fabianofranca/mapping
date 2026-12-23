import { cleanup, render, screen, waitFor } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Person } from '../../src/model/people';
import { EditorContext, type EditorContextValue } from '../../src/ui/EditorContext';
import { locale } from '../../src/store/settings';
import { AuthorshipLine } from '../../src/ui/AuthorshipLine';

beforeEach(() => {
  locale.value = 'en-US';
});
let restoreWidths: (() => void) | null = null;
afterEach(() => {
  cleanup();
  restoreWidths?.();
  restoreWidths = null;
});

/** jsdom lays nothing out: the line is `panel` wide and needs `needed` on one row. */
function widths(panel: number, needed: number): void {
  const proto = HTMLElement.prototype;
  Object.defineProperty(proto, 'clientWidth', { configurable: true, get: () => panel });
  Object.defineProperty(proto, 'offsetWidth', {
    configurable: true,
    get(this: HTMLElement) {
      return this.classList.contains('is-measuring') ? needed : panel;
    },
  });
  restoreWidths = () => {
    Reflect.deleteProperty(proto, 'clientWidth');
    Reflect.deleteProperty(proto, 'offsetWidth');
  };
}

const shownName = (name: string) =>
  screen.queryByText(name, { selector: '.authorship-name' });

const hiddenNames = (container: Element) =>
  [...container.querySelectorAll('.authorship-name, .authorship-sep')].map(
    (el) => (el as HTMLElement).hidden,
  );

const AT = '2020-03-04T10:30:00.000Z';
const ana = { name: 'Ana Costa', email: 'ana@example.com' };
const bruno = { name: 'Bruno Lima', email: 'bruno@example.com' };

describe('AuthorshipLine', () => {
  it('shows the creator with the face, the name and the date, with the full date as the tooltip', () => {
    const { container } = render(<AuthorshipLine created={{ by: ana, at: AT }} />);
    expect(screen.getByText('Created by')).toBeTruthy();
    expect(shownName('Ana Costa')).toBeTruthy();
    expect(container.querySelector('.avatar-sm')?.textContent).toBe('AC');
    const when = container.querySelector('.authorship-when') as HTMLElement;
    expect(when.textContent).toMatch(/\d/);
    expect(when.getAttribute('title')).toMatch(/2020|20/);
  });

  it('names the row for assistive tech: "Created by Ana Costa, <full date>"', () => {
    render(<AuthorshipLine created={{ by: ana, at: AT }} />);
    const row = screen.getByRole('group', { name: /^Created by Ana Costa, / });
    expect(row).toBeTruthy();
  });

  it("shows the profile's current name and photo when a profile has that email", () => {
    const profile = {
      id: 'p1',
      name: 'Ana Costa Souza',
      email: 'ana@example.com',
      role: null,
      color: 'green',
      photo: 'p1.webp',
    } as unknown as Person;
    const ctx = {
      session: {
        people: { list: { value: [profile] }, photoUrl: () => 'blob:ana' },
        threads: { list: { value: [] } },
      },
    } as unknown as EditorContextValue;
    const { container } = render(
      <EditorContext.Provider value={ctx}>
        <AuthorshipLine created={{ by: ana, at: AT }} />
      </EditorContext.Provider>,
    );
    expect(shownName('Ana Costa Souza')).toBeTruthy();
    expect(shownName('Ana Costa')).toBeNull();
    expect(container.querySelector('img')?.getAttribute('src')).toBe('blob:ana');
    expect(
      screen.getByRole('group', { name: /^Created by Ana Costa Souza, / }),
    ).toBeTruthy();
  });

  it('shows the stored name and initials when no profile has that email', () => {
    const { container } = render(
      <AuthorshipLine
        created={{ by: { name: 'Zed Nobody', email: 'z@x.org' }, at: AT }}
      />,
    );
    expect(shownName('Zed Nobody')).toBeTruthy();
    expect(container.querySelector('.avatar')?.textContent).toBe('ZN');
  });

  it('shows "Created <when>" with no face when there is no `by`', () => {
    const { container } = render(<AuthorshipLine created={{ at: AT }} />);
    expect(container.querySelector('.avatar')).toBeNull();
    expect(container.textContent).toMatch(/^Created /);
    expect(container.textContent).not.toContain('Created by');
  });

  it('adds the second line when `edited` exists', () => {
    const { container } = render(
      <AuthorshipLine created={{ by: ana, at: AT }} edited={{ by: bruno, at: AT }} />,
    );
    expect(container.querySelectorAll('.authorship-row')).toHaveLength(2);
    expect(screen.getByText('Edited by')).toBeTruthy();
    expect(shownName('Bruno Lima')).toBeTruthy();
  });

  it('shows "Edited <when>" with no face when `edited` has no `by`', () => {
    const { container } = render(<AuthorshipLine edited={{ at: AT }} />);
    expect(container.querySelector('.avatar')).toBeNull();
    expect(container.textContent).toMatch(/^Edited /);
  });

  it('shows nothing without stamps', () => {
    const { container } = render(<AuthorshipLine />);
    expect(container.innerHTML).toBe('');
  });

  it('works in pt-BR', () => {
    locale.value = 'pt-BR';
    render(
      <AuthorshipLine created={{ by: ana, at: AT }} edited={{ by: bruno, at: AT }} />,
    );
    expect(screen.getByText('Criada por')).toBeTruthy();
    expect(screen.getByText('Editada por')).toBeTruthy();
  });

  it('puts both parts in one row', () => {
    const { container } = render(
      <AuthorshipLine created={{ by: ana, at: AT }} edited={{ by: bruno, at: AT }} />,
    );
    const rows = container.querySelectorAll('.authorship > .authorship-row');
    expect(rows).toHaveLength(2);
  });

  it('is full when the names fit the measured width', () => {
    widths(400, 400);
    const { container } = render(
      <AuthorshipLine created={{ by: ana, at: AT }} edited={{ by: bruno, at: AT }} />,
    );
    expect(container.querySelector('.authorship.is-compact')).toBeNull();
    expect(hiddenNames(container)).toEqual([false, false, false, false]);
  });

  it('is compact when they do not: no name and no "·" in either part', () => {
    widths(300, 420);
    const { container } = render(
      <AuthorshipLine created={{ by: ana, at: AT }} edited={{ by: bruno, at: AT }} />,
    );
    expect(container.querySelector('.authorship.is-compact')).not.toBeNull();
    expect(hiddenNames(container)).toEqual([true, true, true, true]);
    expect(container.querySelector('.authorship.is-measuring')).toBeNull();
    expect(screen.getByText('Created by')).toBeTruthy();
    expect(screen.getByRole('group', { name: /^Created by Ana Costa, / })).toBeTruthy();
    expect(screen.getByRole('group', { name: /^Edited by Bruno Lima, / })).toBeTruthy();
  });

  it('measures again when the text changes', () => {
    widths(400, 400);
    const { container, rerender } = render(
      <AuthorshipLine created={{ by: ana, at: AT }} />,
    );
    expect(container.querySelector('.authorship.is-compact')).toBeNull();
    widths(400, 500);
    rerender(<AuthorshipLine created={{ by: bruno, at: AT }} />);
    expect(container.querySelector('.authorship.is-compact')).not.toBeNull();
  });

  it('keeps fitting a line that only appears after mounting', () => {
    const observed: Element[] = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe(el: Element) {
          observed.push(el);
        }
        disconnect() {}
      },
    );
    const { container, rerender } = render(<AuthorshipLine />);
    rerender(<AuthorshipLine created={{ by: ana, at: AT }} />);
    return waitFor(() =>
      expect(observed).toContain(container.querySelector('.authorship')),
    ).finally(() => vi.unstubAllGlobals());
  });

  it('keeps an anonymous part the same in both forms', () => {
    widths(400, 400);
    const full = render(<AuthorshipLine created={{ at: AT }} />);
    const text = full.container.querySelector('.authorship-row')?.textContent;
    cleanup();
    widths(100, 420);
    const compact = render(<AuthorshipLine created={{ at: AT }} />);
    expect(compact.container.querySelector('.authorship-row')?.textContent).toBe(text);
  });
});
