import 'fake-indexeddb/auto';
import { cleanup, screen, waitFor, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { locale } from '../../src/store/settings';
import { PerspectivePicker } from '../../src/ui/PerspectivePicker';
import type { EditorDialogs } from '../../src/app/useEditorDialogs';
import { cadastroProject } from '../model/specFixtures';
import { renderLive } from './harness';
import { createLocalHarness } from './perspectiveUiHarness';

// Perspective selector of the main bar (stage #659, PE3).

beforeEach(() => {
  locale.value = 'en-US';
});
afterEach(cleanup);

async function setup() {
  const harness = await createLocalHarness(cadastroProject());
  const { session } = harness.context;
  const shared = session.perspectiveActions.createPerspective({
    name: 'Flow A',
    startFrom: 'empty',
    local: false,
  });
  const mine = session.perspectiveActions.createPerspective({
    name: 'Draft',
    startFrom: 'empty',
    local: true,
  });
  if (!shared.ok || !mine.ok) throw new Error('perspectives not created');
  const show = vi.fn();
  const dialogs = { show } as unknown as EditorDialogs;
  renderLive(harness, () => <PerspectivePicker dialogs={dialogs} />);
  return { harness, session, shared: shared.value, mine: mine.value, show };
}

const trigger = (name: string, who: string) =>
  screen.getByRole('button', { name: `Perspective: ${name}, ${who}` });

function openList(user: ReturnType<typeof userEvent.setup>) {
  return user.click(trigger('Full', 'everything'));
}

describe('PerspectivePicker', () => {
  it('the button shows Main ("everything") by default', async () => {
    await setup();
    expect(trigger('Full', 'everything')).toBeTruthy();
  });

  it('lists Main first, For everyone and Only mine, with the open one marked', async () => {
    const { session } = await setup();
    const user = userEvent.setup();
    await openList(user);
    const list = screen.getByRole('listbox', { name: 'Perspectives' });
    const options = within(list).getAllByRole('option');
    expect(options.map((o) => o.getAttribute('data-name'))).toEqual([
      'Full',
      'Flow A',
      'Draft',
    ]);
    expect(options[0]?.getAttribute('aria-selected')).toBe('true');
    expect(options[1]?.getAttribute('aria-selected')).toBe('false');
    expect(
      within(options[2] as HTMLElement).getByText(/only you see it · empty/),
    ).toBeTruthy();
    expect(within(options[1] as HTMLElement).getByText('empty')).toBeTruthy();
    expect(session.perspective.id.value).toBeNull();
  });

  it('shows, next to each perspective, how many items it has on the open page', async () => {
    const { session, harness } = await setup();
    const user = userEvent.setup();
    await openList(user);
    let options = screen.getAllByRole('option');
    expect(
      within(options[0] as HTMLElement).getByText('1 item on this page'),
    ).toBeTruthy();
    expect(
      within(options[1] as HTMLElement).getByText('nothing on this page'),
    ).toBeTruthy();
    await user.keyboard('{Escape}');
    const added = harness.actions.addPage('Second');
    if (!added.ok) throw new Error('page not created');
    session.page.open(added.value);
    await openList(user);
    options = screen.getAllByRole('option');
    expect(
      within(options[0] as HTMLElement).getByText('nothing on this page'),
    ).toBeTruthy();
  });

  it('choosing a row opens the perspective and closes the list', async () => {
    const { session, shared } = await setup();
    const user = userEvent.setup();
    await openList(user);
    await user.click(screen.getByRole('option', { name: /Flow A/ }));
    expect(session.perspective.id.value).toBe(shared);
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(trigger('Flow A', 'for everyone')).toBeTruthy();
  });

  it('the "Only me" button says "only me"', async () => {
    const { session, mine } = await setup();
    session.perspective.open(mine);
    await Promise.resolve();
    expect(
      await screen.findByRole('button', { name: 'Perspective: Draft, only me' }),
    ).toBeTruthy();
  });

  it('New and Manage open the dialogs', async () => {
    const { show } = await setup();
    const user = userEvent.setup();
    await openList(user);
    await user.click(screen.getByRole('button', { name: 'New perspective…' }));
    expect(show).toHaveBeenLastCalledWith({ kind: 'newPerspective' });
    await openList(user);
    await user.click(screen.getByRole('button', { name: 'Manage perspectives…' }));
    expect(show).toHaveBeenLastCalledWith({ kind: 'managePerspectives' });
  });

  it('in the review the button stays enabled on Full (stage #2802, decision 10)', async () => {
    const { session } = await setup();
    session.perspective.openForReview();
    await waitFor(() =>
      expect((trigger('Full', 'everything') as HTMLButtonElement).disabled).toBe(false),
    );
    expect(screen.queryByText('The review shows Full. Leave it to switch.')).toBeNull();
  });

  it('Esc closes and returns the focus to the button; arrows move', async () => {
    await setup();
    const user = userEvent.setup();
    await openList(user);
    const options = screen.getAllByRole('option');
    expect(document.activeElement).toBe(options[0]);
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(options[1]);
    await user.keyboard('{ArrowUp}{ArrowUp}');
    expect(document.activeElement?.textContent).toContain('Manage');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(document.activeElement).toBe(trigger('Full', 'everything'));
  });
});
