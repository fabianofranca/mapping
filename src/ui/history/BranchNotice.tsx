import { useState } from 'preact/hooks';
import { t } from '../../i18n';
import { branchNotice, dismissBranchNotice } from '../../store/banners';
import type { GitHistory } from '../../store/gitHistory';
import type { SwitchOutcome, SwitchTargetRef } from '../../store/gitSwitch';
import { Banner } from '../Banner';
import { Button } from '../controls';
import { summaryText } from './branchText';
import { SwitchFlow } from './SwitchDialogs';

// The notice of a branch switch (stage #5063, BR4, decision 24): where the project is now and what
// the switch changed, with **Back to `<previous>`** (only when the previous `HEAD` was a branch and
// the open project has a History), or that the target had no project and it was closed.

interface Pending {
  readonly target: SwitchTargetRef;
  readonly outcome: SwitchOutcome;
}

const FINISHED = new Set<SwitchOutcome['status']>(['switched', 'closed', 'current']);

/** Back: the switch runs from the click; an outcome that needs the person opens the dialogs. */
function useBack(history: GitHistory | null, previous: string | null) {
  const [pending, setPending] = useState<Pending | null>(null);
  const back = (): void => {
    if (history === null || previous === null) return;
    const target: SwitchTargetRef = { kind: 'local', name: previous };
    void history.switchBranch(target, {}).then(
      (outcome) => !FINISHED.has(outcome.status) && setPending({ target, outcome }),
      () => setPending({ target, outcome: { status: 'error' } }),
    );
  };
  return { pending, back, close: () => setPending(null) };
}

function SwitchedNotice({
  notice,
  history,
}: {
  readonly notice: Extract<NonNullable<typeof branchNotice.value>, { kind: 'switched' }>;
  readonly history: GitHistory | null;
}) {
  const { pending, back, close } = useBack(history, notice.previous);
  const canGoBack = history !== null && notice.previous !== null;
  return (
    <>
      <Banner
        tone="info"
        role="status"
        onDismiss={dismissBranchNotice}
        action={
          canGoBack && (
            <Button size="sm" onClick={back}>
              {t('history.switch.notice.back', { branch: notice.previous ?? '' })}
            </Button>
          )
        }
      >
        <span data-branch-notice="switched">
          {t('history.switch.notice.switched', { branch: notice.branch })}
          {'. '}
          {summaryText(notice.summary)}
        </span>
      </Banner>
      {pending !== null && history !== null && (
        <SwitchFlow
          history={history}
          target={pending.target}
          initial={pending.outcome}
          onClose={close}
        />
      )}
    </>
  );
}

/**
 * The branch notice, or nothing. `history` is the open project's History (`null` on the start screen
 * or without a repository): without it **Back** is hidden.
 */
export function BranchNotice({ history }: { readonly history: GitHistory | null }) {
  const notice = branchNotice.value;
  if (notice === null) return null;
  if (notice.kind === 'switched')
    return <SwitchedNotice notice={notice} history={history} />;
  return (
    <Banner tone="info" role="status" onDismiss={dismissBranchNotice}>
      <span data-branch-notice="project-missing">
        {t('history.switch.notice.missing', {
          project: notice.project,
          branch: notice.branch,
        })}
      </span>
    </Banner>
  );
}
