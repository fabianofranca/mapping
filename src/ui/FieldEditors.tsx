import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { t } from '../i18n';
import {
  type Annotation,
  type Backlink,
  type JsonValue,
  type Project,
  type ProjectIconPack,
  type SpecSimpleColumn,
  projectIndex,
  refPathText,
} from '../model';
import type { IconSet } from '../model/components/icons';
import type { ActionResult } from '../store/history';
import type { AnnotationLocation } from '../store/ui';
import { Segmented, Select, TextArea, TextField } from './controls';
import { ColorField } from './ColorField';
import { IconPickerField } from './IconPickerField';
import { markingLabel } from './labels';
import type { SpecCompletion } from '../model/specCompletion';
import {
  mergeLinkedItems,
  type SuggestionInput,
  type SuggestionItem,
} from './suggestions';
import { annotationSourceLabel } from './typedText';
import { useFollowRef } from './useFollowRef';
import { MentionBox } from './MentionBox';
import { NumberSuggestions, type NumberInputAria } from './NumberSuggestions';
import { TagSetField } from './TagSetField';
import { useControlError, useDraft } from './fieldActions';
import { takesMentions } from './people/personOptions';
import { useMentions } from './people/usePeople';
import { placeholderOf } from './detailsFields';

// Shared pieces of the typed fields: the editor of a simple value (field or table cell)
// and the list of incoming references.

/** Segmented buttons up to this number of options; above it, a list. */
const SEGMENTED_MAX = 3;

export interface FieldContext {
  readonly project: Project;
  readonly annotation: Annotation;
  readonly readOnly: boolean;
  readonly onGoToAnnotation: (annotation: AnnotationLocation) => void;
}

function valueText(value: JsonValue | undefined): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
}

/** Reads the typed number (accepts a decimal comma); `undefined` = invalid. */
export function parseNumberInput(text: string): number | null | undefined {
  const trimmed = text.trim().replace(',', '.');
  if (trimmed === '') return null;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : undefined;
}

/** A text with a line break, or longer than this, opens in the multi-line editor. */
export const MULTILINE_MIN_LENGTH = 60;
const MULTILINE_ROWS = 4;

/** Ignores the line break of the Enter that is still in progress (until its `keyup`). */
function swallowEnterOnce(el: HTMLTextAreaElement) {
  const block = (e: Event) => {
    if (
      e instanceof InputEvent &&
      e.inputType.startsWith('insert') &&
      e.inputType !== 'insertText'
    )
      e.preventDefault();
  };
  const stop = () => {
    el.removeEventListener('beforeinput', block);
    el.removeEventListener('keyup', stop);
  };
  el.addEventListener('beforeinput', block);
  el.addEventListener('keyup', stop);
  setTimeout(stop, 0);
}

interface MultilineProps {
  readonly id: string | undefined;
  readonly label: string;
  /** The current project value: what the field shows while the person has not edited. */
  readonly initial: string;
  /** Draft that is born already edited (what was typed before the Shift+Enter switch). */
  readonly startText?: string;
  readonly readOnly: boolean;
  readonly invalid: boolean;
  readonly required: boolean;
  /** The hint of the field while it is empty (decision 2 of #5100). */
  readonly placeholder?: string | undefined;
  /** Focuses on mount, with the cursor at the end (the Shift+Enter switch). */
  readonly autoFocus: boolean;
  /** Focus arrived mid-Enter: that same Enter's break does not enter the new field. */
  readonly swallowBreak?: boolean;
  /** The second argument is the chosen `linkedRef` item that is still present in the text. */
  readonly onCommit: (text: string, chosen?: SuggestionItem) => void;
  /** Fixed suggestions (with the `linkedRef` targets in front) and completion rules of the field: the list below the area. */
  readonly suggestions?: readonly SuggestionInput[];
  readonly completion?: SpecCompletion;
  /** The field takes mentions (`mentions: true`): `@` opens the people list and the unfocused text shows chips. */
  readonly mentions?: boolean;
  /** Signals that Enter saved (the parent handles the focus if the editor switches). */
  readonly onEnterCommit?: () => void;
}

/**
 * Multi-line text: leaving the field saves. While the text has no break, Enter also
 * saves (as in the single-line field) and Shift+Enter breaks; with a break, Enter breaks.
 */
