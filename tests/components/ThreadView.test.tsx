import { act, cleanup, render, screen, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { t } from '../../src/i18n';
import { clearIdentity, setIdentity } from '../../src/store/identity';
import { locale } from '../../src/store/settings';
import { EditorContext } from '../../src/ui/EditorContext';
import { ThreadView } from '../../src/ui/comments/ThreadView';
import { sampleProject } from '../model/fixtures';
import { AGENT, HUMAN, message, sampleThread } from '../model/threadFixtures';
import { AWAITING_HUMAN_PATHS } from '../../src/utils/threadStateGlyph';
import { createHarness } from './harness';

// pt-BR kept: shared fixture data (the email of HUMAN in tests/model/threadFixtures)
beforeEach(() => {
  localStorage.clear();
  locale.value = 'en-US';
  setIdentity('Marina Alves', 'marina@exemplo.com');
});
afterEach(() => {
  cleanup();
  clearIdentity();
});

function view(
  texts: readonly string[],
  proposal: string | null = null,
  reviewing = false,
  resolved = false,
) {
  const harness = createHarness(sampleProject());
  if (reviewing) harness.store.setReviewing('R');
  const thread = sampleThread({
    id: 'v1',
    ...(resolved
      ? {
          resolved: {
            by: { name: 'Marina Alves', email: 'marina@exemplo.com' },
            at: '2026-09-02T10:00:00.000Z',
          },
        }
      : {}),
    messages: texts.map((text, i) => ({
      ...message(
        `m${i}`,
        `2026-09-01T1${i}:00:00.000Z`,
        i % 2 === 0 ? HUMAN : AGENT,
        text,
      ),
      proposal: i === 0 ? proposal : null,
    })),
  });
  render(
    <EditorContext.Provider value={harness.context}>
      <ThreadView thread={thread} />
    </EditorContext.Provider>,
  );
}

/** The messages' own list: the composer below shows the signer's circle too. */
const messages = () => within(document.querySelector<HTMLElement>('.thread-messages')!);

describe('ThreadView', () => {
  it('each message shows initials, name, agent badge and the text as markdown', () => {
    view(['**strong** and `code`', 'reply']);
    expect(messages().getByText('MA')).toBeTruthy();
    expect(screen.getByText('AG')).toBeTruthy();
    expect(screen.getByText('strong').tagName).toBe('STRONG');
    expect(screen.getAllByText(t('thread.agent'))).toHaveLength(1);
    expect(document.querySelectorAll('time')).toHaveLength(2);
  });

  it('the mapping:// link shows as the label text, without becoming a link', () => {
    view(['see [the button](mapping://project/M1)']);
    expect(screen.getByText(/the button/)).toBeTruthy();
    expect(document.querySelector('.markdown a')).toBeNull();
  });

  it('the state badge carries the glyph before the text, hidden from screen readers', () => {
    view(['hi', 'ok']);
    const badge = document.querySelector('.thread-state');
    const svg = badge?.firstElementChild;
    expect(svg?.tagName.toLowerCase()).toBe('svg');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.querySelector('path')?.getAttribute('d')).toBe(AWAITING_HUMAN_PATHS[0]);
    expect(badge?.textContent).toBe(t('thread.state.awaitingHuman'));
  });

  it('each state badge uses the state class (the pin color)', () => {
    view(['hi', 'ok']);
    expect(
      document.querySelector('.thread-state')?.classList.contains('thread-state-human'),
    ).toBe(true);
  });

  it('a message with a proposal renders normally', () => {
    view(['message text'], 'p-1');
    expect(screen.getByText('message text')).toBeTruthy();
  });

  it('in the proposal review, the composer and Resolve are there and the menu has no Delete', async () => {
    view(['Hello'], null, true);
    expect(screen.getByRole('button', { name: t('thread.resolve') })).toBeTruthy();
    expect(screen.getByRole('textbox')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: t('thread.menu') }));
    expect(screen.queryByRole('menuitem', { name: t('thread.delete') })).toBeNull();
  });

  it('in the proposal review, a resolved thread offers Reopen', () => {
    view(['Hello'], null, true, true);
    expect(screen.getByRole('button', { name: t('thread.reopen') })).toBeTruthy();
  });

  it('outside the review the menu keeps Delete', async () => {
    view(['Hello']);
    await userEvent.click(screen.getByRole('button', { name: t('thread.menu') }));
    expect(screen.getByRole('menuitem', { name: t('thread.delete') })).toBeTruthy();
  });
});

describe('ThreadView › people faces (stage #4146, PE6)', () => {
  async function mountWithProfile(profile: { name: string; email: string } | null) {
    const harness = createHarness(sampleProject());
    if (profile) {
      const created = await harness.context.session.people.create(profile);
      if (!created.ok) throw new Error('profile not created');
    }
    const thread = sampleThread({
      id: 'pf',
      anchor: { kind: 'marking', id: 'M1' },
      messages: [
        message('p0', '2026-09-01T10:00:00.000Z', HUMAN, 'hello'),
        message('p1', '2026-09-01T11:00:00.000Z', AGENT, 'hi'),
      ],
    });
    render(
      <EditorContext.Provider value={harness.context}>
        <ThreadView thread={thread} />
      </EditorContext.Provider>,
    );
    return harness;
  }

  const authors = () =>
    Array.from(document.querySelectorAll('.thread-message-author')).map(
      (n) => n.textContent,
    );

  it('an email with a profile shows the profile current name and initials', async () => {
    await mountWithProfile({ name: 'Ana Souza', email: HUMAN.email ?? '' });
    expect(authors()).toEqual(['Ana Souza', AGENT.name]);
    expect(screen.getByText('AS')).toBeTruthy();
    expect(screen.queryByText('MA')).toBeNull();
  });

  it('without a profile: the stored name and its initials; the agent is unchanged', async () => {
    await mountWithProfile(null);
    expect(authors()[0]).toBe(HUMAN.name);
    expect(messages().getByText('MA')).toBeTruthy();
    expect(screen.getByText('AG')).toBeTruthy();
  });

  it('a profile with another email does not touch the message', async () => {
    await mountWithProfile({ name: 'Ana Souza', email: 'ana@example.com' });
    expect(authors()[0]).toBe(HUMAN.name);
  });

  it('a renamed profile renames the message at once', async () => {
    const harness = await mountWithProfile({
      name: 'Ana Souza',
      email: HUMAN.email ?? '',
    });
    const [profile] = harness.context.session.people.list.value;
    await act(async () => {
      await harness.context.session.people.update(profile!.id, { name: 'Ana Lima' });
    });
    expect(authors()[0]).toBe('Ana Lima');
    expect(screen.getByText('AL')).toBeTruthy();
  });
});
