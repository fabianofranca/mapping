import type { LooseInputHTMLAttributes, Ref } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { t } from '../i18n';
import type { SpecCompletion } from '../model/specCompletion';
import {
  applyCompletion,
  replaceWord,
  toItems,
  type SuggestionInput,
  type SuggestionItem,
} from './suggestions';
import { completionList, useSuggestionList, wordList } from './useSuggestionList';
import { inputAttrs } from './controls/nativeAttrs';

type InputProps = Omit<
  LooseInputHTMLAttributes<HTMLInputElement>,
  'value' | 'onInput' | 'onChange' | 'onKeyDown'
>;

interface CommitInputProps extends InputProps {
  readonly value: string;
  /**
   * Called on confirm (Enter or leaving the field) with a text different from the
   * current one. Returns `false` to discard the text and go back to the current value. The second argument
   * only comes when the person picked from the list an item with an `id` (target of `linkedRef`) whose label
   * is still a word of the text; in that case the confirmation happens even with the text equal to the current one.
   */
  readonly onCommit: (text: string, chosen?: SuggestionItem) => boolean;
  /**
   * Field suggestions (ARIA combobox). The list opens (typing, ↓, Ctrl+Space or a click on the empty field) with the
   * first item active, which returns to the first on every filtering; Enter with it open picks the
   * active one (with it closed, it saves). Picking replaces only the word under the cursor: when the
   * pick becomes the whole text Enter saves it too; inside a longer text the next confirmation saves. It does not restrict the value. Without them, or with the field
   * `readOnly`/`disabled`, the field is the usual one.
   */
  readonly suggestions?: readonly SuggestionInput[];
  /**
   * Completion rules of the field (stage #3166): on input, Ctrl+Space, a click on the empty field and after a
   * pick, the first rule that matches the text before the cursor gives the list (even with an empty
   * prefix) and the template of the pick; with no matching rule the field behaves as with `suggestions`
   * alone. A pick never saves; Enter on a pick confirms only when the new text is the chosen one.
   */
  readonly completion?: SpecCompletion;
}

/**
 * Text field that only saves on confirm: typing does not create an
 * undo entry per keystroke. It follows the external value (e.g. after an undo).
 *
 * Keyboard (`docs/ARCHITECTURE.md`, "Focus and keyboard"): Enter confirms and focus stays on the field
 * (stage 8, F5); Esc with something to revert goes back to the current value and stops there (it does not close the dialog
 * or the surrounding menu); with nothing to revert, it bubbles up.
 */
export function CommitInput({ suggestions, completion, ...props }: CommitInputProps) {
  const editable = props.readOnly !== true && props.disabled !== true;
  const withSuggestions = suggestions !== undefined && suggestions.length > 0;
  return editable && (withSuggestions || completion !== undefined) ? (
    <CommitInputBody
      {...props}
      {...(withSuggestions ? { suggestions } : {})}
      {...(completion === undefined ? {} : { completion })}
    />
  ) : (
    <CommitInputBody {...props} />
  );
}

type KeyEvent = KeyboardEvent & { readonly currentTarget: HTMLInputElement };

type ListKey = 'open' | 'down' | 'up';

/**
 * ↑/↓ (only without a modifier: Alt+Shift+↑/↓ moves the table row and Alt+Enter creates a row, as
 * without suggestions) and Ctrl+Space act on the list; any other key is not one of these.
 */
function listKey(e: KeyEvent, plain: boolean): ListKey | null {
  if (e.key === ' ' && e.ctrlKey) return 'open';
  if (!plain) return null;
  if (e.key === 'ArrowDown') return 'down';
  return e.key === 'ArrowUp' ? 'up' : null;
}

// Keys that move the caret out of the word: the list closes.
const CLOSING_KEYS = new Set(['Tab', 'ArrowLeft', 'ArrowRight', 'Home', 'End']);

