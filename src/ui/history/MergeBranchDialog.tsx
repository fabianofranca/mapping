import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { t, type TranslationKey } from '../../i18n';
import type { BranchList } from '../../storage/git/branches';
import type { GitWriteRefusal } from '../../storage/git/errors';
import { shortHash } from '../../storage/git/history';
import type { GitHistory } from '../../store/gitHistory';
import type {
  MergeCandidate,
  MergePlan,
  MergeReadyPlan,
  MergeRefusal,
  MergeRowInfo,
} from '../../store/gitMerge';
import { Button, TextField, Tooltip } from '../controls';
import { relativeTime } from '../comments/relativeTime';
import { Dialog } from '../Dialog';
import { MergeInTerminalDialog, terminalReasonText } from './MergeInTerminalDialog';

// Merge branch… (stage #4763, GW4, decisions 23 and 24): choose a branch, see what the merge would
// do, and, when it has to go to the terminal, open its steps. Nothing is written here. It publishes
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

/** The candidates of the branch list, local first, then one group per remote. */
function entriesOf({ local, remotes }: BranchList): Entry[] {
  const out: Entry[] = local.map((b) => ({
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
      role="option"
      class="merge-row"
      tabIndex={disabled ? -1 : 0}
      aria-selected={selected}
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

function repoRefusalText(refusal: GitWriteRefusal): string {
  switch (refusal.kind) {
    case 'locked':
      return t('history.merge.refused.locked', { file: refusal.file });
    case 'ref-moved':
      return t('history.merge.refused.ref-moved');
    case 'index-changed':
      return t('history.merge.refused.index-changed');
    case 'unsupported-write':
      return t('history.merge.refused.unsupported', { reason: refusal.reason });
  }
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
  return { state, pick };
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
    <div role="listbox" class="merge-list" aria-label={t('history.merge.listLabel')}>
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

function PrepareButton({ plan }: { readonly plan: MergePlan | null }) {
  const [terminal, setTerminal] = useState(false);
  const ready = plan?.status === 'ready';
  const button = (
    <Button
      variant="primary"
      data-merge-prepare
      disabled={plan?.status !== 'terminal'}
      onClick={() => setTerminal(true)}
    >
      {t('history.merge.prepare')}
    </Button>
  );
  return (
    <>
      {ready ? (
        <Tooltip label={t('history.merge.prepareLater')}>{button}</Tooltip>
      ) : (
        button
      )}
      {terminal && plan?.status === 'terminal' && (
        <MergeInTerminalDialog plan={plan} onClose={() => setTerminal(false)} />
      )}
    </>
  );
}

export function MergeBranchDialog({
  history,
  onClose,
}: {
  readonly history: GitHistory;
  readonly onClose: () => void;
}) {
  const all = history.branches.value;
  const entries = useMemo(() => entriesOf(all), [all]);
  const infos = useRowInfos(history, entries);
  const [filter, setFilter] = useState('');
  const { state, pick } = useMergePlan(history);
  const needle = filter.trim().toLowerCase();
  const shown = entries.filter((e) => e.display.toLowerCase().includes(needle));
  const chosen =
    state.status === 'none' ? null : entries.find((e) => e.key === state.key);
  const plan = state.status === 'done' ? state.plan : null;
  return (
    <Dialog
      title={t('history.merge.title', { branch: history.branch.value?.name ?? 'HEAD' })}
      size="md"
      onCancel={onClose}
      actions={
        <>
          <span class="muted merge-discard">{t('history.merge.discard')}</span>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <PrepareButton plan={plan} />
        </>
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
      </div>
    </Dialog>
  );
}
