import { signal, type Signal } from '@preact/signals';
import { cleanup, render, screen, waitFor, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../src/i18n';
import type { Person, SharedLink } from '../../src/model';
import { SHARED_FORMAT_VERSION, SHARED_LINK_FORMAT } from '../../src/model';
import type { PickSharedFolderResult } from '../../src/storage/sharedFolders';
import { locale } from '../../src/store/settings';
import type {
  MovePreview,
  SharedFolder,
  SharedOutcome,
  SharedStatus,
} from '../../src/store/sharedFolder';
import { EditorContext } from '../../src/ui/EditorContext';
import { sampleProject } from '../model/fixtures';
import { createHarness } from './harness';
import { SettingsDialog } from '../../src/ui/SettingsDialog';
import { SharedFolderSettings } from '../../src/ui/SharedFolderSettings';

// Settings › Shared folder (stage #4378, SF4, decisions 31 and 32), over a fake `session.shared`.

beforeEach(() => {
  locale.value = 'en-US';
});
afterEach(() => {
  cleanup();
  locale.value = 'en-US';
});

const HANDLE = { name: 'team-shared' } as never;
const link = (path = '../../shared'): SharedLink => ({
  format: SHARED_LINK_FORMAT,
  formatVersion: SHARED_FORMAT_VERSION,
  id: 'team',
  path,
});
const preview = (over: Partial<MovePreview> = {}): MovePreview => ({
  folderName: 'team-shared',
  copy: 3,
  update: 0,
  drop: 0,
  path: null,
  ...over,
});
const OK: SharedOutcome = { ok: true, moved: 3 };

interface Fake extends SharedFolder {
  readonly link: Signal<SharedLink | null>;
  readonly status: Signal<SharedStatus>;
  readonly folderName: Signal<string | null>;
  readonly linkErrors: Signal<readonly string[]>;
  readonly ownCount: Signal<number>;
  readonly supported: ReturnType<typeof vi.fn<() => boolean>>;
  readonly pick: ReturnType<typeof vi.fn<() => Promise<PickSharedFolderResult>>>;
  readonly preview: ReturnType<typeof vi.fn<() => Promise<MovePreview | null>>>;
  readonly setUp: ReturnType<typeof vi.fn<() => Promise<SharedOutcome>>>;
  readonly connect: ReturnType<typeof vi.fn<() => Promise<SharedOutcome>>>;
  readonly allow: ReturnType<typeof vi.fn<() => Promise<SharedOutcome>>>;
  readonly setPath: ReturnType<typeof vi.fn<() => Promise<SharedOutcome>>>;
  readonly moveOwn: ReturnType<typeof vi.fn<() => Promise<SharedOutcome>>>;
  readonly stopUsing: ReturnType<typeof vi.fn<() => Promise<SharedOutcome>>>;
}

function fake(
  state: {
    status?: SharedStatus;
    link?: SharedLink | null;
    folder?: string | null;
    errors?: readonly string[];
    own?: number;
  } = {},
): Fake {
  const status = signal<SharedStatus>(state.status ?? 'none');
  const declared = signal<SharedLink | null>(
    state.link === undefined
      ? status.value === 'none' || status.value === 'invalid'
        ? null
        : link()
      : state.link,
  );
  const shared = {
    link: declared,
    status,
    folderName: signal(
      state.folder ?? (status.value === 'connected' ? 'team-shared' : null),
    ),
    linkErrors: signal<readonly string[]>(state.errors ?? []),
    ownCount: signal(state.own ?? 0),
    using: () => declared.value !== null,
    supported: vi.fn(() => true),
    pick: vi.fn(async (): Promise<PickSharedFolderResult> => ({ status: 'cancelled' })),
    preview: vi.fn(async (): Promise<MovePreview | null> => preview()),
    setUp: vi.fn(async (): Promise<SharedOutcome> => OK),
    connect: vi.fn(async (): Promise<SharedOutcome> => OK),
    allow: vi.fn(async (): Promise<SharedOutcome> => OK),
    setPath: vi.fn(async (): Promise<SharedOutcome> => ({ ok: true })),
    moveOwn: vi.fn(async (): Promise<SharedOutcome> => OK),
    stopUsing: vi.fn(async (): Promise<SharedOutcome> => ({ ok: true })),
    refresh: vi.fn(async () => undefined),
    settled: vi.fn(async () => undefined),
  };
  return shared as unknown as Fake;
}

const people = (n: number) => ({
  list: signal(Array.from({ length: n }, (_, i) => ({ id: `P${i}` }) as Person)),
});

function mount(
  shared: Fake,
  props: { teamPeople?: number; focusHeading?: boolean } = {},
) {
  return render(
    <SharedFolderSettings
      shared={shared}
      people={people(props.teamPeople ?? 4)}
      focusHeading={props.focusHeading ?? false}
    />,
  );
}

const root = () => screen.getByRole('region', { name: t('shared.title') });
const button = (name: string) => within(root()).getByRole('button', { name });
const pathField = () =>
  within(root()).getByLabelText(t('shared.path')) as HTMLInputElement;

async function choose(shared: Fake, result: PickSharedFolderResult, p = preview()) {
  if (!document.querySelector('[data-shared-status]')) mount(shared);
  shared.pick.mockResolvedValueOnce(result);
  shared.preview.mockResolvedValueOnce(p);
  const user = userEvent.setup();
  await user.click(button(t('shared.choose')));
  return user;
}

const EMPTY: PickSharedFolderResult = { status: 'empty', handle: HANDLE };
const SHARED: PickSharedFolderResult = { status: 'shared', id: 'team', handle: HANDLE };

describe('no declaration', () => {
  it('offers the shared folder and carries the status', () => {
    mount(fake());
    expect(root().getAttribute('data-shared-status')).toBe('none');
    expect(within(root()).getByText(t('shared.intro'))).toBeTruthy();
    expect(button(t('shared.choose'))).toBeTruthy();
  });

  it('without showDirectoryPicker says the browser cannot open folders', () => {
    const shared = fake();
    shared.supported.mockReturnValue(false);
    mount(shared);
    expect(within(root()).getByText(t('shared.unsupported'))).toBeTruthy();
    expect(within(root()).queryByRole('button', { name: t('shared.choose') })).toBeNull();
  });

  it('a cancelled picker changes nothing', async () => {
    const shared = fake();
    await choose(shared, { status: 'cancelled' });
    expect(shared.preview).not.toHaveBeenCalled();
    expect(within(root()).queryByText(t('shared.use'))).toBeNull();
    expect(shared.setUp).not.toHaveBeenCalled();
  });

  it.each([
    [{ status: 'project' } as const, 'shared.refuse.project'],
    [{ status: 'inside-project' } as const, 'shared.refuse.insideProject'],
  ] as const)('refuses %j inline', async (result, key) => {
    await choose(fake(), result);
    expect(within(root()).getByText(t(key))).toBeTruthy();
    expect(within(root()).queryByRole('button', { name: t('shared.use') })).toBeNull();
  });

  it('refuses an invalid marker with its errors', async () => {
    await choose(fake(), { status: 'invalid-marker', errors: ['id: required'] });
    expect(
      within(root()).getByText(
        t('shared.refuse.invalidMarker', { errors: 'id: required' }),
      ),
    ).toBeTruthy();
  });

  it('an empty folder: confirms with the name, the new-folder line, the default path and the move', async () => {
    const shared = fake();
    const user = await choose(shared, EMPTY);
    expect(shared.preview).toHaveBeenCalledWith(EMPTY);
    expect(
      within(root()).getByText(t('shared.chosenFolder', { folder: 'team-shared' })),
    ).toBeTruthy();
    expect(within(root()).getByText(t('shared.becomesShared'))).toBeTruthy();
    expect(pathField().value).toBe('../../shared');
    expect(within(root()).getByText(t('shared.moveSummary', { count: 3 }))).toBeTruthy();
    expect(within(root()).queryByText(/older than the team/)).toBeNull();
    await user.click(button(t('shared.use')));
    expect(shared.setUp).toHaveBeenCalledWith(EMPTY, '../../shared');
    await waitFor(() =>
      expect(within(root()).getByText(t('shared.moved', { count: 3 }))).toBeTruthy(),
    );
  });

  it('an existing folder does not claim to become shared and shows the remembered path', async () => {
    const shared = fake();
    await choose(shared, SHARED, preview({ path: '../team/shared', update: 2, drop: 1 }));
    expect(within(root()).queryByText(t('shared.becomesShared'))).toBeNull();
    expect(pathField().value).toBe('../team/shared');
    expect(within(root()).getByText(t('shared.moveSummary', { count: 5 }))).toBeTruthy();
    expect(
      within(root()).getByText(t('shared.moveUpdates', { updated: 2 })),
    ).toBeTruthy();
    expect(within(root()).getByText(t('shared.moveDrops', { dropped: 1 }))).toBeTruthy();
  });

  it('with no own profiles there is no summary line', async () => {
    await choose(fake(), SHARED, preview({ copy: 0 }));
    expect(within(root()).queryByText(/profile\(s\) move/)).toBeNull();
    expect(button(t('shared.use'))).toBeTruthy();
  });

  it('an invalid path says why and disables Use this folder', async () => {
    const shared = fake();
    const user = await choose(shared, EMPTY);
    await user.clear(pathField());
    await user.type(pathField(), '/etc/shared');
    expect(within(root()).getByText(t('shared.pathInvalid'))).toBeTruthy();
    expect((button(t('shared.use')) as HTMLButtonElement).disabled).toBe(true);
    await user.clear(pathField());
    await user.type(pathField(), '../people/');
    expect((button(t('shared.use')) as HTMLButtonElement).disabled).toBe(false);
    await user.click(button(t('shared.use')));
    expect(shared.setUp).toHaveBeenCalledWith(EMPTY, '../people/');
  });

  it('Cancel closes the confirmation without writing', async () => {
    const shared = fake();
    const user = await choose(shared, EMPTY);
    await user.click(button(t('common.cancel')));
    expect(within(root()).queryByRole('button', { name: t('shared.use') })).toBeNull();
    expect(button(t('shared.choose'))).toBeTruthy();
    expect(shared.setUp).not.toHaveBeenCalled();
  });

  it.each([
    ['move-failed', 'shared.error.moveFailed'],
    ['link-failed', 'shared.error.linkFailed'],
    ['marker-failed', 'shared.error.markerFailed'],
  ] as const)(
    'a %s outcome is reported and the confirmation stays',
    async (error, key) => {
      const shared = fake();
      shared.setUp.mockResolvedValueOnce({ ok: false, error });
      const user = await choose(shared, EMPTY);
      await user.click(button(t('shared.use')));
      await waitFor(() => expect(within(root()).getByText(t(key))).toBeTruthy());
      expect(button(t('shared.use'))).toBeTruthy();
    },
  );

  it('a folder that cannot be read for the preview is refused', async () => {
    const shared = fake();
    shared.pick.mockResolvedValueOnce(SHARED);
    shared.preview.mockResolvedValueOnce(null);
    mount(shared);
    await userEvent.setup().click(button(t('shared.choose')));
    await waitFor(() =>
      expect(within(root()).getByText(t('shared.error.failed'))).toBeTruthy(),
    );
  });
});

describe('review fixes', () => {
  it('a picker or preview that rejects shows the failure note instead of an unhandled rejection', async () => {
    const shared = fake();
    shared.pick.mockRejectedValueOnce(new Error('boom'));
    mount(shared);
    await userEvent.setup().click(button(t('shared.choose')));
    await waitFor(() =>
      expect(within(root()).getByText(t('shared.error.failed'))).toBeTruthy(),
    );
    expect((button(t('shared.choose')) as HTMLButtonElement).disabled).toBe(false);
  });

  it('a setUp that rejects frees Use this folder again', async () => {
    const shared = fake();
    shared.setUp.mockRejectedValueOnce(new Error('boom'));
    const user = await choose(shared, EMPTY);
    await user.click(button(t('shared.use')));
    await waitFor(() =>
      expect(within(root()).getByText(t('shared.error.failed'))).toBeTruthy(),
    );
    expect((button(t('shared.use')) as HTMLButtonElement).disabled).toBe(false);
  });

  it('Choose shared folder… is disabled while the picker is open', async () => {
    const shared = fake();
    let release: (r: PickSharedFolderResult) => void = () => undefined;
    shared.pick.mockReturnValueOnce(new Promise((resolve) => (release = resolve)));
    mount(shared);
    await userEvent.setup().click(button(t('shared.choose')));
    expect((button(t('shared.choose')) as HTMLButtonElement).disabled).toBe(true);
    release({ status: 'cancelled' });
    await waitFor(() =>
      expect((button(t('shared.choose')) as HTMLButtonElement).disabled).toBe(false),
    );
  });

  it('a move of nothing shows no "0 profiles moved" note', async () => {
    const shared = fake();
    shared.setUp.mockResolvedValueOnce({ ok: true, moved: 0 });
    const user = await choose(shared, EMPTY, preview({ copy: 0 }));
    await user.click(button(t('shared.use')));
    await waitFor(() => expect(shared.setUp).toHaveBeenCalled());
    expect(within(root()).queryByText(/0 profiles/)).toBeNull();
  });

  it('Save path ignores a change the normalization would undo (a trailing slash)', async () => {
    mount(fake({ status: 'connected' }));
    const user = userEvent.setup();
    await user.type(pathField(), '/');
    expect((button(t('shared.savePath')) as HTMLButtonElement).disabled).toBe(true);
  });

  it('without showDirectoryPicker Connect… is replaced by the unsupported line', () => {
    const shared = fake({ status: 'no-folder' });
    shared.supported.mockReturnValue(false);
    mount(shared);
    expect(
      within(root()).queryByRole('button', { name: t('shared.connect') }),
    ).toBeNull();
    expect(within(root()).getByText(t('shared.unsupported'))).toBeTruthy();
  });
});

describe('with a declaration', () => {
  it('connected: the folder, the number of profiles, the path and the status', () => {
    mount(fake({ status: 'connected' }), { teamPeople: 4 });
    expect(root().getAttribute('data-shared-status')).toBe('connected');
    expect(
      within(root()).getByText(
        t('shared.connected', { folder: 'team-shared', count: 4 }),
      ),
    ).toBeTruthy();
    expect(pathField().value).toBe('../../shared');
    expect(
      within(root()).queryByRole('button', { name: t('shared.connect') }),
    ).toBeNull();
    expect(within(root()).queryByRole('button', { name: t('shared.allow') })).toBeNull();
  });

  it('Save path is only enabled for a changed valid path and calls setPath', async () => {
    const shared = fake({ status: 'connected' });
    mount(shared);
    const user = userEvent.setup();
    expect((button(t('shared.savePath')) as HTMLButtonElement).disabled).toBe(true);
    await user.clear(pathField());
    await user.type(pathField(), 'bad');
    expect(within(root()).getByText(t('shared.pathInvalid'))).toBeTruthy();
    expect((button(t('shared.savePath')) as HTMLButtonElement).disabled).toBe(true);
    await user.clear(pathField());
    await user.type(pathField(), '../../team');
    await user.click(button(t('shared.savePath')));
    expect(shared.setPath).toHaveBeenCalledWith('../../team');
    await waitFor(() =>
      expect(within(root()).getByText(t('shared.pathSaved'))).toBeTruthy(),
    );
  });

  it('no-folder: says so and Connect… opens the picker flow', async () => {
    const shared = fake({ status: 'no-folder' });
    mount(shared);
    expect(root().getAttribute('data-shared-status')).toBe('no-folder');
    expect(within(root()).getByText(t('shared.noFolder'))).toBeTruthy();
    await userEvent.setup().click(button(t('shared.connect')));
    expect(shared.connect).toHaveBeenCalledTimes(1);
  });

  it('permission: Allow access', async () => {
    const shared = fake({ status: 'permission' });
    mount(shared);
    expect(root().getAttribute('data-shared-status')).toBe('permission');
    expect(within(root()).getByText(t('shared.permission'))).toBeTruthy();
    await userEvent.setup().click(button(t('shared.allow')));
    expect(shared.allow).toHaveBeenCalledTimes(1);
  });

  it('allow refused keeps the line and says access was not granted', async () => {
    const shared = fake({ status: 'permission' });
    shared.allow.mockResolvedValueOnce({ ok: false, error: 'permission' });
    mount(shared);
    await userEvent.setup().click(button(t('shared.allow')));
    await waitFor(() =>
      expect(within(root()).getByText(t('shared.error.permission'))).toBeTruthy(),
    );
  });

  it('wrong-folder: Connect…, and a wrong choice says this is not the shared folder', async () => {
    const shared = fake({ status: 'wrong-folder' });
    shared.connect.mockResolvedValueOnce({ ok: false, error: 'wrong-folder' });
    mount(shared);
    expect(root().getAttribute('data-shared-status')).toBe('wrong-folder');
    expect(within(root()).getByText(t('shared.wrongFolder'))).toBeTruthy();
    await userEvent.setup().click(button(t('shared.connect')));
    await waitFor(() =>
      expect(within(root()).getByText(t('shared.wrongPick'))).toBeTruthy(),
    );
  });

  it('a cancelled picker in Connect… is silent', async () => {
    const shared = fake({ status: 'no-folder' });
    shared.connect.mockResolvedValueOnce({ ok: false, error: 'cancelled' });
    mount(shared);
    await userEvent.setup().click(button(t('shared.connect')));
    await waitFor(() => expect(shared.connect).toHaveBeenCalled());
    expect(within(root()).queryByRole('alert')).toBeNull();
  });

  it('leftover own profiles while connected: the line and Move to the shared folder', async () => {
    const shared = fake({ status: 'connected', own: 2 });
    mount(shared);
    expect(within(root()).getByText(t('shared.leftover', { count: 2 }))).toBeTruthy();
    await userEvent.setup().click(button(t('shared.moveOwn')));
    expect(shared.moveOwn).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(within(root()).getByText(t('shared.moved', { count: 3 }))).toBeTruthy(),
    );
  });

  it('a failed leftover move is reported', async () => {
    const shared = fake({ status: 'connected', own: 2 });
    shared.moveOwn.mockResolvedValueOnce({ ok: false, error: 'move-failed' });
    mount(shared);
    await userEvent.setup().click(button(t('shared.moveOwn')));
    await waitFor(() =>
      expect(within(root()).getByText(t('shared.error.moveFailed'))).toBeTruthy(),
    );
  });

  it('no leftover line without leftovers or while not connected', () => {
    mount(fake({ status: 'connected', own: 0 }));
    expect(within(root()).queryByText(/still in this project/)).toBeNull();
    cleanup();
    mount(fake({ status: 'no-folder', own: 0 }));
    expect(
      within(root()).queryByRole('button', { name: t('shared.moveOwn') }),
    ).toBeNull();
  });

  it('Stop using asks first, says nothing is copied back, and only then calls stopUsing', async () => {
    const shared = fake({ status: 'connected' });
    mount(shared);
    const user = userEvent.setup();
    await user.click(button(t('shared.stop')));
    const dialog = screen.getByRole('alertdialog');
    expect(within(dialog).getByText(t('shared.stopBody'))).toBeTruthy();
    expect(shared.stopUsing).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: t('common.cancel') }));
    expect(shared.stopUsing).not.toHaveBeenCalled();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    await user.click(button(t('shared.stop')));
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', {
        name: t('shared.stopConfirm'),
      }),
    );
    expect(shared.stopUsing).toHaveBeenCalledTimes(1);
  });

  it('a failed stop is reported', async () => {
    const shared = fake({ status: 'connected' });
    shared.stopUsing.mockResolvedValueOnce({ ok: false, error: 'link-failed' });
    mount(shared);
    const user = userEvent.setup();
    await user.click(button(t('shared.stop')));
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', {
        name: t('shared.stopConfirm'),
      }),
    );
    await waitFor(() =>
      expect(within(root()).getByText(t('shared.error.linkFailed'))).toBeTruthy(),
    );
  });
});

