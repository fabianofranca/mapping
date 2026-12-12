import type { RefObject } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { t } from '../../i18n';
import type { Branch, BranchList } from '../../storage/git/branches';
import { shortHash } from '../../storage/git/history';
import type { BranchRowInfo, DeleteOutcome, GitHistory } from '../../store/gitHistory';
import type { MergeCandidate } from '../../store/gitMerge';
import type { SwitchOutcome, SwitchTargetRef } from '../../store/gitSwitch';
import { ActionMenu, type ActionMenuItem } from '../ActionMenu';
import { TextField } from '../controls';
import { useOptionalEditor } from '../EditorContext';
import { Popover } from '../Popover';
import { DeleteFlow } from './DeleteBranchDialog';
import { SwitchFlow } from './SwitchDialogs';
import { BranchDialogs, useBranchDialog } from './useBranchDialog';

// The branch picker (stage #5063, BR4, decisions 1, 10, 19 and 25): the popover the branch name opens in
// the History strip and in the status bar. A filter, Local, one section per remote ("as of the last
// fetch"), each row with ahead/behind and a merged badge filled lazily, and the row's ⋯ menu. The host
// owns the popover and what the menu opens (the dialogs and the switch flow).

interface PickerRow {
  /** The full ref. */
  readonly ref: string;
  readonly hash: string;
  /** The short name: `feature/x`. */
  readonly name: string;
  /** What the row shows and Copy name copies: `feature/x`, or `origin/x` for a remote one. */
  readonly display: string;
  /** `null` for a local branch. */
  readonly remote: string | null;
  readonly current: boolean;
  /** A remote row whose local branch of that name exists. */
  readonly localExists: boolean;
}

interface Section {
  readonly key: string;
  readonly title: string;
  readonly remote: string | null;
  readonly rows: readonly PickerRow[];
}

const targetOf = (row: PickerRow): SwitchTargetRef =>
  row.remote === null
    ? { kind: 'local', name: row.name }
    : { kind: 'remote', remote: row.remote, name: row.name };

const candidateOf = (row: PickerRow): MergeCandidate => ({
  name: row.name,
  ref: row.ref,
  hash: row.hash,
  remote: row.remote,
});

function rowOf(
  branch: Branch,
  remote: string | null,
  currentRef: string | null,
  localNames: ReadonlySet<string>,
): PickerRow {
  return {
    ref: branch.ref,
    hash: branch.hash,
    name: branch.name,
    display: remote === null ? branch.name : `${remote}/${branch.name}`,
    remote,
    current: remote === null && branch.ref === currentRef,
    localExists: remote !== null && localNames.has(branch.name),
  };
}

/** Local (the current branch first, then by name) and one section per remote, narrowed by the filter. */
function sectionsOf(
  list: BranchList,
  currentRef: string | null,
  filter: string,
): Section[] {
  const localNames = new Set(list.local.map((b) => b.name));
  const needle = filter.trim().toLowerCase();
  const keep = (row: PickerRow) => row.display.toLowerCase().includes(needle);
  const local = list.local
    .map((b) => rowOf(b, null, currentRef, localNames))
    .filter(keep)
    .sort((a, b) => Number(b.current) - Number(a.current));
  const out: Section[] = [
    { key: 'local', title: t('history.merge.section.local'), remote: null, rows: local },
  ];
  for (const group of list.remotes) {
    const rows = group.branches
      .map((b) => rowOf(b, group.remote, currentRef, localNames))
      .filter(keep);
    out.push({
      key: `remote:${group.remote}`,
      title: t('history.merge.section.remote', { remote: group.remote }),
      remote: group.remote,
      rows,
    });
  }
  return out.filter((s) => s.rows.length > 0);
}

// ---- Availability (decisions 10, 19 and 25)

interface Context {
  readonly currentName: string | null;
  readonly blocked: boolean;
  readonly canWrite: boolean;
  readonly inReview: boolean;
  readonly onSwitch: (row: PickerRow) => void;
  readonly onNew: (row: PickerRow) => void;
  readonly onMerge: (row: PickerRow) => void;
  readonly onDelete: (row: PickerRow) => void;
}

