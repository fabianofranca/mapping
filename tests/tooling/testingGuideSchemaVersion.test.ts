import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SCHEMA_VERSION } from '../../src/model/types';

// Finding F1 of #3132: scripts of `docs/TESTING.md` expected an old schema number. Issue #5701: every
// schema raise then had to edit dozens of rows, so the number lives only in sections 3 and 4 of the
// guide, and the scripts of section 8 say "the current schema" instead.

const guide = readFileSync('docs/TESTING.md', 'utf8').split('\n');

/** The lines from the heading that starts with `from` up to the one that starts with `to`. */
function section(from: string, to: string): { first: number; lines: string[] } {
  const first = guide.findIndex((l) => l.startsWith(from));
  const end = guide.findIndex((l) => l.startsWith(to));
  expect(first, from).toBeGreaterThanOrEqual(0);
  expect(end, to).toBeGreaterThan(first);
  return { first, lines: guide.slice(first, end) };
}

const SCRIPT_ROW = /^\| R\d+(\.\d+)* \|/;
/** Forms that no line outside a code block carries; `schema <N>`, without "v", is the history form. */
const NUMBERED = [/`schemaVersion` `?\d+`?/g, /"schemaVersion": ?\d+/g];
/** A script row does not carry `schema v<N>` either. */
const NUMBERED_IN_ROW = [/schema v\d+/g, ...NUMBERED];

describe('the number of the current schema in the guide', () => {
  it('section 3 says the current version', () => {
    const text = section('## 3. ', '## 4. ').lines.join('\n');
    expect(text).toContain(`\`schema v${SCHEMA_VERSION}\``);
    expect(text).toContain(`"Format version: ${SCHEMA_VERSION}"`);
  });

  it('section 4 says the current version', () => {
    const text = section('## 4. ', '## 5. ').lines.join('\n');
    expect(text).toContain(`\`schemaVersion\` (${SCHEMA_VERSION})`);
  });

  it('the scripts of section 8 write no schema number', () => {
    const { first, lines } = section('## 8. Test scripts', '## 9. ');
    const found: string[] = [];
    let inCode = false;
    lines.forEach((line, i) => {
      if (line.trimStart().startsWith('```')) inCode = !inCode;
      const row = SCRIPT_ROW.test(line);
      if (!row && inCode) return;
      const where = row ? line.split(' |')[0]?.slice(2) : 'prose';
      for (const form of row ? NUMBERED_IN_ROW : NUMBERED) {
        for (const [match] of line.matchAll(form)) {
          found.push(`${where} (line ${first + i + 1}): ${match}`);
        }
      }
    });
    expect(found, 'say "the current schema", with no number').toEqual([]);
  });

  // #5622 WF5: the quoted JSON form and `schema vN` slipped past the check above, so the bump left them behind.
  it('no script row or setup line still names the previous version in JSON or status bar form', () => {
    const previous = SCHEMA_VERSION - 1;
    const form = new RegExp(`("schemaVersion": ${previous}|schema v${previous})(?!\\d)`);
    const stale = guide.flatMap((line, i) => (form.test(line) ? [`line ${i + 1}`] : []));
    expect(stale, `expected ${SCHEMA_VERSION}`).toEqual([]);
  });
});
