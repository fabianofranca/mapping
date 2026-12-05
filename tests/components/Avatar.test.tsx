import { cleanup, render, screen } from '@testing-library/preact';
import { afterEach, describe, expect, it } from 'vitest';
import { PERSON_COLORS, type Person } from '../../src/model/people';
import { EditorContext, type EditorContextValue } from '../../src/ui/EditorContext';
import { Avatar, PersonAvatar } from '../../src/ui/people/Avatar';

afterEach(cleanup);

const root = () => document.body.firstElementChild!.firstElementChild as HTMLElement;

describe('Avatar', () => {
  it('shows the photo as a circle image when there is a photoUrl', () => {
    render(
      <Avatar name="Marina Alves" initials="MA" color="blue" photoUrl="blob:photo" />,
    );
    const img = root().querySelector('img')!;
    expect(img.getAttribute('src')).toBe('blob:photo');
    expect(root().textContent).toBe('');
  });

  it('shows the initials on the color class when there is no photo', () => {
    render(<Avatar name="Marina Alves" initials="MA" color="teal" photoUrl={null} />);
    expect(root().textContent).toBe('MA');
    expect(root().classList.contains('avatar')).toBe(true);
    expect(root().classList.contains('avatar-teal')).toBe(true);
  });

  it.each(PERSON_COLORS)('has the class avatar-%s', (color) => {
    render(<Avatar name="A B" initials="AB" color={color} />);
    expect(root().classList.contains(`avatar-${color}`)).toBe(true);
  });

  it('shows the AG badge for the agent, with no person color', () => {
    render(<Avatar name="Agent" initials="XX" color="red" agent />);
    expect(root().textContent).toBe('AG');
    expect(root().classList.contains('avatar-agent')).toBe(true);
    expect(root().classList.contains('avatar-red')).toBe(false);
  });

  it('is decorative by default (aria-hidden)', () => {
    render(<Avatar name="Marina Alves" initials="MA" color="blue" />);
    expect(root().getAttribute('aria-hidden')).toBe('true');
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('with alone, initials are exposed as an image named by the person', () => {
    render(<Avatar name="Marina Alves" initials="MA" color="blue" alone />);
    expect(root().getAttribute('aria-hidden')).toBeNull();
    expect(screen.getByRole('img', { name: 'Marina Alves' })).toBeTruthy();
  });

  it('with alone, the photo carries the name as alt', () => {
    render(
      <Avatar name="Marina Alves" initials="MA" color="blue" photoUrl="blob:p" alone />,
    );
    expect(screen.getByRole('img', { name: 'Marina Alves' }).tagName).toBe('IMG');
  });

  it('the photo is decorative (empty alt) by default', () => {
    render(<Avatar name="Marina Alves" initials="MA" color="blue" photoUrl="blob:p" />);
    expect(root().querySelector('img')!.getAttribute('alt')).toBe('');
  });

  it.each(['sm', 'md', 'lg'] as const)('has the size class avatar-%s', (size) => {
    render(<Avatar name="A B" initials="AB" color="blue" size={size} />);
    expect(root().classList.contains(`avatar-${size}`)).toBe(true);
  });

  it('is medium by default', () => {
    render(<Avatar name="A B" initials="AB" color="blue" />);
    expect(root().classList.contains('avatar-md')).toBe(true);
  });
});

describe('PersonAvatar', () => {
  const person = {
    id: 'marina',
    name: 'Marina Alves',
    color: 'green',
  } as unknown as Person;
  const provide = (url: string | null) =>
    ({ session: { people: { photoUrl: () => url } } }) as unknown as EditorContextValue;

  it('uses the editor photo and the initials of the name', () => {
    render(
      <EditorContext.Provider value={provide(null)}>
        <PersonAvatar person={person} />
      </EditorContext.Provider>,
    );
    expect(root().textContent).toBe('MA');
    expect(root().classList.contains('avatar-green')).toBe(true);
  });

  it('shows the photo from session.people.photoUrl', () => {
    render(
      <EditorContext.Provider value={provide('blob:x')}>
        <PersonAvatar person={person} alone />
      </EditorContext.Provider>,
    );
    expect(screen.getByRole('img', { name: 'Marina Alves' }).getAttribute('src')).toBe(
      'blob:x',
    );
  });
});
