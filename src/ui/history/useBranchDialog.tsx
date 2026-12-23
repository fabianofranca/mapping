import { useState } from 'preact/hooks';
import { openMergeReview } from '../../app/historyView';
import { INCOMING_REVIEW_ID } from '../../store/mergeIncoming';
import { openProject } from '../../app/controller';
import type { GitHistory } from '../../store/gitHistory';
import type { MergeCandidate } from '../../store/gitMerge';
import { CommitDialog } from './CommitDialog';
import { MergeBranchDialog } from './MergeBranchDialog';
import { NewBranchDialog, type FromBranch } from './NewBranchDialog';

// The branch dialogs of the strip and of the branch picker (stage #4763, GW2 and GW4; #5063, BR4):
// New branch…, Merge branch… and the Commit a merge goes on to. The picker opens the first two with
// a row already chosen (decision 19).

export type BranchDialogKind = 'new' | 'merge' | 'commit';

export interface BranchDialogState {
  readonly kind: BranchDialogKind | null;
  /** New branch from here…: the branch whose tip the dialog starts from. */
  readonly from?: FromBranch;
  /** Merge into `<current>`…: the row already picked. */
  readonly candidate?: MergeCandidate;
}

export function BranchDialogs({
  history,
  dialog,
  prepared,
  close,
}: {
  readonly history: GitHistory;
  readonly dialog: BranchDialogState;
  readonly prepared: (
    noConflict: boolean,
    proposalId: string | null,
    review: boolean,
    revision?: number,
  ) => void;
  readonly close: () => void;
}) {
  return (
    <>
      {dialog.kind === 'new' && (
        <NewBranchDialog history={history} from={dialog.from} onClose={close} />
      )}
      {dialog.kind === 'merge' && (
        <MergeBranchDialog
          history={history}
          initial={dialog.candidate}
          onPrepared={prepared}
          onClose={close}
        />
      )}
      {dialog.kind === 'commit' && <CommitDialog history={history} onClose={close} />}
    </>
  );
}

/** The open dialog; a merge with no conflict goes to the commit (Merge directly) or to the review of what comes in (Review first), one with conflicts to its review. */
export function useBranchDialog() {
  const [dialog, setDialog] = useState<BranchDialogState>({ kind: null });
  const open = (kind: BranchDialogKind, extra: Omit<BranchDialogState, 'kind'> = {}) =>
    setDialog({ kind, ...extra });
  const close = () => setDialog({ kind: null });
  const prepared = (
    noConflict: boolean,
    proposalId: string | null,
    review: boolean,
    revision?: number,
  ): void => {
    if (noConflict && review) {
      // Review first (RV8, D31): the in-memory review of what comes in; its bar has Conclude merge… and Discard merge.
      close();
      openMergeReview(openProject.value, INCOMING_REVIEW_ID, revision);
    } else if (noConflict) setDialog({ kind: 'commit' });
    else {
      close();
      if (proposalId !== null) openMergeReview(openProject.value, proposalId);
    }
  };
  return { dialog, open, close, prepared };
}
