// @vitest-environment node
// Phase PP4 (stage #3536): `detalhar-backlog` (step 3 of the subagent message) and `docs/PROCESS.md` ("Workflow") carry the
// `**After:**` line, the join rule and the `phase-plan` run. The input format comes from a real run of `painel.py`, never from
// a regex over its source, so the text and the script stay in sync.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const SCRIPT = '.claude/skills/implementar-fila/painel/painel.py';
const SKILL = readFileSync('.agents/skills/detalhar-backlog/SKILL.md', 'utf8');
const PROCESS = readFileSync('docs/PROCESS.md', 'utf8');
const TIMEOUT = 30_000;

const run = (args: string[], input?: string) =>
  spawnSync('python3', [SCRIPT, ...args], { encoding: 'utf8', input });

/** The text between two markers (the first occurrence of each). */
function between(doc: string, from: string, to: string): string {
  const a = doc.indexOf(from);
  const b = doc.indexOf(to, a + from.length);
  if (a < 0 || b < 0) throw new Error(`no range "${from}" .. "${to}"`);
  return doc.slice(a, b);
}

/** The bullet or item that starts a line with `prefix`, up to the next line at the same or a shallower indentation. */
function bullet(doc: string, prefix: string): string {
  const lines = doc.split('\n');
  const start = lines.findIndex((l) => l.startsWith(prefix));
  if (start < 0) throw new Error(`no bullet "${prefix}"`);
  const indent = lines[start]!.length - lines[start]!.trimStart().length;
  const out = [lines[start]!];
  for (const l of lines.slice(start + 1)) {
    const own = l.length - l.trimStart().length;
    if (l.trim() !== '' && own <= indent) break;
    out.push(l);
  }
  return out.join('\n');
}

const flat = (text: string): string => text.replace(/\s+/g, ' ');

// The step-3 text of the subagent message ("3. Draft the whole plan" up to "4. Add to the body").
const STEP3 = between(SKILL, '3. Draft the whole plan', '4. Add to the body');

// The input line format that `painel.py phase-plan --help` prints.
const HELP = flat(run(['phase-plan', '--help']).stdout);
const FORMAT =
  /<code> \| sub=#<n> \| effort=<effort> \| after=<[^>]*> \| toca=<[^>]*>/.exec(
    HELP,
  )?.[0] ?? '';

