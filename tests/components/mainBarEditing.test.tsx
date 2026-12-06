import { act, cleanup, render, screen } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { signal } from '@preact/signals';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { EditorScreen } from '../../src/app/Editor';
import type { OpenProject } from '../../src/app/controller';
import { EditorMainBar } from '../../src/app/EditorMainBar';
import type { EditorDialogs } from '../../src/app/useEditorDialogs';
import type { ProjectCommands } from '../../src/app/useProjectCommands';
import { t } from '../../src/i18n';
import { createFolderStorage } from '../../src/storage/folder';
import { createDisplayImages } from '../../src/store/displayImages';
import { createEditorUi } from '../../src/store/ui';
import { openSession } from '../../src/store/session';
import { locale } from '../../src/store/settings';
import { EditorContext, createEditorContextValue } from '../../src/ui/EditorContext';
import { installFakeCanvas } from '../canvas/harness';
import { emptyProject, sampleProject } from '../model/fixtures';
import { viewProject } from '../support/viewDrawingFixtures';
import { MemoryDirectory } from '../storage/memoryFs';
import { createHarness, type Harness } from './harness';

vi.mock('../../src/app/controller', async () => {
  const { signal: sig } = await import('@preact/signals');
  return {
    buildExport: vi.fn(),
    closeProject: vi.fn(),
    markExported: vi.fn(),
    openProject: sig(null),
  };
});

beforeEach(() => {
  locale.value = 'en-US';
});
afterEach(cleanup);

function fakeDialogs(): EditorDialogs {
  return {
    current: null,
    slot: null,
    exportButton: { current: null },
    show: vi.fn(),
    close: vi.fn(),
    requestDeleteImage: vi.fn(),
    requestDeleteMarking: vi.fn(),
    requestDeleteArrow: vi.fn(),
    requestDeleteItems: vi.fn(),
  };
}

function mountBar(harness: Harness) {
  render(
    <EditorContext.Provider value={harness.context}>
      <EditorMainBar
        busy={false}
        onAdd={vi.fn()}
        dialogs={fakeDialogs()}
        commands={
          { exportProject: vi.fn(), closeProject: vi.fn() } as unknown as ProjectCommands
        }
      />
    </EditorContext.Provider>,
  );
}

const button = (key: Parameters<typeof t>[0]) =>
  screen.queryByRole('button', { name: t(key) });

describe('the main bar: View | Edit', () => {
  it('an opened project is in View: the editing tools are absent, Comment and History stay', () => {
    const harness = createHarness(sampleProject(), false, { editing: false });
    mountBar(harness);
    expect(createEditorUi().editing.value).toBe(false);
    expect(button('editor.view')?.getAttribute('aria-pressed')).toBe('true');
    expect(button('editor.edit')?.getAttribute('aria-pressed')).toBe('false');
    expect(button('editor.modeNavigate')).toBeNull();
    expect(button('editor.modeDraw')).toBeNull();
    expect(button('editor.addImages')).toBeNull();
    expect(button('container.new')).toBeNull();
    expect(button('comments.add')).not.toBeNull();
    expect(button('editor.undo')).not.toBeNull();
    expect(button('editor.redo')).not.toBeNull();
  });

  it('Edit shows the tools; back to View the mode is Navigate again', async () => {
    const harness = createHarness(sampleProject(), false, { editing: false });
    mountBar(harness);
    const user = userEvent.setup();
    await user.click(button('editor.edit')!);
    expect(harness.ui.editing.value).toBe(true);
    expect(button('editor.edit')?.getAttribute('aria-pressed')).toBe('true');
    expect(button('editor.modeNavigate')).not.toBeNull();
    expect(button('editor.addImages')).not.toBeNull();
    expect(button('container.new')).not.toBeNull();
    await user.click(button('editor.modeDraw')!);
    expect(harness.ui.mode.value).toBe('draw');
    await user.click(button('editor.view')!);
    expect(harness.ui.editing.value).toBe(false);
    expect(harness.ui.mode.value).toBe('navigate');
    expect(button('editor.modeDraw')).toBeNull();
  });

  it('a read-only project cannot enter Edit (disabled, with its tooltip)', () => {
    const harness = createHarness(sampleProject(), true, { editing: false });
    mountBar(harness);
    const edit = button('editor.edit') as HTMLButtonElement;
    expect(edit.disabled).toBe(true);
    expect(button('editor.view')?.getAttribute('aria-pressed')).toBe('true');
    expect(document.body.textContent).toContain(t('editor.editLocked'));
  });

  it('a second editor (another opening) is born in View', () => {
    const first = createEditorUi();
    first.editing.value = true;
    expect(createEditorUi().editing.value).toBe(false);
  });
});

describe('the main bar: person button', () => {
  it('sits before Help and Settings', () => {
    const harness = createHarness(sampleProject());
    mountBar(harness);
    const names = screen
      .getAllByRole('button')
      .map((b) => b.getAttribute('aria-label') ?? '');
    const person = names.indexOf(t('person.who'));
    expect(person).toBeGreaterThan(-1);
    expect(person).toBeLessThan(names.indexOf(t('help.open')));
    expect(names.indexOf(t('help.open'))).toBeLessThan(
      names.indexOf(t('settings.title')),
    );
  });
});

describe('the empty canvas', () => {
  beforeAll(() => {
    installFakeCanvas();
    vi.stubGlobal('requestAnimationFrame', () => 0);
    vi.stubGlobal('cancelAnimationFrame', () => undefined);
  });
  afterAll(() => {
    vi.unstubAllGlobals();
  });

  it('says to choose Edit in View, and keeps the add-photos text in Edit', async () => {
    const session = openSession({
      storage: createFolderStorage(new MemoryDirectory('empty'), { copyId: 'empty' }),
      project: emptyProject(),
      readOnly: false,
      prepareImage: () => Promise.reject(new Error('images are not used here')),
      now: () => '2026-10-02T12:00:00.000Z',
    });
    const open: OpenProject = {
      kind: 'folder',
      session,
      display: createDisplayImages<ImageBitmap>(() => new Promise(() => undefined)),
      localId: null,
      unexported: signal(false),
    };
    const context = createEditorContextValue(open);
    render(
      <EditorContext.Provider value={context}>
        <EditorScreen />
      </EditorContext.Provider>,
    );
    expect(screen.getByText('No images yet. Choose Edit to add photos.')).not.toBeNull();
    await act(async () => {
      context.ui.editing.value = true;
    });
    expect(screen.getByText(t('editor.emptyCanvas'))).not.toBeNull();
  }, 30_000);
});

describe('the main bar: the drawing view button (stage #4347, decision 18)', () => {
  const names = () =>
    screen.getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? '');

  it('sits right after Redo, in View and in Edit, and is absent without a declared axis', () => {
    for (const editing of [false, true]) {
      const harness = createHarness(viewProject(), false, { editing });
      mountBar(harness);
      const all = names();
      const redo = all.indexOf(t('editor.redo'));
      expect(redo).toBeGreaterThan(-1);
      expect(all[redo + 1]).toMatch(/^Drawing:/);
      cleanup();
    }
    mountBar(createHarness(sampleProject()));
    expect(names().some((n) => n.startsWith('Drawing:'))).toBe(false);
  });

  it('shows with the store locked (read-only)', () => {
    mountBar(createHarness(viewProject(), true, { editing: false }));
    expect(names().some((n) => n.startsWith('Drawing:'))).toBe(true);
  });
});