/** Clears the draft while rendering (the pattern of derived state) as soon as it is stale. */
function useDropStaleDraft(stale: boolean, setDraft: (draft: null) => void): void {
  if (stale) setDraft(null);
}

function MultilineEditor({
  id,
  label,
  initial,
  startText,
  readOnly,
  invalid,
  required,
  placeholder,
  autoFocus,
  swallowBreak = false,
  suggestions,
  completion,
  mentions,
  onCommit,
  onEnterCommit,
}: MultilineProps) {
  const mention = useMentions(mentions === true);
  // Draft + the project value it was typed over: if the project changed from outside
  // (undo, reload) or nothing was edited, the field shows the project's current value.
  const [draft, setDraft] = useState<{ base: string; text: string } | null>(
    startText === undefined ? null : { base: initial, text: startText },
  );
  // The Shift+Enter switch saves the single-line field's text (the `change` of the input that
  // leaves the DOM) and the project value becomes the start of the draft: it stays valid.
  const draftHolds =
    draft !== null &&
    (draft.base === initial ||
      (startText !== undefined && draft.text === `${initial}\n`));
  const current = draftHolds && draft.text !== initial ? draft.text : initial;
  // A draft that stopped holding is dropped right away: if the project value later returns to
  // the draft's `base` (two undos), the old text must not come back.
  useDropStaleDraft(draft !== null && !draftHolds, setDraft);
  const area = useRef<HTMLTextAreaElement>(null);
  // Focus and cursor at the end only on mount: rendering while typing does not move them.
  useLayoutEffect(() => {
    const el = area.current;
    if (el === null || !autoFocus) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
    if (swallowBreak) swallowEnterOnce(el);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <MentionBox text={initial} enabled={mention.enabled}>
      <TextArea
        id={id}
        aria-label={label}
        aria-required={required}
        rows={MULTILINE_ROWS}
        placeholder={placeholder}
        disabled={readOnly}
        invalid={invalid}
        value={current}
        base={initial}
        suggestions={suggestions}
        completion={completion}
        mentions={mention.items}
        onInput={(text) => setDraft({ base: initial, text })}
        onCommit={(text, chosen) => {
          // Leaving without editing does not save (nor the old value over a new one); a `linkedRef` pick does.
          if (text !== initial || chosen !== undefined) onCommit(text, chosen);
        }}
        onKeyDown={(e, takePick) => {
          if (e.key !== 'Enter' || e.shiftKey || e.isComposing || readOnly) return;
          if (e.currentTarget.value.includes('\n')) return;
          e.preventDefault();
          onEnterCommit?.();
          onCommit(e.currentTarget.value, takePick());
        }}
        textAreaRef={area}
      />
    </MentionBox>
  );
}

/** The lists of a `string` field for the textarea: the fixed suggestions (the `linkedRef` targets first) and the rules. */
function stringLists(field: SpecSimpleColumn, linked: SimpleEditorProps['linked']) {
  if (field.type !== 'string') return {};
  return {
    suggestions: linked
      ? mergeLinkedItems(linked.items, field.suggestions ?? [])
      : field.suggestions,
    completion: field.completion,
  };
}

/**
 * Whether the text takes the multi-line editor. In a draft the shape is the one it opened with: a swap when the focus
 * leaves would move "Save" and lose the click. Only Shift+Enter (`asked`) makes it taller, and it stays so.
 */
function useMultiline(text: string, asked: boolean): boolean {
  const long = text.includes('\n') || text.length > MULTILINE_MIN_LENGTH;
  const inDraft = useDraft() !== null;
  const held = useRef(long);
  if (asked) held.current = true;
  if (inDraft) return held.current;
  return asked || long;
}

/**
 * Editor of an annotation `string` field: one line; opens in several lines when the text already
 * has a break or exceeds `MULTILINE_MIN_LENGTH`, or when the person presses Shift+Enter (what
 * was typed stays, with the break). Only in annotation fields: the table cell stays
 * single-line.
 */
export function StringEditor(props: SimpleEditorProps) {
  const { field, value, label, readOnly, id, invalid = false, onSet } = props;
  const text = valueText(value);
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const shownError = useControlError(error);
  const multiline = useMultiline(text, draft !== null);
  const box = useRef<HTMLDivElement>(null);
  const refocus = useRef(false);
  // Enter saved in the single-line field and the value now needs several lines: the TEXTAREA is
  // born focused.
  const focusMultiline = useRef(false);
  const focusOnMount = multiline && focusMultiline.current;
  useLayoutEffect(() => {
    if (multiline) focusMultiline.current = false;
  }, [multiline]);
  // Enter saved a short value and the editor went back to one line: the focus goes to the new
  // field.
  useLayoutEffect(() => {
    if (multiline || !refocus.current) return;
    refocus.current = false;
    // Only if the focus was still in this editor (the swapped field left it on `body`).
    const active = document.activeElement;
    if (active !== null && active !== document.body) return;
    const input = box.current?.querySelector('input');
    if (!input) return;
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }, [multiline]);
  if (!multiline) {
    return (
      <div
        class="string-editor"
        ref={box}
        onFocusOut={() => {
          focusMultiline.current = false;
        }}
        onKeyDownCapture={(e) => {
          const input = e.target;
          if (e.key !== 'Enter' || readOnly || e.isComposing) return;
          if (!(input instanceof HTMLInputElement)) return;
          if (!e.shiftKey) {
            focusMultiline.current = true;
            return;
          }
          e.preventDefault();
          e.stopPropagation();
          setDraft(`${input.value}\n`);
        }}
      >
        <SimpleEditor {...props} />
      </div>
    );
  }
  return (
    <>
      <MultilineEditor
        id={id}
        label={label}
        initial={text}
        startText={draft ?? undefined}
        readOnly={readOnly}
        invalid={invalid || error !== null}
        required={field.required === true}
        placeholder={placeholderOf(field)}
        autoFocus={draft !== null || focusOnMount}
        swallowBreak={focusOnMount}
        onEnterCommit={() => {
          refocus.current = true;
        }}
        mentions={takesMentions(field)}
        {...stringLists(field, props.linked)}
        onCommit={(typed, chosen) => {
          // The line break at the end (a stray Enter) is not part of the text: remove it, so that
          // a value such as an image URL does not go to disk with `\n`.
          const next = typed.replace(/[\r\n]+$/, '');
          const value = next === '' ? null : next;
          const result =
            props.linked && chosen?.id !== undefined
              ? props.linked.onSetLinked(value, chosen.id)
              : onSet(value);
          setError(result.ok ? null : t('typed.invalidValue'));
          if (result.ok) setDraft(null);
        }}
      />
      {shownError !== null && (
        <p class="field-error" role="alert">
          {shownError}
        </p>
      )}
    </>
  );
}

export interface SimpleEditorProps {
  readonly field: SpecSimpleColumn;
  readonly value: JsonValue | undefined;
  /** Accessible name of the control. */
  readonly label: string;
  readonly readOnly: boolean;
  /** `id` of the control (the label of the property grid points to it). */
  readonly id?: string;
  /** Pending item in the value (empty required, nonexistent option…): invalid state. */
  readonly invalid?: boolean;
  /** Hint of the control (e.g. the reason for the pending item in a cell). */
  readonly title?: string;
  /** Saves the value (`null` clears). */
  readonly onSet: (value: JsonValue) => ActionResult;
  /** The library's icon set, for an `icon` field or column (without it the icon is typed). */
  readonly iconSet?: IconSet;
  /** The project's icon packs, offered next to the library's set (decision 32 of #4147). */
  readonly iconPacks?: readonly ProjectIconPack[];
  /**
   * How an `enum` is drawn: `auto` (the default) is a segmented control up to 3 options and a
   * list above; `select` is always a list (the table grids, where the segmented control would set
   * the column's minimum width).
   */
  readonly enumControl?: 'auto' | 'select';
  /** The annotation a `tagSet` field edits (its chips assign and unassign tags of the project). */
  readonly annotationId?: string;
  /**
   * `linkedRef` (`string` field): the targets of the sibling `ref` enter the list before the fixed
   * suggestions; when confirming with one of them chosen, `onSetLinked` saves the text and the
   * `ref` together.
   */
  readonly linked?: {
    readonly items: readonly SuggestionItem[];
    readonly onSetLinked: (text: JsonValue, itemId: string) => ActionResult;
  };
}

interface NumberControlProps {
  /** In a draft the text is checked, and written, at each keystroke. */
  readonly draft: boolean;
  readonly id: string | undefined;
  readonly invalid: boolean;
  readonly title: string | undefined;
  readonly label: string;
  readonly required: boolean;
  readonly readOnly: boolean;
  /** The stored number as text. */
  readonly text: string;
  /** The numbers offered behind the arrow (`suggestions`), and the field's `default` among them. */
  readonly numbers?: readonly number[];
  readonly fallback?: number;
  /** Saves the typed text; `false` when it is not a number. */
  readonly onText: (text: string) => boolean;
}

function NumberControl({
  draft,
  id,
  invalid,
  title,
  label,
  required,
  readOnly,
  text,
  numbers,
  fallback,
  onText,
}: NumberControlProps) {
  // What is typed in a draft stays in the field, whatever number it already gave ("1," is 1 so far).
  const [typed, setTyped] = useState(text);
  // A pick replaces what was typed and not saved.
  const [round, setRound] = useState(0);
  const common = {
    id,
    size: 'sm' as const,
    invalid,
    title,
    'aria-label': label,
    'aria-required': required,
    inputMode: 'decimal' as const,
    disabled: readOnly,
  };
  const field = (aria?: NumberInputAria) =>
    draft ? (
      <TextField
        {...common}
        {...aria}
        value={typed}
        onInput={(e) => {
          const next = e.currentTarget.value;
          setTyped(next);
          onText(next);
        }}
      />
    ) : (
      <TextField {...common} {...aria} value={text} round={round} onCommit={onText} />
    );
  if (numbers === undefined) return field();
  return (
    <NumberSuggestions
      numbers={numbers}
      fallback={fallback}
      current={parseNumberInput(draft ? typed : text) ?? null}
      disabled={readOnly}
      onPick={(value) => {
        const next = String(value);
        setTyped(next);
        setRound((r) => r + 1);
        onText(next);
      }}
    >
      {field}
    </NumberSuggestions>
  );
}

interface DateControlProps extends NumberControlProps {
  /** In a draft: whether the date is half-typed, which never reads as a value. */
  readonly onBad: (half: boolean) => void;
}

function DateControl({
  draft,
  id,
  invalid,
  title,
  label,
  required,
  readOnly,
  text,
  onBad,
  onText,
}: DateControlProps) {
  // A half-typed date reads as "": writing the stored date back over it would put the deleted segment back.
  const [half, setHalf] = useState(false);
  return (
    <TextField
      id={id}
      size="sm"
      type="date"
      invalid={invalid}
      title={title}
      aria-label={label}
      aria-required={required}
      disabled={readOnly}
      value={half ? '' : text}
      onChange={(e) => {
        // Chromium fires `change` with "" for a half-typed date too: in a draft that is not a cleared one.
        if (draft && e.currentTarget.validity?.badInput) return;
        onText(e.currentTarget.value);
      }}
      {...(draft && {
        // A half-typed date may never reach `change`: say so while it is typed.
        onInput: (e: Event & { readonly currentTarget: HTMLInputElement }) => {
          const next = e.currentTarget.validity?.badInput === true;
          setHalf(next);
          onBad(next);
        },
      })}
    />
  );
}

/** Editor of a simple field: text, number, date or options. */
export function SimpleEditor({
  field,
  value,
  label,
  readOnly,
  id,
  invalid = false,
  title,
  onSet,
  enumControl = 'auto',
  annotationId,
  linked,
  iconSet,
  iconPacks,
}: SimpleEditorProps) {
  const mention = useMentions(takesMentions(field));
  const [error, setError] = useState<string | null>(null);
  const report = (result: ActionResult) => {
    setError(result.ok ? null : t('typed.invalidValue'));
    return result.ok;
  };
  const draft = useDraft();
  const shownError = useControlError(error);
  const required = field.required === true;
  const text = valueText(value);
  const bad = invalid || error !== null;
  // Text and number may come out cut off in the cell ("ana@exe"): the whole value goes in the hint,
  // before the pending-item reason, if any (stage 7, finding A3).
  const fullTitle = [text, title ?? ''].filter((s) => s !== '').join('\n') || undefined;
  let editor;

  switch (field.type) {
    case 'tagSet':
      editor =
        annotationId === undefined ? null : (
          <TagSetField
            id={id}
            field={field}
            annotationId={annotationId}
            value={value}
            label={label}
            readOnly={readOnly}
            invalid={bad}
          />
        );
      break;
    case 'string':
      editor = (
        <MentionBox text={text} enabled={mention.enabled}>
          <TextField
            id={id}
            size="sm"
            invalid={bad}
            title={fullTitle}
            aria-label={label}
            aria-required={required}
            disabled={readOnly}
            value={text}
            placeholder={placeholderOf(field)}
            suggestions={
              linked
                ? mergeLinkedItems(linked.items, field.suggestions ?? [])
                : field.suggestions
            }
            completion={field.completion}
            mentions={mention.items}
            onCommit={(next, chosen) => {
              const value = next === '' ? null : next;
              return report(
                linked && chosen?.id !== undefined
                  ? linked.onSetLinked(value, chosen.id)
                  : onSet(value),
              );
            }}
          />
        </MentionBox>
      );
      break;
    case 'number':
      editor = (
        <NumberControl
          draft={draft !== null}
          id={id}
          invalid={bad}
          title={fullTitle}
          label={label}
          required={required}
          readOnly={readOnly}
          text={text}
          numbers={field.suggestions}
          fallback={field.default}
          onText={(next) => {
            const parsed = parseNumberInput(next);
            if (parsed === undefined) {
              setError(t('typed.invalidNumber'));
              return false;
            }
            return report(onSet(parsed));
          }}
        />
      );
      break;
    case 'date':
      editor = (
        <DateControl
          draft={draft !== null}
          id={id}
          invalid={bad}
          title={title}
          label={label}
          required={required}
          readOnly={readOnly}
          text={text}
          onBad={(half) => setError(half ? t('typed.invalidValue') : null)}
          onText={(next) => report(onSet(next === '' ? null : next))}
        />
      );
      break;
    case 'color':
      editor = (
        <ColorField
          id={id}
          label={label}
          value={text === '' ? null : text}
          swatches={field.swatches}
          required={required}
          readOnly={readOnly}
          invalid={bad}
          title={fullTitle}
          onSet={onSet}
        />
      );
      break;
    case 'icon':
      editor = (
        <IconPickerField
          id={id}
          label={label}
          value={text === '' ? null : text}
          iconSet={iconSet}
          iconPacks={iconPacks}
          required={required}
          readOnly={readOnly}
          invalid={bad}
          title={fullTitle}
          onSet={onSet}
        />
      );
      break;
    case 'enum':
      editor =
        enumControl === 'auto' && field.options.length <= SEGMENTED_MAX ? (
          <Segmented
            label={label}
            items={field.options.map((option) => ({ id: option, label: option }))}
            value={field.options.includes(text) ? text : null}
            invalid={bad}
            disabled={readOnly}
            // Optional: tapping the chosen option clears the field.
            onSelect={(option) => {
              if (text !== option) report(onSet(option));
              else if (!required) report(onSet(null));
            }}
          />
        ) : (
          <Select
            id={id}
            size="sm"
            invalid={bad}
            title={title}
            aria-label={label}
            aria-required={required}
            disabled={readOnly}
            value={field.options.includes(text) ? text : ''}
            onChange={(e) => {
              const next = e.currentTarget.value;
              report(onSet(next === '' ? null : next));
            }}
          >
            <option value="">{t('typed.enumNone')}</option>
            {field.options.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </Select>
        );
      break;
  }

  return (
    <>
      {editor}
      {shownError && (
        <p class="field-error" role="alert">
          {shownError}
        </p>
      )}
    </>
  );
}

/** Who points to a tuple, row or field: "← Input input_name (Name)". Tapping goes to the origin. */
export function BacklinkList({
  project,
  backlinks,
  onGoToAnnotation,
}: {
  readonly project: Project;
  readonly backlinks: readonly Backlink[];
  readonly onGoToAnnotation: (annotation: AnnotationLocation) => void;
}) {
  const followRef = useFollowRef(onGoToAnnotation);
  if (backlinks.length === 0) return null;
  const markings = projectIndex(project).markings;
  return (
    <ul class="backlinks" aria-label={t('ref.backlinks')}>
      {backlinks.map((b) => {
        const source = annotationSourceLabel(project, b.source);
        const marking = markings.get(b.source.markingId);
        return (
          <li key={`${b.source.id}:${refPathText(b)}`}>
            <button
              type="button"
              class="link-button"
              title={t('ref.backlinkGo', { source })}
              onClick={() => followRef(b.source)}
            >
              {t('ref.backlink', {
                source,
                marking: marking ? markingLabel(project, marking) : '',
              })}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
