import { act, cleanup, render } from '@testing-library/preact';
import { signal } from '@preact/signals';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { EditorScreen } from '../../src/app/Editor';
import type { OpenProject } from '../../src/app/controller';
import { addContainer, createArrow, createMarking, type Project } from '../../src/model';
import { createFolderStorage } from '../../src/storage/folder';
import { createDisplayImages } from '../../src/store/displayImages';
import { openSession } from '../../src/store/session';
import { locale } from '../../src/store/settings';
import { EditorContext, createEditorContextValue } from '../../src/ui/EditorContext';
import { installFakeCanvas } from '../canvas/harness';
import { emptyProject } from '../model/fixtures';
import { MemoryDirectory } from '../storage/memoryFs';

// Stage #5789, decisions 20 and 54: the empty-canvas message leaves when the page has content.

beforeAll(() => {
  locale.value = 'en-US';
  installFakeCanvas();
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.stubGlobal('cancelAnimationFrame', () => undefined);
});
afterAll(() => vi.unstubAllGlobals());
afterEach(cleanup);

function note(p: Project, id: string, x = 0): Project {
  return createMarking(p, {
    id,
    containerId: null,
    rect: { x, y: 0, width: 100, height: 100 },
  });
}

function mount(project: Project) {
  const session = openSession({
    storage: createFolderStorage(new MemoryDirectory('empty'), { copyId: 'empty' }),
    project,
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
  const view = render(
    <EditorContext.Provider value={context}>
      <EditorScreen />
    </EditorContext.Provider>,
  );
  return {
    session,
    context,
    shows: () => view.container.querySelector('.canvas-empty') !== null,
  };
}

describe('the empty-canvas message', () => {
  it('shows in an empty project, in Edit and in View', async () => {
    const h = mount(emptyProject());
    expect(h.shows()).toBe(true);
    await act(async () => {
      h.context.ui.editing.value = true;
    });
    expect(h.shows()).toBe(true);
  }, 30_000);

  it('leaves with a loose note', () => {
    expect(mount(note(emptyProject(), 'M1')).shows()).toBe(false);
  }, 30_000);

  it('leaves with an arrow (between two loose notes)', () => {
    const p = note(note(emptyProject(), 'M1'), 'M2', 500);
    const h = mount(createArrow(p, { id: 'R1', from: 'M1', to: 'M2' }));
    expect(h.shows()).toBe(false);
  }, 30_000);

  it('leaves with a container', () => {
    const p = addContainer(emptyProject(), {
      id: 'I1',
      file: 'images/a.jpg',
      width: 100,
      height: 100,
    });
    expect(mount(p).shows()).toBe(false);
  }, 30_000);

  it('comes back when the last item is deleted, and follows Undo', async () => {
    const h = mount(emptyProject());
    let id = '';
    await act(async () => {
      const made = h.session.actions.createMarking(null, {
        x: 0,
        y: 0,
        width: 50,
        height: 50,
      });
      if (made.ok) id = made.value;
    });
    expect(h.shows()).toBe(false);
    await act(async () => {
      h.session.actions.removeMarking(id);
    });
    expect(h.shows()).toBe(true);
    await act(async () => {
      h.session.store.undo();
    });
    expect(h.shows()).toBe(false);
  }, 30_000);

  it('does not show on an empty second page of a project with containers', async () => {
    const p = addContainer(emptyProject(), {
      id: 'I1',
      file: 'images/a.jpg',
      width: 100,
      height: 100,
    });
    const h = mount(p);
    await act(async () => {
      const made = h.session.actions.addPage('Two');
      if (made.ok) h.session.page.open(made.value);
    });
    expect(h.session.page.id.value).not.toBe('PG1');
    expect(h.shows()).toBe(false);
  }, 30_000);

  it('shows on an empty second page of a project with only loose notes', async () => {
    const h = mount(note(emptyProject(), 'M1'));
    await act(async () => {
      const made = h.session.actions.addPage('Two');
      if (made.ok) h.session.page.open(made.value);
    });
    expect(h.shows()).toBe(true);
  }, 30_000);
});
