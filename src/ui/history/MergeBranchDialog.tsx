import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { t, type TranslationKey } from '../../i18n';
import type { BranchList } from '../../storage/git/branches';
import { shortHash } from '../../storage/git/history';
import type { GitHistory } from '../../store/gitHistory';
import type {
  MergeCandidate,
  MergePlan,
  MergeReadyPlan,
  MergeRefusal,
  MergeRowInfo,
} from '../../store/gitMerge';
import { Button, TextField } from '../controls';
import { relativeTime } from '../comments/relativeTime';
import { Dialog } from '../Dialog';
import { MergeInTerminalDialog, terminalReasonText } from './MergeInTerminalDialog';
import { repoRefusalText } from './mergeText';
import { PrepareOutcome, usePrepareMerge, type PrepareState } from './PrepareMerge';

// Merge branch… (stage #4763, GW4, decisions 23 and 24): choose a branch, see what the merge would
// do, and, when it has to go to the terminal, open its steps. **Prepare merge** (GW5, decision 25)
// asks for the write permission from the click and starts the merge: a merge with no conflict offers
// Review first (the in-memory review of what comes in) or Merge directly (the commit dialog), one with
// conflicts goes to the review of its merge proposal; an unfinished one
// says the merge is in progress and offers Discard. It publishes
// `data-merge-branch`, `data-merge-ahead`, `data-merge-capped` and `data-merge-merged` on each row,
// and `data-merge-preview` (with `data-merge-status` and the counts) for the tests and the tester.

/** The paths a refusal lists before "and N more". */
const PATH_CAP = 10;

interface Entry {
  readonly key: string;
  readonly display: string;
  readonly candidate: MergeCandidate;
  /** `null` for the Local section, else the remote. */
  readonly section: string | null;
}

/**
 * The candidates of the branch list, local first, then one group per remote. The current branch
 * (`currentRef`) is not one: merging it into itself is meaningless. Remote-tracking rows stay.
 */
function entriesOf({ local, remotes }: BranchList, currentRef: string | null): Entry[] {
  const out: Entry[] = local
    .filter((b) => b.ref !== currentRef)
    .map((b) => ({
      key: b.ref,
      display: b.name,
      section: null,
      candidate: { name: b.name, ref: b.ref, hash: b.hash, remote: null },
    }));
  for (const group of remotes) {
    for (const b of group.branches) {
      out.push({
        key: b.ref,
        display: `${group.remote}/${b.name}`,
        section: group.remote,
        candidate: { name: b.name, ref: b.ref, hash: b.hash, remote: group.remote },
      });
    }
  }
  return out;
}

/** The candidates of the connected repository, without its current branch. */
function useEntries(history: GitHistory): Entry[] {
  const all = history.branches.value;
  const currentRef = history.branch.value?.ref ?? null;
  return useMemo(() => entriesOf(all, currentRef), [all, currentRef]);
}

type Infos = ReadonlyMap<string, MergeRowInfo | null>;

/** Reads the row info one row at a time, in order; a failed read leaves the row without counts. */
function useRowInfos(history: GitHistory, entries: readonly Entry[]): Infos {
  const [infos, setInfos] = useState<Infos>(new Map());
  useEffect(() => {
    let alive = true;
    void (async () => {
      for (const entry of entries) {
        const info = await history.mergeRowInfo(entry.candidate).catch(() => null);
        if (!alive) return;
        setInfos((prev) => new Map(prev).set(entry.key, info));
      }
    })();
    return () => {
      alive = false;
    };
  }, [history, entries]);
  return infos;
}

function countText(key: string, count: number, params: Record<string, string | number>) {
  const one = count === 1;
  return t((one ? `${key}One` : key) as TranslationKey, { count, ...params });
}

function aheadText(info: MergeRowInfo): string {
  if (info.capped) return t('history.merge.row.aheadCapped', { count: info.ahead });
  return countText('history.merge.row.ahead', info.ahead, {});
}

function rowAttrs(info: MergeRowInfo | null | undefined) {
  if (!info) return {};
  return {
    'data-merge-ahead': info.ahead,
    'data-merge-capped': info.capped ? '' : undefined,
    'data-merge-merged': info.merged ? 'true' : 'false',
  };
}

function RowDetails({ info }: { readonly info: MergeRowInfo }) {
  return (
    <span class="merge-row-meta muted">
      <span>{info.author}</span>
      <span>{relativeTime(info.at)}</span>
      <span>{aheadText(info)}</span>
      {info.touchesProject && (
        <span class="merge-row-tag">{t('history.merge.row.touches')}</span>
      )}
      {info.merged && <span class="merge-row-tag">{t('history.merge.row.merged')}</span>}
    </span>
  );
}

