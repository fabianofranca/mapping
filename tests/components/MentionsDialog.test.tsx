import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../src/i18n';
import type { Thread } from '../../src/model';
import { clearIdentity, setIdentity } from '../../src/store/identity';
import { locale } from '../../src/store/settings';
import { selectedThreadId } from '../../src/store/threadUi';
import { hideToolWindow } from '../../src/store/toolWindows';
import { anchorLabel } from '../../src/ui/comments/anchorLabel';
import { EditorContext } from '../../src/ui/EditorContext';
import { MentionsDialog } from '../../src/ui/MentionsDialog';
import { sampleThread } from '../model/threadFixtures';
import { ANA, BRUNO, project } from '../support/mentionProject';
import { createHarness, type Harness } from './harness';

// "Mentions to you" (stage #4149, MN6, decision 22): the dialog, its two groups and what a row does.

const SENT = '2026-12-04T09:00:00.000Z';
let copy = 0;

const conversation: Thread = sampleThread({
  id: 'T1',
  anchor: { kind: 'marking', id: 'M1' },
  messages: [
    { id: 'm1', author: BRUNO, at: SENT, text: 'hi @[ana@x.org]', proposal: null },
  ],
});

async function mount(
  values: Record<string, string> = { note: '@[ana@x.org]', owner: 'ana@x.org' },
  threads: readonly Thread[] = [conversation],
  onClose = vi.fn(),
): Promise<{ harness: Harness; onClose: () => void }> {
  const harness = createHarness(project(values), false, { copyId: `copy-${++copy}` });
  for (const thread of threads) await harness.context.session.threads.create(thread);
  render(
    <EditorContext.Provider value={harness.context}>
      <MentionsDialog onClose={onClose} />
    </EditorContext.Provider>,
  );
  return { harness, onClose };
}

const sentence = (kind: 'text' | 'assigned', key: string, harness: Harness): string =>
  t(kind === 'text' ? 'mentions.text' : 'mentions.assigned', {
    where: anchorLabel(harness.project(), { kind: 'field', annotationId: 'A1', key }),
  });

beforeEach(() => {
  localStorage.clear();
  locale.value = 'en-US';
  clearIdentity();
  setIdentity('Ana', ANA);
  hideToolWindow('conversation');
});
afterEach(() => {
  cleanup();
  clearIdentity();
});

describe('the rows', () => {
  it('lists New with a sentence for each of the three kinds, and no Earlier group', async () => {
    const { harness } = await mount();
    const list = screen.getByRole('list', { name: t('mentions.new') });
    const texts = within(list)
      .getAllByRole('listitem')
      .map((row) => row.textContent ?? '');
    expect(texts).toHaveLength(3);
    expect(texts.join('|')).toContain(sentence('text', 'note', harness));
    expect(texts.join('|')).toContain(sentence('assigned', 'owner', harness));
    expect(texts.join('|')).toContain(
      t('mentions.message', {
        name: 'Bruno',
        where: anchorLabel(harness.project(), { kind: 'marking', id: 'M1' }),
      }),
    );
    expect(screen.queryByRole('list', { name: t('mentions.earlier') })).toBeNull();
  });

  it('names the author by the current profile name, not the stored one', async () => {
    const { harness } = await mount();
    let ana;
    for (const [name, email] of [
      ['Bruno Souza', BRUNO.email ?? ''],
      ['Ana', ANA],
    ] as const) {
      const created = await harness.context.session.people.create({ name, email });
      if (!created.ok) throw new Error('profile not created');
      ana = created.person;
    }
    // A project with people asks who is reading: Ana answers.
    act(() => harness.context.session.who.choosePerson(ana!, false));
    const where = anchorLabel(harness.project(), { kind: 'marking', id: 'M1' });
    expect(
      await screen.findByText(t('mentions.message', { name: 'Bruno Souza', where })),
    ).toBeTruthy();
  });

  it('moves a seen item to Earlier', async () => {
    const { harness } = await mount();
    harness.context.mentions.markSeen(['t:A1:note']);
    const earlier = await screen.findByRole('list', { name: t('mentions.earlier') });
    expect(within(earlier).getAllByRole('listitem')).toHaveLength(1);
    expect(
      within(screen.getByRole('list', { name: t('mentions.new') })).getAllByRole(
        'listitem',
      ),
    ).toHaveLength(2);
  });

  it('says so when there is nothing at all', async () => {
    await mount({}, []);
    expect(screen.getByText(t('mentions.empty'))).toBeTruthy();
  });

  it('is in the language of the app', async () => {
    locale.value = 'pt-BR';
    await mount();
    expect(screen.getByRole('heading', { name: t('mentions.title') })).toBeTruthy();
    expect(screen.getByRole('button', { name: t('mentions.markAll') })).toBeTruthy();
  });
});

describe('a click on a row', () => {
  it('goes to the marking of a field item, marks it seen and closes', async () => {
    const { harness, onClose } = await mount();
    const row = screen.getByRole('button', {
      name: new RegExp(`^${sentence('assigned', 'owner', harness)}`),
    });
    fireEvent.click(row);
    expect(harness.ui.selection.value).toEqual({ kind: 'marking', id: 'M1' });
    expect(
      harness.context.mentions.rows.value.find((r) => r.item.key === 'a:A1:owner')?.isNew,
    ).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('opens the conversation of a message item and marks it read', async () => {
    const { harness, onClose } = await mount();
    const row = screen
      .getAllByRole('button')
      .find((b) => b.textContent?.includes('Bruno'));
    fireEvent.click(row!);
    expect(selectedThreadId(harness.ui)).toBe('T1');
    expect(
      harness.context.mentions.rows.value.find((r) => r.item.key === 'm:T1:m1')?.isNew,
    ).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('the buttons', () => {
  it('Mark all as seen empties New and keeps the dialog open', async () => {
    const { harness, onClose } = await mount();
    fireEvent.click(screen.getByRole('button', { name: t('mentions.markAll') }));
    expect(harness.context.mentions.newCount.value).toBe(0);
    expect(screen.queryByRole('list', { name: t('mentions.new') })).toBeNull();
    expect(
      within(screen.getByRole('list', { name: t('mentions.earlier') })).getAllByRole(
        'listitem',
      ),
    ).toHaveLength(3);
    expect(onClose).not.toHaveBeenCalled();
    expect(
      (screen.getByRole('button', { name: t('mentions.markAll') }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });

  it('Close keeps the items new', async () => {
    const { harness, onClose } = await mount();
    fireEvent.click(screen.getByRole('button', { name: t('common.close') }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(harness.context.mentions.newCount.value).toBe(3);
  });
});