/** Why Switch is not available on this row; `undefined` when it is. */
function switchReason(row: PickerRow, ctx: Context): string | undefined {
  if (row.current) return t('history.picker.onThis');
  if (row.localExists) return t('history.picker.localExists', { name: row.name });
  if (ctx.blocked) return t('history.branch.blocked');
  if (ctx.inReview) return t('history.picker.leaveReview');
  return undefined;
}

function copyName(name: string): void {
  try {
    void navigator.clipboard?.writeText(name).catch(() => undefined);
  } catch {
    // No clipboard here: the name stays on the row.
  }
}

function writeItems(row: PickerRow, ctx: Context): ActionMenuItem[] {
  const reason = switchReason(row, ctx);
  const blocked = ctx.blocked ? t('history.branch.blocked') : undefined;
  const items: ActionMenuItem[] = [
    {
      label: t('history.picker.switch'),
      onSelect: () => ctx.onSwitch(row),
      disabled: reason !== undefined,
      title: reason,
    },
    {
      label: t('history.picker.newFrom'),
      onSelect: () => ctx.onNew(row),
      disabled: ctx.blocked,
      title: blocked,
    },
  ];
  if (!row.current && ctx.currentName !== null) {
    items.push({
      label: t('history.picker.mergeInto', { branch: ctx.currentName }),
      onSelect: () => ctx.onMerge(row),
      disabled: ctx.blocked,
      title: blocked,
    });
  }
  if (row.remote === null) {
    // Delete is for local branches only (decision 8); the current one cannot be deleted.
    items.push({
      label: t('history.picker.delete'),
      onSelect: () => ctx.onDelete(row),
      disabled: row.current || ctx.blocked,
      title: row.current ? t('history.picker.deleteCurrent') : blocked,
    });
  }
  return items;
}

function menuItems(row: PickerRow, ctx: Context): ActionMenuItem[] {
  const copy: ActionMenuItem = {
    label: t('history.picker.copy'),
    onSelect: () => copyName(row.display),
  };
  return ctx.canWrite ? [...writeItems(row, ctx), copy] : [copy];
}

// ---- Rows

type Infos = ReadonlyMap<string, BranchRowInfo | null>;

const infoKey = (row: PickerRow) => `${row.ref}:${row.hash}`;