function BranchRow({
  entry,
  info,
  selected,
  onPick,
}: {
  readonly entry: Entry;
  readonly info: MergeRowInfo | null | undefined;
  readonly selected: boolean;
  readonly onPick: () => void;
}) {
  const disabled = !info || info.merged;
  const pick = (): void => {
    if (!disabled) onPick();
  };
  return (
    <div
      role="button"
      class="merge-row"
      tabIndex={disabled ? -1 : 0}
      aria-pressed={selected}
      aria-disabled={disabled}
      data-merge-branch={entry.display}
      {...rowAttrs(info)}
      onClick={pick}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          pick();
        }
      }}
    >
      <span class="merge-row-name">
        {entry.display}
        <span class="muted merge-row-hash">{shortHash(entry.candidate.hash)}</span>
      </span>
      {info && <RowDetails info={info} />}
    </div>
  );
}

function BranchSection({
  title,
  entries,
  infos,
  selected,
  onPick,
}: {
  readonly title: string;
  readonly entries: readonly Entry[];
  readonly infos: Infos;
  readonly selected: string | null;
  readonly onPick: (entry: Entry) => void;
}) {
  return (
    <div role="group" aria-label={title} class="merge-section">
      <h3 class="merge-section-title">{title}</h3>
      {entries.map((entry) => (
        <BranchRow
          key={entry.key}
          entry={entry}
          info={infos.get(entry.key)}
          selected={selected === entry.key}
          onPick={() => onPick(entry)}
        />
      ))}
    </div>
  );
}

function PathList({ paths }: { readonly paths: readonly string[] }) {
  const more = paths.length - PATH_CAP;
  return (
    <ul class="merge-paths">
      {paths.slice(0, PATH_CAP).map((path) => (
        <li key={path}>{path}</li>
      ))}
      {more > 0 && <li>{t('history.merge.refused.more', { count: more })}</li>}
    </ul>
  );
}

function RefusalBody({ refusal }: { readonly refusal: MergeRefusal }) {
  switch (refusal.kind) {
    case 'repo':
      return <p>{repoRefusalText(refusal.refusal)}</p>;
    case 'detached-head':
      return <p>{t('history.merge.refused.detached')}</p>;
    case 'merge-in-progress':
      return <p>{t('history.merge.refused.inProgress')}</p>;
    case 'dirty':
      return (
        <>
          <p>{t('history.merge.refused.dirty')}</p>
          <PathList paths={refusal.paths} />
          <p>
            {t(
              refusal.project
                ? 'history.merge.refused.dirtyProject'
                : 'history.merge.refused.dirtyOther',
            )}
          </p>
        </>
      );
    case 'untracked':
      return (
        <>
          <p>{t('history.merge.refused.untracked')}</p>
          <PathList paths={refusal.paths} />
          <p>{t('history.merge.refused.untrackedFix')}</p>
        </>
      );
  }
}

function ReadyBody({ plan }: { readonly plan: MergeReadyPlan }) {
  return (
    <>
      <p class="muted">
        {t('history.merge.base', {
          hash: shortHash(plan.base.hash),
          subject: plan.base.subject,
        })}
      </p>
      <ul class="merge-counts">
        <li>{countText('history.merge.direct', plan.direct, {})}</li>
        <li>{countText('history.merge.conflicts', plan.conflicts, {})}</li>
        <li>{countText('history.merge.outside', plan.outside, {})}</li>
        {plan.kept > 0 && <li>{countText('history.merge.kept', plan.kept, {})}</li>}
      </ul>
      <p>
        <strong>
          {plan.conflicts > 0
            ? countText('history.merge.next.conflicts', plan.conflicts, {})
            : t('history.merge.next.commit')}
        </strong>
      </p>
      {plan.fastForward && <p class="muted">{t('history.merge.fastForward')}</p>}
    </>
  );
}

function PlanBody({
  plan,
  retry,
}: {
  readonly plan: MergePlan;
  readonly retry: () => void;
}) {
  switch (plan.status) {
    case 'ready':
      return <ReadyBody plan={plan} />;
    case 'terminal':
      return (
        <>
          <p>
            <strong>{t('history.merge.terminal.title')}</strong>
          </p>
          <ul class="merge-reasons">
            {plan.reasons.map((reason, i) => (
              <li key={i}>{terminalReasonText(reason)}</li>
            ))}
          </ul>
          <p class="muted">{t('history.merge.terminal.hint')}</p>
        </>
      );
    case 'refused':
      return <RefusalBody refusal={plan.refusal} />;
    case 'error':
      return (
        <>
          <p class="field-error" role="alert">
            {t('history.merge.error')}
          </p>
          <Button size="sm" onClick={retry}>
            {t('history.retry')}
          </Button>
        </>
      );
  }
}

