import { Fragment } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { t } from '../../i18n';
import {
  droppedNoteOrigin,
  reviewKey,
  type ProposalNote,
  type ProposalPerson,
  type ReviewTarget,
} from '../../model';
import { locale } from '../../store/settings';
import { TextArea } from '../controls';
import { useEditor } from '../EditorContext';
import { droppedChangeSummary } from './changeText';
import { PersonTag } from './DeciderFaces';
import { formatFullDate } from './format';
import { useDecidable, useReviewNames, useReviewOrigin } from './useReview';
import { useReviewCommands } from './useReviewCommands';

// Note for the agent (HANDOFF-REVIEW-DETAILS 5.5, phase 9.6): a text field that saves on
// leaving it, in the item header (the item note) and in a change's popover (the change
// note). Empty text deletes the note; a new field that stays empty disappears. The
// decisions and notes live in the proposal: nothing here keeps state outside it.

// A mouse press elsewhere blurs the field in the middle of the click. Hiding an empty field then
// shifts the layout between mouse-down and mouse-up and the click is lost (R13.13). While a
// pointer is down the hide waits for its release (after the click is dispatched).
let pointerDown = false;
let pointerWatch = false;
function watchPointer() {
  if (pointerWatch || typeof document === 'undefined') return;
  pointerWatch = true;
  const set = (down: boolean) => () => {
    pointerDown = down;
  };
  document.addEventListener('pointerdown', set(true), true);
  document.addEventListener('pointerup', set(false), true);
  document.addEventListener('pointercancel', set(false), true);
}
function afterPointerRelease(run: () => void) {
  if (!pointerDown) {
    run();
    return;
  }
  const release = () => {
    document.removeEventListener('pointerup', release, true);
    document.removeEventListener('pointercancel', release, true);
    setTimeout(run, 0);
  };
  document.addEventListener('pointerup', release, true);
  document.addEventListener('pointercancel', release, true);
}

interface NoteAreaProps {
  readonly target: ReviewTarget;
  readonly note: ProposalNote | null;
  readonly readOnly: boolean;
  /** Each new value takes the focus to the field (the note button, rejection by mouse). */
  readonly focusSeq: number;
  /** The level has a rejection: the placeholder is the suggestion to leave a note. */
  readonly rejected: boolean;
  /** The field was saved and left: `empty` when it ended up without text. */
  readonly onSettled: (empty: boolean) => void;
}

function NoteArea({
  target,
  note,
  readOnly,
  focusSeq,
  rejected,
  onSettled,
}: NoteAreaProps) {
  const { review } = useEditor();
  const { report } = useReviewCommands();
  watchPointer();
  const [text, setText] = useState(note?.text ?? '');
  const area = useRef<HTMLTextAreaElement>(null);
  // The field leaves the DOM with the focus inside it (the decision swaps the card and remounts
  // the popover): the
  // browser fires `blur` on removal, and that is not "the person left the field". Saving the
  // text is fine; hiding the field and clearing the suggested-note request is not, otherwise
  // the new field (which fulfils the request on mount) is born without a request. The cleanup
  // runs before the DOM goes away.
  const leaving = useRef(false);
  useLayoutEffect(
    () => () => {
      leaving.current = true;
    },
    [],
  );
  // The focus goes to the field in the commit that draws it, never later (stage 8 focus model).
  useLayoutEffect(() => {
    if (focusSeq > 0) area.current?.focus();
  }, [focusSeq]);
  const check = (result: { ok: boolean; error?: unknown } | null) => {
    if (result && !result.ok && typeof result.error === 'string') {
      report(result.error as Parameters<typeof report>[0]);
    }
  };
  const commit = (value: string) => {
    if (readOnly) return;
    const empty = value.trim() === '';
    if (note) {
      if (empty) void review.removeNote(note.id).then(check);
      else if (value !== note.text) void review.editNote(note.id, value).then(check);
    } else if (!empty) {
      void review.addNote(target, value).then(check);
    }
    if (!leaving.current) afterPointerRelease(() => onSettled(empty));
  };
  return (
    <TextArea
      aria-label={t('review.note.edit')}
      placeholder={t(rejected ? 'review.note.suggested' : 'review.note.placeholder')}
      textAreaRef={area}
      rows={2}
      value={text}
      readOnly={readOnly}
      onInput={setText}
      onCommit={commit}
    />
  );
}

