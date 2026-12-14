import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { t } from '../../i18n';
import type { Decision, Proposal } from '../../model';
import { locale } from '../../store/settings';
import { Button, IconButton } from '../controls';
import { useEditor } from '../EditorContext';
import { Icon } from '../icons';
import { changeTitle, type ValuePart } from './changeText';
import { DecisionFace } from './DeciderFaces';
import { DecisionControl } from './DecisionControl';
import { formatFullDate } from './format';
import { NoteField, useHasNote, useNoteAction, useNotesAllowed } from './NoteField';
import { RectSketch, changeSketch } from './RectSketch';
import { PAGE_FIRST, PAGE_STEP } from './reviewExtension';
import { useDecidable, useDecide, useReviewNames } from './useReview';
import {
  whatChangesCount,
  whatChangesGroups,
  type MergeValues,
  whatChangesLocate,
  type WhatChangesGroup,
  type WhatChangesRow,
} from './whatChangesRows';

// What changes (N) (decision 8 of stage #3206, RV5): every change of the item in the Details,
// in groups that collapse and page, with the old value struck and the new one beside it, ✓ ✕
// and a note per row. The rows come from the pure `whatChangesRows.ts`; the decisions and the
// notes live in the proposal, nothing here keeps state outside it.

interface WhatChangesProps {
  readonly kind: 'marking' | 'image';
  readonly id: string;
  /** A change asked for from the list takes focus here (the form open below takes it instead). */
  readonly takesFocus: boolean;
}

function Parts({ parts }: { readonly parts: readonly ValuePart[] }) {
  return (
    <>
      {parts.map((part, i) =>
        part.strong ? <b key={i}>{part.text}</b> : <span key={i}>{part.text}</span>,
      )}
    </>
  );
}

