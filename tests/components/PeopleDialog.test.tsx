import type { Signal } from '@preact/signals';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sampleProject } from '../model/fixtures';
import { sampleThread } from '../model/threadFixtures';
import { clearIdentity, rememberedEmail } from '../../src/store/identity';
import { locale } from '../../src/store/settings';
import { EditorContext } from '../../src/ui/EditorContext';
import { PeopleDialog, ProfileDialog } from '../../src/ui/people/PeopleDialog';
import { createHarness, type Harness } from './harness';

// The People dialog (stage #4146, PE5, decision 16).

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

async function addPerson(harness: Harness, name: string, email: string, role = '') {
  const created = await harness.context.session.people.create({
    name,
    email,
    role: role === '' ? null : role,
  });
  if (!created.ok) throw new Error(created.error);
  return created.person;
}

const carlosThread = () =>
  sampleThread({
    id: 't1',
    messages: [
      {
        id: 'm1',
        author: { kind: 'human', name: 'Carlos Dias', email: 'carlos@example.com' },
        at: '2026-09-01T10:00:00.000Z',
        text: 'Hello',
        proposal: null,
      },
    ],
  });

function mount(harness: Harness, onClose = vi.fn(), onOpenSettings = vi.fn()) {
  render(
    <EditorContext.Provider value={harness.context}>
      <PeopleDialog onClose={onClose} onOpenSettings={onOpenSettings} />
    </EditorContext.Provider>,
  );
  return onClose;
}

async function openActions(name: string) {
  fireEvent.click(screen.getByRole('button', { name: `Actions for ${name}` }));
}

