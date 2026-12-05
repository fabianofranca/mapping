// @vitest-environment node
// Stage #3995, phase TB1 (decisions 3 to 5 and 10): the pure part of the tester's batch times, in
// `scripts/ci/testerBatchTimes.mjs`: the batch and the working folder read from the briefing of
// `consulta.subagente` (`docs/TESTING-NUVEM-CONSULTA.md`), the batch to script name mapping, the line of
// `tempos.log` and its write. `temposFromLog` of `scripts/testing/cloud.mjs` must read what it writes.
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  batchName,
  batchOf,
  markLine,
  readBriefing,
  recordMark,
  // @ts-expect-error .mjs module without type declarations
} from '../../scripts/ci/testerBatchTimes.mjs';
import { temposFromLog } from '../../scripts/testing/cloud.mjs';

const briefing = readBriefing as (
  prompt: unknown,
) => { lote: string; pasta: string } | null;
const nameOf = batchName as (batch: unknown) => string | null;
const batchFrom = batchOf as (
  prompt: unknown,
  home?: string,
) => { nome: string; apoio: string } | null;
const line = markLine as (nome: string, fase: string, when: Date) => string;
const record = recordMark as (
  apoio: string,
  nome: string,
  fase: 'start' | 'end',
  when?: Date,
) => void;
const tempos = temposFromLog as (
  text: string,
  runsText?: string,
) => {
  itens: { nome: string; segundos: number | null }[];
  avisos: string[];
};

/** The briefing the main session fills in from the `consulta.subagente` template. */
const promptOf = (
  batch: string,
  folder = '~/mapping-testes/2026-12-04-epic-x/',
): string =>
  [
    `You run batch ${batch} of the Mapping app's test round, as a subagent of the tester's main session. There is no owner to ask: whatever blocks the batch goes into the report.`,
    '',
    'Batch data',
    `- Batch: ${batch} (batch 2 of 5, from \`--faixas\`)`,
    `- Working folder: ${folder} (\`apoio/\` is ${folder}apoio; captures go to ${folder}anexos/)`,
    `- Script project folder: ${folder}projeto (the \`run\` one)`,
    '- Mode: modo dirigido',
    '- Next free finding number: 3.1',
  ].join('\n');

let root: string;
beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'tester-batch-times-'));
});
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('TB1 — readBriefing: the batch and the working folder (decision 4)', () => {
  it('reads the two lines of the filled template', () => {
    expect(briefing(promptOf('R25.21-R25.40'))).toEqual({
      lote: 'R25.21-R25.40',
      pasta: '~/mapping-testes/2026-12-04-epic-x/',
    });
  });

  it('reads an absolute folder and a batch with no trailing note', () => {
    const prompt = '- Batch: R13\n- Working folder: /home/u/mapping-testes/2026-12-04-x/';
    expect(briefing(prompt)).toEqual({
      lote: 'R13',
      pasta: '/home/u/mapping-testes/2026-12-04-x/',
    });
  });

  it('a prompt missing either line, or not a string, gives nothing', () => {
    expect(briefing('- Batch: R0')).toBeNull();
    expect(briefing('- Working folder: ~/mapping-testes/x/')).toBeNull();
    expect(briefing('Write the report of the round.')).toBeNull();
    expect(briefing('')).toBeNull();
    expect(briefing(undefined)).toBeNull();
    expect(briefing({ prompt: 'x' })).toBeNull();
  });

  it('a template that was not filled in gives no name', () => {
    expect(
      batchFrom(promptOf('<R25.21-R25.40 | R13 | R0 | R0.1 | secao6 | visual>')),
    ).toBeNull();
  });
});

describe('TB1 — batchName: the batch to script name mapping (decision 4)', () => {
  it.each([
    ['R0', 'R0'],
    ['R0.1', 'R0'],
    ['R13', 'R13'],
    ['R25.21-R25.40', 'R25'],
    ['R25.1-R25.20', 'R25'],
    ['R6.8a-R6.11', 'R6'],
    ['R6.3-R6.7', 'R6'],
    ['secao6', 'secao6'],
    ['visual', 'visual'],
  ])('%s is %s', (batch, name) => {
    expect(nameOf(batch)).toBe(name);
  });

  it.each([
    '',
    'R',
    'r13',
    'R13x',
    'R13 R14',
    'R0, R79.9, R88',
    'R25.21-',
    'R13-R14',
    'secao',
    'secao7',
    'Visual',
    'report',
    'assembly',
    '<R0>',
  ])('"%s" gives no name', (batch) => {
    expect(nameOf(batch)).toBeNull();
  });

  it('a value that is not a string gives no name', () => {
    expect(nameOf(undefined)).toBeNull();
    expect(nameOf(null)).toBeNull();
    expect(nameOf(13)).toBeNull();
  });
});

