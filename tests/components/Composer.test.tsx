import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { t } from '../../src/i18n';
import { citationUrl, type ThreadAnchor } from '../../src/model';
import { composerOpen } from '../../src/store/composerBridge';
import { clearIdentity, setIdentity } from '../../src/store/identity';
import { locale } from '../../src/store/settings';
import { replyDraftKey, setDraft } from '../../src/store/threadUi';
import { EditorContext } from '../../src/ui/EditorContext';
import { Composer, type ComposerTarget } from '../../src/ui/comments/Composer';
import { sampleProject } from '../model/fixtures';
import { sampleThread } from '../model/threadFixtures';
import { chipsOf, keyDown, typeIn } from './composerHelpers';
import { selectedThreadId } from '../../src/store/threadUi';
import { hideToolWindow, isToolWindowOpen } from '../../src/store/toolWindows';
import { createHarness } from './harness';

// The composer with the citation editor (Comments stage, CM5): `@` anchor, bridge,
// draft with chips.

beforeEach(() => {
  localStorage.clear();
  locale.value = 'en-US';
  setIdentity('Marina Alves', 'marina@example.com');
});
afterEach(() => {
  cleanup();
  clearIdentity();
});

function mount(target: ComposerTarget, readOnly = false) {
  const harness = createHarness(sampleProject(), readOnly);
  render(
    <EditorContext.Provider value={harness.context}>
      <Composer target={target} />
    </EditorContext.Provider>,
  );
  return harness;
}

describe('Composer › the @', () => {
  it('new thread: the "here" group is the one of the anchor item', () => {
    mount({ kind: 'new', anchor: { kind: 'marking', id: 'M1' } });
    typeIn(screen.getByRole('textbox'), '@');
    const first = document.querySelector('.cite-picker-group');
    expect(first?.textContent).toBe(t('citation.group.here'));
    // pt-BR kept: shared fixture data asserted by tests/model (sampleProject)
    expect(screen.getAllByRole('option')[0]!.textContent).toContain('tipo');
  });

  it('reply: uses the thread anchor and does not offer the thread itself', async () => {
    const harness = createHarness(sampleProject());
    await harness.context.session.threads.create(
      sampleThread({
        id: 'r1',
        anchor: { kind: 'marking', id: 'M1' },
        messages: [
          {
            id: 'r1m',
            author: { kind: 'human', name: 'M', email: 'm@x.com' },
            at: '2026-09-01T10:00:00.000Z',
            text: 'Own thread',
            proposal: null,
          },
        ],
      }),
    );
    render(
      <EditorContext.Provider value={harness.context}>
        <Composer target={{ kind: 'reply', threadId: 'r1' }} />
      </EditorContext.Provider>,
    );
    typeIn(screen.getByRole('textbox'), '@');
    // The thread's author is in the people directory, so the People group comes first, then the anchor's group.
    const groups = [...document.querySelectorAll('.cite-picker-group')].map(
      (g) => g.textContent,
    );
    expect(groups.slice(0, 2)).toEqual([
      t('citation.group.people'),
      t('citation.group.here'),
    ]);
    expect(screen.queryByRole('option', { name: /Own thread/ })).toBeNull();
  });
});

describe('Composer › draft and sending', () => {
  it('the stored draft comes back with the chips', async () => {
    const harness = createHarness(sampleProject());
    const url = citationUrl(
      harness.context.session.storage.folderName ?? 'project',
      harness.project(),
      [],
      { kind: 'marking', id: 'M2' },
    )!;
    // pt-BR kept: shared fixture data asserted by tests/model (sampleProject)
    setDraft(harness.ui, replyDraftKey('r9'), `look [Maçaneta](${url}) here`);
    render(
      <EditorContext.Provider value={harness.context}>
        <Composer target={{ kind: 'reply', threadId: 'r9' }} />
      </EditorContext.Provider>,
    );
    const editor = screen.getByRole('textbox');
    // pt-BR kept: shared fixture data asserted by tests/model (sampleProject)
    expect(chipsOf(editor).map((c) => c.textContent)).toEqual(['Maçaneta']);
  });

  it('sending saves the markdown with the citation and clears the field', async () => {
    const harness = mount({ kind: 'new', anchor: { kind: 'marking', id: 'M1' } });
    const editor = screen.getByRole('textbox');
    // pt-BR kept: shared fixture data asserted by tests/model (sampleProject)
    typeIn(editor, 'see @maç');
    keyDown(editor, 'Enter');
    keyDown(editor, 'Enter', { ctrlKey: true });
    await waitFor(() =>
      expect(harness.context.session.threads.list.value).toHaveLength(1),
    );
    const text = harness.context.session.threads.list.value[0]!.messages[0]!.text;
    // pt-BR kept: shared fixture data asserted by tests/model (sampleProject)
    expect(text).toMatch(/^see \[Maçaneta\]\(mapping:\/\/[^)]+\)$/);
    await waitFor(() => expect(harness.ui.threadDrafts.value.size).toBe(0));
  });

  it('sending a new conversation shows it in the Conversation window', async () => {
    const harness = mount({ kind: 'new', anchor: { kind: 'marking', id: 'M1' } });
    hideToolWindow('conversation');
    const editor = screen.getByRole('textbox');
    typeIn(editor, 'hello');
    keyDown(editor, 'Enter', { ctrlKey: true });
    await waitFor(() => expect(selectedThreadId(harness.ui)).not.toBeNull());
    expect(harness.ui.conversation.value?.kind).toBe('thread');
    expect(isToolWindowOpen('conversation')).toBe(true);
  });
});

