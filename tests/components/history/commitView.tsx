import { signal } from '@preact/signals';
import type { OpenProject, HistoryInfo } from '../../../src/app/controller';
import type { Project, Proposal } from '../../../src/model';
import { createDisplayImages } from '../../../src/store/displayImages';
import type { HistorySource, HistoryTarget } from '../../../src/store/historySession';
import { createEditorContextValue } from '../../../src/ui/EditorContext';
import { installFakeCanvas } from '../../canvas/harness';
import { openHarness } from '../../store/proposalHarness';

// A History view's editor context over the in-memory review harness: a read-only session holding the
// project and the proposal that the target's diff would be, so the tests can mount the review
// components of a commit view or of a pair without a Git repository.

export const side = (id: string): HistorySource => ({
  id,
  tree: 't',
  author: 'Ana',
  at: '2026-01-01T00:00:00.000Z',
});

/** One commit and its parent (a commit view), or a pair (a comparison). */
export const COMMIT_TARGET: HistoryTarget = {
  kind: 'snapshot',
  source: side('bbbbbbb'),
  parent: side('aaaaaaa'),
};
export const PAIR_TARGET: HistoryTarget = {
  kind: 'compare',
  before: side('aaaaaaa'),
  after: side('bbbbbbb'),
};

export async function openHistoryContext(
  base: Project,
  proposal: Proposal,
  target: HistoryTarget,
  proposalId: string | null = proposal.id,
  files: Record<string, string> = {},
) {
  installFakeCanvas();
  const harness = await openHarness({
    project: base,
    proposals: [proposal],
    files,
    readOnly: true,
  });
  harness.review.dispose();
  const history: HistoryInfo = {
    target,
    proposalId,
    storage: harness.session.storage as unknown as HistoryInfo['storage'],
  };
  const open: OpenProject = {
    kind: 'folder',
    session: harness.session,
    display: createDisplayImages<ImageBitmap>(() => Promise.resolve(null)),
    localId: null,
    unexported: signal(false),
    history,
  };
  const context = createEditorContextValue(open);
  return { ...harness, context, review: context.review, ui: context.ui };
}
