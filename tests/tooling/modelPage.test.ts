// @vitest-environment node
// `docs/MODEL.md` (stage #3088, FD4, decisions 24 and 26) is the page every agent reads first: the
// whole model in generic terms, with where each detail is. It stays short, every resource it cites
// is served, every section it names exists in that file, and the keys of its layout table are
// rows of the standard vocabulary (`KEY_EQUIVALENTS`), so the page cannot drift from the format.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DOC_RESOURCES } from '../../mcp/docs';
import { KEY_EQUIVALENTS } from '../../src/model/components/keyEquivalents';

const PAGE = readFileSync('docs/MODEL.md', 'utf8');
const MAX_LINES = 200;

/** The text of a `##` or `###` heading, without the marks. */
function headings(markdown: string): string[] {
  return markdown
    .split('\n')
    .filter((line) => /^#{2,3} /.test(line))
    .map((line) => line.replace(/^#{2,3} /, '').trim());
}

/** A named section matches a heading that is the title, or that continues it with ` (` or `:`. */
function hasSection(markdown: string, title: string): boolean {
  return headings(markdown).some(
    (h) => h === title || h.startsWith(`${title} (`) || h.startsWith(`${title}:`),
  );
}

/** The body of the `##` section with this title (up to the next `##`). */
function sectionBody(markdown: string, title: string): string {
  const lines = markdown.split('\n');
  const start = lines.findIndex((l) => l === `## ${title}`);
  if (start < 0) return '';
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => l.startsWith('## '));
  return (end < 0 ? rest : rest.slice(0, end)).join('\n');
}

describe('docs/MODEL.md', () => {
  it(`has at most ${MAX_LINES} lines`, () => {
    expect(PAGE.split('\n').length).toBeLessThanOrEqual(MAX_LINES);
  });

  it('cites only resources the server serves', () => {
    const cited = [...PAGE.matchAll(/mapping-docs:\/\/([A-Z0-9-]+\.md)/g)].map(
      (m) => m[1],
    );
    expect(cited.length).toBeGreaterThan(0);
    const served = DOC_RESOURCES.map((r) => r.uri);
    for (const file of cited) expect(served, file).toContain(`mapping-docs://${file}`);
  });

  it('names, right after each resource, a section that is a heading of that file', () => {
    const named = [...PAGE.matchAll(/mapping-docs:\/\/([A-Z0-9-]+\.md)`?\s+"([^"]+)"/g)];
    expect(named.length).toBeGreaterThan(8);
    for (const [, file, title] of named) {
      const resource = DOC_RESOURCES.find((r) => r.uri === `mapping-docs://${file}`);
      expect(resource, file).toBeDefined();
      expect(hasSection(resource!.text, title!), `${file}: "${title}"`).toBe(true);
    }
  });

  it('points to the equivalents section and to both token tools', () => {
    expect(PAGE).toMatch(
      /mapping-docs:\/\/COMPONENT-FORMAT\.md`?\s+"Equivalents in other vocabularies"/,
    );
    expect(PAGE).toContain('`plan_tokens_import`');
    expect(PAGE).toContain('`export_tokens`');
  });

  it('writes each key of the layout table as a row of the standard vocabulary', () => {
    const rows = sectionBody(PAGE, 'Layout')
      .split('\n')
      .filter((l) => l.startsWith('| `'));
    expect(rows.length).toBeGreaterThan(6);
    for (const line of rows) {
      const [key, at] = line
        .split('|')
        .slice(1, 3)
        .map((c) => c.trim().replace(/`/g, ''));
      expect(
        KEY_EQUIVALENTS.some((e) => e.key === key && e.at === at),
        `${key} at ${at}`,
      ).toBe(true);
    }
  });

  it('names no design tool, library or design system (decision 38)', () => {
    expect(PAGE).not.toMatch(
      /\b(figma|sketch|penpot|material|compose|swiftui|flutter|tailwind|bootstrap|css)\b/i,
    );
  });

  it('shows its examples with the made-up ui/ library', () => {
    expect(PAGE).toContain('ui/');
  });
});