/** "From the withdrawn change: <summary>" on a note carried up from a change the agent withdrew. */
function DroppedOrigin({ noteId }: { readonly noteId: string }) {
  const names = useReviewNames();
  const origin = names ? droppedNoteOrigin(names.proposal, noteId) : null;
  if (!names || !origin) return null;
  const summary = droppedChangeSummary(names, origin);
  return <p class="muted">{t('review.revised.droppedNote', { summary })}</p>;
}

/** The face, name and date of whoever wrote the current text of a note (formatVersion 19). */
function NoteAuthor({ by, at }: { readonly by: ProposalPerson; readonly at: string }) {
  return (
    <p class="review-note-author">
      <PersonTag by={by} />
      <span class="muted">{formatFullDate(at, locale.value)}</span>
    </p>
  );
}

interface NoteFieldProps {
  readonly target: ReviewTarget;
  /** The field was opened by the note button (even without a note yet). */
  readonly show: boolean;
  readonly focusSeq: number;
  /** The level has a rejection (default: no). */
  readonly rejected?: boolean;
  /** A new field that stayed empty, or a deleted note: whoever opened it hides it. */
  readonly onHide: () => void;
}

/**
 * Do notes exist in this review? Only an agent proposal has them (stage #5229, D11): the agent reads the
 * note on its next round. A merge, a restore and a History comparison have no one to read it.
 */
export function useNotesAllowed(): boolean {
  return useReviewOrigin() === 'agent';
}

/** The target's notes (and a new field, if `show`); nothing if there is nothing to show. */
export function NoteField(props: NoteFieldProps) {
  return useNotesAllowed() ? <NoteFieldBody {...props} /> : null;
}

/** `onNote` where notes exist, nothing where they do not (a merge, a restore, a History comparison). */
export function useNoteAction(onNote: () => void): (() => void) | undefined {
  return useNotesAllowed() ? onNote : undefined;
}

function NoteFieldBody({
  target,
  show,
  focusSeq,
  rejected = false,
  onHide,
}: NoteFieldProps) {
  const { review } = useEditor();
  const decidable = useDecidable();
  const notes = review.derived.notes.value.get(reviewKey(target)) ?? [];
  if (!decidable) return null;
  const open = review.derived.proposal.value?.status === 'open';
  if (notes.length === 0 && !(show && open)) return null;
  const list: readonly (ProposalNote | null)[] = notes.length > 0 ? notes : [null];
  return (
    <div class="review-note-field">
      {list.map((note, i) => (
        <Fragment key={note?.id ?? 'new'}>
          {note?.by && <NoteAuthor by={note.by} at={note.at} />}
          {note && <DroppedOrigin noteId={note.id} />}
          <NoteArea
            target={target}
            note={note}
            readOnly={!open}
            // Only the empty new field takes the focus: saving it swaps it for the saved
            // note (new key, remount), and that remount must not pull the focus back after Tab.
            focusSeq={i === 0 && !note ? focusSeq : 0}
            rejected={rejected}
            onSettled={(empty) => {
              if (empty) onHide();
            }}
          />
        </Fragment>
      ))}
      {open && <small class="muted">{t('review.note.saveHint')}</small>}
    </div>
  );
}

/** Does the change or level have a note? (the note button is marked) */
export function useHasNote(target: ReviewTarget): boolean {
  const { review } = useEditor();
  return (review.derived.notes.value.get(reviewKey(target))?.length ?? 0) > 0;
}
