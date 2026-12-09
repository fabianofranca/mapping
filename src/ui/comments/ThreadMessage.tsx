import { t } from '../../i18n';
import type { ThreadMessage as Message } from '../../model';
import { AuthorAvatar, useAuthorFace } from '../people/AuthorAvatar';
import { Markdown } from '../markdown/Markdown';
import { CitationChip } from './CitationChip';
import { ProposalCard } from './ProposalCard';
import { relativeTime } from './relativeTime';

const renderCitation = (href: string, label: string) => (
  <CitationChip url={href} label={label} />
);

/** A message of the thread: initials, name, agent badge, relative time and the text in markdown. */
export function ThreadMessage({
  message,
  threadId,
}: {
  readonly message: Message;
  /** The conversation the message is in: its proposal card opens the review keeping it. */
  readonly threadId?: string;
}) {
  const agent = message.author.kind === 'agent';
  const { face } = useAuthorFace(message.author);
  return (
    <li class="thread-message">
      <AuthorAvatar author={message.author} />
      <div class="thread-message-body">
        <div class="thread-message-head">
          <span class="thread-message-author">{face.name}</span>
          {agent && <span class="thread-message-agent">{t('thread.agent')}</span>}
          <time class="thread-message-time" dateTime={message.at} title={message.at}>
            {relativeTime(message.at)}
          </time>
        </div>
        {message.proposal !== null && (
          <ProposalCard proposalId={message.proposal} threadId={threadId} />
        )}
        <Markdown
          text={message.text}
          lineBreaks
          mentions
          renderMapping={renderCitation}
        />
      </div>
    </li>
  );
}
