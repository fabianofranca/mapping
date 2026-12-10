import { extractMentions, extractMessageMentions } from './mentions';
import { resolvedPlain } from './styleResolve';
import { typeOfAnnotation } from './specLookup';
import type { Thread, ThreadAuthor } from './thread';
import { normalizeEmail } from './threadUsers';
import type { SpecField } from './spec';
import type { Annotation, JsonValue, Project } from './types';

// The mention inbox (stage #4149, MN6, decision 20): what mentions or assigns one person, in three kinds of item.
// Pure and without browser APIs: the app's store adds the seen state per device (`store/mentionSeen.ts`) and the
// dialog draws the rows. An item says where it is (an annotation and a field, or a conversation) and, for a
// message, who wrote it and when; a field item has no date here, because the project does not record authorship:
// "when" is the instant this device first found it (decision 21).

/** `text`: a `mentions` field mentions the person; `assigned`: a `person` field holds her; `message`: a message does. */
export type MentionItemKind = 'text' | 'assigned' | 'message';

export interface MentionItem {
  readonly kind: MentionItemKind;
  /** `t:<annotationId>:<key>`, `a:<annotationId>:<key>` or `m:<threadId>:<messageId>`. */
  readonly key: string;
  /** The annotation of a field item; `null` on a message. */
  readonly annotationId: string | null;
  /** The field of a field item; `null` on a message. */
  readonly fieldKey: string | null;
  /** The conversation of a message; `null` on a field item. */
  readonly threadId: string | null;
  readonly messageId: string | null;
  /** Who wrote the message; `null` on a field item. */
  readonly author: ThreadAuthor | null;
  /** The message's `at`; `null` on a field item. */
  readonly at: string | null;
  /**
   * A `text` item: the 32-bit FNV-1a (hex) of the field's resolved text, so the seen state can tell that the text
   * changed after it was seen; empty on an `assigned` and a `message` item (stage #4752, decision 5).
   */
  readonly signature: string;
}

/** The 32-bit FNV-1a of `text` over its UTF-16 code units, as 8 hex digits. */
export function textSignature(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/** The key of a `text` item. */
export const textKey = (annotationId: string, key: string): string =>
  `t:${annotationId}:${key}`;
/** The key of an `assigned` item. */
export const assignedKey = (annotationId: string, key: string): string =>
  `a:${annotationId}:${key}`;
/** The key of a `message` item. */
export const messageKey = (threadId: string, messageId: string): string =>
  `m:${threadId}:${messageId}`;

function fieldItem(
  kind: 'text' | 'assigned',
  annotation: Annotation,
  fieldKey: string,
  signature: string,
): MentionItem {
  return {
    kind,
    key: (kind === 'text' ? textKey : assignedKey)(annotation.id, fieldKey),
    annotationId: annotation.id,
    fieldKey,
    threadId: null,
    messageId: null,
    author: null,
    at: null,
    signature,
  };
}

/** Does the stored `person` value (an email, or a list of them) hold `email`? */
function holds(value: unknown, email: string): boolean {
  const emails: unknown[] = Array.isArray(value) ? value : [value];
  return emails.some((one) => typeof one === 'string' && normalizeEmail(one) === email);
}

function mentionsPerson(text: unknown, email: string): boolean {
  return (
    typeof text === 'string' &&
    extractMentions(text).some((mention) => normalizeEmail(mention.email) === email)
  );
}

/** The item a field of the annotation makes for the person, or `null`: a `person` field that holds her or a `mentions` field that names her. */
function fieldItemOf(
  annotation: Annotation,
  field: SpecField,
  value: JsonValue | undefined,
  email: string,
): MentionItem | null {
  if (field.type === 'person') {
    return holds(value, email) ? fieldItem('assigned', annotation, field.key, '') : null;
  }
  const takesMentions = field.type === 'string' && field.mentions === true;
  return takesMentions && typeof value === 'string' && mentionsPerson(value, email)
    ? fieldItem('text', annotation, field.key, textSignature(value))
    : null;
}

/** The field items of one annotation: its `mentions` fields that name the person and its `person` fields that hold her. */
function annotationItems(
  p: Project,
  annotation: Annotation,
  email: string,
): MentionItem[] {
  if (annotation.type === null || annotation.values === null) return [];
  const type = typeOfAnnotation(p, annotation)?.type;
  if (type === undefined) return [];
  // What the annotation means: a linked field it stores empty follows its style.
  const values = resolvedPlain(p, annotation, type);
  return type.fields.flatMap((field) => {
    const item = fieldItemOf(annotation, field, values[field.key], email);
    return item === null ? [] : [item];
  });
}

/** The message items of one conversation: messages by someone else whose text mentions the person (not in code). */
function threadItems(thread: Thread, email: string): MentionItem[] {
  const items: MentionItem[] = [];
  for (const message of thread.messages) {
    if (normalizeEmail(message.author.email) === email) continue;
    if (
      !extractMessageMentions(message.text).some((one) => normalizeEmail(one) === email)
    ) {
      continue;
    }
    items.push({
      kind: 'message',
      key: messageKey(thread.id, message.id),
      annotationId: null,
      fieldKey: null,
      threadId: thread.id,
      messageId: message.id,
      author: message.author,
      at: message.at,
      signature: '',
    });
  }
  return items;
}

/**
 * The items of the person with this email, in the order of the project's annotations and then of the threads and
 * their messages. A blank email gives none. Open and resolved conversations count alike.
 */
export function mentionInbox(
  p: Project,
  threads: readonly Thread[],
  email: string,
): MentionItem[] {
  const me = normalizeEmail(email);
  if (me === '') return [];
  return [
    ...p.annotations.flatMap((annotation) => annotationItems(p, annotation, me)),
    ...threads.flatMap((thread) => threadItems(thread, me)),
  ];
}
