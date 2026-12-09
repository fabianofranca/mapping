import type { RefObject } from 'preact';
import { useId, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { completionContext, type SpecCompletion } from '../model/specCompletion';
import { filterMentionItems, mentionTrigger } from './people/personOptions';
import { place } from './Popover';
import {
  applyCompletion,
  containsWord,
  insertAt,
  filterSuggestions,
  replaceWord,
  toItems,
  wordAtCursor,
  type SuggestionItem,
} from './suggestions';

// The combobox state of a text control (stage #3166, decision 10): the open list, its filtering, the picks with
// an `id` (`linkedRef`), the scroll of the active option and the position of the panel. It is
// element-agnostic (`host` is any element, an `<input>` or a `<textarea>`): the control keeps its own
// keyboard and calls these functions.

/** The context a completion rule gave when the list opened: where the prefix starts, the template and the items. */
export interface ListRule {
  readonly prefixStart: number;
  readonly insert: string;
  readonly items: readonly SuggestionItem[];
  /** `mention`: the `@` list of a `mentions` field (stage #4149, decision 16): people items, filtered by name or email. */
  readonly kind?: 'mention';
}

/** The open list: the filtered text, the active item and whether an item identical to the word stays. */
export interface OpenList {
  readonly word: string;
  readonly active: number;
  readonly exact: boolean;
  /** Present when a completion rule gave the list; without it the list comes from the field's own items. */
  readonly rule?: ListRule;
}

interface Pick {
  readonly item: SuggestionItem;
  readonly base: string;
}

export function useSuggestionList(
  host: RefObject<HTMLElement | null>,
  fallbackItems: readonly SuggestionItem[],
) {
  const listId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const [list, setList] = useState<OpenList | null>(null);
  const shown =
    list === null
      ? []
      : list.rule?.kind === 'mention'
        ? filterMentionItems(list.rule.items, list.word)
        : filterSuggestions(list.rule?.items ?? fallbackItems, list.word, list.exact);
  const visible = list !== null && shown.length > 0;
  const active = visible ? Math.min(list.active, shown.length - 1) : -1;
  const close = () => setList(null);
  /** Moves the active item by one, wrapping around. */
  const move = (direction: 1 | -1) => {
    if (list === null || shown.length === 0) return;
    const n = shown.length;
    setList({ ...list, active: (active + direction + n) % n });
  };

  useLayoutEffect(() => {
    const input = host.current;
    const box = panel.current;
    if (!visible || !input || !box) return;
    box.style.minWidth = `${input.offsetWidth}px`;
    place(input, box, 'start');
    const follow = () => place(input, box, 'start');
    document.addEventListener('scroll', follow, true);
    globalThis.addEventListener('resize', close);
    return () => {
      document.removeEventListener('scroll', follow, true);
      globalThis.removeEventListener('resize', close);
    };
  }, [host, visible, shown.length]);
  useLayoutEffect(() => {
    if (active < 0) return;
    const option = panel.current?.querySelector('[aria-selected="true"]');
    if (option && 'scrollIntoView' in option) option.scrollIntoView({ block: 'nearest' });
  }, [active, visible]);

  // Items with an `id` picked in this edit (and over which external value): reset on confirm, on the Esc
  // that reverts and when the external value changes (a pick of another base never counts).
  const picks = useRef<Pick[]>([]);
  return {
    listId,
    panel,
    list,
    setList,
    shown,
    visible,
    active,
    close,
    move,
    recordPick: (item: SuggestionItem, base: string) => {
      if (item.id !== undefined) picks.current.push({ item, base });
    },
    /** The last pick whose label is still a word of `typed`; the picks are reset in any case. */
    takePick: (typed: string, base: string): SuggestionItem | undefined => {
      const picked = picks.current
        .filter((p) => p.base === base && containsWord(typed, p.item.label))
        .pop()?.item;
      picks.current = [];
      return picked;
    },
    hasPicks: () => picks.current.length > 0,
    resetPicks: () => {
      picks.current = [];
    },
  };
}

/**
 * The list a completion rule gives at the cursor (decisions 5, 8 and 9): `undefined` when the field has no
 * rule that matches (the field then behaves as without `completion`), `null` when one matches but its
 * filtered list is empty (closed, with no fallback), else the open list. The prefix may be empty.
 */
export function completionList(
  completion: SpecCompletion | undefined,
  text: string,
  cursor: number,
  explicit: boolean,
): OpenList | null | undefined {
  if (completion === undefined) return undefined;
  const context = completionContext(completion, text, cursor);
  if (context === undefined) return undefined;
  const items = toItems(context.items);
  if (filterSuggestions(items, context.prefix, explicit).length === 0) return null;
  const rule = { prefixStart: context.prefixStart, insert: context.insert, items };
  return { word: context.prefix, active: 0, exact: explicit, rule };
}

/**
 * The list of the word under the cursor (today's path, with `suggestions` and `linkedRef`). The explicit opening
 * (↓, Ctrl+Space, click) keeps an item identical to the word and accepts an empty word; typing needs a word.
 */
export function wordList(
  items: readonly SuggestionItem[],
  text: string,
  cursor: number,
  explicit: boolean,
): OpenList | null {
  const word = wordAtCursor(text, cursor).text;
  if (!explicit && word === '') return null;
  return filterSuggestions(items, word, explicit).length > 0
    ? { word, active: 0, exact: explicit }
    : null;
}

/**
 * The `@` list of a `mentions` field (stage #4149, decision 16): `undefined` without people or when the text before
 * the cursor has no trigger (the field then behaves as without mentions), `null` when the trigger matches but no
 * person does (closed, with no fallback), else the open list. While the trigger matches, the people are the only list.
 */
export function mentionList(
  people: readonly SuggestionItem[],
  text: string,
  cursor: number,
): OpenList | null | undefined {
  if (people.length === 0) return undefined;
  const trigger = mentionTrigger(text, cursor);
  if (trigger === undefined) return undefined;
  if (filterMentionItems(people, trigger.term).length === 0) return null;
  const rule: ListRule = {
    prefixStart: trigger.start,
    insert: '',
    items: people,
    kind: 'mention',
  };
  return { word: trigger.term, active: 0, exact: false, rule };
}

/**
 * The list at the cursor: the people's when the `@` trigger matches, else the rule's, when one matches; else the
 * word's (today's path). `null` (a rule matched and its filtered list is empty) closes the list: only `undefined`
 * falls back to the field's own items.
 */
export function listAtCursor(
  completion: SpecCompletion | undefined,
  items: readonly SuggestionItem[],
  text: string,
  cursor: number,
  explicit: boolean,
  people: readonly SuggestionItem[] = [],
): OpenList | null {
  const byPeople = mentionList(people, text, cursor);
  if (byPeople !== undefined) return byPeople;
  const byRule = completionList(completion, text, cursor, explicit);
  return byRule === undefined ? wordList(items, text, cursor, explicit) : byRule;
}

/**
 * The text and cursor a pick of `item` gives, or `null` when the open list is stale. The caret (a click) or the
 * value (an undo, a reload) may have moved since the list opened: a rule list whose prefix start is no longer the
 * one at the cursor, or a word list whose word is no longer the one under it, is never applied (the caller closes it).
 */
export function pickResult(
  completion: SpecCompletion | undefined,
  list: OpenList | null,
  text: string,
  at: number,
  item: SuggestionItem,
): { readonly text: string; readonly cursor: number } | null {
  const rule = list?.rule;
  if (rule?.kind === 'mention') return pickMention(rule, text, at, item);
  return pickCompletion(completion, list, text, at, item);
}

/** A pick of the `@` list: stale once the trigger the list opened for is no longer the one at the cursor. */
function pickMention(
  rule: ListRule,
  text: string,
  at: number,
  item: SuggestionItem,
): { readonly text: string; readonly cursor: number } | null {
  if (mentionTrigger(text, at)?.start !== rule.prefixStart) return null;
  return insertAt(text, at, rule.prefixStart, item.insert ?? item.label);
}

/** The list that follows a pick: a person pick leaves the `@` behind and closes it; else the rule's context at the new cursor. */
export function listAfterPick(
  list: OpenList | null,
  completion: SpecCompletion | undefined,
  text: string,
  cursor: number,
): OpenList | null {
  if (list?.rule?.kind === 'mention') return null;
  return completionList(completion, text, cursor, false) ?? null;
}

function pickCompletion(
  completion: SpecCompletion | undefined,
  list: OpenList | null,
  text: string,
  at: number,
  item: SuggestionItem,
): { readonly text: string; readonly cursor: number } | null {
  const rule = list?.rule;
  if (rule === undefined) {
    // A word list is stale once the caret left the word it was opened for.
    if (list !== null && wordAtCursor(text, at).text !== list.word) return null;
    return replaceWord(text, at, item.label);
  }
  const now = completionList(completion, text, at, true)?.rule?.prefixStart;
  if (now !== rule.prefixStart) return null;
  return applyCompletion(text, at, rule.prefixStart, rule.insert, item.label);
}
