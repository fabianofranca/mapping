import { cleanup, render, screen } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Person } from '../../src/model/people';
import { EditorContext, type EditorContextValue } from '../../src/ui/EditorContext';
import { locale } from '../../src/store/settings';
import { AuthorshipLine } from '../../src/ui/AuthorshipLine';

beforeEach(() => {
  locale.value = 'en-US';
});
afterEach(cleanup);

const AT = '2020-03-04T10:30:00.000Z';
const ana = { name: 'Ana Costa', email: 'ana@example.com' };
const bruno = { name: 'Bruno Lima', email: 'bruno@example.com' };

describe('AuthorshipLine', () => {
  it('shows the creator with the face, the name and the date, with the full date as the tooltip', () => {
    const { container } = render(<AuthorshipLine created={{ by: ana, at: AT }} />);
    expect(screen.getByText('Created by')).toBeTruthy();
    expect(screen.getByText('Ana Costa')).toBeTruthy();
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
    expect(screen.getByText('Ana Costa Souza')).toBeTruthy();
    expect(screen.queryByText('Ana Costa')).toBeNull();
    expect(container.querySelector('img')?.getAttribute('src')).toBe('blob:ana');
    expect(
      screen.getByRole('group', { name: /^Created by Ana Costa Souza, / }),
    ).toBeTruthy();
  });

  it('shows the stored name and initials when no profile has that email', () => {
    const { container } = render(
      <AuthorshipLine
        created={{ by: { name: 'Zé Ninguém', email: 'z@x.org' }, at: AT }}
      />,
    );
    expect(screen.getByText('Zé Ninguém')).toBeTruthy();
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
    expect(screen.getByText('Bruno Lima')).toBeTruthy();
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
});