/** A merge proposal's row: Base (muted), Ours and Theirs, one under the other (decision 20 of #3231). */
function MergeRowValues({ merge }: { readonly merge: MergeValues }) {
  const sides = [
    { key: 'base', label: t('review.merge.what.base'), parts: merge.base },
    { key: 'ours', label: t('review.merge.what.ours'), parts: merge.ours },
    { key: 'theirs', label: t('review.merge.what.theirs'), parts: merge.theirs },
  ] as const;
  return (
    <dl class="what-changes-values what-changes-three">
      {sides.map((side) => (
        <div key={side.key} class={`what-changes-side what-changes-${side.key}`}>
          <dt class="what-changes-side-label">{side.label}</dt>
          <dd class="what-changes-side-value">
            <Parts parts={side.parts} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** The old value struck and the new one beside it. */
function RowValues({ row }: { readonly row: WhatChangesRow }) {
  if (row.merge) return <MergeRowValues merge={row.merge} />;
  return (
    <span class="what-changes-values">
      {row.old && (
        <del class="what-changes-old">
          <Parts parts={row.old} />
        </del>
      )}
      {row.new && (
        <ins class="what-changes-new">
          <Parts parts={row.new} />
        </ins>
      )}
    </span>
  );
}

interface RowActionsProps {
  readonly row: WhatChangesRow;
  readonly proposal: Proposal;
  readonly noteOn: boolean;
  readonly onNote: () => void;
}

/** The face of whoever decided the change, next to ✓ ✕ (nothing without a `by`). */
function RowDecisionFace({ decision }: { readonly decision: Decision | undefined }) {
  if (!decision?.by) return null;
  return (
    <DecisionFace
      state={decision.state}
      by={decision.by}
      date={formatFullDate(decision.at, locale.value)}
    />
  );
}

/** ✓ ✕ and the note button of one change. */
function RowActions({ row, proposal, noteOn, onNote }: RowActionsProps) {
  const { review } = useEditor();
  const names = useReviewNames();
  const decide = useDecide();
  const decidable = useDecidable();
  const notesAllowed = useNotesAllowed();
  const rejectedNote = useNoteAction(onNote);
  if (!names || !decidable) return null;
  const applied = review.derived.situation.value.get(row.id)?.applied === true;
  const target = { level: 'change', id: row.id } as const;
  const decision = proposal.decisions[row.id];
  return (
    <span class="what-changes-actions">
      <DecisionControl
        value={proposal.decisions[row.id]?.state ?? null}
        name={changeTitle(names, row.change)}
        disabled={proposal.status !== 'open' || applied}
        disabledReason={applied ? t('review.appliedReason') : t('review.closedReason')}
        onDecide={(state) => decide(target, state)}
        onRejectedByMouse={rejectedNote}
      />
      <RowDecisionFace decision={decision} />
      {proposal.status === 'open' && notesAllowed && (
        <IconButton
          icon="note"
          size="sm"
          label={t('review.note.add')}
          pressed={noteOn}
          onClick={onNote}
        />
      )}
    </span>
  );
}

/** One change: the label, old struck, new, ✓ ✕ and the note. */
function Row({ row }: { readonly row: WhatChangesRow }) {
  const { review } = useEditor();
  const [noteShown, setNoteShown] = useState(false);
  const [noteFocus, setNoteFocus] = useState(0);
  const target = { level: 'change', id: row.id } as const;
  const hasNote = useHasNote(target);
  const names = useReviewNames();
  const sketch = names ? changeSketch(names, row.change) : null;
  const selected = review.selected.value;
  const p = review.derived.proposal.value;
  if (!p) return null;
  const isTarget = selected?.level === 'change' && selected.id === row.id;
  const showNote = () => {
    setNoteShown(true);
    setNoteFocus((n) => n + 1);
  };
  return (
    <li
      class={isTarget ? 'what-changes-row is-target' : 'what-changes-row'}
      data-change={row.id}
      tabIndex={-1}
    >
      <span class="what-changes-label">{row.label}</span>
      <RowValues row={row} />
      <RowActions
        row={row}
        proposal={p}
        noteOn={noteShown || hasNote}
        onNote={showNote}
      />
      {sketch && <RectSketch {...sketch} />}
      <NoteField
        target={target}
        show={noteShown}
        focusSeq={noteFocus}
        rejected={p.decisions[row.id]?.state === 'rejected'}
        onHide={() => setNoteShown(false)}
      />
    </li>
  );
}

interface GroupProps {
  readonly group: WhatChangesGroup;
  readonly collapsed: boolean;
  readonly limit: number;
  readonly onToggle: () => void;
  readonly onMore: () => void;
}

function Group({ group, collapsed, limit, onToggle, onMore }: GroupProps) {
  const shown = group.rows.slice(0, limit);
  const rest = group.rows.length - shown.length;
  return (
    <div class="what-changes-group" data-group={group.key}>
      <Button
        size="sm"
        variant="ghost"
        class="what-changes-header"
        aria-expanded={!collapsed}
        onClick={onToggle}
      >
        <Icon name={collapsed ? 'chevronRight' : 'chevronDown'} />
        <span class="what-changes-title">{group.title}</span>
        <span class="muted">{group.rows.length}</span>
      </Button>
      {!collapsed && (
        <>
          <ul class="what-changes-rows">
            {shown.map((row) => (
              <Row key={row.id} row={row} />
            ))}
          </ul>
          {rest > 0 && (
            <Button size="sm" class="button-link" onClick={onMore}>
              {t('review.whatChanges.showMore', { count: Math.min(rest, PAGE_STEP) })}
            </Button>
          )}
        </>
      )}
    </div>
  );
}

type Host = { readonly current: HTMLElement | null };
type Limits = Readonly<Record<string, number>>;

/** The row of a change inside the section, when it is drawn. */
function rowOf(host: Host, changeId: string): HTMLElement | null {
  return (
    host.current?.querySelector<HTMLElement>(`[data-change="${CSS.escape(changeId)}"]`) ??
    null
  );
}

interface RevealArgs {
  readonly groups: readonly WhatChangesGroup[];
  readonly host: Host;
  readonly takesFocus: boolean;
  readonly collapsed: ReadonlySet<string>;
  readonly limits: Limits;
  readonly setCollapsed: (f: (c: ReadonlySet<string>) => ReadonlySet<string>) => void;
  readonly setLimits: (f: (l: Limits) => Limits) => void;
}

/** Opens the group and the page of the change selected in the Proposals list. */
function useOpenSelectedGroup(args: RevealArgs, target: string | null) {
  const { groups, setCollapsed, setLimits } = args;
  const at = target ? whatChangesLocate(groups, target) : null;
  const atGroup = at?.group ?? null;
  const atRow = at?.row ?? 0;
  useLayoutEffect(() => {
    if (atGroup === null) return;
    setCollapsed((c) => {
      if (!c.has(atGroup)) return c;
      const next = new Set(c);
      next.delete(atGroup);
      return next;
    });
    setLimits((l) =>
      (l[atGroup] ?? PAGE_FIRST) > atRow ? l : { ...l, [atGroup]: atRow + 1 },
    );
  }, [target, atGroup, atRow, setCollapsed, setLimits]);
  return atGroup !== null;
}

/**
 * The change selected in the Proposals list: its group opens, its page shows it, the row
 * scrolls into view and, on a click or Enter in the list (`review.requestMark`), takes focus.
 */
function useRevealSelectedChange(args: RevealArgs) {
  const { host, takesFocus, collapsed, limits } = args;
  const { review } = useEditor();
  const selected = review.selected.value;
  const target = selected?.level === 'change' ? selected.id : null;
  const request = target ? review.markRequest.value : null;
  const asked = request?.changeId === target ? (request?.seq ?? 0) : 0;
  const located = useOpenSelectedGroup(args, target);
  // Once per selected change: paging or collapsing afterwards must not pull the reader back.
  const scrolledFor = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (!target) {
      scrolledFor.current = null;
      return;
    }
    if (!located || scrolledFor.current === target) return;
    const row = rowOf(host, target);
    if (!row) return;
    scrolledFor.current = target;
    row.scrollIntoView?.({ block: 'nearest' });
  }, [host, target, located, collapsed, limits]);
  useLayoutEffect(() => {
    if (asked === 0 || !target || !takesFocus) return;
    const row = rowOf(host, target);
    if (!row) return;
    review.clearMarkRequest();
    row.focus({ preventScroll: true });
    // Each request counts once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked, takesFocus, collapsed, limits]);
}

/** "What changes (N)" of an item; nothing when the item has no change. */
export function WhatChanges({ kind, id, takesFocus }: WhatChangesProps) {
  const { review } = useEditor();
  const names = useReviewNames();
  const index = review.derived.fieldIndex.value;
  const situation = review.derived.situation.value;
  const host = useRef<HTMLElement>(null);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [limits, setLimits] = useState<Readonly<Record<string, number>>>({});
  const current = names?.current;
  const preview = names?.preview;
  const proposal = names?.proposal;
  const groups = useMemo(
    () =>
      current && proposal
        ? whatChangesGroups({
            names: { current, preview: preview ?? null, proposal },
            index,
            kind,
            id,
            situation,
          })
        : [],
    [current, preview, proposal, index, kind, id, situation],
  );
  useRevealSelectedChange({
    groups,
    host,
    takesFocus,
    collapsed,
    limits,
    setCollapsed,
    setLimits,
  });

  if (groups.length === 0) return null;
  const total = whatChangesCount(groups);
  const label = t('review.whatChanges.title', { count: total });
  return (
    <section class="what-changes" aria-label={label} ref={host}>
      <h3 class="what-changes-heading">{label}</h3>
      {groups.map((group) => (
        <Group
          key={group.key}
          group={group}
          collapsed={collapsed.has(group.key)}
          limit={limits[group.key] ?? PAGE_FIRST}
          onToggle={() =>
            setCollapsed((c) => {
              const next = new Set(c);
              if (!next.delete(group.key)) next.add(group.key);
              return next;
            })
          }
          onMore={() =>
            setLimits((l) => ({
              ...l,
              [group.key]: (l[group.key] ?? PAGE_FIRST) + PAGE_STEP,
            }))
          }
        />
      ))}
    </section>
  );
}
