import { cleanup, render, screen } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { signal } from '@preact/signals';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { addBackgroundContainer, type Project } from '../../src/model';
import { createEditorUi } from '../../src/store/ui';
import { VIEW_DRAWING_START } from '../../src/store/viewDrawingMode';
import { EditorContext, type EditorContextValue } from '../../src/ui/EditorContext';
import { ContainerBackgroundToken } from '../../src/ui/ContainerBackgroundToken';
import { AXES_TOKENS, viewProject } from '../support/viewDrawingFixtures';

afterEach(cleanup);

// The swatch of a token background shows the color the person's view draws (stage #4347, VM1).

const TOKEN = { $token: 'bg' };

function themed(): Project {
  return addBackgroundContainer(viewProject(AXES_TOKENS), {
    id: 'B1',
    width: 100,
    height: 80,
    background: TOKEN,
  });
}

const freeze = vi.fn(() => ({ ok: true }));

function mount(project: Project, theme: string | null) {
  const ui = createEditorUi();
  if (theme !== null) {
    ui.viewDrawingMode.value = {
      ...VIEW_DRAWING_START,
      mode: { theme },
      lastAxis: 'theme',
    };
  }
  const value = {
    actions: { useFixedBackgroundColor: freeze },
    review: { derived: { shownProject: signal<Project | null>(project) } },
    ui,
  } as unknown as EditorContextValue;
  const image = project.containers.find((c) => c.id === 'B1');
  if (image === undefined) throw new Error('fixture without B1');
  render(
    <EditorContext.Provider value={value}>
      <ContainerBackgroundToken
        image={image}
        token={TOKEN}
        disabled={false}
        onError={() => undefined}
      />
    </EditorContext.Provider>,
  );
}

describe('ContainerBackgroundToken', () => {
  it('shows the project mode color without a view of its own', () => {
    mount(themed(), null);
    expect(screen.getByText('#FFFFFF')).toBeTruthy();
  });

  it('shows the color of the person’s view when it is dark', () => {
    mount(themed(), 'dark');
    expect(screen.getByText('#111111')).toBeTruthy();
    expect(screen.queryByText('#FFFFFF')).toBeNull();
  });

  it('Use a fixed color freezes the view the swatch shows', async () => {
    mount(themed(), 'dark');
    await userEvent.click(screen.getByRole('button'));
    expect(freeze).toHaveBeenCalledWith(
      'B1',
      expect.objectContaining({ mode: { theme: 'dark' } }),
    );
  });
});
