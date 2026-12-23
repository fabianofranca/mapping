import type {
  ComponentChildren,
  LooseInputHTMLAttributes,
  Ref,
  TextareaHTMLAttributes,
} from 'preact';
import { CLOSING_KEYS, CommitInput, SuggestionPanel } from '../CommitInput';
import type { SpecCompletion } from '../../model/specCompletion';
import { toItems, type SuggestionInput, type SuggestionItem } from '../suggestions';
import {
  listAfterPick,
  listAtCursor,
  pickResult,
  useSuggestionList,
} from '../useSuggestionList';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { classes } from './classes';
import { inputAttrs } from './nativeAttrs';

type NativeInput = Omit<
  LooseInputHTMLAttributes<HTMLInputElement>,
  'class' | 'size' | 'value'
>;

interface CommonProps {
  /** Visible label (the field sits inside the `<label>`); without it, pass `aria-label`. */
  readonly label?: ComponentChildren;
  readonly value: string;
  /** Invalid state: error border and background, and `aria-invalid`. */
  readonly invalid?: boolean;
  /** Compact desktop control (24px). */
  readonly size?: 'md' | 'sm';
}

/** Plain `<input>`: the value changes on every keystroke (`onInput`). */
type PlainProps = CommonProps &
  NativeInput & {
    readonly onCommit?: undefined;
    /** Reference to the `<input>` (e.g. to focus on mount). */
    readonly inputRef?: Ref<HTMLInputElement>;
  };

/** Only saves on confirm (Enter or leaving the field), like `CommitInput`. */
type CommitProps = CommonProps &
  Omit<NativeInput, 'onInput' | 'onChange' | 'onKeyDown'> & {
    /** The second argument is the chosen `linkedRef` item that is still present in the text. */
    readonly onCommit: (text: string, chosen?: SuggestionItem) => boolean;
    /**
     * Suggestions while typing (only in this mode): floating combobox list that completes the
     * word under the cursor; does not restrict the value. Plain text or `{ label, detail? }`.
     */
    readonly suggestions?: readonly SuggestionInput[];
    /** Completion rules of the field (stage #3166): the list comes from the rule that matches the text before the cursor. */
    readonly completion?: SpecCompletion;
    /** The people of a `mentions` field: `@` and a term open their list (see `CommitInput`). */
    readonly mentions?: readonly SuggestionItem[];
    /** Changing it drops what was typed and not saved (see `CommitInput`). */
    readonly round?: number;
  };

type TextFieldProps = PlainProps | CommitProps;

/**
 * Text, number or date field, with all states (hover, focus, invalid, read-only
 * and disabled).
 */
export function TextField(props: TextFieldProps) {
  const { label, invalid, size = 'md', ...rest } = props;
  const className = classes(
    'input',
    size === 'sm' && 'input-sm',
    invalid === true && 'input-invalid',
  );
  let control;
  if (rest.onCommit === undefined) {
    const { inputRef, ...input } = rest;
    control = (
      <input
        {...inputAttrs({
          ...input,
          ref: inputRef,
          class: className,
          'aria-invalid': invalid,
        })}
      />
    );
  } else {
    control = <CommitInput {...rest} class={className} aria-invalid={invalid} />;
  }
  return label === undefined ? (
    control
  ) : (
    <label class="field">
      {label}
      {control}
    </label>
  );
}

type NativeTextArea = Omit<
  TextareaHTMLAttributes<HTMLTextAreaElement>,
  'class' | 'value' | 'onInput' | 'onChange' | 'onBlur' | 'onKeyDown'
>;

type AreaKeyEvent = KeyboardEvent & { readonly currentTarget: HTMLTextAreaElement };