describe('PeopleDialog', () => {
  it('lists the profiles and the authors without a profile, with the warning', async () => {
    const harness = createHarness(sampleProject());
    await addPerson(harness, 'Ana Souza', 'ana@example.com', 'Designer');
    await harness.context.session.threads.create(carlosThread());
    mount(harness);
    expect(
      screen.getByText('Anyone who opens the project can edit these profiles.'),
    ).toBeTruthy();
    expect(screen.getByText('Ana Souza')).toBeTruthy();
    expect(screen.getByText('Designer')).toBeTruthy();
    expect(screen.getByText('ana@example.com')).toBeTruthy();
    expect(screen.getByText('Carlos Dias')).toBeTruthy();
    expect(screen.getByText('No profile')).toBeTruthy();
  });

  it('marks two profiles that share an email', async () => {
    const harness = createHarness(sampleProject());
    await addPerson(harness, 'Ana Souza', 'ana@example.com');
    await addPerson(harness, 'Bia Lima', 'bia@example.com');
    // A git merge of two creations: two files with one email (written past the store's check).
    const { createPerson, personFilePath, serializePerson } =
      await import('../../src/model');
    const twin = createPerson({
      id: 'twin',
      name: 'Ana Twin',
      email: 'ana@example.com',
      at: '2026-12-02T10:00:00.000Z',
    });
    const storage = harness.context.session.storage;
    await storage.writePerson?.(twin.id, serializePerson(twin));
    void personFilePath;
    await harness.context.session.people.scan();
    mount(harness);
    await waitFor(() => expect(screen.getAllByText(/Same email as/).length).toBe(2));
    expect(screen.getByText('Same email as Ana Twin')).toBeTruthy();
    expect(screen.getByText('Same email as Ana Souza')).toBeTruthy();
  });

  it('edits any profile', async () => {
    const harness = createHarness(sampleProject());
    const ana = await addPerson(harness, 'Ana Souza', 'ana@example.com');
    mount(harness);
    await openActions('Ana Souza');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit…' }));
    const name = screen.getByLabelText('Name') as HTMLInputElement;
    fireEvent.input(name, { target: { value: 'Ana Costa' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(harness.context.session.people.get(ana.id)?.name).toBe('Ana Costa'),
    );
    await waitFor(() => expect(screen.getByText('Ana Costa')).toBeTruthy());
  });

  it('removes with confirmation; "Cancel" keeps it', async () => {
    const harness = createHarness(sampleProject());
    const ana = await addPerson(harness, 'Ana Souza', 'ana@example.com');
    mount(harness);
    await openActions('Ana Souza');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remove from project…' }));
    expect(
      screen.getByText('Their messages stay, signed with the name they had.'),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(harness.context.session.people.get(ana.id)).not.toBeNull();
    await openActions('Ana Souza');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remove from project…' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(harness.context.session.people.get(ana.id)).toBeNull());
  });

  it('creates a profile for an author, filled in with their name and email', async () => {
    const harness = createHarness(sampleProject());
    await harness.context.session.threads.create(carlosThread());
    mount(harness);
    await openActions('Carlos Dias');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Create profile…' }));
    expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('Carlos Dias');
    expect((screen.getByLabelText('Email') as HTMLInputElement).value).toBe(
      'carlos@example.com',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Create profile' }));
    await waitFor(() =>
      expect(harness.context.session.people.list.value.map((p) => p.email)).toEqual([
        'carlos@example.com',
      ]),
    );
  });

  it('a read-only project lists with no actions', async () => {
    const harness = createHarness(sampleProject());
    await addPerson(harness, 'Ana Souza', 'ana@example.com');
    await harness.context.session.threads.create(carlosThread());
    mount(harness);
    expect(screen.queryAllByRole('button', { name: /^Actions for/ }).length).toBe(2);
    cleanup();
    harness.store.load(harness.project(), { readOnly: true });
    mount(harness);
    expect(screen.getByText('Ana Souza')).toBeTruthy();
    expect(screen.getByText('Carlos Dias')).toBeTruthy();
    expect(screen.queryAllByRole('button', { name: /^Actions for/ }).length).toBe(0);
  });
});

describe('ProfileDialog (the person menu)', () => {
  function mountProfile(harness: Harness, personId: string | null, onClose = vi.fn()) {
    render(
      <EditorContext.Provider value={harness.context}>
        <ProfileDialog personId={personId} onClose={onClose} />
      </EditorContext.Provider>,
    );
    return onClose;
  }

  it('editing the signed-in profile email keeps the device signed in and re-keys the memory', async () => {
    const harness = createHarness(sampleProject());
    const ana = await addPerson(harness, 'Ana Souza', 'ana@example.com');
    const { who } = harness.context.session;
    who.choosePerson(ana, true);
    const projectId = harness.project().project.id;
    expect(rememberedEmail(projectId)).toBe('ana@example.com');
    const onClose = mountProfile(harness, ana.id);
    fireEvent.input(screen.getByLabelText('Email'), {
      target: { value: 'ana@new.example.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(rememberedEmail(projectId)).toBe('ana@new.example.com');
    expect(who.effective.value?.email).toBe('ana@new.example.com');
  });

  it('does not turn into "Create profile" when the profile was removed meanwhile', async () => {
    const harness = createHarness(sampleProject());
    const ana = await addPerson(harness, 'Ana Souza', 'ana@example.com');
    const { session } = harness.context;
    await session.people.remove(ana.id);
    const onClose = mountProfile(harness, ana.id);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: 'Create profile' })).toBeNull();
    expect(session.people.list.value).toEqual([]);
    expect(rememberedEmail(harness.project().project.id)).toBeNull();
  });
});

// The shared folder lines of the dialog (stage #4378, SF5, decision 35).
describe('PeopleDialog and the shared folder', () => {
  const LINK = {
    format: 'mapping-shared-link' as const,
    formatVersion: 1 as const,
    id: 'team',
    path: '../../shared',
  };
  function declare(harness: Harness, status: string, link: typeof LINK | null = LINK) {
    const shared = harness.context.session.shared;
    (shared.link as unknown as Signal<unknown>).value = link;
    (shared.status as unknown as Signal<string>).value = status;
    return shared;
  }

  it('points a folder project without a declaration to Settings', () => {
    const harness = createHarness(sampleProject());
    const onOpenSettings = vi.fn();
    mount(harness, vi.fn(), onOpenSettings);
    expect(
      screen.getByText('Keep these people in a folder shared by several projects.'),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Open Settings' }));
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
  });

  it('shows no line for a read-only project', () => {
    mount(createHarness(sampleProject(), true));
    expect(screen.queryByText(/folder shared by several projects/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Open Settings' })).toBeNull();
  });

  it('says where the people come from while connected', () => {
    const harness = createHarness(sampleProject());
    declare(harness, 'connected');
    mount(harness);
    expect(
      screen.getByText('Team people, from the shared folder ../../shared.'),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Open Settings' })).toBeNull();
  });

  it('says it is not connected, offers the connection and no Create profile…', async () => {
    const harness = createHarness(sampleProject());
    const shared = declare(harness, 'no-folder');
    vi.spyOn(shared, 'supported').mockReturnValue(true);
    const connect = vi.spyOn(shared, 'connect').mockResolvedValue({ ok: true });
    await harness.context.session.threads.create(carlosThread());
    mount(harness);
    expect(
      screen.getByText(
        "The team's people are in the shared folder ../../shared, which is not connected on this computer.",
      ),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Connect…' }));
    await waitFor(() => expect(connect).toHaveBeenCalledTimes(1));
    await openActions('Carlos Dias').catch(() => undefined);
    expect(screen.queryByRole('menuitem', { name: 'Create profile…' })).toBeNull();
  });

  it('says why a wrong folder was refused', async () => {
    const harness = createHarness(sampleProject());
    const shared = declare(harness, 'no-folder');
    vi.spyOn(shared, 'supported').mockReturnValue(true);
    vi.spyOn(shared, 'connect').mockResolvedValue({ ok: false, error: 'wrong-folder' });
    mount(harness);
    fireEvent.click(screen.getByRole('button', { name: 'Connect…' }));
    expect(
      await screen.findByText('This is not the shared folder this project uses.'),
    ).toBeTruthy();
  });

  it('offers no Connect… where the browser cannot pick a folder', () => {
    const harness = createHarness(sampleProject());
    const shared = declare(harness, 'no-folder');
    vi.spyOn(shared, 'supported').mockReturnValue(false);
    mount(harness);
    expect(screen.queryByRole('button', { name: 'Connect…' })).toBeNull();
  });

  it('offers Allow access when only the permission is missing', async () => {
    const harness = createHarness(sampleProject());
    const shared = declare(harness, 'permission');
    const allow = vi.spyOn(shared, 'allow').mockResolvedValue({ ok: true });
    mount(harness);
    fireEvent.click(screen.getByRole('button', { name: 'Allow access' }));
    await waitFor(() => expect(allow).toHaveBeenCalledTimes(1));
  });
});
