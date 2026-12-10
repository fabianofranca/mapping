import { isEmailAddress } from './personValue';

// The leaf of the mention grammar (stage #4149, decision 7), split from `mentions.ts` so the component engine can read
// it without loading `people.ts` (which would close an import cycle through the specialization). Pure.

/**
 * One mention: `@[<email>]` at the start of the text or after whitespace (a space or a line break), the
 * email being `something@something` with no space, no second `@` and no bracket. Inside a mention the email also
 * holds no `*` or backtick and does not start or end with `_` (next to the bracket or the `@`), because the
 * markdown reader of a conversation message would take them for emphasis or code and split the mention in two
 * text nodes; a `person` value has no such limit. Global: use it through `matchAll` or `replace`, which never
 * leave a `lastIndex` behind.
 */
export const MENTION_RE = /(?<![^\s])@\[((?!_)[^\s@[\]*`]+(?<!_)@[^\s@[\]*`]+(?<!_))\]/g;

/** A mention found in a text. */
export interface Mention {
  /** The email as written (trimmed by the grammar: it has no space). */
  readonly email: string;
  /** Index of the `@` in the text. */
  readonly start: number;
  /** Index after the closing `]`. */
  readonly end: number;
}

/** Every mention of the text, in order (a repeated person comes back each time). */
export function extractMentions(text: string): Mention[] {
  const out: Mention[] = [];
  for (const match of text.matchAll(MENTION_RE)) {
    const email = match[1];
    if (email === undefined || !isEmailAddress(email)) continue;
    out.push({ email, start: match.index, end: match.index + match[0].length });
  }
  return out;
}

/** The reserved value that holds a `mentions` field's stored text (stage #4537, decision 2): `$mentionText.<key>`. */
export const MENTION_TEXT_PREFIX = '$mentionText.';
/** The reserved table of the faces of the people an annotation mentions (stage #4537, decision 2). */
export const MENTION_FACES_FIELD = '$mentionFaces';