interface TextAreaProps extends NativeTextArea {
  /** Visible label; without it, pass `aria-label`. */
  readonly label?: ComponentChildren;
  readonly value: string;
  readonly invalid?: boolean;
  readonly onInput?: (text: string) => void;
  /**
   * On leaving the field (saves the note, for example). The second argument is the chosen `linkedRef` item that
   * is still present in the text (only with a suggestion list).
   */
  readonly onCommit?: (text: string, chosen?: SuggestionItem) => void;
  readonly textAreaRef?: Ref<HTMLTextAreaElement>;
  /**
   * The key handler of the owner, called after the list had its chance; `takePick` hands over (and resets) the
   * `linkedRef` item picked in this edit, for a save made by a key.
   */
  readonly onKeyDown?: (
    e: AreaKeyEvent,
    takePick: () => SuggestionItem | undefined,
  ) => void;
  /**
   * The saved value `value` is a draft over (default `value`): the picks with an `id` only hold over it, and Esc
   * with the list closed goes back to it.
   */
  readonly base?: string;
  /** Suggestions while typing (stage #3166, decision 10): the same list as the single-line field, below the area. */
  readonly suggestions?: readonly SuggestionInput[];
  /** Completion rules of the field: the list comes from the rule that matches the text before the cursor. */
  readonly completion?: SpecCompletion;
  /** The people of a `mentions` field: `@` and a term open their list below the area. */
  readonly mentions?: readonly SuggestionItem[];
}

/**
 * Multi-line text field (`mp-field--area` variant of TextField, proposal review): same border,
 * focus and states as the single-line field, free height. With `suggestions` or `completion` (and neither
 * read-only nor disabled) it also shows the suggestion list below the area.
 */
export function TextArea({
  label,
  suggestions,
  completion,
  mentions,
  base,
  ...props
}: TextAreaProps) {
  const editable = props.readOnly !== true && props.disabled !== true;
  const withSuggestions = suggestions !== undefined && suggestions.length > 0;
  const withPeople = mentions !== undefined && mentions.length > 0;
  const combo = editable && (withSuggestions || completion !== undefined || withPeople);
  // One component whatever `combo` says: a list that becomes available while typing never remounts the textarea.
  const control = (
    <AreaBody
      {...props}
      base={base}
      combo={combo}
      suggestions={withSuggestions ? suggestions : []}
      completion={completion}
      mentions={withPeople ? mentions : undefined}
    />
  );
  return label === undefined ? (
    control
  ) : (
    <label class="field">
      {label}
      {control}
    </label>
  );
}

type ListAction = 'close' | 'leave' | 'pick' | 'down' | 'up';

/**
 * What a key does to an open list: Esc closes it (and is handled); Tab, ←, →, Home and End close it and go on to
 * their usual effect; Enter picks and ↑/↓ move (only without a modifier, as in the single-line field).
 */
function listAction(e: AreaKeyEvent): ListAction | null {
  if (e.key === 'Escape') return 'close';
  if (CLOSING_KEYS.has(e.key)) return 'leave';
  if (e.altKey || e.shiftKey || e.ctrlKey || e.metaKey) return null;
  if (e.key === 'Enter') return 'pick';
  if (e.key === 'ArrowDown') return 'down';
  return e.key === 'ArrowUp' ? 'up' : null;
}

/** The key was handled here: nothing else (the browser, a surrounding dialog) acts on it. */
function handled(e: Event): true {
  e.preventDefault();
  e.stopPropagation();
  return true;
}

/** Sets a function ref or an object ref. */
function assignRef<T>(ref: Ref<T> | undefined, node: T | null) {
  if (typeof ref === 'function') ref(node);
  else if (ref) ref.current = node;
}

interface AreaBodyProps extends TextAreaProps {
  /** The field has a list to show (it has `suggestions` or `completion` and is editable). */
  readonly combo: boolean;
}

/**
 * The textarea, with the suggestion list when `combo`. The keys follow decision 10 of stage #3166: with the list open Enter
 * picks (no line break), ↑/↓ move, Esc closes (the next Esc reverts the draft), Tab, ←, →, Home and End close;
 * the list opens by typing, Ctrl+Space and a click on the empty field, never by ↑/↓ (they move the caret). The
 * role stays `textbox`; the list is a sibling `listbox` named by `aria-controls` and `aria-activedescendant`.
 */
