import type { IconSet } from './components/icons';

// What an `icon` field answers to a value that is not an icon name (stage #5393, decision 17). Pure: the accepted
// form, and the name the value would be once normalized when the icon set has it (`Email` → `email`,
// `ShoppingCart` → `shopping_cart`). The set comes from the caller (it lives in the component catalog, not here).

/** The form an icon value takes, as the answer states it. */
export const ICON_VALUE_FORM =
  'lowercase letters, digits, "_" and "-", starting with a letter or digit (such as "shopping_cart"), or "<pack>:<name>" for an icon of a project pack';

/** The icon name of a text written another way (`Email`, `ShoppingCart`, `shopping cart`), or `undefined` when nothing changes. */
function normalized(value: string): string {
  return value
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/\s+/g, '_')
    .toLowerCase();
}

export interface IconValueHint {
  /** The accepted form of an icon value. */
  readonly expected: string;
  /** The normalized name, only when the icon set has it and it is not the value as written. */
  readonly suggestion?: string;
}

/** The hint for a value that is not an icon name; `set` is the icon set the value would be drawn from, when known. */
export function iconValueHint(value: unknown, set: IconSet | undefined): IconValueHint {
  if (typeof value !== 'string' || set === undefined)
    return { expected: ICON_VALUE_FORM };
  const base = normalized(value);
  const suggestion = [base, base.replaceAll('_', '-')].find(
    (name) => name !== value && Object.hasOwn(set.icons, name),
  );
  return suggestion === undefined
    ? { expected: ICON_VALUE_FORM }
    : { expected: ICON_VALUE_FORM, suggestion };
}

/** A field type with its indefinite article: `an icon`, `an enum`, `a number`. */
export function withArticle(type: string): string {
  return `${/^[aeiou]/i.test(type) ? 'an' : 'a'} ${type}`;
}

/** What an `icon` field says about a value that is not an icon name, at `path`: the form and, when there is one, the suggestion. */
export function iconValueMessage(
  path: string,
  value: unknown,
  hint: IconValueHint,
): string {
  const shown = typeof value === 'string' ? `"${value}"` : 'the value';
  const did = hint.suggestion === undefined ? '' : `; did you mean "${hint.suggestion}"?`;
  return `field ${path}: ${shown} is not an icon name (${hint.expected})${did}`;
}
