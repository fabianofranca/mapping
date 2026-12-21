import { useMemo } from 'preact/hooks';
import { t } from '../../i18n';
import type { ThreadAuthorKind } from '../../model';
import { shortHash, commitSubject, type HistoryEntry } from '../../storage/git/history';
import type { RowSummary } from '../../store/gitHistory';
import { locale } from '../../store/settings';
import { ActionMenu } from '../ActionMenu';
import { AuthorAvatar, useAuthorFace } from '../people/AuthorAvatar';
import { Button } from '../controls';
import { Icon } from '../icons';
import { formatFullDate, joinParts } from '../review/format';
import { commitSummary } from './commitSummary';

// One row of the History window (stage #3219, GH4, decisions 4 and 10): a button with
// `aria-pressed` (click, Ctrl/⌘+click, Enter and Ctrl/⌘+Enter, the arrows between rows) and the
// menu with "Changes in this commit". Uncommitted changes is the same row without a commit.

/** A commit author is only looked up for a face (by email); nothing here signs as a person. */
const COMMIT_AUTHOR_KIND: ThreadAuthorKind = 'human';

interface RowProps {
  /** The row's key: the commit hash, or `working` for Uncommitted changes. */
  readonly rowKey: string;
  readonly selected: boolean;
  readonly onSelect: (additive: boolean) => void;
}

/** The row menu's "Restore this version": absent when the row has nothing to restore. */
const RESTORE_TIPS = {
  running: 'history.restore.tip.running',
  'read-only': 'history.restore.tip.readOnly',
  reviewing: 'history.restore.tip.reviewing',
} as const;

export interface RowRestore {
  readonly onRestore: () => void;
  /** Why the item is off, or `null` when it can run. */
  readonly blockedBy: 'running' | 'read-only' | 'reviewing' | null;
}

interface CommitRowProps extends RowProps {
  readonly entry: HistoryEntry;
  readonly summary: RowSummary | undefined;
  readonly onChanges: () => void;
  readonly restore?: RowRestore;
}

/** The menu items of a commit row: "Changes in this commit" and, when it can, "Restore this version". */
function rowItems(onChanges: () => void, restore: RowRestore | undefined) {
  const changes = { label: t('history.row.changes'), onSelect: onChanges };
  if (!restore) return [changes];
  const { blockedBy } = restore;
  return [
    changes,
    {
      label: t('history.restore.action'),
      onSelect: restore.onRestore,
      disabled: blockedBy !== null,
      title: blockedBy === null ? undefined : t(RESTORE_TIPS[blockedBy]),
    },
  ];
}

/** The text a summary shows: "…" while it is computed, or why the commit cannot be read. */
function summaryText(summary: RowSummary | undefined): string {
  if (summary === undefined || summary.status === 'pending') {
    return t('history.summary.pending');
  }
  if (summary.status === 'ready') return commitSummary(summary.counts);
  return summary.status === 'unreadable' ? t('history.unreadable') : '';
}

/** The arrows move the focus between the rows; Enter selects, Ctrl/⌘+Enter adds. */
function onRowKey(e: KeyboardEvent, onSelect: (additive: boolean) => void): void {
  if (e.key === 'Enter') {
    e.preventDefault();
    onSelect(e.ctrlKey || e.metaKey);
    return;
  }
  const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
  if (step === 0) return;
  e.preventDefault();
  const buttons = Array.from(
    (e.currentTarget as HTMLElement)
      .closest('[data-history-list]')
      ?.querySelectorAll<HTMLButtonElement>('button[data-history-key]:not(:disabled)') ??
      [],
  );
  const at = buttons.indexOf(e.currentTarget as HTMLButtonElement);
  buttons[at + step]?.focus();
}

/** The button of a row (shared by commits and Uncommitted changes). */
function RowButton({
  rowKey,
  selected,
  disabled,
  onSelect,
  children,
}: RowProps & {
  readonly disabled?: boolean;
  readonly children: preact.ComponentChildren;
}) {
  return (
    <Button
      variant="ghost"
      class="history-row-button"
      data-history-key={rowKey}
      aria-pressed={selected}
      disabled={disabled}
      onClick={(e) => {
        if (!disabled) onSelect(e.ctrlKey || e.metaKey);
      }}
      onKeyDown={(e) => onRowKey(e, onSelect)}
    >
      {children}
    </Button>
  );
}

export function CommitRow({
  entry,
  rowKey,
  summary,
  selected,
  onSelect,
  onChanges,
  restore,
}: CommitRowProps) {
  const { name: commitName, email, timestamp } = entry.commit.author;
  const author = useMemo(
    () => ({ kind: COMMIT_AUTHOR_KIND, name: commitName, email }),
    [commitName, email],
  );
  const { face } = useAuthorFace(author);
  const name = face.name;
  const when = formatFullDate(new Date(timestamp * 1000).toISOString(), locale.value);
  const unreadable = summary?.status === 'unreadable';
  const hash = shortHash(entry.hash);
  const subject = commitSubject(entry.commit.message);
  const meta = joinParts([name, when, hash]);
  const summaryLabel = summaryText(summary);
  return (
    <li
      class="history-row"
      data-history-row
      title={
        summary?.status === 'unreadable'
          ? t('history.unreadable.tip', { reason: summary.reason })
          : undefined
      }
    >
      <RowButton
        rowKey={rowKey}
        selected={selected}
        disabled={unreadable}
        onSelect={onSelect}
      >
        <span class="history-row-head">
          <AuthorAvatar author={author} size="sm" />
          <span class="history-row-subject" title={subject}>
            {subject}
          </span>
        </span>
        <span class="history-row-meta" title={meta}>
          {meta}
        </span>
        <span class="history-row-summary" title={summaryLabel}>
          {summaryLabel}
        </span>
      </RowButton>
      <ActionMenu
        label={t('history.row.menu', { name: hash })}
        disabled={unreadable}
        items={rowItems(onChanges, unreadable ? undefined : restore)}
      />
    </li>
  );
}

/** Uncommitted changes: the open project against `HEAD`. */
export function UncommittedRow({
  summary,
  rowKey,
  selected,
  onSelect,
  onCommit,
  disabled,
}: RowProps & {
  readonly summary: string;
  /** Changes only in files outside the project: nothing to compare, so the row is not selectable. */
  readonly disabled?: boolean;
  /** The **Commit…** button at the end of the row; absent where the app cannot write (decision 17). */
  readonly onCommit?: () => void;
}) {
  return (
    <li class="history-row" data-history-row>
      <RowButton
        rowKey={rowKey}
        selected={selected}
        disabled={disabled === true}
        onSelect={onSelect}
      >
        <span class="history-row-subject">{t('history.uncommitted')}</span>
        <span class="history-row-summary">{summary}</span>
      </RowButton>
      {onCommit && (
        <Button size="sm" class="history-row-commit" data-commit-open onClick={onCommit}>
          <Icon name="commit" />
          {t('history.commit.action')}
        </Button>
      )}
    </li>
  );
}
