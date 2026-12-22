import { useMemo, useState } from 'preact/hooks';
import { t } from '../../i18n';
import {
  replacementState,
  type ReplacementPair,
  type ReplacementState,
  type ReviewTarget,
} from '../../model';
import { Button, IconButton } from '../controls';
import { Notice } from '../Notice';
import { useEditor } from '../EditorContext';
import { DecisionMark } from './DecisionMark';
import { proposalKey, reviewKey } from './mergeText';
import { NoteField, useHasNote, useNotesAllowed } from './NoteField';
import { pairPreviewPlan } from './previewPlan';
import { IssueNotices } from './ReviewHeader';
import { Thumb } from './ReviewPreview';
import { replacementRows, sideName, sideType, type SideRead } from './replacementRows';
import { setDecideEach } from './replacementUi';
import { useDecidable, useDecideSides, useReviewOrigin } from './useReview';

// The Replacement card (stage #3206, RV7, decision 12): a removed marking and the marking created
// in its place, reviewed as one replacement: Before and After side by side, a table of what
// differs, and one decision for every change of both sides (one Undo). "Decide each side" leaves
// the card for the side's own summary.

const MARK: Record<ReplacementState, 'undecided' | 'accepted' | 'rejected' | 'partial'> =
  {
    undecided: 'undecided',
    accepted: 'accepted',
    kept: 'rejected',
    separate: 'partial',
  };

interface ReplacementCardProps {
  readonly pair: ReplacementPair;
}

function SideLine({
  caption,
  side,
}: {
  readonly caption: string;
  readonly side: SideRead;
}) {
  return (
    <p class="review-replacement-side">
      <b>{caption}</b>
      <span>
        {t('review.replacement.side', { name: sideName(side), type: sideType(side) })}
      </span>
    </p>
  );
}

/** The card's title and its decision state; only the title in a history session. */
function StateLine({ state }: { readonly state: ReplacementState }) {
  const decidable = useDecidable();
  const origin = useReviewOrigin();
  const tone = origin === 'merge' ? 'merge' : undefined;
  return (
    <div class="review-header-state">
      {decidable && <DecisionMark state={MARK[state]} tone={tone} decorative />}
      <b>{t('review.replacement.title')}</b>
      {decidable && (
        <span class="muted">
          {t(
            state === 'accepted' || state === 'undecided'
              ? reviewKey(origin, `replacement.state.${state}`)
              : `review.replacement.state.${state}`,
          )}
        </span>
      )}
    </div>
  );
}

interface ReplacementActionsProps {
  readonly pair: ReplacementPair;
  readonly open: boolean;
  readonly oldName: string;
  readonly noteOn: boolean;
  readonly onNote: () => void;
}

/** Accept replacement, Keep, Decide each side and the note button; none in a history session. */
function ReplacementActions({
  pair,
  open,
  oldName,
  noteOn,
  onNote,
}: ReplacementActionsProps) {
  const { review } = useEditor();
  const decideSides = useDecideSides();
  const decidable = useDecidable();
  const origin = useReviewOrigin();
  const notesAllowed = useNotesAllowed();
  if (!decidable) return null;
  return (
    <div class="review-header-actions">
      <Button
        variant="primary"
        size="sm"
        disabled={!open}
        onClick={() => decideSides(pair.changeIds, 'accepted')}
      >
        {t(reviewKey(origin, 'replacement.accept'))}
      </Button>
      <Button
        size="sm"
        disabled={!open}
        onClick={() => decideSides(pair.changeIds, 'rejected')}
      >
        {t('review.replacement.keep', { name: oldName })}
      </Button>
      <Button
        size="sm"
        variant="ghost"
        onClick={() => setDecideEach(review, pair.removed, true)}
      >
        {t('review.replacement.decideEach')}
      </Button>
      {open && notesAllowed && (
        <IconButton
          icon="note"
          size="sm"
          label={t('review.note.add')}
          pressed={noteOn}
          onClick={onNote}
        />
      )}
    </div>
  );
}

export function ReplacementCard({ pair }: ReplacementCardProps) {
  const { review, store } = useEditor();
  const [noteShown, setNoteShown] = useState(false);
  const [noteFocus, setNoteFocus] = useState(0);
  // The pair's note lives on the created side, whichever side is selected.
  const target: ReviewTarget = { level: 'item', id: pair.created };
  const hasNote = useHasNote(target);
  const d = review.derived;
  const proposal = d.proposal.value;
  const current = store.committed.value;
  const preview = d.fullPreview.value;
  const warnings = d.replacementWarnings.value;

  const before: SideRead = { project: current, id: pair.removed };
  const after: SideRead = { project: preview, id: pair.created };
  const plan = useMemo(
    () =>
      current ? pairPreviewPlan(current, preview, pair.removed, pair.created) : null,
    [current, preview, pair.removed, pair.created],
  );
  const rows = replacementRows(before, after);
  if (!proposal) return null;
  const state = replacementState(proposal, pair);
  const open = proposal.status === 'open';
  const lockedText = t(proposalKey(proposal, 'locked.text'));
  const locked = pair.changeIds.some((id) => d.situation.value.get(id)?.locked === true);
  const warning = warnings.find((w) => w.pair.removed === pair.removed);
  const oldName = sideName(before);
  const newName = sideName(after);

  return (
    <section
      class="review-replacement"
      role="region"
      aria-label={t('review.replacement.title')}
    >
      <StateLine state={state} />
      {plan && (
        <div class="review-preview review-replacement-preview">
          {plan.before && (
            <Thumb
              caption={t('review.preview.before')}
              name={t('review.preview.beforeName', { name: oldName })}
              itemId={plan.removed}
              side={plan.before}
              frame={plan.frame}
            />
          )}
          {plan.after && (
            <Thumb
              caption={t('review.preview.after')}
              name={t('review.preview.afterName', { name: newName })}
              itemId={plan.created}
              side={plan.after}
              frame={plan.frame}
            />
          )}
        </div>
      )}
      <SideLine caption={t('review.preview.before')} side={before} />
      <SideLine caption={t('review.preview.after')} side={after} />
      <table
        class="review-replacement-table"
        aria-label={t('review.replacement.tableLabel')}
      >
        <thead>
          <tr>
            <th scope="col">{t('review.replacement.column.field')}</th>
            <th scope="col">{t('review.preview.before')}</th>
            <th scope="col">{t('review.preview.after')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key}>
              <th scope="row">{row.label}</th>
              <td>{row.before}</td>
              <td>{row.after}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <IssueNotices target={target} ids={pair.changeIds} open={open} />
      {locked && (
        <Notice tone="warning" size="sm" icon="lock" title={t('review.locked.title')}>
          <span>{lockedText}</span>
        </Notice>
      )}
      {warning && (
        <p class="review-replacement-warning" role="status">
          {t(proposalKey(proposal, 'replacement.warning'), {
            new: newName,
            old: oldName,
          })}
        </p>
      )}
      <ReplacementActions
        pair={pair}
        open={open}
        oldName={oldName}
        noteOn={noteShown || hasNote}
        onNote={() => {
          setNoteShown(true);
          setNoteFocus((n) => n + 1);
        }}
      />
      <NoteField
        target={target}
        show={noteShown}
        focusSeq={noteFocus}
        rejected={state === 'kept'}
        onHide={() => setNoteShown(false)}
      />
    </section>
  );
}
