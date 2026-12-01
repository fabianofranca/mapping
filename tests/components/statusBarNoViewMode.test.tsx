import { cleanup, screen } from '@testing-library/preact';
import { afterEach, describe, expect, it } from 'vitest';
import { t } from '../../src/i18n';
import { setEditing } from '../../src/store/ui';
import { EditorContext } from '../../src/ui/EditorContext';
import { StatusBar } from '../../src/ui/StatusBar';
import { sampleProject } from '../model/fixtures';
import { createHarness, renderLive } from './harness';

afterEach(cleanup);

describe('status bar: no mode item', () => {
  it('the status bar has no view-mode notice, in Edit or in View', () => {
    const h = createHarness(sampleProject());
    renderLive(h, () => (
      <EditorContext.Provider value={h.context}>
        <StatusBar />
      </EditorContext.Provider>
    ));
    expect('viewMode' in h.ui).toBe(false);
    expect(screen.queryByText(/View mode/)).toBeNull();
    setEditing(h.ui, false);
    expect(screen.queryByText(/View mode/)).toBeNull();
    expect(screen.queryByText(t('view.panelOpen'))).toBeNull();
  });
});