function CommitInputBody({
  value,
  onCommit,
  suggestions,
  completion,
  ...rest
}: CommitInputProps) {
  // The draft only holds while the external value is the same as when it was typed.
  const [draft, setDraft] = useState({ base: value, text: value });
  const text = draft.base === value ? draft.text : value;
  const setText = (next: string) => setDraft({ base: value, text: next });
  const combo = suggestions !== undefined || completion !== undefined;
  const inputEl = useRef<HTMLInputElement>(null);
  const pendingCursor = useRef<number | null>(null);
  const allItems = suggestions === undefined ? [] : toItems(suggestions);
  const sl = useSuggestionList(inputEl, allItems);
  const { listId, shown, visible, active } = sl;
  // The list at the cursor: the rule's, when one matches; else the word's (today's path).
  // `null` (a rule matched and its filtered list is empty) closes the list: only `undefined` falls back.
  const listAt = (
    at: number,
    explicit: boolean,
    typed = inputEl.current?.value ?? text,
  ) => {
    const byRule = completionList(completion, typed, at, explicit);
    return byRule === undefined ? wordList(allItems, typed, at, explicit) : byRule;
  };
  const choose = (item: SuggestionItem): string | null => {
    const el = inputEl.current;
    if (!el) return null;
    const at = el.selectionStart ?? el.value.length;
    const rule = sl.list?.rule;
    // The caret (a click) or the value (an undo, a reload) may have moved since the list opened: a list whose
    // prefix start is no longer the one at the cursor is stale and is closed, never applied.
    if (
      rule !== undefined &&
      completionList(completion, el.value, at, true)?.rule?.prefixStart !==
        rule.prefixStart
    ) {
      sl.close();
      return null;
    }
    sl.recordPick(item, value);
    const next =
      rule === undefined
        ? replaceWord(el.value, at, item.label)
        : applyCompletion(el.value, at, rule.prefixStart, rule.insert, item.label);
    pendingCursor.current = next.cursor;
    setText(next.text);
    // The context again at the new cursor: a rule with items reopens the list; the fallback does not.
    sl.setList(completionList(completion, next.text, next.cursor, false) ?? null);
    return next.text;
  };

  // Changing the text from JS moves the cursor to the end: put it after the suggestion.
  useLayoutEffect(() => {
    const at = pendingCursor.current;
    if (at === null) return;
    pendingCursor.current = null;
    inputEl.current?.setSelectionRange(at, at);
  });

  const committed = useRef<{ readonly base: string; readonly text: string } | null>(null);
  // The guard only holds while the external value is still the base of that save: if it changed (the
  // save arrived, normalized or not, or an undo), it is reset, and the same text
  // saves again. After rendering, the field shows the external value and the duplicated
  // `change` falls into `typed === value`. An `onCommit` that accepts without changing the value leaves the
  // guard until it changes: retyping the same text is ignored, but it would not save anything.
  if (committed.current && committed.current.base !== value) committed.current = null;

  // Reads the text from the field itself: the `change` may arrive before the rendering that
  // follows `input`, and `text` would still be the old value.
  const commit = (typed: string) => {
    // The last pick whose label is still a word of the text holds; the picks are reset in any case.
    const picked = sl.takePick(typed, value);
    if (picked === undefined) {
      if (typed === value) return;
      if (committed.current?.base === value && committed.current.text === typed) return;
    }
    // Saved: the draft becomes the saved text. Without this, going back later to the value from
    // before (undo, clearing through another button) would reuse the old draft.
    if (picked === undefined ? onCommit(typed) : onCommit(typed, picked)) {
      committed.current = { base: value, text: typed };
      setDraft({ base: typed, text: typed });
    } else {
      setText(value);
    }
  };

  // Opens the list (↓, Ctrl+Space) or moves its active item (↑/↓).
  const openOrMove = (e: KeyEvent, plain: boolean): boolean => {
    const key = listKey(e, plain);
    if (key === null) return false;
    e.preventDefault();
    if (key !== 'open' && visible) sl.move(key === 'down' ? 1 : -1);
    else if (key !== 'up') {
      const at = e.currentTarget.selectionStart ?? e.currentTarget.value.length;
      sl.setList(listAt(at, true));
    }
    return true;
  };

  // The keys of an open list: Esc closes it, Enter picks, the keys that leave the word close it.
  const whileOpen = (e: KeyEvent, plain: boolean): boolean => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      sl.close();
      return true;
    }
    const item = shown[active];
    if (plain && e.key === 'Enter' && item) {
      e.preventDefault();
      const next = choose(item);
      // The pick filled the whole value (an icon name): Enter also confirms it, so the stored
      // value is never behind the field. A word inside a longer text waits for the next Enter.
      if (next === item.label) {
        commit(next);
        sl.close();
      }
      return true;
    }
    if (CLOSING_KEYS.has(e.key)) sl.close();
    return false;
  };

  // Esc with something to revert goes back to the current value; with nothing, it bubbles up.
  const revert = (e: KeyEvent) => {
    if (e.currentTarget.value === value && !sl.hasPicks()) return;
    sl.resetPicks();
    setText(value);
    e.preventDefault();
    e.stopPropagation();
  };

  const onKeyDown = (e: KeyEvent) => {
    const plain = !e.altKey && !e.shiftKey && !e.ctrlKey && !e.metaKey;
    if (combo && (openOrMove(e, plain) || (visible && whileOpen(e, plain)))) return;
    // Also with Alt (new row): saves before the new row enters.
    if (e.key === 'Enter') commit(e.currentTarget.value);
    if (e.key === 'Escape') revert(e);
  };
  const comboProps = {
    role: 'combobox' as const,
    'aria-autocomplete': 'list' as const,
    'aria-expanded': visible,
    'aria-controls': listId,
    'aria-activedescendant': active >= 0 ? `${listId}-${active}` : undefined,
    autoComplete: 'off',
  };
  const input = (
    <input
      {...inputAttrs({
        ...rest,
        ref: inputEl,
        value: text,
        ...(combo ? comboProps : {}),
      })}
      onInput={(e) => {
        const el = e.currentTarget;
        setText(el.value);
        if (combo)
          sl.setList(listAt(el.selectionStart ?? el.value.length, false, el.value));
      }}
      onChange={(e) => commit(e.currentTarget.value)}
      onBlur={(e) => {
        if (combo) sl.close();
        if (combo) commit(e.currentTarget.value);
      }}
      onClick={(e) => {
        if (combo && e.currentTarget.value === '') sl.setList(listAt(0, true));
      }}
      onKeyDown={onKeyDown}
    />
  );
  if (!combo) return input;
  return (
    <>
      {input}
      {visible && (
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

interface SuggestionPanelProps {
  readonly id: string;
  readonly panel: Ref<HTMLDivElement>;
  readonly items: readonly SuggestionItem[];
  readonly active: number;
  readonly onPick: (item: SuggestionItem) => unknown;
}

/** The floating list (`role="listbox"`); the mouse picks without taking focus out of the field. */
function SuggestionPanel({ id, panel, items, active, onPick }: SuggestionPanelProps) {
  return (
    <div
      class="popover suggestions"
      id={id}
      role="listbox"
      aria-label={t('suggestions.listLabel')}
      ref={panel}
      // Without taking focus out of the field.
      onMouseDown={(e) => e.preventDefault()}
    >
      {items.map((item, index) => (
        <div
          key={index}
          id={`${id}-${index}`}
          role="option"
          aria-selected={index === active}
          class="suggestion"
          onClick={() => onPick(item)}
        >
          <span class="suggestion-label">{item.label}</span>
          {item.detail !== undefined && (
            <span class="suggestion-detail">{item.detail}</span>
          )}
        </div>
      ))}
    </div>
  );
}
