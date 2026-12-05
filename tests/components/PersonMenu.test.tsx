import { cleanup, fireEvent, render, screen } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sampleProject } from '../model/fixtures';
import { clearIdentity, setIdentity } from '../../src/store/identity';
import { locale } from '../../src/store/settings';
import { EditorContext } from '../../src/ui/EditorContext';
import { PersonMenu } from '../../src/ui/people/PersonMenu';
import { createHarness, type Harness } from './harness';

// The main bar person button and its menu (stage #4146, PE5, decision 15).

beforeEach(() => {
  localStorage.clear();
  locale.value = 'en-US';
  clearIdentity();
});
afterEach(() => {
  cleanup();
  clearIdentity();
  localStorage.clear();
});

async function addPerson(harness: Harness, name: string, role: string | null = null) {
  const first = name.split(' ')[0]!.toLowerCase();
  const created = await harness.context.session.people.create({
    name,
    email: `${first}@example.com`,
    role,
  });
  if (!created.ok) throw new Error(created.error);
  return created.person;
}

function mount(harness: Harness) {
  const onOpen = vi.fn();
  render(
    <EditorContext.Provider value={harness.context}>
      <PersonMenu onOpen={onOpen} />
    </EditorContext.Provider>,
  );
  return onOpen;
}

const trigger = (name: string | RegExp) => screen.getByRole('button', { name });
const items = () => screen.queryAllByRole('menuitem').map((i) => i.textContent);

describe('PersonMenu', () => {
  it('a profile: switch, edit mine and people, headed by the name and role', async () => {
    const harness = createHarness(sampleProject());
    const ana = await addPerson(harness, 'Ana Souza', 'Designer');
    harness.context.session.who.choosePerson(ana, false);
    const onOpen = mount(harness);
    fireEvent.click(trigger(/Ana Souza/));
    expect(items()).toEqual([
      'Switch person…',
      'Edit my profile…',
      'People of the project…',
    ]);
    expect(screen.getByRole('menu').textContent).toContain('Ana Souza');
    expect(screen.getByRole('menu').textContent).toContain('Designer');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit my profile…' }));
    expect(onOpen).toHaveBeenCalledWith({ kind: 'profile', personId: ana.id });
  });

  it('"Switch person…" asks for "Who are you?"; "People of the project…" opens the dialog', async () => {
    const harness = createHarness(sampleProject());
    const ana = await addPerson(harness, 'Ana Souza');
    harness.context.session.who.choosePerson(ana, false);
    const onOpen = mount(harness);
    const before = harness.context.session.who.asked.value;
    fireEvent.click(trigger(/Ana Souza/));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Switch person…' }));
    expect(harness.context.session.who.asked.value).toBe(before + 1);
    fireEvent.click(trigger(/Ana Souza/));
    fireEvent.click(screen.getByRole('menuitem', { name: 'People of the project…' }));
    expect(onOpen).toHaveBeenCalledWith({ kind: 'people' });
  });

  it('an author without a profile: no "Edit my profile…", header says "No profile"', async () => {
    const harness = createHarness(sampleProject());
    await addPerson(harness, 'Ana Souza');
    harness.context.session.who.chooseAuthor(
      { name: 'Carlos Dias', email: 'carlos@example.com' },
      false,
    );
    mount(harness);
    fireEvent.click(trigger(/Carlos Dias/));
    expect(items()).toEqual(['Switch person…', 'People of the project…']);
    expect(screen.getByRole('menu').textContent).toContain('No profile');
  });

  it('Settings identity in a project without people: create your profile and the dialog, "This device"', () => {
    setIdentity('Dev', 'dev@example.com');
    const harness = createHarness(sampleProject());
    const onOpen = mount(harness);
    fireEvent.click(trigger(/Dev/));
    expect(items()).toEqual([
      'Create your profile in this project…',
      'People of the project…',
    ]);
    expect(screen.getByRole('menu').textContent).toContain('This device');
    fireEvent.click(
      screen.getByRole('menuitem', { name: 'Create your profile in this project…' }),
    );
    expect(onOpen).toHaveBeenCalledWith({ kind: 'profile', personId: null });
  });

  it('nobody signed: the button is "Who are you?" and the menu can pick or open the people', async () => {
    const harness = createHarness(sampleProject());
    await addPerson(harness, 'Ana Souza');
    mount(harness);
    fireEvent.click(trigger('Who are you?'));
    expect(items()).toEqual(['Switch person…', 'People of the project…']);
  });

  it('nobody and no people: create your profile is offered', () => {
    const harness = createHarness(sampleProject());
    mount(harness);
    fireEvent.click(trigger('Who are you?'));
    expect(items()).toEqual([
      'Create your profile in this project…',
      'People of the project…',
    ]);
  });

  it('a read-only project offers no profile creation or editing', async () => {
    setIdentity('Dev', 'dev@example.com');
    const harness = createHarness(sampleProject(), true);
    mount(harness);
    fireEvent.click(trigger(/Dev/));
    expect(items()).toEqual(['People of the project…']);
  });
});
