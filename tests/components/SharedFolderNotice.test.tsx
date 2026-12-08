import { signal } from '@preact/signals';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SharedLink } from '../../src/model';
import { SHARED_FORMAT_VERSION, SHARED_LINK_FORMAT } from '../../src/model';
import type { KnownSharedFolder } from '../../src/storage/sharedFolders';
import { locale } from '../../src/store/settings';
import type {
  SharedFolder,
  SharedOutcome,
  SharedStatus,
} from '../../src/store/sharedFolder';
import { readNotNow, sharedSettingsRequest } from '../../src/store/sharedInvite';
import { SharedFolderNotice } from '../../src/ui/SharedFolderNotice';

// The not-connected notice and the invite (stage #4378, SF5, decisions 33 and 34).

beforeEach(() => {
  localStorage.clear();
  locale.value = 'en-US';
  sharedSettingsRequest.value = 0;
});
afterEach(() => {
  cleanup();
  localStorage.clear();
});

const LINK: SharedLink = {
  format: SHARED_LINK_FORMAT,
  formatVersion: SHARED_FORMAT_VERSION,
  id: 'team',
  path: '../../team/shared',
};
const KNOWN: KnownSharedFolder[] = [
  { id: 'team', name: 'team-shared', path: '../../shared' },
];
const OK: SharedOutcome = { ok: true, moved: 0 };

function fake(
  state: { status?: SharedStatus; link?: SharedLink | null; errors?: string[] } = {},
) {
  return {
    link: signal<SharedLink | null>(state.link ?? null),
    status: signal<SharedStatus>(state.status ?? 'none'),
    folderName: signal<string | null>(null),
    linkErrors: signal<readonly string[]>(state.errors ?? []),
    ownCount: signal(0),
    connect: vi.fn(async (): Promise<SharedOutcome> => OK),
    allow: vi.fn(async (): Promise<SharedOutcome> => OK),
    setUp: vi.fn(async (): Promise<SharedOutcome> => OK),
  };
}

function mount(
  shared: ReturnType<typeof fake>,
  over: {
    kind?: string;
    readOnly?: boolean;
    known?: KnownSharedFolder[];
    profiles?: number;
    folders?: { known: () => Promise<KnownSharedFolder[]> };
  } = {},
) {
  const people = { list: signal(Array.from({ length: over.profiles ?? 0 }, () => ({}))) };
  render(
    <SharedFolderNotice
      shared={shared as unknown as SharedFolder}
      people={people as never}
      kind={(over.kind ?? 'folder') as never}
      readOnly={over.readOnly ?? false}
      projectId="proj-a"
      folders={over.folders ?? { known: async () => over.known ?? [] }}
    />,
  );
}

describe('the not-connected notice', () => {
  it.each([
    [
      'no-folder',
      "This project uses the team's shared folder (../../team/shared). Connect it on this computer to see the team's people.",
      'Connect…',
      'connect',
    ],
    [
      'permission',
      "Allow access to the team's shared folder to see its people.",
      'Allow access',
      'allow',
    ],
    [
      'wrong-folder',
      "The shared folder connected on this computer is not this project's.",
      'Connect…',
      'connect',
    ],
  ] as const)('says %s and offers its action', async (status, text, label, action) => {
    const shared = fake({ status, link: LINK });
    mount(shared);
    expect(screen.getByText(text)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: label }));
    await waitFor(() => expect(shared[action]).toHaveBeenCalledTimes(1));
  });

  it('hides when dismissed and when the connection succeeds', async () => {
    const shared = fake({ status: 'no-folder', link: LINK });
    mount(shared);
    shared.status.value = 'connected';
    await waitFor(() => expect(screen.queryByText(/shared folder/)).toBeNull());
    cleanup();
    const again = fake({ status: 'permission', link: LINK });
    mount(again);
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByText(/Allow access to the team/)).toBeNull();
  });

  it('says why a wrong choice was refused', async () => {
    const shared = fake({ status: 'no-folder', link: LINK });
    shared.connect.mockResolvedValue({ ok: false, error: 'wrong-folder' });
    mount(shared);
    fireEvent.click(screen.getByRole('button', { name: 'Connect…' }));
    expect(
      await screen.findByText('This is not the shared folder this project uses.'),
    ).toBeTruthy();
  });

  it('shows nothing for a read-only or non-folder project', () => {
    mount(fake({ status: 'no-folder', link: LINK }), { readOnly: true });
    expect(screen.queryByRole('button', { name: 'Connect…' })).toBeNull();
    cleanup();
    mount(fake({ status: 'no-folder', link: LINK }), { kind: 'local' });
    expect(screen.queryByRole('button', { name: 'Connect…' })).toBeNull();
  });
});

