import { useEffect, useRef, useState } from 'preact/hooks';
import { t } from '../../i18n';
import { userLabel, type Thread } from '../../model';
import type { Identity } from '../../store/identity';
import type { ThreadEntry } from '../../store/threadDerived';
import { composingAnchor, selectedThreadId } from '../../store/threadUi';
import { useEditor } from '../EditorContext';
import { anchorLabel } from './anchorLabel';
import { Composer } from './Composer';
import { StateBadge, ThreadView } from './ThreadView';

// Conversation window (stage #1881, CV2, decisions 6 to 11): the only place where a conversation
// is shown and written. Its target is `ui.conversation`; it does not follow the selection.

/** The entry of the conversation in the window; `null` when there is none (or it was deleted). */
function useShownEntry(): ThreadEntry | null {
  const { ui, derived } = useEditor();
  const id = selectedThreadId(ui);
  if (id === null) return null;
  return derived.threads.entries.value.find((e) => e.thread.id === id) ?? null;
}

/** The state badge, for the window header (`actions` slot of the tool window). */
export function ConversationStateBadge() {
  const entry = useShownEntry();
  return entry ? <StateBadge thread={entry.thread} /> : null;
}

interface ConversationWindowProps {
  /** Opens Settings (the notice with no identity leads there). */
  readonly onOpenSettings?: () => void;
}

/** Whether `thread` has a card of `proposalId`, the proposal under review. */
function linkedTo(thread: Thread, proposalId: string | null): boolean {
  return proposalId !== null && thread.messages.some((m) => m.proposal === proposalId);
}

/** Whether the message's author is who signs in this project (the effective identity). */
function isMine(
  author: Thread['messages'][number]['author'],
  me: Identity | null,
): boolean {
  const email = (value: string | null): string => (value ?? '').trim().toLowerCase();
  return (
    me !== null && author.kind === 'human' && email(author.email) === email(me.email)
  );
}

/**
 * The polite live region (decision 18): says "New message from <name>" when the shown
 * conversation gains a message from someone else. Silent when the conversation opens and for this
 * device's own messages; it never moves focus.
 */
function NewMessageLive({ thread }: { readonly thread: Thread }) {
  const { session } = useEditor();
  const me = session.who.effective.value;
  const [text, setText] = useState('');
  const seen = useRef<number | null>(null);
  useEffect(() => {
    const count = thread.messages.length;
    const before = seen.current;
    seen.current = count;
    const last = thread.messages[count - 1];
    if (before === null || count <= before || !last || isMine(last.author, me)) return;
    setText(t('conversation.newMessage', { name: userLabel(last.author) }));
  }, [thread.messages, me]);
  return (
    <p class="visually-hidden" role="status" data-conversation-live="">
      {text}
    </p>
  );
}

function Empty() {
  return (
    <p class="conversation-empty muted" role="status">
      {t('conversation.empty')}
    </p>
  );
}

export function ConversationWindow({ onOpenSettings }: ConversationWindowProps) {
  const { ui, review } = useEditor();
  const entry = useShownEntry();
  const composing = composingAnchor(ui);
  const project = review.derived.shownProject.value;
  const anchor = entry?.thread.anchor ?? composing;
  if (!project || !anchor) return <Empty />;
  return (
    <div class="conversation-view">
      <p class="conversation-anchor">
        {t('conversation.anchor', { where: anchorLabel(project, anchor) })}
        {entry && linkedTo(entry.thread, review.proposalId.value)
          ? t('conversation.linkedToReview')
          : ''}
      </p>
      {entry && <NewMessageLive key={entry.thread.id} thread={entry.thread} />}
      {entry ? (
        <ThreadView
          key={entry.thread.id}
          thread={entry.thread}
          showState={false}
          onOpenSettings={onOpenSettings}
        />
      ) : (
        <Composer
          key={JSON.stringify(anchor)}
          target={{ kind: 'new', anchor }}
          autoFocus
          onOpenSettings={onOpenSettings}
          onCancel={() => (ui.conversation.value = null)}
        />
      )}
    </div>
  );
}
