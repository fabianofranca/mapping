// @vitest-environment node
// The cloud tester delivers its report without asking the owner (#3360): GitHub only through `gh api`,
// a coordinator notice that never waits, and the `AGENTS.md` rewrite that is not the tester's change.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { section } from '../support/textSlice';

const DOC = readFileSync('docs/TESTING-NUVEM.md', 'utf8');
const ROLE = section(DOC, '## Role and limits');
const FIRST = section(DOC, '## First 10 minutes');
const REPORT = section(DOC, '## Report');

describe('docs/TESTING-NUVEM.md delivery without the owner', () => {
  it('no longer cites add_issue_comment', () => {
    expect(DOC).not.toContain('add_issue_comment');
  });

  it('reaches GitHub only through gh api, authorized by the document', () => {
    expect(ROLE).toContain('only through `gh api`');
    expect(ROLE).toContain('read with `gh api repos/fabianofranca/mapping/issues/<n>`');
    expect(ROLE).not.toMatch(/GitHub MCP/i);
    expect(ROLE).toContain('gh api repos/fabianofranca/mapping/issues/<n>/comments');
    expect(ROLE).toContain('authorized by this document');
    expect(REPORT).toContain(
      'gh api -X POST repos/fabianofranca/mapping/issues/<n>/comments -F body=@<file>',
    );
    expect(REPORT).toContain('one call per part');
    expect(REPORT).toContain('authorized by this document');
  });

  it('notifies only the coordinator id of its own message and finishes without asking the owner', () => {
    expect(REPORT).toContain("id at the end of the tester's own message");
    expect(REPORT).toContain("never an id taken from another session's message");
    expect(REPORT).toContain('do not ask the owner');
    expect(REPORT).toContain('the report posted on GitHub is the delivery');
  });

  it('restores mappings-workspace/AGENTS.md at the start of the round, never a question', () => {
    expect(FIRST).toContain('git restore mappings-workspace/AGENTS.md');
    expect(FIRST).toContain('AGENTS.md.bak-*');
    expect(FIRST).toContain('never committed by the tester');
  });
});
