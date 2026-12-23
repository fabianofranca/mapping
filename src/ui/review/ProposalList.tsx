import type { Ref } from 'preact';
import { useId, useRef, useState } from 'preact/hooks';
import { t } from '../../i18n';
import type { ProposalRow as ProposalRowData } from '../../store/derived';
import { showToast } from '../../store/ui';
import { matchesSearch } from '../../utils/search';
import { Button, Segmented, TextField } from '../controls';
import { Dialog } from '../Dialog';
import { useEditor } from '../EditorContext';
import { Icon } from '../icons';
import { Notice } from '../Notice';
import { ProposalRow } from './ProposalRow';
import { reviewOrigin } from './reviewOrigin';
import { concludedText, useReviewOrigin } from './useReview';
import { useReviewCommands } from './useReviewCommands';

// Proposals window outside review mode (HANDOFF-PROPOSALS 5.1): open and closed
// proposals, with search by title, origin and author, the count of accepted ones awaiting
// application on each row and the empty state. The data comes from `review.derived.rows`; the
// "New" badge goes on every `fresh` row (the same count as the status bar; phase 8.2).

type Scope = 'all' | 'open' | 'closed';

interface ProposalListProps {
  /** Opens Help at the proposals section ("How the agent sends proposals"). */
  readonly onHelp: () => void;
  /** "Check the folder now". */
  readonly onScan: () => void;
}

/** Empty state: how proposals arrive and where they apply. */
export function ProposalsEmpty({
  onHelp,
  onScan,
  helpRef,
}: ProposalListProps & {
  /** The first button (focus target when the last proposal is deleted). */
  readonly helpRef?: Ref<HTMLButtonElement>;
}) {
  return (
    <div class="proposals-empty">
      <span class="proposals-empty-icon" aria-hidden="true">
        <Icon name="proposal" />
      </span>
      <h3>{t('proposals.emptyTitle')}</h3>
      <p>{t('proposals.emptyText')}</p>
      <div class="proposals-empty-actions">
        <Button onClick={onHelp} buttonRef={helpRef}>
          <Icon name="help" />
          {t('proposals.howAgentSends')}
        </Button>
        <Button variant="ghost" onClick={onScan}>
          <Icon name="refresh" />
          {t('proposals.scan')}
        </Button>
      </div>
      <p class="proposals-empty-note">{t('proposals.emptyNote')}</p>
    </div>
  );
}

/** The project folder was not found (moved, renamed or deleted): the list is the last one read. */
function FolderUnavailable() {
  const { session } = useEditor();
  if (!session.proposals.unavailable.value) return null;
  return (
    <Notice tone="warning" size="sm" title={t('proposals.folderUnavailableTitle')}>
      {t('proposals.folderUnavailable')}
    </Notice>
  );
}

/**
 * The list shows during a merge or a restore (decision 36), and the review under way has to end
 * before another opens: the id for the row actions to point at, and the text that says why.
 */
function useBlockedByReview() {
  const origin = useReviewOrigin();
  const id = useId();
  if (origin !== 'merge' && origin !== 'restore') return { id: undefined, reason: null };
  return {
    id,
    reason: (
      <span id={id} class="visually-hidden">
        {t('proposals.finishReviewFirst')}
      </span>
    ),
  };
}

const isOpen = (row: ProposalRowData) => row.proposal.status === 'open';