function Preview({
  plan,
  retry,
}: {
  readonly plan: MergePlan;
  readonly retry: () => void;
}) {
  const ready = plan.status === 'ready' ? plan : null;
  return (
    <section
      class="merge-preview"
      data-merge-preview
      data-merge-status={plan.status}
      data-merge-direct={ready?.direct}
      data-merge-conflicts={ready?.conflicts}
      data-merge-outside={ready?.outside}
    >
      <PlanBody plan={plan} retry={retry} />
    </section>
  );
}

type PlanState =
  | { readonly status: 'none' }
  | { readonly status: 'busy'; readonly key: string }
  | { readonly status: 'done'; readonly key: string; readonly plan: MergePlan };

/** The chosen row and its plan; a late answer for a row no longer chosen is dropped. */
function useMergePlan(history: GitHistory) {
  const [state, setState] = useState<PlanState>({ status: 'none' });
  const latest = useRef<string | null>(null);
  const pick = (entry: Entry): void => {
    latest.current = entry.key;
    setState({ status: 'busy', key: entry.key });
    const done = (plan: MergePlan): void => {
      if (latest.current === entry.key)
        setState({ status: 'done', key: entry.key, plan });
    };
    history
      .planMerge(entry.candidate)
      .then(done, () => done({ status: 'error', candidate: entry.candidate }));
  };
  /** Shows `plan` for the chosen row (the recomputed plan Prepare merge refused on). */
  const show = (plan: MergePlan): void =>
    setState((s) => (s.status === 'none' ? s : { status: 'done', key: s.key, plan }));
  return { state, pick, show };
}

/** Picks `initial` once, as soon as its row is among the entries. */
function useInitialPick(
  entries: readonly Entry[],
  pick: (entry: Entry) => void,
  initial: MergeCandidate | undefined,
): void {
  const done = useRef(false);
  useEffect(() => {
    if (done.current || initial === undefined) return;
    const entry = entries.find((e) => e.key === initial.ref);
    if (!entry) return;
    done.current = true;
    pick(entry);
  });
}

function Steps() {
  const steps = ['choose', 'review', 'commit'] as const;
  return (
    <ol class="merge-steps-strip" aria-label={t('history.merge.steps')}>
      {steps.map((step, i) => (
        <li key={step} aria-current={i === 0 ? 'step' : undefined}>
          {i + 1} {t(`history.merge.step.${step}` as TranslationKey)}
          {i < steps.length - 1 && <span aria-hidden="true"> › </span>}
        </li>
      ))}
    </ol>
  );
}

function BranchList({
  entries,
  infos,
  selected,
  onPick,
}: {
  readonly entries: readonly Entry[];
  readonly infos: Infos;
  readonly selected: string | null;
  readonly onPick: (entry: Entry) => void;
}) {
  const sections = [
    null,
    ...new Set(entries.map((e) => e.section).filter((s) => s !== null)),
  ];
  return (
    <div role="group" class="merge-list" aria-label={t('history.merge.listLabel')}>
      {entries.length === 0 && <p class="muted">{t('history.merge.none')}</p>}
      {sections.map((section) => {
        const rows = entries.filter((e) => e.section === section);
        if (rows.length === 0) return null;
        const title =
          section === null
            ? t('history.merge.section.local')
            : t('history.merge.section.remote', { remote: section });
        return (
          <BranchSection
            key={section ?? ''}
            title={title}
            entries={rows}
            infos={infos}
            selected={selected}
            onPick={onPick}
          />
        );
      })}
    </div>
  );
}

/** A ready plan with no conflict: the dialog says so and offers the review before the merge (stage #5229, RV8, D9). */
function isCleanPlan(plan: MergePlan | null): boolean {
  return plan?.status === 'ready' && plan.conflicts === 0;
}

/** With no conflict the button merges directly (Review first is the primary); else it prepares the merge. */
function prepareLabel(clean: boolean): TranslationKey {
  return clean ? 'history.merge.mergeDirect' : 'history.merge.prepare';
}

/** A ready or terminal plan, and no Prepare under way or finished: the buttons are on. */
function canPrepare(plan: MergePlan | null, prepare: PrepareState): boolean {
  const idle = prepare.status === 'idle' || prepare.status === 'failed';
  return idle && (plan?.status === 'ready' || plan?.status === 'terminal');
}

function ReviewFirstButton({
  enabled,
  onReview,
}: {
  readonly enabled: boolean;
  readonly onReview: () => void;
}) {
  return (
    <Button
      variant="primary"
      data-merge-review-first
      disabled={!enabled}
      onClick={onReview}
    >
      {t('history.merge.reviewFirst')}
    </Button>
  );
}

