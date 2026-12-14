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
import type { Change } from '../../model';
import { IconButton } from '../controls';
import { useEditor } from '../EditorContext';
import { ChangeBelow } from './ChangeBelow';
import { markFieldLabel, markSides, PopoverDecision } from './ChangePopover';
import { partsText } from './changeText';
import { NoteField, useHasNote, useNotesAllowed } from './NoteField';
import { RectSketch, changeSketch } from './RectSketch';
import { RevisedBefore } from './RevisedBefore';
import { useDecidable, useReviewNames, useReviewOrigin } from './useReview';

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
  if (target.closest('.field-change-panel, button, a, [role="button"]')) return;
  const host = target.closest('.props-value');
  const id = host?.querySelector(':scope > .field-change')?.getAttribute('data-change');
  if (id) open.value = toggled(open.value, id);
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
  const notesAllowed = useNotesAllowed();
  const reasonId = useId();
  const [noteShown, setNoteShown] = useState(false);
  const [noteFocus, setNoteFocus] = useState(0);
  const hasNote = useHasNote({ level: 'change', id: change.id });
  // Rejecting with the mouse asks for the suggested note (`review.requestNote`): the field opens it.
  const noteAsk = review.noteRequest.value;
  const asked = noteAsk?.changeId === change.id ? noteAsk.seq : 0;
  useLayoutEffect(() => {
    if (asked === 0) return;
    setNoteShown(true);
    setNoteFocus((n) => n + 1);
  }, [asked]);
  // The change of decision is announced, wherever it comes from.
  const decisionNow = names?.proposal.decisions[change.id]?.state ?? null;
  const lastDecision = useRef(decisionNow);
  const [announce, setAnnounce] = useState('');
  const fieldName = names ? markFieldLabel(names, { change, field, part: false }) : '';
  useEffect(() => {
    if (lastDecision.current === decisionNow) return;
    lastDecision.current = decisionNow;
    setAnnounce(
      t(`review.pop.announce.${decisionNow ?? 'cleared'}`, { field: fieldName }),
    );
  }, [decisionNow, fieldName]);
  if (!names) return null;
  const d = review.derived;
  const situation = d.situation.value.get(change.id);
  const subject = { change, field, part: false } as const;
  const previous = partsText(markSides(names, subject, situation).current);
  const decision = names.proposal.decisions[change.id]?.state ?? null;
  const sketch = changeSketch(names, change);
  const applied = situation?.applied === true;
  const open = names.proposal.status === 'open';
  const agent = origin === 'agent';
  return (
    <div class="field-change-panel">
      <p class="field-change-before">
        <span class="field-change-label">{t('review.fieldChange.before')}</span>{' '}
        <del>{previous}</del>
      </p>
      {sketch && <RectSketch {...sketch} />}
      {agent && <RevisedBefore change={change} />}
      {agent && decidable && (
        <>
          {(!open || applied) && (
            <p class="muted" id={reasonId}>
              {applied
                ? t('review.appliedReason')
                : names.proposal.status === 'superseded' && decision === null
                  ? t('review.pop.supersededPending')
                  : t('review.closedReason')}
            </p>
          )}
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
              pressed={noteShown || hasNote}
              onClick={() => {
                setNoteShown(true);
                setNoteFocus((n) => n + 1);
              }}
            />
          )}
          <NoteField
            target={{ level: 'change', id: change.id }}
            show={noteShown}
            focusSeq={noteFocus}
            onHide={() => {
              setNoteShown(false);
              review.clearNoteRequest();
            }}
          />
          <span class="visually-hidden" role="status">
            {announce}
          </span>
        </>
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
      <div class="field-change" data-change={change.id} data-open={String(isOpen)} />
      {isOpen && <FieldChangePanel change={change} field={field} />}
      <ChangeBelow changeId={change.id} />
    </>
  );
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
  const targetSignal = useMemo(
    () =>
      computed(() => {
        const now = review.selected.value;
        return now?.level === 'change' && now.id === change.id;
      }),
    [review, change.id],
  );
  const isTarget = targetSignal.value;
  const request = isTarget ? review.markRequest.value : null;
  const asked = request?.changeId === change.id ? request.seq : 0;
  useLayoutEffect(() => {
    if (isTarget) button.current?.scrollIntoView?.({ block: 'nearest' });
  }, [isTarget]);
  useLayoutEffect(() => {
    if (asked === 0) return;
    review.clearMarkRequest();
    if (open) open.value = toggled(open.peek(), change.id, true);
    button.current?.focus({ preventScroll: true });
    // Each request counts once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked]);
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
  if (!inline) return toggle;
  return (
    <>
      {toggle}
      {isOpen && <FieldChangePanel change={change} field={field} />}
    </>
  );
}
