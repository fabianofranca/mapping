import { useEffect, useState } from 'preact/hooks';
import {
  closeHistoryView,
  isCommitView,
  projectHistory,
  restoreBlockedBy,
  restoreSideFromHistory,
  restoreSideOf,
  restoreStatus,
  type RestoreStatus,
} from '../../app/historyView';
import { openProject, type OpenProject } from '../../app/controller';
import { t, type TranslationKey } from '../../i18n';
import { shortHash, commitSubject } from '../../storage/git/history';
import type { GitHistory, HistorySource, HistoryTarget } from '../../store/gitHistory';
import { Button } from '../controls';
import { useEditor } from '../EditorContext';
import { Icon } from '../icons';
import { reviewBarRef } from '../review/reviewBarRef';

// The History bar (stage #3219, GH4, decision 9): in the History view it sits where the review bar
// sits. "Viewing <a7> · <subject>" or "Comparing <a7> → <b7>" (or "→ Uncommitted changes"), the
// Git LFS notice and "Back to the project", the only way out of the view.

/** The restore action of the bar: what its status line says and whether the button can run. */
const RESTORE_TIPS = {
  running: 'history.restore.tip.running',
  'read-only': 'history.restore.tip.readOnly',
  reviewing: 'history.restore.tip.reviewing',
} as const;

export interface BarRestore {
  readonly status: RestoreStatus;
  /** Why the button is off, or `null` when it can run. */
  readonly blockedBy: 'running' | 'read-only' | 'reviewing' | null;
  readonly onRestore: () => void;
}

interface HistoryBarViewProps {
  readonly target: HistoryTarget;
  /** The subject of a commit by its 7-character hash; `null` when it is not in the list. */
  readonly subjectOf: (id: string) => string | null;
  /** Images the snapshot keeps in Git LFS that this clone does not have. */
  readonly lfsMissing: number;
  /** Absent when this target has nothing to restore (Uncommitted changes, an empty Before). */
  readonly restore?: BarRestore;
  /**
   * The commit view while it shows the version before the commit (stage #4338, HC2, decision 11):
   * the bar says so and offers the way back to the commit. Absent otherwise.
   */
  readonly before?: { readonly onShowCommit: () => void };
  readonly onBack: () => void;
}

/** What a side of the comparison is called: its hash, Uncommitted changes or the empty project. */
function sideName(side: HistorySource | 'empty'): string {
  if (side === 'empty') return t('history.root');
  return side.tree === null ? t('history.uncommitted') : side.id;
}

function barText(
  target: HistoryTarget,
  subjectOf: (id: string) => string | null,
): string {
  if (target.kind === 'compare') {
    return t('history.bar.comparing', {
      a: sideName(target.before),
      b: sideName(target.after),
    });
  }
  const { id } = target.source;
  const subject = subjectOf(id);
  const hash = sideName(target.source);
  return subject === null
    ? t('history.bar.viewingBare', { hash })
    : t('history.bar.viewing', { hash, subject });
}

function lfsText(missing: number): string {
  return missing === 1
    ? t('history.bar.lfsOne')
    : t('history.bar.lfsMany', { count: missing });
}

/** The text of a restore's status line; `null` while idle. */
export function restoreStatusText(status: RestoreStatus): string | null {
  if (status.status === 'idle') return null;
  if (status.status === 'running') return t('history.restore.status.running');
  if (status.status === 'same') return t('history.restore.status.same');
  if (status.error === 'unreadable') return t('history.unreadable');
  return t(`history.restore.error.${status.error}` satisfies TranslationKey);
}

/** The restore's status line: a status, or an alert for an error. Nothing while idle. */
export function RestoreStatusLine({
  status,
  attr,
}: {
  readonly status: RestoreStatus;
  /** Marks the line with `data-history-restore` (the History window does; the bar marks itself). */
  readonly attr?: boolean;
}) {
  const text = restoreStatusText(status);
  if (text === null) return null;
  return (
    <span
      class="history-bar-status"
      role={status.status === 'failed' ? 'alert' : 'status'}
      title={text}
      data-history-restore={attr ? status.status : undefined}
    >
      {text}
    </span>
  );
}

