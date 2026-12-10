import { parseMarkdown, type MarkdownBlock, type MarkdownInline } from './markdown';
import { isEmailAddress } from './personValue';
import type { PeopleDirectory } from './peopleDirectory';
import { normalizeEmail } from './threadUsers';

// The mention grammar (stage #4149, decision 7): `@[<email>]` calls a person by email, in the text of a
// `mentions` field and in a conversation message. The stored text keeps the email (the key of #4146's
// people); every drawing shows the person's current name through a `PeopleLookup`. Pure, no browser
// APIs: the app and the MCP read it.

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

/** Normalized email → the person's current name (a profile's, else the name of a conversation author). */
export type PeopleLookup = ReadonlyMap<string, string>;

// The emails a mention can hold: `isValidEmail` and no bracket (the rule lives in the leaf `personValue.ts`).
export { isEmailAddress };

/** The text of a mention of `email`. */
export function formatMention(email: string): string {
  return `@[${email.trim()}]`;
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

function inlineMentions(inlines: readonly MarkdownInline[], out: string[]): void {
  for (const node of inlines) {
    if (node.type === 'text') {
      for (const mention of extractMentions(node.text)) out.push(mention.email);
    } else if (node.type === 'strong' || node.type === 'em' || node.type === 'link') {
      inlineMentions(node.children, out);
    }
  }
}

function listMentions(
  items: Extract<MarkdownBlock, { type: 'list' }>['items'],
  out: string[],
): void {
  for (const item of items) {
    inlineMentions(item.inlines, out);
    blockMentions(item.children, out);
  }
}

function tableMentions(
  block: Extract<MarkdownBlock, { type: 'table' }>,
  out: string[],
): void {
  for (const cell of block.header) inlineMentions(cell, out);
  for (const row of block.rows) for (const cell of row) inlineMentions(cell, out);
}

function blockMentions(blocks: readonly MarkdownBlock[], out: string[]): void {
  for (const block of blocks) {
    if (block.type === 'heading' || block.type === 'paragraph') {
      inlineMentions(block.inlines, out);
    } else if (block.type === 'quote') blockMentions(block.children, out);
    else if (block.type === 'list') listMentions(block.items, out);
    else if (block.type === 'table') tableMentions(block, out);
  }
}

/**
 * The emails mentioned in a message, in order. A message is markdown read as the screen draws it
 * (`parseMarkdown` with line breaks), so a match inside inline code or a code block is text, as a citation is.
 */
export function extractMessageMentions(markdown: string): string[] {
  const out: string[] = [];
  blockMentions(parseMarkdown(markdown, { lineBreaks: true }), out);
  return out;
}

/** The lookup of the project's people: every profile and every author who appears only in conversations. */
export function peopleLookupOf(directory: PeopleDirectory): PeopleLookup {
  const lookup = new Map<string, string>();
  for (const author of directory.authors) lookup.set(author.email, author.name);
  // A profile answers its email over a conversation author's stored name (`byEmail` holds the winners).
  for (const [email, profile] of directory.byEmail) lookup.set(email, profile.name);
  return lookup;
}

/** The name the lookup gives for `email`, or the email itself. */
function nameOrEmail(email: string, people: PeopleLookup): string {
  return people.get(normalizeEmail(email)) ?? email.trim();
}

/** `text` with each mention written `@Name` (`@<email>` when the person is not in the lookup). */
export function mentionDisplay(text: string, people: PeopleLookup): string {
  return text.replace(MENTION_RE, (whole, email: string) =>
    isEmailAddress(email) ? `@${nameOrEmail(email, people)}` : whole,
  );
}

/** The names (the emails of those the lookup does not know) of a `person` value, joined by `, `. */
export function personNames(value: unknown, people: PeopleLookup): string {
  const emails = Array.isArray(value) ? value : [value];
  return emails
    .filter((email): email is string => typeof email === 'string' && email.trim() !== '')
    .map((email) => nameOrEmail(email, people))
    .join(', ');
}
