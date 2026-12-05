// @vitest-environment node
// Phase FC4 (stage #4097, decisions 1 to 3 and 13): `detalhar-backlog` (step 3 of the subagent message), `docs/FLOW.md` ("For the
// owner, in the three chats") and `supervisionar-fila` ("Diagnosing the queue") carry the `(append)` marker and the queue's own
// check of a stage held only by file. The examples the skill quotes are taken to a real run of `painel.py` (`toca`, `conflito`),
// never a regex over its source, so the text and the script stay in sync.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = '.claude/skills/implementar-fila/painel/painel.py';
const DETAIL = readFileSync('.agents/skills/detalhar-backlog/SKILL.md', 'utf8');
const FLOW = readFileSync('docs/FLOW.md', 'utf8');
const SUPERVISOR = readFileSync('.agents/skills/supervisionar-fila/SKILL.md', 'utf8');
const NOW = '2026-12-04T10:00:00Z';
const TIMEOUT = 30_000;
// The script's frozen output words, written with escapes so the file holds no Portuguese text.
const NO = String.fromCharCode(110, 227, 111);
const FREE = 'livre';

const run = (args: string[]) =>
  spawnSync('python3', [SCRIPT, '--now', NOW, ...args], { encoding: 'utf8' });

/** The text between two markers (the first occurrence of each). */
function between(doc: string, from: string, to: string): string {
  const a = doc.indexOf(from);
  const b = doc.indexOf(to, a + from.length);
  if (a < 0 || b < 0) throw new Error(`no range "${from}" .. "${to}"`);
  return doc.slice(a, b);
}

/** A `##` section, up to the next `##` heading. */
function section(doc: string, heading: string): string {
  const lines = doc.split('\n');
  const start = lines.findIndex((l) => l === heading);
  if (start < 0) throw new Error(`no section "${heading}"`);
  const end = lines.findIndex((l, i) => i > start && l.startsWith('## '));
  return lines.slice(start, end < 0 ? undefined : end).join('\n');
}

const flat = (text: string): string => text.replace(/\s+/g, ' ');

// Step 3 of the frozen detailing prompt ("3. Draft the whole plan" up to "4. Add to the body").
const STEP3 = between(DETAIL, '3. Draft the whole plan', '4. Add to the body');
// The citations the step quotes with the marker: a backtick item that ends in ` (append)`.
const EXAMPLES = [...STEP3.matchAll(/`([^`\s][^`]*? \(append\))`/g)].map((m) => m[1]!);
const TEST_EXAMPLE = EXAMPLES.find((e) => e.startsWith('tests/')) ?? '';
const SECTION_EXAMPLE = EXAMPLES.find((e) => e.includes('.md#')) ?? '';
const bare = (citation: string): string => citation.replace(/ \(append\)$/, '');

let dir = '';

