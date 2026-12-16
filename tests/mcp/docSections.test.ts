import { describe, expect, it } from 'vitest';
import { DOC_RESOURCES, type DocResource } from '../../mcp/docs';
import { MAX_SECTION_BYTES, parseSections, readDoc } from '../../mcp/docSections';
import { ToolError } from '../../mcp/errors';

const doc = (name: string, text: string): DocResource => ({
  name,
  uri: `mapping-docs://${name.toUpperCase()}.md`,
  title: name,
  description: '',
  text,
});

const SAMPLE = [
  '# Title',
  'intro',
  '## First',
  'first body',
  '```md',
  '## Not a heading',
  '```',
  '### Child A',
  'a body é',
  '### Child B',
  'b body',
  '## Second `code`',
  'second body',
  '## First',
  'duplicated title',
].join('\n');

const asIndex = (value: unknown) =>
  value as {
    doc: string;
    bytes: number;
    sections: { slug: string; title: string; level: number; bytes: number }[];
  };

describe('parseSections', () => {
  it('lists the ## and ### headings, ignoring code fences, with unique slugs and bytes', () => {
    const sections = parseSections(SAMPLE);
    expect(sections.map((s) => [s.level, s.slug])).toEqual([
      [2, 'first'],
      [3, 'child-a'],
      [3, 'child-b'],
      [2, 'second-code'],
      [2, 'first-2'],
    ]);
    const first = sections[0]!;
    expect(first.bytes).toBe(
      Buffer.byteLength(
        [
          '## First',
          'first body',
          '```md',
          '## Not a heading',
          '```',
          '### Child A',
          'a body é',
          '### Child B',
          'b body',
          '',
        ].join('\n'),
      ),
    );
  });
});

describe('readDoc', () => {
  const docs = [doc('model', SAMPLE)];

  it('without a section answers the index of ## and ### with slug and bytes', () => {
    const index = asIndex(readDoc(docs, { doc: 'MODEL.md' }));
    expect(index.doc).toBe('MODEL.md');
    expect(index.sections.map((s) => s.slug)).toEqual([
      'first',
      'child-a',
      'child-b',
      'second-code',
      'first-2',
    ]);
    expect(index.sections.every((s) => s.bytes > 0)).toBe(true);
  });

  it('finds a document by file name, resource name or case', () => {
    for (const name of ['MODEL.md', 'model', 'Model.MD', 'mapping-docs://MODEL.md']) {
      expect(asIndex(readDoc(docs, { doc: name })).doc).toBe('MODEL.md');
    }
  });

  it('gives a section by slug and by title, with its subsections', () => {
    const bySlug = readDoc(docs, { doc: 'model', section: 'first' }) as { text: string };
    expect(bySlug.text.startsWith('## First\nfirst body')).toBe(true);
    expect(bySlug.text).toContain('### Child B\nb body');
    expect(bySlug.text).not.toContain('second body');
    const byTitle = readDoc(docs, { doc: 'model', section: 'second `code`' }) as {
      text: string;
    };
    expect(byTitle.text).toBe('## Second `code`\nsecond body\n');
    const noTicks = readDoc(docs, { doc: 'model', section: 'SECOND CODE' }) as {
      text: string;
    };
    expect(noTicks.text).toBe(byTitle.text);
    const child = readDoc(docs, { doc: 'model', section: 'Child A' }) as { text: string };
    expect(child.text).toBe('### Child A\na body é\n');
  });

  it('a section above 60,000 bytes answers the index of its subsections and a hint', () => {
    const filler = 'x'.repeat(1000);
    const big = [
      '# Big',
      '## Huge',
      'own intro',
      ...Array.from({ length: 4 }, (_, i) => [
        `### Part ${i}`,
        ...Array(20).fill(filler),
      ]).flat(),
      ...Array.from({ length: 2 }, (_, i) => [
        `### Late ${i}`,
        ...Array(20).fill(filler),
      ]).flat(),
      ...Array(20).fill(filler),
    ].join('\n');
    const answer = readDoc([doc('big', big)], { doc: 'big', section: 'huge' }) as {
      tooLarge: boolean;
      text?: string;
      intro?: string;
      subsections: { slug: string; bytes: number }[];
      hint: string;
      section: { bytes: number };
    };
    expect(answer.section.bytes).toBeGreaterThan(MAX_SECTION_BYTES);
    expect(answer.tooLarge).toBe(true);
    expect(answer.text).toBeUndefined();
    expect(answer.intro).toBe('## Huge\nown intro\n');
    expect(answer.subsections.map((s) => s.slug)).toEqual([
      'part-0',
      'part-1',
      'part-2',
      'part-3',
      'late-0',
      'late-1',
    ]);
    expect(answer.hint).toContain('section');
  });

  it('a section above 60,000 bytes with no subsections is read in parts', () => {
    const line = 'y'.repeat(999) + '\n';
    const text = ['# Big', '## Leaf', ...Array(130).fill(line)].join('\n');
    const big = [doc('big', text)];
    const first = readDoc(big, { doc: 'big', section: 'leaf' }) as {
      tooLarge: boolean;
      parts: number;
      subsections: unknown[];
      hint: string;
    };
    expect(first.tooLarge).toBe(true);
    expect(first.subsections).toEqual([]);
    expect(first.parts).toBeGreaterThan(2);
    const joined = Array.from(
      { length: first.parts },
      (_, i) =>
        (readDoc(big, { doc: 'big', section: 'leaf', part: i + 1 }) as { text: string })
          .text,
    ).join('');
    expect(joined).toBe(text.slice(text.indexOf('## Leaf')));
    expect(() =>
      readDoc(big, { doc: 'big', section: 'leaf', part: first.parts + 1 }),
    ).toThrow(ToolError);
  });

  it('an unknown document or section is not-found with the known ones', () => {
    const fail = (args: { doc: string; section?: string }) => {
      try {
        readDoc(docs, args);
      } catch (error) {
        return error as ToolError;
      }
      throw new Error('should fail');
    };
    const noDoc = fail({ doc: 'nope.md' });
    expect(noDoc).toBeInstanceOf(ToolError);
    expect(noDoc.code).toBe('not-found');
    expect(noDoc.details['docs']).toEqual(['MODEL.md']);
    const noSection = fail({ doc: 'model', section: 'nope' });
    expect(noSection.code).toBe('not-found');
    expect(noSection.details['sections']).toEqual([
      'first',
      'child-a',
      'child-b',
      'second-code',
      'first-2',
    ]);
  });
});

