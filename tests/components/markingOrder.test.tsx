import { cleanup, screen } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { t } from '../../src/i18n';
import { siblingPosition } from '../../src/model';
import { locale } from '../../src/store/settings';
import { MarkingPanel } from '../../src/ui/MarkingPanel';
import { libraryHarness, type LibraryHarness } from './libraryHarness';
import { renderLive } from './harness';

// B3/P7: Order field in the marking Details.

beforeEach(() => {
  locale.value = 'en-US';
});
afterEach(cleanup);

interface Scene {
  readonly harness: LibraryHarness;
  readonly first: string;
  readonly second: string;
}

/** A column (container) with two buttons inside, in I1. */
async function scene(options: { readOnly?: boolean } = {}): Promise<Scene> {
  const harness = await libraryHarness();
  const add = (typeId: string, parentId: string | null) => {
    const result = harness.actions.addComponent({
      containerId: 'I1',
      parentId,
      specId: 'material3',
      typeId,
    });
    if (!result.ok) throw new Error(result.error);
    return result.value.markingId;
  };
  const column = add('m3-column', null);
  const first = add('m3-button', column);
  const second = add('m3-button', column);
  if (options.readOnly) harness.store.load(harness.project(), { readOnly: true });
  return { harness, first, second };
}

function renderPanel(harness: LibraryHarness, markingId: string) {
  // The Marking and Anchor sections of a materialized marking start collapsed: these tests need them open.
  harness.ui.collapsed.value = new Set();
  renderLive(harness, (project) => {
    const marking = project.markings.find((m) => m.id === markingId);
    const image = project.containers.find((i) => i.id === marking?.containerId);
    if (!marking || !image) return null;
    return (
      <MarkingPanel
        project={project}
        marking={marking}
        image={image}
        readOnly={harness.store.locked.value}
        onDelete={() => undefined}
        onGoToAnnotation={() => undefined}
      />
    );
  });
  return userEvent.setup();
}

const position = (harness: LibraryHarness, id: string) =>
  siblingPosition(harness.project(), id);

describe('Details: Order field', () => {
  it('shows "N of M" and moves backward and forward', async () => {
    const { harness, second, first } = await scene();
    const user = renderPanel(harness, second);
    expect(screen.getByText('2 of 2')).toBeTruthy();
    const back = screen.getByRole<HTMLButtonElement>('button', {
      name: t('marking.orderBack'),
    });
    const front = screen.getByRole<HTMLButtonElement>('button', {
      name: t('marking.orderFront'),
    });
    expect(front.disabled).toBe(true);
    expect(back.disabled).toBe(false);

    await user.click(back);
    expect(position(harness, second)).toEqual({ index: 0, count: 2 });
    expect(position(harness, first)).toEqual({ index: 1, count: 2 });
    expect(screen.getByText('1 of 2')).toBeTruthy();
    expect(back.disabled).toBe(true);
    expect(front.disabled).toBe(false);

    await user.click(front);
    expect(position(harness, second)).toEqual({ index: 1, count: 2 });
    // One undo entry per click.
    harness.store.undo();
    expect(position(harness, second)).toEqual({ index: 0, count: 2 });
  });

  it('read-only: both buttons are disabled', async () => {
    const { harness, first } = await scene({ readOnly: true });
    renderPanel(harness, first);
    for (const name of [t('marking.orderBack'), t('marking.orderFront')]) {
      expect(screen.getByRole<HTMLButtonElement>('button', { name }).disabled).toBe(true);
    }
  });
});