describe('detalhar-backlog: the (append) marker in step 3 (stage #4097, FC4)', () => {
  it('step 3 defines the note after the path, like `(novo)`, with one test-file and one `##`-section example (decision 1)', () => {
    const t = flat(STEP3);
    expect(t).toContain('`(append)`');
    expect(t).toMatch(/right after (a|the) citation's path/);
    expect(t).toContain('`(novo)`');
    expect(t).toMatch(/only adds new lines/);
    expect(t).toMatch(/edits, moves or deletes no existing line/);
    expect(TEST_EXAMPLE).toMatch(/^tests\/.+\.test\.ts \(append\)$/);
    expect(SECTION_EXAMPLE).toMatch(/^docs\/[^ ]+\.md#[a-z0-9-]+ \(append\)$/);
  });

  it('step 3 lists what is never marked, and a doubt is no marker (decision 2)', () => {
    const t = flat(STEP3);
    expect(t).toMatch(/Never mark/);
    expect(t).toMatch(/a new file/);
    expect(t).toMatch(
      /changes an existing function, component, rule block, test case or shared helper/,
    );
    expect(t).toMatch(/schema, format or MCP protocol change/);
    expect(t).toMatch(/rewrites or moves/);
    expect(t).toMatch(/In doubt, no marker/);
  });

  it('step 3 states the stage-level rule: every occurrence must carry the marker (decision 3)', () => {
    const t = flat(STEP3);
    expect(t).toMatch(/every occurrence of (it|the citation)/);
    expect(t).toMatch(/not an addition/);
  });

  it('the report formats and the step 4 `APPEND_ONLY` list do not change', () => {
    const step4 = between(DETAIL, '4. Add to the body', '5. Product decision');
    for (const c of ['docs/MCP.md#tools', 'tests/tooling/roundBlocks.test.ts']) {
      expect(step4).toContain(c);
    }
    for (const word of ['PRONTA', 'PERGUNTAS', 'BLOQUEADA', 'FALHOU']) {
      expect(DETAIL).toContain(`${word} #<main>`);
    }
  });
});

describe('detalhar-backlog: the quoted examples against a real painel.py (decision 1)', () => {
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'detailing-append-'));
    expect(run(['init', dir]).status).toBe(0);
    expect(run(['start', dir, '--paralelo', '4']).status).toBe(0);
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it(
    '`painel.py toca` prints `ok` for the examples the prompt quotes',
    () => {
      expect(EXAMPLES.length).toBeGreaterThanOrEqual(2);
      const r = run(['toca', EXAMPLES.join(',')]);
      expect(r.stdout).toBe('ok\n');
      expect(r.status).toBe(0);
    },
    TIMEOUT,
  );

  it(
    '`painel.py conflito` with a marked example against a started row that shares it prints `livre`',
    () => {
      for (const example of [TEST_EXAMPLE, SECTION_EXAMPLE]) {
        const ficha = `dep=nenhuma | nivel=impact: low | mcp=${NO} | schema=${NO} | formato=${NO} | toca=${bare(example)}`;
        const row = run([
          'row',
          dir,
          '#1',
          'title=Stage 1',
          `plan=${ficha}`,
          'status=em andamento',
          `started=${NOW}`,
          'stage=Fases',
        ]);
        expect(row.status).toBe(0);
        const marked = run(['conflito', example, '--pasta', dir]);
        expect(marked.stdout).toBe(`${FREE}\n`);
        expect(marked.status).toBe(0);
        // Without the marker the same citation holds the pair, so the marker is what frees it.
        expect(run(['conflito', bare(example), '--pasta', dir]).status).toBe(1);
      }
    },
    TIMEOUT,
  );
});

describe('docs/FLOW.md: the owner chats say who checks a false file conflict (decision 13)', () => {
  const OWNER = section(FLOW, '## For the owner, in the three chats');
  const t = flat(OWNER);

  it('the detailing marks with `(append)` the citations a phase only appends to', () => {
    expect(t).toContain('`(append)`');
    expect(t).toMatch(/only (appends|adds)/);
  });

  it('a stage held only by file is checked by the queue itself, with no question to the owner', () => {
    expect(t).toContain('`arquivo X com #N`');
    expect(t).toMatch(/checked by the queue itself/);
    expect(t).toMatch(/with no question to the owner/);
  });
});

describe('supervisionar-fila: "Diagnosing the queue" leaves a false file conflict to the coordinator (decision 13)', () => {
  const DIAGNOSING = section(SUPERVISOR, '## Diagnosing the queue');
  const t = flat(DIAGNOSING);

  it('a stage held only by `arquivo X com #N` is the coordinator check, read in `show` and in the `log`', () => {
    expect(t).toContain('`arquivo X com #N`');
    expect(t).toContain('`check conflicts:`');
    expect(t).toMatch(/`pair` lines in the `log`/);
    expect(t).toMatch(/coordinator('s)? (checks it|own check)/);
  });

  it('the supervisor sends no type B request to remove a citation', () => {
    expect(t).toMatch(/sends no type B request/);
    expect(t).not.toMatch(/removing them from a ficha is a type B request/);
  });

  it('the `APPEND_ONLY` and generated-file explanation stays for when the owner asks', () => {
    expect(t).toMatch(/when the owner asks/i);
    expect(t).toContain('`APPEND_ONLY`');
    expect(t).toContain('`examples/full-example.zip`');
    expect(t).toContain('`public/guide/index.html`');
  });
});