describe('the served documents', () => {
  it('every document is readable in pieces of at most 60,000 bytes from its index', () => {
    for (const resource of DOC_RESOURCES) {
      const index = asIndex(readDoc(DOC_RESOURCES, { doc: resource.name }));
      expect(index.sections.length, resource.name).toBeGreaterThan(0);
      const visit = (slug: string) => {
        const answer = readDoc(DOC_RESOURCES, { doc: resource.name, section: slug }) as {
          text?: string;
          tooLarge?: boolean;
          intro?: string;
          parts?: number;
          subsections?: { slug: string }[];
        };
        if (answer.tooLarge) {
          const where = `${resource.name}#${slug}`;
          if (answer.parts) {
            for (let part = 1; part <= answer.parts; part++) {
              const piece = readDoc(DOC_RESOURCES, {
                doc: resource.name,
                section: slug,
                part,
              }) as { text: string };
              expect(Buffer.byteLength(piece.text), where).toBeLessThanOrEqual(
                MAX_SECTION_BYTES,
              );
            }
          } else {
            expect(Buffer.byteLength(answer.intro ?? ''), where).toBeLessThanOrEqual(
              MAX_SECTION_BYTES,
            );
          }
          for (const child of answer.subsections ?? []) visit(child.slug);
        } else {
          expect(
            Buffer.byteLength(answer.text!),
            `${resource.name}#${slug}`,
          ).toBeLessThanOrEqual(MAX_SECTION_BYTES);
        }
      };
      for (const section of index.sections) visit(section.slug);
    }
  });

  it('reaches the two big documents of the acceptance criterion', () => {
    for (const name of ['AGENT-GUIDE.md', 'COMPONENT-FORMAT.md']) {
      const index = asIndex(readDoc(DOC_RESOURCES, { doc: name }));
      expect(index.bytes).toBeGreaterThan(500_000);
      expect(JSON.stringify(index).length).toBeLessThan(MAX_SECTION_BYTES);
    }
  });
});
