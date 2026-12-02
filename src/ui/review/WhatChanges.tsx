import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { t } from '../../i18n';
import { Button, IconButton } from '../controls';
import { useEditor } from '../EditorContext';
import { Icon } from '../icons';
import { changeTitle, type ValuePart } from './changeText';
import { DecisionControl } from './DecisionControl';
import { NoteField, useHasNote } from './NoteField';
import { PAGE_FIRST, PAGE_STEP } from './reviewExtension';
import { useDecide, useReviewNames } from './useReview';
import {
  whatChangesCount,
  whatChangesGroups,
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

/** One change: the label, old struck, new, ✓ ✕ and the note. */
function Row({ row }: { readonly row: WhatChangesRow }) {
  const { review } = useEditor();
  const names = useReviewNames();
  const decide = useDecide();
  const [noteShown, setNoteShown] = useState(false);
  const [noteFocus, setNoteFocus] = useState(0);
  const target = { level: 'change', id: row.id } as const;
  const hasNote = useHasNote(target);
  const selected = review.selected.value;
  const p = review.derived.proposal.value;
  if (!names || !p) return null;
  const applied = review.derived.situation.value.get(row.id)?.applied === true;
  const name = changeTitle(names, row.change);
  const isTarget = selected?.level === 'change' && selected.id === row.id;
  return (
    <li
      class={isTarget ? 'what-changes-row is-target' : 'what-changes-row'}
      data-change={row.id}
      tabIndex={-1}
    >
      <span class="what-changes-label">{row.label}</span>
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
      <span class="what-changes-actions">
        <DecisionControl
          value={p.decisions[row.id]?.state ?? null}
          name={name}
          disabled={p.status !== 'open' || applied}
          disabledReason={applied ? t('review.appliedReason') : t('review.closedReason')}
          onDecide={(state) => decide(target, state)}
          onRejectedByMouse={() => {
            setNoteShown(true);
            setNoteFocus((n) => n + 1);
          }}
        />
        {p.status === 'open' && (
          <IconButton
            icon="note"
            size="sm"
            label={t('review.note.add')}
            pressed={noteShown || hasNote}
            onClick={() => {
              setNoteShown(true);
              setNoteFocus((n) => n + 1);
            }}
          />
        )}
      </span>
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

/** "What changes (N)" of an item; nothing when the item has no change. */
export function WhatChanges({ kind, id, takesFocus }: WhatChangesProps) {
  const { review } = useEditor();
  const names = useReviewNames();
  const index = review.derived.fieldIndex.value;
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
          })
        : [],
    [current, preview, proposal, index, kind, id],
  );

  // The change selected in the Proposals list: its group opens, its page shows it, the row
  // scrolls into view and, on a click or Enter in the list (`review.requestMark`), takes focus.
  const selected = review.selected.value;
  const target = selected?.level === 'change' ? selected.id : null;
  const request = target ? review.markRequest.value : null;
  const asked = request?.changeId === target ? (request?.seq ?? 0) : 0;
  const at = target ? whatChangesLocate(groups, target) : null;
  useLayoutEffect(() => {
    if (!at) return;
    setCollapsed((c) => {
      if (!c.has(at.group)) return c;
      const next = new Set(c);
      next.delete(at.group);
      return next;
    });
    setLimits((l) =>
      (l[at.group] ?? PAGE_FIRST) > at.row ? l : { ...l, [at.group]: at.row + 1 },
    );
  }, [target, at?.group, at?.row]);
  const count = at ? 1 : 0;
  useLayoutEffect(() => {
    if (!target || count === 0) return;
    const row = host.current?.querySelector<HTMLElement>(
      `[data-change="${CSS.escape(target)}"]`,
    );
    row?.scrollIntoView?.({ block: 'nearest' });
  }, [target, count, collapsed, limits]);
  useLayoutEffect(() => {
    if (asked === 0 || !target || !takesFocus) return;
    const row = host.current?.querySelector<HTMLElement>(
      `[data-change="${CSS.escape(target)}"]`,
    );
    if (!row) return;
    review.clearMarkRequest();
    row.focus({ preventScroll: true });
    // Each request counts once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked, takesFocus, collapsed, limits]);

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
