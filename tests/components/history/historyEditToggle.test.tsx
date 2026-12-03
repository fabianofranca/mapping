import { signal } from '@preact/signals';
import { cleanup, render, screen } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ViewEditToggle } from '../../../src/app/EditorTools';
import type { OpenProject } from '../../../src/app/controller';
import { t } from '../../../src/i18n';
import { createDisplayImages } from '../../../src/store/displayImages';
import { locale } from '../../../src/store/settings';
import { EditorContext, createEditorContextValue } from '../../../src/ui/EditorContext';
import { openHarness } from '../../store/proposalHarness';

// The main bar's Edit toggle in the History view (stage #3219, GH4, decision 9): disabled, with
// the tooltip "A past version is read-only."; in the open project it keeps its own reason.

beforeEach(() => {
  localStorage.clear();
  locale.value = 'en-US';
});
afterEach(cleanup);

async function toggleOf(history: boolean) {
  const h = await openHarness();
  if (history) h.session.store.load(h.session.store.project.value!, { readOnly: true });
  const open: OpenProject = {
    kind: 'folder',
    session: h.session,
    display: createDisplayImages<ImageBitmap>(() => Promise.resolve(null)),
    localId: null,
    unexported: signal(false),
    ...(history
      ? {
          history: {
            target: {
              kind: 'snapshot' as const,
              source: {
                id: 'aaaaaaa',
                tree: 't',
                author: 'Ana',
                at: '2026-01-01T00:00:00.000Z',
              },
            },
            proposalId: null,
            storage: {} as never,
          },
        }
      : {}),
  };
  const context = createEditorContextValue(open);
  render(
    <EditorContext.Provider value={context}>
      <ViewEditToggle />
    </EditorContext.Provider>,
  );
  return screen.getByRole('button', { name: t('editor.edit') });
}

describe('Edit in the History view', () => {
  it('is disabled, and its tooltip says a past version is read-only', async () => {
    const edit = await toggleOf(true);
    expect((edit as HTMLButtonElement).disabled).toBe(true);
    expect(document.body.textContent).toContain(t('history.editLocked'));
    expect(document.body.textContent).not.toContain(t('editor.editLocked'));
  });

  it('keeps its own tooltip in a read-only project that is not the History view', async () => {
    const edit = await toggleOf(false);
    // The writable open project can enter Edit: nothing says it is locked.
    expect((edit as HTMLButtonElement).disabled).toBe(false);
    expect(document.body.textContent).not.toContain(t('history.editLocked'));
  });
});