describe('Composer › bridge', () => {
  it('registers itself when the field is shown', () => {
    mount({ kind: 'new', anchor: { kind: 'marking', id: 'M1' } });
    expect(composerOpen.value).toBe(true);
  });

  it('read-only copy or no identity: nothing registered', () => {
    mount({ kind: 'new', anchor: { kind: 'marking', id: 'M1' } }, true);
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(composerOpen.value).toBe(false);
    cleanup();
    clearIdentity();
    mount({ kind: 'new', anchor: { kind: 'marking', id: 'M1' } });
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(composerOpen.value).toBe(false);
  });
});

describe('Composer › focus', () => {
  it('repositioning the draft (new anchor) returns the focus to the composer', () => {
    const harness = createHarness(sampleProject());
    const view = (anchor: ThreadAnchor) => (
      <EditorContext.Provider value={harness.context}>
        <Composer target={{ kind: 'new', anchor }} autoFocus />
      </EditorContext.Provider>
    );
    const { rerender } = render(view({ kind: 'point', containerId: null, x: 1, y: 1 }));
    const field = screen.getByRole('textbox');
    expect(document.activeElement).toBe(field);
    (document.activeElement as HTMLElement).blur();
    rerender(view({ kind: 'point', containerId: null, x: 5, y: 5 }));
    expect(document.activeElement).toBe(screen.getByRole('textbox'));
  });
});

describe('Composer › people (stage #4146)', () => {
  const anchor: ThreadAnchor = { kind: 'marking', id: 'M1' };

  it('with people and nobody chosen: the notice and "Who are you?" in place of "Fill in Settings"', async () => {
    const harness = createHarness(sampleProject());
    await harness.context.session.people.create({
      name: 'Ana Souza',
      email: 'ana@example.com',
    });
    render(
      <EditorContext.Provider value={harness.context}>
        <Composer target={{ kind: 'new', anchor }} onOpenSettings={() => undefined} />
      </EditorContext.Provider>,
    );
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.getByText('Choose who you are to comment.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: t('thread.openSettings') })).toBeNull();
    const asked = harness.context.session.who.asked;
    expect(asked.value).toBe(0);
    fireEvent.click(screen.getByRole('button', { name: 'Who are you?' }));
    expect(asked.value).toBe(1);
  });

  it('with people the Settings identity does not sign: a chosen profile does', async () => {
    const harness = createHarness(sampleProject());
    const created = await harness.context.session.people.create({
      name: 'Ana Souza',
      email: 'ana@example.com',
    });
    if (!created.ok) throw new Error('profile not created');
    harness.context.session.who.choosePerson(created.person, false);
    render(
      <EditorContext.Provider value={harness.context}>
        <Composer target={{ kind: 'new', anchor }} />
      </EditorContext.Provider>,
    );
    expect(screen.getByRole('textbox')).toBeTruthy();
    expect(screen.getAllByText(/Ana Souza/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Marina Alves/)).toBeNull();
  });

  it('a project without people keeps the Settings notice and button', () => {
    clearIdentity();
    const harness = createHarness(sampleProject());
    render(
      <EditorContext.Provider value={harness.context}>
        <Composer target={{ kind: 'new', anchor }} onOpenSettings={() => undefined} />
      </EditorContext.Provider>,
    );
    expect(screen.getByText(t('thread.noIdentity'))).toBeTruthy();
    expect(screen.getByRole('button', { name: t('thread.openSettings') })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Who are you?' })).toBeNull();
  });
});

describe('Composer › "Comment as" shows once, beside the circle (#5758, decision 60)', () => {
  const anchor: ThreadAnchor = { kind: 'marking', id: 'M1' };
  const circle = () => document.querySelector('.thread-composer-as .avatar');
  const shown = (name: string) => {
    const field = screen.getByRole('textbox', { name });
    expect(screen.getAllByText(name)).toHaveLength(1);
    expect(field.getAttribute('aria-label')).toBeNull();
    const label = document.getElementById(field.getAttribute('aria-labelledby')!);
    expect(label?.textContent).toBe(name);
    expect(label?.closest('.thread-composer-as')).not.toBeNull();
  };

  it('no registered people, new comment: one text, the field name, the initials', () => {
    mount({ kind: 'new', anchor });
    shown(t('thread.composeAs', { name: 'Marina Alves' }));
    expect(circle()?.textContent).toBe('MA');
  });

  it('no registered people, reply: the same with "Reply as"', () => {
    mount({ kind: 'reply', threadId: 'r9' });
    shown(t('thread.replyAs', { name: 'Marina Alves' }));
    expect(circle()?.textContent).toBe('MA');
  });

  it('with people and the chosen profile: the circle of the profile, one text', async () => {
    const harness = createHarness(sampleProject());
    const created = await harness.context.session.people.create({
      name: 'Ana Souza',
      email: 'ana@example.com',
    });
    if (!created.ok) throw new Error('profile not created');
    harness.context.session.who.choosePerson(created.person, false);
    render(
      <EditorContext.Provider value={harness.context}>
        <Composer target={{ kind: 'new', anchor }} />
      </EditorContext.Provider>,
    );
    shown(t('thread.composeAs', { name: 'Ana Souza' }));
    expect(circle()).not.toBeNull();
  });

  it('with no identity only the notice shows', () => {
    clearIdentity();
    mount({ kind: 'new', anchor });
    expect(screen.getByText(t('thread.noIdentity'))).toBeTruthy();
    expect(circle()).toBeNull();
    expect(screen.queryByText(/Comment as/)).toBeNull();
  });
});