describe('detalhar-backlog: the phase graph in step 3 (stage #3536, PP4)', () => {
  it(
    'the script prints the input format that the skill quotes',
    () => {
      expect(FORMAT).not.toBe('');
      expect(flat(STEP3)).toContain(FORMAT);
    },
    TIMEOUT,
  );

  it('step 3 asks for the `**After:**` line after "Toca em:", `none` included (decision 1)', () => {
    const t = flat(STEP3);
    expect(t).toContain('`**After:** <code>, <code>`');
    expect(t).toContain('`**After:** none`');
    expect(t).toMatch(/right after (its|the phase's) "Toca em:"/);
    // Only earlier phases of the plan order may be named.
    expect(t).toMatch(/only earlier phases/);
  });

  it('step 3 states which dependencies make a phase after another (decisions 1 and 4)', () => {
    const t = flat(STEP3);
    // A real dependency, or a shared counted citation.
    expect(t).toMatch(/uses its code, a helper or a decision/);
    expect(t).toMatch(/share a counted citation/);
    // The `REGENERATED` exemption: generated files do not hold two phases apart.
    expect(t).toContain('REGENERATED');
    expect(t).toContain('public/guide/index.html');
    expect(t).toMatch(/resolved by (its|their) generator/);
    // The epic's records exist before the first phase, so nobody is after another only to create them (decision 11).
    expect(t).toContain('changelog/<name>.md');
    expect(t).toContain('docs/design-system/<name>.md');
    expect(t).toMatch(/already exist/);
  });

  it('step 3 states the join rule: the last phase is after every other one (decision 2)', () => {
    const t = flat(STEP3);
    expect(t).toMatch(/last phase of the plan order is after every other phase/);
    expect(t).toContain('**Testador**');
    expect(t).toContain('`mcp-rc`');
  });

  it('step 3 runs `phase-plan` with the phases and fixes every `invalid:` line before writing (decision 5)', () => {
    const t = flat(STEP3);
    expect(t).toContain(
      'python3 .agents/skills/implementar-fila/painel/painel.py phase-plan',
    );
    expect(t).toContain('invalid:');
    expect(t).toMatch(/fix (every|each) `invalid:` line/);
    expect(t).toContain('fases=');
    expect(t).toMatch(/Before writing, also run.{0,120}phase-plan/);
  });

  it('step 4 keeps the `APPEND_ONLY` list and the report formats do not change', () => {
    const step4 = between(SKILL, '4. Add to the body', '5. Product decision');
    for (const c of [
      'docs/MCP.md#tools',
      'tests/tooling/roundBlocks.test.ts',
      'src/i18n/pt-BR.ts',
    ]) {
      expect(step4).toContain(c);
    }
    expect(SKILL).toContain('PRONTA #<main> — <link>');
    expect(SKILL).toContain('PERGUNTAS #<main>');
    expect(SKILL).not.toContain('Fases: <n> · After');
  });

  it(
    'the quoted format is accepted by a real phase-plan run (a two-phase plan built from it)',
    () => {
      const build = (
        code: string,
        sub: string,
        effort: string,
        after: string,
        toca: string,
      ) =>
        FORMAT.replace('<code>', code)
          .replace('#<n>', sub)
          .replace('<effort>', effort)
          .replace(/after=<[^>]*>/, `after=${after}`)
          .replace(/toca=<[^>]*>/, `toca=${toca}`);
      const lines = [
        build('P1', '#10', 'high', 'none', 'src/model/types.ts'),
        build('P2', '#11', 'medium', 'P1', 'src/model/project.ts'),
      ];
      const r = run(['phase-plan', '-'], lines.join('\n') + '\n');
      expect(r.stderr).toBe('');
      expect(r.status).toBe(0);
      expect(r.stdout.split('\n')).toEqual([
        'ok',
        'fases=P1:#10:high:-,P2:#11:medium:P1',
        '',
      ]);
    },
    TIMEOUT,
  );

  it(
    'the join rule the skill states is the one phase-plan enforces',
    () => {
      const lines = [
        'P1 | sub=#10 | effort=high | after=none | toca=src/model/types.ts',
        'P2 | sub=#11 | effort=high | after=none | toca=src/model/project.ts',
        'P3 | sub=#12 | effort=high | after=P1 | toca=src/model/layers.ts',
      ];
      const r = run(['phase-plan', '-'], lines.join('\n') + '\n');
      expect(r.status).toBe(1);
      expect(r.stdout).toContain('invalid: P3 (last) is not after P2');
    },
    TIMEOUT,
  );
});

describe('docs/PROCESS.md: the phase graph in "Workflow" (stage #3536, PP4)', () => {
  it('"Detailing a stage" says each `step` sub-issue carries the `**After:**` line', () => {
    const b = flat(bullet(PROCESS, '  - **Detailing a stage:**'));
    expect(b).toContain('**After:**');
    expect(b).toContain('**Toca em:**');
    expect(b.indexOf('**After:**')).toBeGreaterThan(b.indexOf('**Toca em:**'));
    expect(b).toMatch(/last phase/);
    expect(b).toContain('phase-plan');
  });

  it('"Automated flow" item 3 runs each phase once its After are merged, up to the phase slots', () => {
    const item = flat(bullet(PROCESS, '  3. **Implementation:**'));
    expect(item).toContain('**After:**');
    expect(item).toContain('`phase-slots=`');
    expect(item).toMatch(/once (its|their) After (are|is) merged/);
    expect(item).not.toMatch(/runs the phases in order/);
    // The tester only starts when every phase is merged.
    expect(item).toMatch(/tester[^.]*(after|once) every phase is merged/);
  });

  it('"Tester" says the tester starts after every phase is merged, not after "the last phase"', () => {
    const b = flat(bullet(PROCESS, '  - **Tester:**'));
    expect(b).toMatch(/after every phase is merged/);
  });

  it('"Outside the automated flow" lets the owner open a phase whose After are merged', () => {
    const b = flat(bullet(PROCESS, '  - **Outside the automated flow**'));
    expect(b).toMatch(/whose After (are|is) merged/);
  });

  it('a stage detailed before this one has no After line and runs one phase at a time', () => {
    const item = flat(bullet(PROCESS, '  3. **Implementation:**'));
    expect(item).toMatch(/without `\*\*After:\*\*` one at a time/);
  });
});
