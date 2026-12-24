import type { ComponentChildren } from 'preact';
import { useRef, useState } from 'preact/hooks';
import { t } from '../i18n';
import { IconButton } from './controls/IconButton';
import { CLOSING_KEYS, SuggestionPanel } from './CommitInput';
import { parseNumberInput } from './parseNumberInput';
import type { SuggestionItem } from './suggestions';
import { useSuggestionList } from './useSuggestionList';

// The arrow and the list of a `number` field with `suggestions` (stage #5789, decisions 33 and 34): the field stays
// a typed one; the list opens with the arrow, ↓, Alt+↓ and Ctrl+Space, never by typing or focus, and lists every
// number in the written order.

/** The ARIA attributes the field's `<input>` takes while it has a list. */
export interface NumberInputAria {
  readonly role: 'combobox';
  readonly 'aria-autocomplete': 'none';
  readonly 'aria-expanded': boolean;
  readonly 'aria-controls': string;
  readonly 'aria-activedescendant': string | undefined;
  readonly autoComplete: 'off';
}

interface NumberSuggestionsProps {
  readonly numbers: readonly number[];
  /** The field's `default`, marked in the list. */
  readonly fallback: number | undefined;
  readonly disabled: boolean;
  readonly onPick: (value: number) => void;
  readonly children: (aria: NumberInputAria) => ComponentChildren;
}

/** ↓ (plain or with Alt) and Ctrl+Space open the list. */
function opens(e: KeyboardEvent): boolean {
  if (e.shiftKey || e.metaKey) return false;
  if (e.key === ' ') return e.ctrlKey;
  return e.key === 'ArrowDown' && !e.ctrlKey;
}

/** The next active item; from none, ↓ gives the first and ↑ the last. */
function step(active: number, direction: 1 | -1, count: number): number {
  if (active < 0) return direction === 1 ? 0 : count - 1;
  return (active + direction + count) % count;
}

const isPlain = (e: KeyboardEvent) =>
  !e.altKey && !e.shiftKey && !e.ctrlKey && !e.metaKey;

/** What a key does to the open list; `leave` closes it and lets the field act on the key. */
function listKey(
  e: KeyboardEvent,
  active: number,
): 'close' | 'pick' | 'down' | 'up' | 'leave' | null {
  if (e.key === 'Escape') return 'close';
  if (e.key === 'Enter') return isPlain(e) && active >= 0 ? 'pick' : 'leave';
  if (CLOSING_KEYS.has(e.key)) return 'leave';
  if (!isPlain(e)) return null;
  if (e.key === 'ArrowDown') return 'down';
  return e.key === 'ArrowUp' ? 'up' : null;
}

export function NumberSuggestions({
  numbers,
  fallback,
  disabled,
  onPick,
  children,
}: NumberSuggestionsProps) {
  const host = useRef<HTMLDivElement>(null);
  const items: SuggestionItem[] = numbers.map((n) => ({
    label: String(n),
    ...(n === fallback ? { detail: t('suggestions.default') } : {}),
  }));
  const sl = useSuggestionList(host, items);
  const { listId, visible } = sl;
  // Until ↑/↓, the highlight is the field's number (none when empty); the active item may be the default.
  const [moved, setMoved] = useState(false);
  const [currentAt, setCurrentAt] = useState(-1);
  const active = visible ? (sl.list?.active ?? -1) : -1;

  const setActive = (next: number) => sl.setList({ word: '', active: next, exact: true });
  // Opens, or follows what is typed in an open list: read from the field, not the stored value.
  const open = () => {
    const text = host.current?.querySelector('input')?.value.trim() ?? '';
    const typed = numbers.indexOf(parseNumberInput(text) ?? NaN);
    setMoved(false);
    setCurrentAt(typed);
    // The default is active only in an empty field: over a typed number outside the list, Enter must keep it.
    setActive(text === '' ? numbers.indexOf(fallback ?? NaN) : typed);
  };
  const pick = (index: number) => {
    const value = numbers[index];
    sl.close();
    if (value !== undefined) onPick(value);
  };

  const moveBy = (direction: 1 | -1) => {
    setMoved(true);
    setActive(step(active, direction, numbers.length));
  };

  // The keys of an open list; `true` when the list took one and the field must not act on it.
  const whileOpen = (e: KeyboardEvent): boolean => {
    const action = listKey(e, active);
    if (action === 'close') sl.close();
    else if (action === 'pick') pick(active);
    else if (action === 'up' || action === 'down') moveBy(action === 'down' ? 1 : -1);
    else if (action === 'leave') sl.close();
    return action !== null && action !== 'leave';
  };

  // In capture, so the field under it does not also save or revert on a key the list took.
  const onKeyDown = (e: KeyboardEvent) => {
    if (disabled) return;
    const taken = visible ? whileOpen(e) : opens(e);
    if (!taken) return;
    if (!visible) open();
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <div
      class="number-suggestions"
      ref={host}
      onKeyDownCapture={onKeyDown}
      onInput={() => {
        if (visible) open();
      }}
      onFocusOut={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) sl.close();
      }}
    >
      {children({
        role: 'combobox',
        'aria-autocomplete': 'none',
        'aria-expanded': visible,
        'aria-controls': listId,
        'aria-activedescendant': active >= 0 ? `${listId}-${active}` : undefined,
        autoComplete: 'off',
      })}
      {/* Without taking focus out of the field: leaving it would save what was typed. */}
      <span class="number-suggestions-arrow" onMouseDown={(e) => e.preventDefault()}>
        <IconButton
          icon="chevronDown"
          size="sm"
          label={t('suggestions.showValues')}
          tabIndex={-1}
          disabled={disabled}
          onClick={() => {
            host.current?.querySelector('input')?.focus();
            if (visible) sl.close();
            else open();
          }}
        />
      </span>
      {visible && (
        <SuggestionPanel
          id={listId}
          panel={sl.panel}
          items={items}
          active={moved ? active : currentAt}
          onPick={(item) => pick(items.indexOf(item))}
        />
      )}
    </div>
  );
}