function AreaBody({
  value,
  base = value,
  invalid,
  onInput,
  onCommit,
  onKeyDown,
  textAreaRef,
  suggestions = [],
  completion,
  mentions,
  rows = 3,
  combo,
  ...rest
}: AreaBodyProps) {
  const host = useRef<HTMLTextAreaElement | null>(null);
  const pendingCursor = useRef<number | null>(null);
  const allItems = toItems(suggestions);
  const sl = useSuggestionList(host, allItems);
  const { listId, shown, visible, active } = sl;
  const listAt = (el: HTMLTextAreaElement, explicit: boolean, at = el.selectionStart) =>
    listAtCursor(
      completion,
      allItems,
      el.value,
      at ?? el.value.length,
      explicit,
      mentions,
    );

  // Changing the text from JS moves the cursor to the end: put it after the pick.
  useLayoutEffect(() => {
    const at = pendingCursor.current;
    if (at === null) return;
    pendingCursor.current = null;
    host.current?.setSelectionRange(at, at);
  });

  const choose = (item: SuggestionItem) => {
    const el = host.current;
    if (!el) return;
    const at = el.selectionStart ?? el.value.length;
    const result = pickResult(completion, sl.list, el.value, at, item);
    // A stale list (the caret or the value moved) is closed, never applied.
    if (result === null) return sl.close();
    sl.recordPick(item, base);
    pendingCursor.current = result.cursor;
    onInput?.(result.text);
    sl.setList(listAfterPick(sl.list, completion, result.text, result.cursor));
  };
  const takePick = (typed: string) => sl.takePick(typed, base);

  // The keys of an open list; `true` when one was handled and the owner's handler must not run.
  const whileOpen = (e: AreaKeyEvent): boolean => {
    const action = listAction(e);
    const item = shown[active];
    if (action === 'leave') sl.close();
    if (action === null || action === 'leave' || !item) return false;
    if (action === 'close') sl.close();
    else if (action === 'pick') choose(item);
    else sl.move(action === 'down' ? 1 : -1);
    return handled(e);
  };
  // Ctrl+Space opens the list at the caret.
  const openByKey = (e: AreaKeyEvent): boolean => {
    if (e.key !== ' ' || !e.ctrlKey) return false;
    sl.setList(listAt(e.currentTarget, true));
    return handled(e);
  };
  // Esc with the list closed and something to revert goes back to the saved value; else it bubbles up.
  const revertByKey = (e: AreaKeyEvent): boolean => {
    if (e.key !== 'Escape' || (value === base && !sl.hasPicks())) return false;
    sl.resetPicks();
    onInput?.(base);
    return handled(e);
  };

  const keyDown = (e: AreaKeyEvent) => {
    const act = visible ? whileOpen : revertByKey;
    if (combo && !e.isComposing && (openByKey(e) || act(e))) return;
    onKeyDown?.(e, () => takePick(e.currentTarget.value));
  };

  const comboProps = {
    'aria-autocomplete': 'list' as const,
    'aria-controls': listId,
    'aria-activedescendant': active >= 0 ? `${listId}-${active}` : undefined,
    autoComplete: 'off',
  };
  return (
    <>
      <textarea
        {...rest}
        ref={(node) => {
          host.current = node;
          assignRef(textAreaRef, node);
        }}
        rows={rows}
        value={value}
        class={classes('input', 'input-area', invalid === true && 'input-invalid')}
        aria-invalid={invalid}
        {...(combo ? comboProps : {})}
        onInput={(e) => {
          const el = e.currentTarget;
          onInput?.(el.value);
          if (combo) sl.setList(listAt(el, false));
        }}
        onBlur={(e) => {
          const typed = e.currentTarget.value;
          if (!combo) return onCommit?.(typed);
          sl.close();
          onCommit?.(typed, takePick(typed));
        }}
        onClick={(e) => {
          if (combo && e.currentTarget.value === '')
            sl.setList(listAt(e.currentTarget, true, 0));
        }}
        onKeyDown={keyDown}
      />
      {combo && visible && (
        <SuggestionPanel
          id={listId}
          panel={sl.panel}
          items={shown}
          active={active}
          onPick={choose}
        />
      )}
    </>
  );
}
