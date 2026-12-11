// @vitest-environment node
// Fast track #5104 (owner, 2026-12-11): merge-back is the queue's default mode. A file shared with a started stage never holds a stage;
// only a real dependency and the other holds do. The coordinator passes `--merge-back` on every `start` (`painel.py` keeps its own
// default), and `--file-hold` runs only by the owner's written order, recorded as a queue rule.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { section } from '../support/textSlice';

const QUEUE = readFileSync('.agents/skills/implementar-fila/SKILL.md', 'utf8');
const FLOW = readFileSync('docs/FLOW.md', 'utf8');
const SUPERVISOR = readFileSync('.agents/skills/supervisionar-fila/SKILL.md', 'utf8');

describe('merge-back is the default (#5104)', () => {
  it('implementar-fila "2. Queue" step 7: every start carries --merge-back; --file-hold only by the owner, as a queue rule', () => {
    const queue = section(QUEUE, '## 2. Queue');
    const step7 = queue.slice(queue.indexOf('\n7. '));
    for (const term of [
      'every `start` carries `--merge-back`',
      '`--file-hold` only by the owner',
      'recorded with `rule add`',
      'without that rule',
    ]) {
      expect(step7, term).toContain(term);
    }
    expect(step7).not.toContain('`--merge-back` only once the owner');
  });

  it('docs/FLOW.md "Between deliveries": merge-back is the default and the file hold is the exception', () => {
    const bullet =
      FLOW.split('\n').find((l) => l.startsWith('- **Between deliveries.**')) ?? '';
    expect(bullet).toContain('the default');
    expect(bullet).toContain('only by the owner');
    expect(bullet).toContain('A shared file is not a dependency');
  });

  it('supervisionar-fila: the file-hold bullet says merge-back is the default', () => {
    const diag = section(SUPERVISOR, '## Diagnosing the queue');
    const bullet = diag.split('\n').find((l) => l.includes('`arquivo X com #N`')) ?? '';
    expect(bullet).toContain('Merge-back is the default mode');
    expect(bullet).toContain('`--merge-back` (#5104;');
  });
});

describe('merge-back default: the texts that described file hold as the rule (#5104 review)', () => {
  it('implementar-fila "Parallel": the file condition is file-hold mode only', () => {
    const parallel = section(QUEUE, '## Parallel');
    const bullet =
      parallel.split('\n').find((l) => l.includes('have no file in common')) ?? '';
    expect(bullet).toContain('in file-hold mode only');
  });

  it('docs/FLOW.md: the toca= comparison holds stages apart only in file-hold mode', () => {
    expect(FLOW).toContain("only in the owner's file-hold mode");
  });
});