/** The bar's restore button: "Restore this version" (snapshot) or "Restore <hash>" (comparison). */
function RestoreButton({
  target,
  restore,
}: {
  readonly target: HistoryTarget;
  readonly restore: BarRestore;
}) {
  const label =
    target.kind === 'snapshot'
      ? t('history.restore.action')
      : t('history.restore.actionHash', {
          hash: sideName(target.before),
        });
  const { blockedBy } = restore;
  return (
    <Button
      onClick={restore.onRestore}
      disabled={blockedBy !== null}
      title={blockedBy === null ? undefined : t(RESTORE_TIPS[blockedBy])}
    >
      <Icon name="undo" />
      {label}
    </Button>
  );
}

export function HistoryBarView({
  target,
  subjectOf,
  lfsMissing,
  restore,
  before,
  onBack,
}: HistoryBarViewProps) {
  return (
    <section
      class="history-bar"
      ref={reviewBarRef}
      aria-label={t('history.bar.label')}
      data-history-bar
      data-history-restore={restore?.status.status}
    >
      <Icon name="history" />
      <span class="history-bar-text" title={barText(target, subjectOf)}>
        {barText(target, subjectOf)}
      </span>
      {before && (
        <span class="history-bar-note" role="status" data-history-before>
          <Icon name="info" />
          <span class="history-bar-note-text" title={t('history.bar.before')}>
            {t('history.bar.before')}
          </span>
          <Button class="history-bar-note-button" onClick={before.onShowCommit}>
            {t('history.bar.showCommit')}
          </Button>
        </span>
      )}
      {lfsMissing > 0 && (
        <span class="history-bar-note" role="status">
          <Icon name="info" />
          <span class="history-bar-note-text" title={lfsText(lfsMissing)}>
            {lfsText(lfsMissing)}
          </span>
        </span>
      )}
      {restore && <RestoreStatusLine status={restore.status} />}
      {restore && <RestoreButton target={target} restore={restore} />}
      <Button onClick={onBack}>{t('history.bar.back')}</Button>
    </section>
  );
}

/** The restore of the bar for a target; `undefined` when it has nothing to restore or no repository. */
function barRestoreOf(
  base: OpenProject | null,
  history: GitHistory | null,
  target: HistoryTarget,
): BarRestore | undefined {
  const repo = history?.repo() ?? null;
  const side = restoreSideOf(target);
  if (!base || !history || !repo || !side) return undefined;
  return {
    status: restoreStatus.value,
    blockedBy: restoreBlockedBy(base),
    onRestore: () => void restoreSideFromHistory(base, repo, side, history.rows.peek()),
  };
}

/** The bar of the History view in the editor: its target, its LFS count and the way back. */
export function HistoryBar() {
  const { open, review } = useEditor();
  const info = open.history;
  const base = openProject.value;
  const history = base ? projectHistory(base) : null;
  const [lfsMissing, setLfsMissing] = useState(0);
  useEffect(() => {
    let live = true;
    setLfsMissing(0);
    void info?.storage
      .lfsReport()
      .then((report) => live && setLfsMissing(report.missing))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [info]);
  if (!info) return null;
  const restore = barRestoreOf(base, history, info.target);
  const rows = history?.rows.value ?? [];
  const subjectOf = (id: string): string | null => {
    const row = rows.find((entry) => shortHash(entry.hash) === id);
    return row ? commitSubject(row.commit.message) : null;
  };
  return (
    <HistoryBarView
      target={info.target}
      subjectOf={subjectOf}
      lfsMissing={lfsMissing}
      restore={restore}
      {...(isCommitView(info) && review.view.value === 'before'
        ? { before: { onShowCommit: () => review.setView('after') } }
        : {})}
      onBack={() => {
        // The selection ends and the controller closes the view; without a History state, close it.
        if (history) history.clearSelection();
        else void closeHistoryView();
      }}
    />
  );
}