describe('an invalid shared.json', () => {
  it('shows its errors and Choose shared folder… to rewrite it', async () => {
    const shared = fake({ status: 'invalid', errors: ['path: required', 'id: bad'] });
    mount(shared);
    expect(root().getAttribute('data-shared-status')).toBe('invalid');
    expect(
      within(root()).getByText(
        t('shared.invalid', { errors: 'path: required; id: bad' }),
      ),
    ).toBeTruthy();
    const user = await choose(shared, EMPTY);
    await user.click(button(t('shared.use')));
    expect(shared.setUp).toHaveBeenCalledWith(EMPTY, '../../shared');
  });
});

describe('in each language', () => {
  it.each([
    ['en-US', 'Shared folder', 'Choose shared folder…'],
    ['pt-BR', 'Pasta compartilhada', 'Escolher pasta compartilhada…'],
  ] as const)('%s', async (lang, title, choice) => {
    locale.value = lang;
    mount(fake());
    expect(root().querySelector('h3')?.textContent).toBe(title);
    expect(t('shared.choose')).toBe(choice);
    expect(button(choice)).toBeTruthy();
  });

  it.each([
    ['en-US', 'Path from the project', 'Use this folder', 'Connect…', 'Allow access'],
    [
      'pt-BR',
      'Caminho a partir do projeto',
      'Usar esta pasta',
      'Conectar…',
      'Permitir acesso',
    ],
  ] as const)('%s labels', (lang, path, use, connect, allow) => {
    locale.value = lang;
    expect(t('shared.path')).toBe(path);
    expect(t('shared.use')).toBe(use);
    expect(t('shared.connect')).toBe(connect);
    expect(t('shared.allow')).toBe(allow);
  });

  it('pt-BR move and stop labels', () => {
    locale.value = 'pt-BR';
    // pt-BR kept: locale test of the Shared folder section's pt-BR labels (src/i18n/pt-BR.ts)
    expect(t('shared.moveOwn')).toBe('Mover para a pasta compartilhada');
    expect(t('shared.stop')).toBe('Parar de usar a pasta compartilhada…');
  });
});

describe('the section in Settings (decision 31)', () => {
  const open = (shared?: Fake, section?: 'shared') => {
    const harness = createHarness(sampleProject());
    return render(
      <EditorContext.Provider value={harness.context}>
        <SettingsDialog
          onClose={vi.fn()}
          onShowShortcuts={vi.fn()}
          project={harness.project()}
          {...(shared ? { shared, people: people(1) } : {})}
          {...(section ? { section } : {})}
        />
      </EditorContext.Provider>,
    );
  };

  it('is hidden without a shared folder (a local or read-only project)', () => {
    open();
    expect(screen.queryByRole('region', { name: t('shared.title') })).toBeNull();
  });

  it('shows after the reading direction when there is one', () => {
    open(fake());
    const sections = [...document.querySelectorAll('section.repos')];
    const direction = sections.findIndex(
      (s) => s.querySelector('h3')?.textContent === t('direction.title'),
    );
    expect(direction).toBeGreaterThanOrEqual(0);
    expect(sections[direction + 1]).toBe(root());
  });

  it('opened at section shared focuses the heading', () => {
    open(fake(), 'shared');
    expect(document.activeElement).toBe(root().querySelector('h3'));
  });
});
