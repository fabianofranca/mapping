import { act, cleanup, render } from '@testing-library/preact';
import { signal } from '@preact/signals';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { EditorScreen } from '../../src/app/Editor';
import { removeContainer } from '../../src/model';
import { createDisplayImages } from '../../src/store/displayImages';
import { locale } from '../../src/store/settings';
import { EditorContext, createEditorContextValue } from '../../src/ui/EditorContext';
import { installFakeCanvas } from '../canvas/harness';
import { sampleProject } from '../model/fixtures';
import { propose } from '../model/proposalFixtures';
import { openHarness } from '../store/proposalHarness';

// The empty-canvas message in the review of a proposal that deletes every container.

beforeAll(() => {
  locale.value = 'en-US';
  installFakeCanvas();
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.stubGlobal('cancelAnimationFrame', () => undefined);
});
afterAll(() => vi.unstubAllGlobals());
afterEach(cleanup);

describe('the empty-canvas message in the review', () => {
  it('stays away while the removed containers are drawn, and shows in After', async () => {
    const base = sampleProject();
    const after = base.containers.reduce((p, c) => removeContainer(p, c.id), base);
    const { session } = await openHarness({
      project: base,
      proposals: [propose(base, after)],
    });
    const context = createEditorContextValue({
      kind: 'folder',
      session,
      display: createDisplayImages<ImageBitmap>(() => new Promise(() => undefined)),
      localId: null,
      unexported: signal(false),
    });
    const view = render(
      <EditorContext.Provider value={context}>
        <EditorScreen />
      </EditorContext.Provider>,
    );
    const shows = () => view.container.querySelector('.canvas-empty') !== null;
    await act(async () => {
      expect(context.review.open('P1').ok).toBe(true);
    });
    expect(context.review.view.value).toBe('both');
    expect(shows()).toBe(false);
    await act(async () => {
      context.review.setView('after');
    });
    expect(shows()).toBe(true);
    await act(async () => {
      context.review.setView('before');
    });
    expect(shows()).toBe(false);
  }, 30_000);
});
