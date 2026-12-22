import { locale } from '../../store/settings';
import { formatFullDate } from './format';
import { isMergeProposal, mergeAnnouncementKey } from './mergeText';
import { computed, signal, type Signal } from '@preact/signals';
import { createContext } from 'preact';
import {
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'preact/hooks';
import { t } from '../../i18n';
import type { Change, EntryKind, JsonValue } from '../../model';
import { IconButton } from '../controls';
import { useEditor } from '../EditorContext';
import { ChangeBadge } from './ChangeBadge';
import { ChangeBelow } from './ChangeBelow';
import { EditedBadge, MergeEdit, editShape, type EditShape } from './MergeEdit';
import { MergeSide } from './MergeSide';
import {
  ClosedLine,
  markFieldLabel,
  markSides,
  PopoverDecision,
  PopoverState,
} from './ChangePopover';
import { partsText, type ReviewNames } from './changeText';
import { NoteField, useHasNote, useNotesAllowed } from './NoteField';
import { RectSketch, changeSketch } from './RectSketch';
import { RevisedBefore } from './RevisedBefore';
import type { FieldChangeIndex } from '../../store/derived';
import {
  useDecidable,
  useDecide,
  useDecideEdited,
  useReviewNames,
  useReviewOrigin,
} from './useReview';

// A changed field of the Details in review (stage #5229, RV3, D5 and D14): the field has a warning
// background and a left bar (CSS, on the cell that holds the `.field-change` element); a click on
// it shows the previous value below it, struck through ("Before …"), a second click hides it. Hover
// shows nothing. In an agent proposal the click also brings the decision of the change (✓ ✕, or
// Overwrite / Keep current in conflict), what the agent revised and the change's note; the other
// origins show only the previous value. The open state lives in the panel (`OpenFieldsContext`), so
// the click on the field (`toggleFieldAt`) and the keyboard toggle (`FieldChangeFlag`) share it.

/** The changes whose previous value is open in a panel. */
export const OpenFieldsContext = createContext<Signal<ReadonlySet<string>> | null>(null);

/** The "which fields are open" state of a panel. */
export function createOpenFields(): Signal<ReadonlySet<string>> {
  return signal<ReadonlySet<string>>(new Set());
}

function toggled(
  open: ReadonlySet<string>,
  id: string,
  on?: boolean,
): ReadonlySet<string> {
  const next = new Set(open);
  if (on ?? !next.has(id)) next.add(id);
  else next.delete(id);
  return next;
}

/** A click inside the Details: on a changed field's cell, opens or closes its previous value. */
export function toggleFieldAt(
  open: Signal<ReadonlySet<string>>,
  target: EventTarget | null,
) {
  if (!(target instanceof Element)) return;
  // Controls and the open panel keep their own clicks.
  if (target.closest('[data-field-change-panel], button, a, [role="button"]')) return;
  // The cell that holds the marker is the nearest ancestor with it as a direct child.
  for (let el: Element | null = target; el; el = el.parentElement) {
    const id = el
      .querySelector(':scope > [data-field-change]')
      ?.getAttribute('data-change');
    if (id) {
      open.value = toggled(open.value, id);
      return;
    }
  }
}

const isEmptyValue = (v: JsonValue): boolean =>
  v === null || v === '' || (Array.isArray(v) && v.length === 0);

/**
 * The badge a field inside a changed item gets (D5): "New" for a pair or field that did not have a value before,
 * "Removed" for one that lost it, none for an edited value.
 */
export function fieldBadgeOf(change: Change): Exclude<EntryKind, 'changed'> | null {
  if (change.kind === 'create') return 'new';
  if (change.kind === 'remove') return 'removed';
  if (change.kind !== 'update') return null;
  if (isEmptyValue(change.from) && !isEmptyValue(change.to)) return 'new';
  return !isEmptyValue(change.from) && isEmptyValue(change.to) ? 'removed' : null;
}

/** The ids of the changes whose previous value `Show previous` opens: the fields of the entities, not whole ones. */
export function previousIds(
  index: FieldChangeIndex,
  entityIds: readonly string[],
): string[] {
  return entityIds.flatMap((id) => {
    const e = index.entities.get(id);
    return e && !e.whole ? [...e.fields.values()].map((c) => c.id) : [];
  });
}

/** The note of a change is open: by the note button, or asked by a rejection with the mouse. */
function useNoteShown(changeId: string) {
  const { review } = useEditor();
  const [shown, setShown] = useState(false);
  const [focus, setFocus] = useState(0);
  const ask = review.noteRequest.value;
  const asked = ask?.changeId === changeId ? ask.seq : 0;
  const open = () => {
    setShown(true);
    setFocus((n) => n + 1);
  };
  useLayoutEffect(() => {
    if (asked !== 0) open();
  }, [asked]);
  return { shown, focus, open, hide: () => setShown(false) };
}

/** The change of decision is announced (`status` region), wherever it comes from. */
function useDecisionAnnouncement(changeId: string, fieldName: string): string {
  const names = useReviewNames();
  const decisionNow = names?.proposal.decisions[changeId]?.state ?? null;
  const merge = isMergeProposal(names?.proposal);
  const last = useRef(decisionNow);
  const [announce, setAnnounce] = useState('');
  useEffect(() => {
    if (last.current === decisionNow) return;
    last.current = decisionNow;
    setAnnounce(
      t(
        merge
          ? mergeAnnouncementKey(decisionNow)
          : `review.pop.announce.${decisionNow ?? 'cleared'}`,
        { field: fieldName },
      ),
    );
  }, [decisionNow, fieldName, merge]);
  return announce;
}

/** Who decided the field and, once applied, what closed it. */
function DecidedLines({
  decided,
  applied,
  names,
}: {
  readonly decided: ReviewNames['proposal']['decisions'][string] | undefined;
  readonly applied: ReviewNames['proposal']['applied'][string] | undefined;
  readonly names: ReviewNames;
}) {
  return (
    <>
      {decided?.by !== undefined && (
        <PopoverState state={decided.state} by={decided.by} merge={names.proposal} />
      )}
      {decided && applied && (
        <ClosedLine
          decision={decided}
          applied={applied}
          when={(iso) => formatFullDate(iso, locale.value)}
        />
      )}
    </>
  );
}

/** The agent's part of the panel: what it revised, the decision, the note. */
function AgentDecision({
  change,
  subject,
  names,
}: {
  readonly change: Change;
  readonly subject: {
    readonly change: Change;
    readonly field: string;
    readonly part: false;
  };
  readonly names: ReviewNames;
}) {
  const { review } = useEditor();
  const reasonId = useId();
  const notesAllowed = useNotesAllowed();
  const hasNote = useHasNote({ level: 'change', id: change.id });
  const note = useNoteShown(change.id);
  const announce = useDecisionAnnouncement(change.id, markFieldLabel(names, subject));
  const situation = review.derived.situation.value.get(change.id);
  const decided = names.proposal.decisions[change.id];
  const appliedEntry = names.proposal.applied[change.id];
  const decision = decided?.state ?? null;
  const applied = situation?.applied === true;
  const open = names.proposal.status === 'open';
  const reason = closedReason(names.proposal.status, decision, applied);
  return (
    <>
      <RevisedBefore change={change} />
      {reason && (
        <p class="muted" id={reasonId}>
          {reason}
        </p>
      )}
      <DecidedLines decided={decided} applied={appliedEntry} names={names} />
      <PopoverDecision
        subject={subject}
        names={names}
        situation={situation}
        decision={decision}
        disabled={!open || applied}
        reasonId={reasonId}
        onRejectedByMouse={() => review.requestNote(change.id)}
      />
      {open && notesAllowed && (
        <IconButton
          icon="note"
          size="sm"
          label={t('review.note.add')}
          pressed={note.shown || hasNote}
          onClick={note.open}
        />
      )}
      <NoteField
        target={{ level: 'change', id: change.id }}
        show={note.shown}
        focusSeq={note.focus}
        rejected={decision === 'rejected'}
        onHide={() => {
          note.hide();
          review.clearNoteRequest();
        }}
      />
      <span class="visually-hidden" role="status">
        {announce}
      </span>
    </>
  );
}

/** Why the decision buttons are disabled; null while they work. */
function closedReason(
  status: string,
  decision: string | null,
  applied: boolean,
): string | null {
  if (applied) return t('review.appliedReason');
  if (status === 'open') return null;
  if (status === 'superseded' && decision === null)
    return t('review.pop.supersededPending');
  return t('review.closedReason');
}

/** Ours | Theirs of a conflicting field of a merge: Ours keeps the current value, Theirs takes the other. */
function MergeFieldDecision({
  change,
  field,
  names,
}: {
  readonly change: Change;
  readonly field: string;
  readonly names: ReviewNames;
}) {
  const { review } = useEditor();
  const situation = review.derived.situation.value.get(change.id);
  if (situation?.conflict !== true) return null;
  return (
    <MergeFieldBody
      change={change}
      field={field}
      names={names}
      ours={situation.current}
      locked={names.proposal.status !== 'open' || situation.applied}
    />
  );
}

function MergeFieldBody({
  change,
  field,
  names,
  ours,
  locked,
}: {
  readonly change: Change;
  readonly field: string;
  readonly names: ReviewNames;
  readonly ours: JsonValue | undefined;
  readonly locked: boolean;
}) {
  const decide = useDecide();
  const [editing, setEditing] = useState(false);
  const decision = names.proposal.decisions[change.id];
  const edited = decision?.value !== undefined;
  const shape = editShape(change);
  const onEdit = shape === null ? undefined : () => setEditing(true);
  return (
    <>
      <MergeSide
        value={decision?.state ?? null}
        name={markFieldLabel(names, { change, field, part: false })}
        disabled={locked}
        edited={edited}
        editing={editing}
        {...(onEdit === undefined ? {} : { onEdit })}
        onDecide={(state) => {
          setEditing(false);
          decide({ level: 'change', id: change.id }, state);
        }}
      />
      <MergeEditArea
        change={change}
        shape={shape}
        ours={ours}
        saved={decision?.value}
        editing={editing}
        onClose={() => setEditing(false)}
      />
    </>
  );
}

/** The edited badge, or the editor while "Editar" is open. */
function MergeEditArea({
  change,
  shape,
  ours,
  saved,
  editing,
  onClose,
}: {
  readonly change: Change;
  readonly shape: EditShape | null;
  readonly ours: JsonValue | undefined;
  readonly saved: JsonValue | undefined;
  readonly editing: boolean;
  readonly onClose: () => void;
}) {
  if (editing && shape !== null)
    return (
      <MergeFieldEditor
        change={change}
        shape={shape}
        ours={ours}
        saved={saved}
        onClose={onClose}
      />
    );
  return saved !== undefined && !editing ? <EditedBadge /> : null;
}

/** The editor of "Editar" with its save wired to the decision (formatVersion 21). */
function MergeFieldEditor({
  change,
  shape,
  ours,
  saved,
  onClose,
}: {
  readonly change: Change;
  readonly shape: EditShape;
  readonly ours: JsonValue | undefined;
  readonly saved: JsonValue | undefined;
  readonly onClose: () => void;
}) {
  const decideEdited = useDecideEdited();
  return (
    <MergeEdit
      change={change}
      shape={shape}
      ours={ours}
      {...(saved === undefined ? {} : { initial: shape.textOf(saved) })}
      onSave={(value) => {
        onClose();
        decideEdited(change.id, value);
      }}
      onCancel={onClose}
    />
  );
}

/** The panel under the field: the previous value and, in an agent proposal, the decision. */
function FieldChangePanel({
  change,
  field,
}: {
  readonly change: Change;
  readonly field: string;
}) {
  const { review } = useEditor();
  const names = useReviewNames();
  const origin = useReviewOrigin();
  const decidable = useDecidable();
  if (!names) return null;
  const subject = { change, field, part: false } as const;
  const situation = review.derived.situation.value.get(change.id);
  const previous = partsText(markSides(names, subject, situation).current);
  const sketch = changeSketch(names, change);
  return (
    <div class="field-change-panel" data-field-change-panel="">
      <p class="field-change-before">
        <span class="field-change-label">{t('review.fieldChange.before')}</span>{' '}
        <del>{previous}</del>
      </p>
      {sketch && <RectSketch {...sketch} />}
      {origin === 'agent' && decidable && (
        <AgentDecision change={change} subject={subject} names={names} />
      )}
      {origin === 'merge' && decidable && (
        <MergeFieldDecision change={change} field={field} names={names} />
      )}
    </div>
  );
}

/** What goes below a changed field: the (empty) marker the cell is styled by, the note and the panel. */
export function FieldChangeBelow({
  change,
  field,
}: {
  readonly change: Change;
  readonly field: string;
}) {
  const open = useContext(OpenFieldsContext);
  const isOpen = open?.value.has(change.id) === true;
  return (
    <>
      <div
        class="field-change"
        data-field-change=""
        data-change={change.id}
        data-open={String(isOpen)}
      />
      {isOpen && <FieldChangePanel change={change} field={field} />}
      <ChangeBelow changeId={change.id} />
    </>
  );
}

/** Is this change the selected one? Also scrolls to its toggle and takes a request to open and focus it. */
function useIsTarget(
  changeId: string,
  button: { readonly current: HTMLButtonElement | null },
  open: Signal<ReadonlySet<string>> | null,
): boolean {
  const { review } = useEditor();
  const targetSignal = useMemo(
    () =>
      computed(() => {
        const now = review.selected.value;
        return now?.level === 'change' && now.id === changeId;
      }),
    [review, changeId],
  );
  const isTarget = targetSignal.value;
  const request = isTarget ? review.markRequest.value : null;
  const asked = request?.changeId === changeId ? request.seq : 0;
  useLayoutEffect(() => {
    if (isTarget) button.current?.scrollIntoView?.({ block: 'nearest' });
  }, [isTarget, button]);
  useLayoutEffect(() => {
    if (asked === 0) return;
    review.clearMarkRequest();
    if (open) open.value = toggled(open.peek(), changeId, true);
    button.current?.focus({ preventScroll: true });
    // Each request counts once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked]);
  return isTarget;
}

/**
 * The keyboard way into a changed field: a toggle in the label column. It is also where the
 * Proposals window lands (scroll, focus) and where focus selects the change for A, R and Backspace.
 */
export function FieldChangeFlag({
  change,
  field,
  inline = false,
}: {
  readonly change: Change;
  readonly field: string;
  /** The site has no row below the control: the panel opens right after the toggle. */
  readonly inline?: boolean;
}) {
  const { review } = useEditor();
  const names = useReviewNames();
  const open = useContext(OpenFieldsContext);
  const button = useRef<HTMLButtonElement>(null);
  const isTarget = useIsTarget(change.id, button, open);
  if (!names || !open) return null;
  const isOpen = open.value.has(change.id);
  const toggle = (
    <IconButton
      icon={isOpen ? 'chevronDown' : 'chevronRight'}
      size="sm"
      buttonRef={button}
      label={t('review.fieldChange.toggle', {
        field: markFieldLabel(names, { change, field, part: false }),
      })}
      aria-expanded={isOpen}
      aria-current={isTarget ? 'true' : undefined}
      data-change={change.id}
      onFocus={() => {
        const now = review.selected.peek();
        if (!(now?.level === 'change' && now.id === change.id)) {
          review.select({ level: 'change', id: change.id });
        }
      }}
      onClick={() => (open.value = toggled(open.peek(), change.id))}
    />
  );
  const badge = fieldBadgeOf(change);
  const flag = badge ? (
    <span class="field-change-flagged">
      <ChangeBadge kind={badge} />
      {toggle}
    </span>
  ) : (
    toggle
  );
  if (!inline) return flag;
  return (
    <>
      {flag}
      {isOpen && <FieldChangePanel change={change} field={field} />}
    </>
  );
}