describe('TB1 — batchOf: the name and the apoio folder (decisions 3 and 4)', () => {
  it('~/ expands to the home folder and apoio is the working folder plus apoio', () => {
    expect(batchFrom(promptOf('R0'), '/home/tester')).toEqual({
      nome: 'R0',
      apoio: '/home/tester/mapping-testes/2026-12-04-epic-x/apoio',
    });
    expect(batchFrom(promptOf('R25.21-R25.40', '~/mapping-testes/x'), '/root')).toEqual({
      nome: 'R25',
      apoio: '/root/mapping-testes/x/apoio',
    });
  });

  it('a trailing separator on the home does not double the slash', () => {
    expect(batchFrom(promptOf('R1'), '/home/tester/')?.apoio).toBe(
      '/home/tester/mapping-testes/2026-12-04-epic-x/apoio',
    );
  });

  it('an absolute folder is kept as it is', () => {
    const prompt = promptOf('visual', '/srv/rounds/2026-12-04-x/');
    expect(batchFrom(prompt, '/home/tester')).toEqual({
      nome: 'visual',
      apoio: '/srv/rounds/2026-12-04-x/apoio',
    });
  });

  it('a relative folder gives nothing (it would depend on the hook working directory)', () => {
    expect(batchFrom(promptOf('R1', 'mapping-testes/x/'), '/home/tester')).toBeNull();
  });

  it('a batch without a name, and a prompt without both lines, give nothing', () => {
    expect(batchFrom(promptOf('assembly'), '/home/tester')).toBeNull();
    expect(batchFrom('- Batch: R0', '/home/tester')).toBeNull();
    expect(batchFrom('- Working folder: ~/x/', '/home/tester')).toBeNull();
    expect(batchFrom(undefined, '/home/tester')).toBeNull();
  });

  it('defaults to the HOME of the process', () => {
    const found = batchFrom(promptOf('R0'));
    expect(found?.apoio.endsWith('/mapping-testes/2026-12-04-epic-x/apoio')).toBe(true);
    expect(found?.apoio.startsWith('~')).toBe(false);
  });
});

describe('TB1 — the line and its write: the same format as `cloud.mjs mark` (decision 3)', () => {
  it('the line is `<name> <start|end> <ISO 8601 UTC>` with a newline', () => {
    expect(line('R0', 'start', new Date('2026-12-04T12:00:00.000Z'))).toBe(
      'R0 start 2026-12-04T12:00:00.000Z\n',
    );
  });

  it('creates apoio when it is missing and appends to tempos.log', () => {
    const apoio = join(root, 'new-round', 'apoio');
    expect(existsSync(apoio)).toBe(false);
    record(apoio, 'R0', 'start', new Date('2026-12-04T12:00:00.000Z'));
    record(apoio, 'R0', 'end', new Date('2026-12-04T12:01:30.000Z'));
    expect(readFileSync(join(apoio, 'tempos.log'), 'utf8')).toBe(
      'R0 start 2026-12-04T12:00:00.000Z\nR0 end 2026-12-04T12:01:30.000Z\n',
    );
  });

  it('keeps what the log already holds (the `ambiente` mark of cloud-up.sh)', () => {
    const apoio = join(root, 'with-ambiente', 'apoio');
    record(apoio, 'ambiente', 'start', new Date('2026-12-04T11:00:00.000Z'));
    record(apoio, 'ambiente', 'end', new Date('2026-12-04T11:00:56.000Z'));
    record(apoio, 'R13', 'start', new Date('2026-12-04T11:05:00.000Z'));
    record(apoio, 'R13', 'end', new Date('2026-12-04T11:07:00.000Z'));
    const read = tempos(readFileSync(join(apoio, 'tempos.log'), 'utf8'));
    expect(read.itens.map((i) => [i.nome, i.segundos])).toEqual([
      ['ambiente', 56],
      ['R13', 120],
    ]);
  });

  it('temposFromLog reads the written pair as the batch duration, with no warning', () => {
    const apoio = join(root, 'pair', 'apoio');
    record(apoio, 'R25', 'start', new Date('2026-12-04T12:00:00.000Z'));
    record(apoio, 'R25', 'end', new Date('2026-12-04T12:04:05.000Z'));
    const read = tempos(readFileSync(join(apoio, 'tempos.log'), 'utf8'));
    expect(read.itens).toHaveLength(1);
    expect(read.itens[0]).toMatchObject({ nome: 'R25', segundos: 245 });
    expect(read.avisos).toEqual([]);
  });

  it('two spans of one name (ranges, a replaced subagent) are summed with no warning', () => {
    const apoio = join(root, 'spans', 'apoio');
    record(apoio, 'R25', 'start', new Date('2026-12-04T12:00:00.000Z'));
    record(apoio, 'R25', 'end', new Date('2026-12-04T12:01:00.000Z'));
    record(apoio, 'R25', 'start', new Date('2026-12-04T12:10:00.000Z'));
    record(apoio, 'R25', 'end', new Date('2026-12-04T12:12:30.000Z'));
    const read = tempos(readFileSync(join(apoio, 'tempos.log'), 'utf8'));
    expect(read.itens.map((i) => [i.nome, i.segundos])).toEqual([['R25', 210]]);
    expect(read.avisos).toEqual([]);
  });

  it('an apoio that cannot be created throws (the hook turns it into the `erro`)', () => {
    const blocker = join(root, 'a-file');
    writeFileSync(blocker, 'x');
    expect(() => record(join(blocker, 'apoio'), 'R0', 'start')).toThrow();
  });
});

describe('TB1 — the module (decision 3)', () => {
  const source = readFileSync('scripts/ci/testerBatchTimes.mjs', 'utf8');

  it('has no dependency and does not import cloud.mjs', () => {
    const imports = [...source.matchAll(/^import .* from '([^']+)';?$/gm)].map(
      (m) => m[1],
    );
    expect(imports.length).toBeGreaterThan(0);
    for (const target of imports) expect(target).toMatch(/^node:/);
    expect(source).not.toContain('cloud.mjs"');
    expect(source).not.toMatch(/from '[^']*cloud\.mjs'/);
  });

  it('cites stage #3995 in its header comment', () => {
    const header = source.slice(0, source.indexOf('\nimport '));
    expect(header).toContain('#3995');
  });
});