export function ProposalList({ onHelp, onScan }: ProposalListProps) {
  const { review, session, store, ui } = useEditor();
  const { openReview, report } = useReviewCommands();
  const [scope, setScope] = useState<Scope>('all');
  const [query, setQuery] = useState('');
  const [pending, setPending] = useState<ProposalRowData | null>(null);
  const [removing, setRemoving] = useState(false);
  const rowsRef = useRef<HTMLDivElement>(null);
  const emptyFocus = useRef<HTMLButtonElement>(null);
  // Where the deleted row was: a single owner for focus (the dialog's `returnFocus`, which
  // closes after the action, already without the row; stage 8, F2).
  const removedAt = useRef(0);
  // A merge or restore proposal is not listed (stages #5229, D27, and #5290, D19): the merge notice and
  // History reach it.
  const blocked = useBlockedByReview();
  const rows = review.derived.rows.value.filter((r) => {
    const origin = reviewOrigin(r.proposal);
    return origin !== 'merge' && origin !== 'restore';
  });
  const problems = session.proposals.problems.value;

  const open = rows.filter(isOpen);
  const closed = rows.filter((r) => !isOpen(r));
  const matches = (row: ProposalRowData) =>
    matchesSearch(
      [row.proposal.title, row.proposal.origin ?? '', row.proposal.author ?? ''].join(
        ' ',
      ),
      query,
    );
  const shownOpen = scope === 'closed' ? [] : open.filter(matches);
  const shownClosed = scope === 'open' ? [] : closed.filter(matches);
  const now = new Date();

  // Review, Continue and View open the review (withdrawal only explains that there is nothing to review).
  const onAction = (row: ProposalRowData) => {
    openReview(row.proposal.id);
  };

  const onRemove = (row: ProposalRowData) => {
    removedAt.current = [...shownOpen, ...shownClosed].indexOf(row);
    setPending(row);
  };

  /** The row that takes the place of the deleted one (or the previous one); with no rows, the empty state or the list. */
  const focusAfterRemoval = (): HTMLElement | null => {
    const actions = rowsRef.current?.querySelectorAll<HTMLElement>(
      '[data-proposal-action]',
    );
    if (actions && actions.length > 0) {
      return actions[Math.min(removedAt.current, actions.length - 1)] ?? null;
    }
    return emptyFocus.current ?? rowsRef.current;
  };

  const onConclude = async (row: ProposalRowData) => {
    const result = await review.concludeProposal(row.proposal.id);
    if (result.ok) showToast(ui, concludedText(result.status));
    else report(result.error);
  };

  const confirmRemoval = async (row: ProposalRowData) => {
    setRemoving(true);
    try {
      const result = await review.removeProposal(row.proposal.id);
      if (result.ok) {
        showToast(ui, t('proposals.removed', { title: row.proposal.title }));
      } else {
        report(result.error);
      }
    } finally {
      setRemoving(false);
      setPending(null);
    }
  };

  const removalDialog = pending && (
    <Dialog
      title={t('proposals.removeTitle')}
      alert
      onCancel={() => {
        if (!removing) setPending(null);
      }}
      returnFocus={focusAfterRemoval}
      actions={
        <>
          <Button disabled={removing} onClick={() => setPending(null)}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="danger"
            disabled={removing}
            onClick={() => void confirmRemoval(pending)}
          >
            {t('proposals.removeConfirm')}
          </Button>
        </>
      }
    >
      <p>{t('proposals.removeMessage', { title: pending.proposal.title })}</p>
      {pending.proposal.status === 'applied' && (
        <p class="muted">{t('proposals.removeAppliedNote')}</p>
      )}
    </Dialog>
  );

  // The dialog always stays in the same position of the fragment: deleting the last proposal swaps the
  // list for the empty state without remounting the open dialog.
  if (rows.length === 0 && problems.length === 0) {
    return (
      <>
        <FolderUnavailable />
        <ProposalsEmpty onHelp={onHelp} onScan={onScan} helpRef={emptyFocus} />
        {removalDialog}
      </>
    );
  }

  const group = (label: string, list: readonly ProposalRowData[]) =>
    list.length > 0 && (
      <>
        <div class="review-group" role="presentation">
          <b>{label}</b>
          <span>{list.length}</span>
        </div>
        {list.map((row) => (
          <ProposalRow
            key={row.proposal.id}
            row={row}
            now={now}
            onAction={onAction}
            onOpenNewer={openReview}
            onRemove={onRemove}
            onConclude={(r) => void onConclude(r)}
            removeDisabled={store.locked.value || removing}
            blockedId={blocked.id}
          />
        ))}
      </>
    );

  return (
    <>
      <div class="proposal-list">
        <FolderUnavailable />
        {blocked.reason}
        <div class="review-filters" role="group" aria-label={t('proposals.filters')}>
          <Segmented
            label={t('proposals.scope')}
            value={scope}
            onSelect={setScope}
            items={[
              { id: 'all', label: t('proposals.scopeAll', { count: rows.length }) },
              { id: 'open', label: t('proposals.scopeOpen', { count: open.length }) },
              {
                id: 'closed',
                label: t('proposals.scopeClosed', { count: closed.length }),
              },
            ]}
          />
          <span class="review-search">
            <TextField
              type="search"
              size="sm"
              value={query}
              placeholder={t('proposals.searchPlaceholder')}
              aria-label={t('proposals.search')}
              onInput={(e) => setQuery(e.currentTarget.value)}
            />
          </span>
        </div>
        <div
          role="list"
          aria-label={t('proposals.title')}
          class="proposal-rows"
          ref={rowsRef}
          tabIndex={-1}
        >
          {group(t('proposals.groupOpen'), shownOpen)}
          {group(t('proposals.groupClosed'), shownClosed)}
          {shownOpen.length + shownClosed.length === 0 && rows.length > 0 && (
            <p class="muted review-none">{t('proposals.noMatch')}</p>
          )}
        </div>
        {problems.length > 0 && (
          <Notice tone="warning" size="sm" title={t('proposals.problems')}>
            <ul class="proposal-problems">
              {problems.map((p) => (
                <li key={p.id}>
                  <code>{p.id}</code>: {p.errors[0] ?? ''}
                </li>
              ))}
            </ul>
          </Notice>
        )}
      </div>
      {removalDialog}
    </>
  );
}
