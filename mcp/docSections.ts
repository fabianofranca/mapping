import type { DocResource } from './docs';
import { ToolError } from './errors';

/** Largest answer of `read_doc` for one section; a bigger one answers the index of its subsections. */
export const MAX_SECTION_BYTES = 60_000;

/** A heading of a served document (`##` and below), with the byte range of its whole section. */
export interface ParsedSection {
  readonly slug: string;
  readonly title: string;
  readonly level: number;
  /** Bytes of the section with its subsections. */
  readonly bytes: number;
  readonly start: number;
  readonly end: number;
  /** Where the section's own text ends: the first subsection, or `end`. */
  readonly introEnd: number;
}

export interface SectionEntry {
  readonly slug: string;
  readonly title: string;
  readonly level: number;
  readonly bytes: number;
}

interface Heading {
  readonly level: number;
  readonly title: string;
  readonly start: number;
}

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const HEADING = /^(#{1,6})[ \t]+(.+?)[ \t]*#*[ \t]*$/;

/** The headings outside code fences, with the character offset of each line. */
function findHeadings(text: string): Heading[] {
  const headings: Heading[] = [];
  let fence: string | null = null;
  let offset = 0;
  for (const line of text.split('\n')) {
    const marker = FENCE.exec(line)?.[1];
    if (fence !== null) {
      if (marker && marker[0] === fence[0] && marker.length >= fence.length) fence = null;
    } else if (marker) {
      fence = marker;
    } else {
      const match = HEADING.exec(line);
      if (match)
        headings.push({ level: match[1]!.length, title: match[2]!, start: offset });
    }
    offset += line.length + 1;
  }
  return headings;
}

/** `Where the details are` → `where-the-details-are`: lowercase, code marks dropped, words joined by `-`. */
function slugOf(title: string): string {
  return title
    .replace(/`/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');
}

/** The sections (`##` and below) of a document, in order; a slug repeated gets `-2`, `-3`… */
export function parseSections(text: string): ParsedSection[] {
  const headings = findHeadings(text);
  const seen = new Map<string, number>();
  const sections: ParsedSection[] = [];
  headings.forEach((heading, index) => {
    if (heading.level < 2) return;
    let end = text.length;
    let introEnd = text.length;
    for (let next = index + 1; next < headings.length; next++) {
      const other = headings[next]!;
      if (introEnd === text.length && other.level > heading.level) introEnd = other.start;
      if (other.level <= heading.level) {
        end = other.start;
        break;
      }
    }
    introEnd = Math.min(introEnd, end);
    const base = slugOf(heading.title) || 'section';
    const count = (seen.get(base) ?? 0) + 1;
    seen.set(base, count);
    sections.push({
      slug: count === 1 ? base : `${base}-${count}`,
      title: heading.title,
      level: heading.level,
      bytes: Buffer.byteLength(text.slice(heading.start, end)),
      start: heading.start,
      end,
      introEnd,
    });
  });
  return sections;
}

const entry = (s: ParsedSection): SectionEntry => ({
  slug: s.slug,
  title: s.title,
  level: s.level,
  bytes: s.bytes,
});

/** The file name a resource is served under (`MODEL.md`). */
export const fileNameOf = (doc: DocResource): string =>
  doc.uri.replace(/^mapping-docs:\/\//, '');

function findDoc(docs: readonly DocResource[], name: string): DocResource {
  const wanted = name
    .trim()
    .replace(/^mapping-docs:\/\//i, '')
    .replace(/\.md$/i, '')
    .toLowerCase();
  const found = docs.find(
    (doc) =>
      doc.name.toLowerCase() === wanted ||
      fileNameOf(doc).replace(/\.md$/i, '').toLowerCase() === wanted,
  );
  if (!found) {
    throw new ToolError('not-found', `document not found: ${name}`, {
      docs: docs.map(fileNameOf),
    });
  }
  return found;
}

function findSection(
  sections: readonly ParsedSection[],
  wanted: string,
): ParsedSection | null {
  const key = wanted.trim().toLowerCase();
  const plain = slugOf(wanted);
  return (
    sections.find((s) => s.slug === key) ??
    sections.find((s) => s.title.toLowerCase() === key) ??
    sections.find((s) => s.slug === plain) ??
    null
  );
}

/** The direct subsections of `parent`: the sections inside it that no other subsection contains. */
function childrenOf(
  sections: readonly ParsedSection[],
  parent: ParsedSection,
): ParsedSection[] {
  const inside = sections.filter(
    (s) => s !== parent && s.start >= parent.start && s.end <= parent.end,
  );
  const childLevel = Math.min(...inside.map((s) => s.level));
  return inside.filter((s) => s.level === childLevel);
}

/** Cuts `text` into pieces of at most `MAX_SECTION_BYTES` bytes, at line breaks (a longer line is cut inside). */
function pieces(text: string): string[] {
  const out: string[] = [];
  let current = '';
  let size = 0;
  const flush = () => {
    if (current) out.push(current);
    current = '';
    size = 0;
  };
  for (const line of text.split(/(?<=\n)/)) {
    const bytes = Buffer.byteLength(line);
    if (size + bytes > MAX_SECTION_BYTES) flush();
    if (bytes <= MAX_SECTION_BYTES) {
      current += line;
      size += bytes;
      continue;
    }
    for (const char of line) {
      const width = Buffer.byteLength(char);
      if (size + width > MAX_SECTION_BYTES) flush();
      current += char;
      size += width;
    }
  }
  flush();
  return out;
}

function tooLarge(
  resource: DocResource,
  doc: string,
  sections: readonly ParsedSection[],
  section: ParsedSection,
  part: number | undefined,
): Record<string, unknown> {
  const own = pieces(resource.text.slice(section.start, section.introEnd));
  if (part !== undefined) {
    const text = own[part - 1];
    if (text === undefined) {
      throw new ToolError(
        'invalid-arguments',
        `part ${part} does not exist: ${own.length} parts`,
        {
          parts: own.length,
        },
      );
    }
    return { doc, section: entry(section), part, parts: own.length, text };
  }
  const subsections = childrenOf(sections, section).map(entry);
  const where =
    own.length > 1
      ? `its own text has ${own.length} parts: call again with part set to 1 to ${own.length}`
      : 'its own text is in intro';
  const next =
    subsections.length > 0
      ? '; call again with section set to the slug of a subsection'
      : '; it has no subsections';
  return {
    doc,
    section: entry(section),
    tooLarge: true,
    ...(own.length > 1 ? { parts: own.length } : { intro: own[0] ?? '' }),
    subsections,
    hint: `This section is ${section.bytes} bytes, above ${MAX_SECTION_BYTES}: ${where}${next}.`,
  };
}

/** The `read_doc` tool: the index of a document's sections, or one section with its subsections. */
export function readDoc(
  docs: readonly DocResource[],
  args: {
    readonly doc: string;
    readonly section?: string | undefined;
    readonly part?: number;
  },
): Record<string, unknown> {
  const resource = findDoc(docs, args.doc);
  const doc = fileNameOf(resource);
  const sections = parseSections(resource.text);
  const known = () => sections.filter((s) => s.level <= 3).map((s) => s.slug);
  if (args.section === undefined) {
    return {
      doc,
      uri: resource.uri,
      bytes: Buffer.byteLength(resource.text),
      sections: sections.filter((s) => s.level <= 3).map(entry),
    };
  }
  const section = findSection(sections, args.section);
  if (!section) {
    throw new ToolError('not-found', `section not found in ${doc}: ${args.section}`, {
      doc,
      sections: known(),
    });
  }
  if (section.bytes <= MAX_SECTION_BYTES) {
    return {
      doc,
      section: entry(section),
      text: resource.text.slice(section.start, section.end),
    };
  }
  return tooLarge(resource, doc, sections, section, args.part);
}
