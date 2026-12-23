import { t } from '../i18n';
import type { MentionItem, Project, ThreadAnchor } from '../model';
import type { MentionRow } from '../store/mentionInbox';
import { Button } from './controls';
import { Dialog } from './Dialog';
import { useEditor, type EditorContextValue } from './EditorContext';
import { anchorLabel } from './comments/anchorLabel';
import { goToCitation } from './comments/citationNav';
import { relativeTime } from './comments/relativeTime';
import { Icon } from './icons';
import { AuthorAvatar, useAuthorFaces } from './people/AuthorAvatar';

// "Mentions to you" (stage #4149, MN6, decision 22): the current person's mentions and assignments, New first and
// then Earlier, newest first. A row says who (a message), where and when, and takes the person there. It opens once
// per project opening and from the Comments window's Mentions button.

/** Where the item is: the annotation › field, or the conversation's own anchor. */
function whereOf(
  editor: EditorContextValue,
  project: Project,
  item: MentionItem,
): string {
  const anchor: ThreadAnchor | null =
    item.kind === 'message'
      ? (editor.session.threads.list.value.find((x) => x.id === item.threadId)?.anchor ??
        null)
      : item.annotationId === null || item.fieldKey === null
        ? null
        : { kind: 'field', annotationId: item.annotationId, key: item.fieldKey };
  return anchor === null ? '' : anchorLabel(project, anchor);
}

/** The sentence of a row: "Bruno mentioned you in Login › Text", "You were assigned in …", "Mentioned in …". */
function sentenceOf(item: MentionItem, name: string, where: string): string {
  if (item.kind === 'message') {
    return t('mentions.message', { name, where });
  }
  return t(item.kind === 'assigned' ? 'mentions.assigned' : 'mentions.text', { where });
}

/** Goes to the item: a message opens its conversation, a field selects its marking and focuses the field. */
function goTo(editor: EditorContextValue, item: MentionItem): void {
  if (item.kind === 'message' && item.threadId !== null) {
    goToCitation(editor, { kind: 'thread', id: item.threadId });
  } else if (item.annotationId !== null && item.fieldKey !== null) {
    goToCitation(editor, {
      kind: 'field',
      annotationId: item.annotationId,
      key: item.fieldKey,
    });
  }
}

function Row({
  row,
  project,
  onGo,
}: {
  readonly row: MentionRow;
  readonly project: Project;
  readonly onGo: (item: MentionItem) => void;
}) {
  const editor = useEditor();
  const { item } = row;
  const where = whereOf(editor, project, item);
  // The current profile name of the author, as the avatar beside it shows.
  const [author] = useAuthorFaces(item.author === null ? [] : [item.author]);
  return (
    <li>
      <Button variant="ghost" class="mention-row" onClick={() => onGo(item)}>
        {item.author !== null ? (
          <AuthorAvatar author={item.author} size="sm" />
        ) : (
          <span class="mention-row-icon">
            <Icon name="person" />
          </span>
        )}
        <span class="mention-row-text">
          {sentenceOf(item, author?.face.name ?? '', where)}
        </span>
        <span class="mention-row-time muted">{relativeTime(row.when)}</span>
      </Button>
    </li>
  );
}

function Group({
  title,
  rows,
  project,
  onGo,
}: {
  readonly title: string;
  readonly rows: readonly MentionRow[];
  readonly project: Project;
  readonly onGo: (item: MentionItem) => void;
}) {
  if (rows.length === 0) return null;
  return (
    <section class="mention-group">
      <h3 class="mention-heading">{title}</h3>
      <ul class="mention-list" aria-label={title}>
        {rows.map((row) => (
          <Row key={row.item.key} row={row} project={project} onGo={onGo} />
        ))}
      </ul>
    </section>
  );
}

export function MentionsDialog({ onClose }: { readonly onClose: () => void }) {
  const editor = useEditor();
  const { mentions, review } = editor;
  const project = review.derived.shownAcrossPages.value;
  const newItems = mentions.newItems.value;
  const earlier = mentions.earlierItems.value;
  const onGo = (item: MentionItem) => {
    mentions.markSeen([item.key]);
    goTo(editor, item);
    onClose();
  };
  return (
    <Dialog
      title={t('mentions.title')}
      size="md"
      onCancel={onClose}
      actions={
        <>
          <Button disabled={newItems.length === 0} onClick={() => mentions.markAllSeen()}>
            {t('mentions.markAll')}
          </Button>
          <Button variant="primary" onClick={onClose}>
            {t('common.close')}
          </Button>
        </>
      }
    >
      {project === null || newItems.length + earlier.length === 0 ? (
        <p class="muted">{t('mentions.empty')}</p>
      ) : (
        <>
          <Group
            title={t('mentions.new')}
            rows={newItems}
            project={project}
            onGo={onGo}
          />
          <Group
            title={t('mentions.earlier')}
            rows={earlier}
            project={project}
            onGo={onGo}
          />
        </>
      )}
    </Dialog>
  );
}