function PrepareButton({
  plan,
  prepare,
  onPrepare,
  onReview,
}: {
  readonly plan: MergePlan | null;
  readonly prepare: PrepareState;
  readonly onPrepare: () => void;
  readonly onReview: () => void;
}) {
  const [terminal, setTerminal] = useState(false);
  const status = plan?.status;
  const enabled = canPrepare(plan, prepare);
  const clean = isCleanPlan(plan);
  return (
    <>
      {clean && <ReviewFirstButton enabled={enabled} onReview={onReview} />}
      <Button
        variant={clean ? 'default' : 'primary'}
        data-merge-prepare
        disabled={!enabled}
        onClick={status === 'ready' ? onPrepare : () => setTerminal(true)}
      >
        {t(prepareLabel(clean))}
      </Button>
      {terminal && plan?.status === 'terminal' && (
        <MergeInTerminalDialog plan={plan} onClose={() => setTerminal(false)} />
      )}
    </>
  );
}

const ignore = (): void => undefined;

/** The row the plan is for; `null` before one was picked. */
function chosenOf(state: PlanState, entries: readonly Entry[]): Entry | null {
  if (state.status === 'none') return null;
  return entries.find((e) => e.key === state.key) ?? null;
}

function DialogActions({
  plan,
  prepare,
  onPrepare,
  onReview,
  onClose,
}: {
  readonly plan: MergePlan | null;
  readonly prepare: PrepareState;
  readonly onPrepare: () => void;
  readonly onReview: () => void;
  readonly onClose: () => void;
}) {
  // The note announces what Prepare does: only a plan that can start a merge (or one under way) has it.
  const canDiscard =
    plan?.status === 'ready' ||
    prepare.status === 'running' ||
    prepare.status === 'incomplete';
  return (
    <>
      {canDiscard && (
        <span class="muted merge-discard">{t('history.merge.discard')}</span>
      )}
      <Button disabled={prepare.status === 'running'} onClick={onClose}>
        {prepare.status === 'incomplete' ? t('common.close') : t('common.cancel')}
      </Button>
      <PrepareButton
        plan={plan}
        prepare={prepare}
        onPrepare={onPrepare}
        onReview={onReview}
      />
    </>
  );
}

export function MergeBranchDialog({
  history,
  onPrepared,
  onClose,
  initial,
}: {
  readonly history: GitHistory;
  /** A row already picked on open (Merge into <current>…, decision 19). */
  readonly initial?: MergeCandidate;
  /** The merge started: `noConflict` goes to the commit dialog (or, with `review`, to the review of what comes in), else to the review of the proposal. */
  readonly onPrepared: (
    noConflict: boolean,
    proposalId: string | null,
    review: boolean,
    revision?: number,
  ) => void;
  readonly onClose: () => void;
}) {
  const entries = useEntries(history);
  const infos = useRowInfos(history, entries);
  const [filter, setFilter] = useState('');
  const { state, pick, show } = useMergePlan(history);
  useInitialPick(entries, pick, initial);
  const prepare = usePrepareMerge(history, { onPrepared, onPlan: show });
  const needle = filter.trim().toLowerCase();
  const shown = entries.filter((e) => e.display.toLowerCase().includes(needle));
  const chosen = chosenOf(state, entries);
  const plan = state.status === 'done' ? state.plan : null;
  return (
    <Dialog
      title={t('history.merge.title', { branch: history.branch.value?.name ?? 'HEAD' })}
      size="md"
      onCancel={prepare.state.status === 'running' ? ignore : onClose}
      actions={
        <DialogActions
          plan={plan}
          prepare={prepare.state}
          onPrepare={() => chosen && prepare.run(chosen.candidate)}
          onReview={() => chosen && prepare.run(chosen.candidate, true)}
          onClose={onClose}
        />
      }
    >
      <div class="merge-dialog">
        <Steps />
        <TextField
          aria-label={t('history.merge.filter')}
          placeholder={t('history.merge.filter')}
          value={filter}
          onInput={(e) => setFilter(e.currentTarget.value)}
        />
        <BranchList
          entries={shown}
          infos={infos}
          selected={chosen?.key ?? null}
          onPick={pick}
        />
        {state.status === 'busy' && (
          <p class="muted" role="status">
            {t('history.merge.checking')}
          </p>
        )}
        {plan && chosen && <Preview plan={plan} retry={() => pick(chosen)} />}
        <PrepareOutcome state={prepare.state} history={history} />
      </div>
    </Dialog>
  );
}
