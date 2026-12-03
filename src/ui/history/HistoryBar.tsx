import { useEffect, useState } from 'preact/hooks';
import { closeHistoryView, projectHistory } from '../../app/historyView';
import { openProject } from '../../app/controller';
import { t } from '../../i18n';
import { shortHash, commitSubject } from '../../storage/git/history';
import type { HistorySource, HistoryTarget } from '../../store/gitHistory';
import { Button } from '../controls';
import { useEditor } from '../EditorContext';
import { Icon } from '../icons';
import { reviewBarRef } from '../review/reviewBarRef';

// The History bar (stage #3219, GH4, decision 9): in the History view it sits where the review bar
// sits. "Viewing <a7> · <subject>" or "Comparing <a7> → <b7>" (or "→ Uncommitted changes"), the
// Git LFS notice and "Back to the project", the only way out of the view.

interface HistoryBarViewProps {
  readonly target: HistoryTarget;
  /** The subject of a commit by its 7-character hash; `null` when it is not in the list. */
  readonly subjectOf: (id: string) => string | null;
  /** Images the snapshot keeps in Git LFS that this clone does not have. */
  readonly lfsMissing: number;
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

export function HistoryBarView({
  target,
  subjectOf,
  lfsMissing,
  onBack,
}: HistoryBarViewProps) {
  return (
    <section
      class="history-bar"
      ref={reviewBarRef}
      aria-label={t('history.bar.label')}
      data-history-bar
    >
      <Icon name="history" />
      <span class="history-bar-text">{barText(target, subjectOf)}</span>
      {lfsMissing > 0 && (
        <span class="history-bar-note" role="status">
          <Icon name="info" />
          {lfsText(lfsMissing)}
        </span>
      )}
      <Button onClick={onBack}>{t('history.bar.back')}</Button>
    </section>
  );
}

/** The bar of the History view in the editor: its target, its LFS count and the way back. */
export function HistoryBar() {
  const { open } = useEditor();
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
      onBack={() => {
        // The selection ends and the controller closes the view; without a History state, close it.
        if (history) history.clearSelection();
        else void closeHistoryView();
      }}
    />
  );
}