describe('the invite', () => {
  it('names the folder and offers one click, with no profiles line for an empty project', async () => {
    mount(fake(), { known: KNOWN });
    expect(
      await screen.findByText(
        "Use the team's shared folder “team-shared” for this project's people?",
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/profile\(s\) move there/)).toBeNull();
  });

  it('adds how many own profiles move there', async () => {
    mount(fake(), { known: KNOWN, profiles: 3 });
    expect(await screen.findByText(/Its 3 profile\(s\) move there\./)).toBeTruthy();
  });

  it('Use the shared folder calls setUp with the known folder and its remembered path', async () => {
    const shared = fake();
    mount(shared, { known: KNOWN });
    fireEvent.click(await screen.findByRole('button', { name: 'Use the shared folder' }));
    await waitFor(() =>
      expect(shared.setUp).toHaveBeenCalledWith(
        { status: 'known', id: 'team' },
        '../../shared',
      ),
    );
  });

  it('turns a folder that is no longer there into the choice in Settings', async () => {
    const shared = fake();
    shared.setUp.mockResolvedValue({ ok: false, error: 'no-folder' });
    mount(shared, { known: KNOWN });
    fireEvent.click(await screen.findByRole('button', { name: 'Use the shared folder' }));
    await waitFor(() => expect(sharedSettingsRequest.value).toBe(1));
  });

  it('Not now records the project on this device and hides the invite', async () => {
    mount(fake(), { known: KNOWN });
    fireEvent.click(await screen.findByRole('button', { name: 'Not now' }));
    expect(readNotNow()).toEqual(['proj-a']);
    expect(screen.queryByRole('button', { name: 'Use the shared folder' })).toBeNull();
  });

  it('is not shown without a known folder, with a declaration, or after "Not now"', async () => {
    mount(fake(), { known: [] });
    await Promise.resolve();
    expect(screen.queryByRole('button', { name: 'Use the shared folder' })).toBeNull();
    cleanup();
    mount(fake({ link: LINK, status: 'connected' }), { known: KNOWN });
    await Promise.resolve();
    expect(screen.queryByRole('button', { name: 'Use the shared folder' })).toBeNull();
    cleanup();
    localStorage.clear();
    const notNow = (await import('../../src/store/sharedInvite')).rememberNotNow;
    notNow('proj-a');
    mount(fake(), { known: KNOWN });
    await Promise.resolve();
    expect(screen.queryByRole('button', { name: 'Use the shared folder' })).toBeNull();
  });

  it('does not offer the folder the person just stopped using, and reads the known list again', async () => {
    const shared = fake({ link: LINK, status: 'connected' });
    const known = vi.fn(async () => KNOWN);
    mount(shared, { folders: { known } });
    await waitFor(() => expect(known).toHaveBeenCalledTimes(1));
    shared.link.value = null;
    shared.status.value = 'none';
    await waitFor(() => expect(known).toHaveBeenCalledTimes(2));
    await Promise.resolve();
    expect(screen.queryByRole('button', { name: 'Use the shared folder' })).toBeNull();
  });

  it('gives way to the not-connected notice', async () => {
    mount(fake({ status: 'no-folder', link: LINK }), { known: KNOWN });
    await Promise.resolve();
    expect(screen.getByRole('button', { name: 'Connect…' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Use the shared folder' })).toBeNull();
  });
});
