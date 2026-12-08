import { normalizeEmail } from './threadUsers';

// The value of a `person` field (stage #4149, decision 10): one email, or with `multiple` a list of emails with
// no two equal after `normalizeEmail`. A leaf of the model: the specialization checks, the value checks and the
// mention grammar all read it. Pure.

/** `something@something` with no space, no second `@` and no bracket: what a `person` value and a mention hold. */
export function isEmailAddress(value: string): boolean {
  return /^[^\s@[\]]+@[^\s@[\]]+$/.test(value);
}

/** The emails of a `person` list when it is one (every item a valid email, none repeated); else `undefined`. */
function emailList(value: unknown): readonly string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const seen = new Set<string>();
  for (const item of value) {
    if (typeof item !== 'string' || !isEmailAddress(item)) return undefined;
    const key = normalizeEmail(item);
    if (seen.has(key)) return undefined;
    seen.add(key);
  }
  return value as string[];
}

/** Why `value` is not a `person` value (a single email, or a list of emails when `multiple`); `null` when it fits. */
export function personValueProblem(
  multiple: boolean,
  value: unknown,
): 'invalid-value' | null {
  if (multiple) return emailList(value) === undefined ? 'invalid-value' : null;
  return typeof value === 'string' && isEmailAddress(value) ? null : 'invalid-value';
}