/** Ahead, behind and merged of the rows on screen, one row at a time; a failed read leaves the row bare. */
function useRowInfos(history: GitHistory, rows: readonly PickerRow[]): Infos {
  const [infos, setInfos] = useState<Infos>(new Map());
  const asked = useRef(new Set<string>());
  const wanted = rows.filter((r) => !r.current).map((r) => r);
  const signature = wanted.map(infoKey).join('|');
  useEffect(() => {
    let alive = true;
    void (async () => {
      for (const row of wanted) {
        const key = infoKey(row);
        if (asked.current.has(key)) continue;
        asked.current.add(key);
        const info = await history.branchRowInfo(row).catch(() => null);
        if (!alive) {
          asked.current.delete(key);
          return;
        }
        setInfos((prev) => new Map(prev).set(key, info));
      }
    })();
    return () => {
      alive = false;
    };
    // `wanted` follows `signature`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [history, signature]);
  return infos;
}

function countText(count: number, capped: boolean): string {
  return capped ? `${count}+` : String(count);
}

function rowAttrs(row: PickerRow, info: BranchRowInfo | null | undefined) {
  const attrs: Record<string, string | number | undefined> = {
    'data-branch-row': row.ref,
    'data-branch-current': row.current ? '' : undefined,
  };
  if (!info) return attrs;
  attrs['data-branch-ahead'] = info.ahead;
  attrs['data-branch-behind'] = info.behind;
  attrs['data-branch-merged'] = info.merged ? 'true' : 'false';
  return attrs;
}

function RowCounts({ info }: { readonly info: BranchRowInfo }) {
  const ahead = countText(info.ahead, info.aheadCapped);
  const behind = countText(info.behind, info.behindCapped);
  return (
    <span
      class="branch-row-counts muted"
      title={t('history.picker.countsTitle', { ahead, behind })}
    >
      {t('history.picker.counts', { ahead, behind })}
    </span>
  );
}

function PickerRowView({
  row,
  info,
  ctx,
}: {
  readonly row: PickerRow;
  readonly info: BranchRowInfo | null | undefined;
  readonly ctx: Context;
}) {
  const reason = switchReason(row, ctx);
  const enabled = ctx.canWrite && reason === undefined;
  const open = (e: KeyboardEvent) => {
    const wanted =
      e.key === 'ArrowRight' ||
      e.key === 'ContextMenu' ||
      (e.key === 'F10' && e.shiftKey);
    if (!wanted) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement)
      .closest('[data-branch-row]')
      ?.querySelector<HTMLElement>('[aria-haspopup="menu"]')
      ?.click();
  };
  return (
    <li class="branch-row" {...rowAttrs(row, info)}>
      {/* Exception to Button: the whole row is the switch target (docs/DESIGN-SYSTEM.md, "Loose buttons") */}
      <button
        type="button"
        class="branch-row-main"
        data-branch-switch
        aria-disabled={enabled ? undefined : true}
        aria-current={row.current ? 'true' : undefined}
        title={enabled ? undefined : reason}
        onClick={() => enabled && ctx.onSwitch(row)}
        onKeyDown={open}
      >
        <span class="branch-row-name">{row.display}</span>
        {row.current && <span class="branch-row-tag">{t('history.picker.current')}</span>}
        <span class="muted branch-row-hash">{shortHash(row.hash)}</span>
        {info && <RowCounts info={info} />}
        {info?.merged && <span class="branch-row-tag">{t('history.picker.merged')}</span>}
      </button>
      <ActionMenu
        label={t('history.picker.menu', { name: row.display })}
        icon="more"
        items={menuItems(row, ctx)}
      />
    </li>
  );
}

function SectionView({
  section,
  infos,
  ctx,
}: {
  readonly section: Section;
  readonly infos: Infos;
  readonly ctx: Context;
}) {
  return (
    <section class="branch-section" aria-label={section.title}>
      <h3 class="branch-section-title">
        {section.title}
        {section.remote !== null && (
          <span class="muted"> · {t('history.picker.fetchNote')}</span>
        )}
      </h3>
      <ul class="branch-rows">
        {section.rows.map((row) => (
          <PickerRowView
            key={row.ref}
            row={row}
            info={infos.get(infoKey(row))}
            ctx={ctx}
          />
        ))}
      </ul>
    </section>
  );
}

const MAIN = '[data-branch-switch], [data-branch-filter]';

/** ArrowUp and ArrowDown walk the filter and the rows' main buttons; the ⋯ menu has its own keys. */
function walk(e: KeyboardEvent): void {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  const target = e.target as HTMLElement;
  if (!target.matches(MAIN)) return;
  const stops = [...(e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>(MAIN)];
  const at = stops.indexOf(target);
  const next = stops[at + (e.key === 'ArrowDown' ? 1 : -1)];
  e.preventDefault();
  next?.focus();
}

function PickerBody({
  history,
  ctx,
}: {
  readonly history: GitHistory;
  readonly ctx: Context;
}) {
  const [filter, setFilter] = useState('');
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => field.current?.focus(), []);
  const sections = sectionsOf(
    history.branches.value,
    history.branch.value?.ref ?? null,
    filter,
  );
  const infos = useRowInfos(
    history,
    sections.flatMap((s) => s.rows),
  );
  return (
    <div class="branch-picker" data-branch-picker onKeyDown={walk}>
      <TextField
        size="sm"
        aria-label={t('history.merge.filter')}
        placeholder={t('history.merge.filter')}
        data-branch-filter
        value={filter}
        inputRef={field}
        onInput={(e) => setFilter(e.currentTarget.value)}
      />
      <div class="branch-picker-list">
        {sections.length === 0 && <p class="muted">{t('history.picker.empty')}</p>}
        {sections.map((s) => (
          <SectionView key={s.key} section={s} infos={infos} ctx={ctx} />
        ))}
      </div>
    </div>
  );
}

// ---- Host

const FINISHED = new Set<SwitchOutcome['status']>(['switched', 'closed', 'current']);

interface Flow {
  readonly target: SwitchTargetRef;
  readonly outcome: SwitchOutcome;
}

/** The switch runs from the click, with nothing awaited before it; an outcome that needs the person opens the dialogs. */
function useSwitch(history: GitHistory) {
  const [flow, setFlow] = useState<Flow | null>(null);
  const start = (target: SwitchTargetRef): void => {
    void history.switchBranch(target, {}).then(
      (outcome) => !FINISHED.has(outcome.status) && setFlow({ target, outcome }),
      () => setFlow({ target, outcome: { status: 'error' } }),
    );
  };
  return { flow, start, end: () => setFlow(null) };
}

/** Delete branch…: the plan is read from the click (it needs no permission); the dialog shows its answer. */
function useDelete(history: GitHistory) {
  const [flow, setFlow] = useState<{
    readonly name: string;
    readonly outcome: DeleteOutcome;
  } | null>(null);
  const start = (name: string): void => {
    void history.planDelete(name).then(
      (outcome) => setFlow({ name, outcome }),
      () => setFlow({ name, outcome: { status: 'error' } }),
    );
  };
  return { flow, start, end: () => setFlow(null) };
}

/** The picker's open state, and the props of the button that opens it (it never counts as an outside click). */
export function useBranchPicker() {
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLButtonElement>(null);
  return {
    open,
    anchorRef,
    close: () => setOpen(false),
    triggerProps: {
      'aria-haspopup': 'dialog' as const,
      'aria-expanded': open,
      'data-branch-button': '',
      onPointerDown: (e: Event) => open && e.stopPropagation(),
      onClick: () => setOpen(!open),
    },
  };
}

export function BranchPickerHost({
  history,
  open,
  onClose,
  anchorRef,
}: {
  readonly history: GitHistory;
  readonly open: boolean;
  readonly onClose: () => void;
  readonly anchorRef: RefObject<HTMLElement | null>;
}) {
  const dialogs = useBranchDialog();
  const sw = useSwitch(history);
  const del = useDelete(history);
  const inReview = useOptionalEditor()?.review.proposalId.value != null;
  // Focus goes back to the branch button first: a dialog the row opens (switch, delete, new, merge)
  // takes it as the one to return to, because the row is gone with the picker (finding V.3).
  const close = (): void => {
    onClose();
    anchorRef.current?.focus();
  };
  const ctx: Context = {
    currentName: history.branch.value?.name ?? null,
    blocked: history.branchActionsBlocked.value,
    canWrite: history.canWrite.value,
    inReview,
    onSwitch: (row) => {
      sw.start(targetOf(row));
      close();
    },
    onNew: (row) => {
      close();
      dialogs.open('new', { from: { ref: row.ref, name: row.display } });
    },
    onMerge: (row) => {
      close();
      dialogs.open('merge', { candidate: candidateOf(row) });
    },
    onDelete: (row) => {
      del.start(row.name);
      close();
    },
  };
  return (
    <>
      <Popover
        label={t('history.picker.label')}
        open={open}
        onOpenChange={(next) => !next && close()}
        trigger={() => null}
        anchor={() => anchorRef.current}
      >
        <PickerBody history={history} ctx={ctx} />
      </Popover>
      <BranchDialogs
        history={history}
        dialog={dialogs.dialog}
        prepared={dialogs.prepared}
        close={dialogs.close}
      />
      {del.flow !== null && (
        <DeleteFlow
          history={history}
          name={del.flow.name}
          initial={del.flow.outcome}
          onClose={del.end}
        />
      )}
      {sw.flow !== null && (
        <SwitchFlow
          history={history}
          target={sw.flow.target}
          initial={sw.flow.outcome}
          onClose={sw.end}
        />
      )}
    </>
  );
}
