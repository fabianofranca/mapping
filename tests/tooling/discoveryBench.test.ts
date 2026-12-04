// @vitest-environment node
// Stage #3088, phase FD5: the discovery measurement (`scripts/testing/discovery-bench/`). The data files, the
// design stand-in, the pure metrics and the whole pipeline in `--dry-run` (no model, no built server).
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const tmp = mkdtempSync(path.join(tmpdir(), 'discovery-bench-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

const BENCH = path.resolve('scripts/testing/discovery-bench');
const BENCH_JS = path.join(BENCH, 'bench.mjs');
const readJson = (file: string) => JSON.parse(readFileSync(file, 'utf8'));
const names = (dir: string) => readdirSync(dir).sort();

/** Every file the harness ships (the results folder excluded: measurements are data). */
function harnessFiles(dir = BENCH): string[] {
  return readdirSync(dir).flatMap((name) => {
    const file = path.join(dir, name);
    if (statSync(file).isDirectory()) return name === 'results' ? [] : harnessFiles(file);
    return [file];
  });
}

describe('cases.json, rubric.json and the answer key', () => {
  const cases = readJson(path.join(BENCH, 'cases.json'));
  const rubric = readJson(path.join(BENCH, 'rubric.json'));

  it('has the four cases of decision 30, in order, with the keys each exercises', () => {
    expect(cases.map((c: { id: string }) => c.id)).toEqual(['c1', 'c2', 'c3', 'c4']);
    expect(cases.map((c: { typeId: string }) => c.typeId)).toEqual([
      'tag',
      'list-row',
      'toolbar',
      'chip-group',
    ]);
    for (const c of cases) {
      expect(c.keys.length, c.id).toBeGreaterThan(0);
      expect(c.instances.length, c.id).toBeGreaterThan(0);
      expect(existsSync(path.join(BENCH, c.tree)), c.id).toBe(true);
      expect(readJson(path.join(BENCH, c.tree)).id, c.id).toBe(c.node);
    }
  });

  it('has the five criteria of decision 33 with the anchors for 2, 1 and 0', () => {
    expect(rubric.criteria.map((c: { id: string }) => c.id)).toEqual([
      'size',
      'layout',
      'color',
      'text',
      'variants',
    ]);
    for (const criterion of rubric.criteria)
      expect(Object.keys(criterion.anchors).sort()).toEqual(['0', '1', '2']);
  });

  it('the answer key holds one component per case, under one specialization', () => {
    const spec = readJson(path.join(BENCH, 'answer-key', 'key.spec.json'));
    expect(spec.format).toBe('mapping-spec');
    expect(spec.tokens.modes).toEqual(['light', 'dark']);
    const files = names(path.join(BENCH, 'answer-key', 'components'));
    for (const c of cases) expect(files, c.id).toContain(`key-${c.typeId}.json`);
  });

  it('the export has the variables of both modes as DTCG documents', () => {
    for (const mode of ['light', 'dark']) {
      const doc = readJson(path.join(BENCH, 'export', `variables-${mode}.json`));
      expect(JSON.stringify(doc)).toContain('$type');
    }
  });
});

describe('the harness names no design tool and the agent gets no recipe', () => {
  const FORBIDDEN = new RegExp(
    `\\b(${['fig', 'ma'].join('')}|${['ske', 'tch'].join('')}|${['pen', 'pot'].join('')}|${['zep', 'lin'].join('')}|${['fra', 'mer'].join('')}|adobe xd)\\b`,
    'i',
  );

  it('no file of the harness names a design tool', () => {
    for (const file of harnessFiles()) {
      if (/\.(png|jpe?g)$/.test(file)) continue;
      expect(readFileSync(file, 'utf8'), file).not.toMatch(FORBIDDEN);
    }
  });

  it('the agent prompt gives the node, the type, the folder and the property names, and nothing about method', () => {
    const prompt = readFileSync(path.join(BENCH, 'prompt-agent.md'), 'utf8');
    expect(prompt).toContain('{{node}}');
    expect(prompt).toContain('{{typeId}}');
    expect(prompt).toContain('library/');
    expect(prompt).toMatch(/property names/i);
    expect(prompt).not.toMatch(
      /skill|validate_library|MODEL\.md|resource|step|first|then|DTCG|token/i,
    );
  });

  it('the reviewer prompt asks for JSON only and never names the measurement', () => {
    const prompt = readFileSync(path.join(BENCH, 'prompt-reviewer.md'), 'utf8');
    expect(prompt).toMatch(/JSON only/i);
    expect(prompt).not.toMatch(/benchmark|measurement|discovery|dry.run/i);
  });
});

describe('design-server.mjs', () => {
  const SERVER = path.join(BENCH, 'design-server.mjs');
  const images = path.join(tmp, 'server-images');
  const exchange = (requests: unknown[]) => {
    const input =
      requests
        .map((r, i) => JSON.stringify({ jsonrpc: '2.0', id: i + 1, ...(r as object) }))
        .join('\n') + '\n';
    const out = spawnSync(
      process.execPath,
      [SERVER, '--export', path.join(BENCH, 'export'), '--images', images],
      { input, encoding: 'utf8', timeout: 20000 },
    );
    return out.stdout
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l));
  };
  const call = (name: string, args: object) => ({
    method: 'tools/call',
    params: { name, arguments: args },
  });

  it('answers the handshake and lists exactly the three read-only tools', () => {
    const [init, list] = exchange([
      {
        method: 'initialize',
        params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: {} },
      },
      { method: 'tools/list' },
    ]);
    expect(init.result.serverInfo.name).toBeTruthy();
    expect(list.result.tools.map((t: { name: string }) => t.name)).toEqual([
      'get_node_tree',
      'get_variables',
      'get_node_image',
    ]);
  });

  it('returns a tree and a DTCG document, and refuses an unknown node or mode with an error result', () => {
    const [tree, variables, badNode, badMode] = exchange([
      call('get_node_tree', { node: '1:1' }),
      call('get_variables', { mode: 'dark' }),
      call('get_node_tree', { node: '9:9' }),
      call('get_variables', { mode: 'sepia' }),
    ]);
    expect(JSON.parse(tree.result.content[0].text).id).toBe('1:1');
    expect(variables.result.content[0].text).toContain('$type');
    for (const refused of [badNode, badMode]) {
      expect(refused.error).toBeUndefined();
      expect(refused.result.isError).toBe(true);
      expect(JSON.parse(refused.result.content[0].text).error.code).toBeTruthy();
    }
  });
});

// ---------------------------------------------------------------------------------------------------
// The pure metrics.

type Metrics = typeof import('../../scripts/testing/discovery-bench/metrics.mjs');
const metricsPromise =
  import('../../scripts/testing/discovery-bench/metrics.mjs') as Promise<Metrics>;

const entry = (dir: 'c2s' | 's2c', msg: unknown, second: number) =>
  JSON.stringify({
    t: new Date(Date.UTC(2026, 0, 1, 0, 0, second)).toISOString(),
    dir,
    msg,
  });

/** A log of `validate_library` calls: each answer is `{ valid, errors, warnings }`. */
function validationLog(
  answers: Array<{ valid: boolean; errors?: unknown[]; warnings?: unknown[] }>,
  reads: string[] = [],
) {
  const lines: string[] = [
    entry('c2s', { jsonrpc: '2.0', id: 0, method: 'initialize' }, 0),
  ];
  let id = 1;
  let second = 1;
  for (const uri of reads) {
    lines.push(
      entry(
        'c2s',
        { jsonrpc: '2.0', id, method: 'resources/read', params: { uri } },
        second++,
      ),
      entry('s2c', { jsonrpc: '2.0', id, result: { contents: [] } }, second++),
    );
    id += 1;
  }
  for (const answer of answers) {
    lines.push(
      entry(
        'c2s',
        {
          jsonrpc: '2.0',
          id,
          method: 'tools/call',
          params: { name: 'validate_library', arguments: { path: 'library' } },
        },
        second++,
      ),
      entry(
        's2c',
        {
          jsonrpc: '2.0',
          id,
          result: {
            content: [
              {
                type: 'text',
                text: JSON.stringify({ errors: [], warnings: [], ...answer }),
              },
            ],
          },
        },
        second++,
      ),
    );
    id += 1;
  }
  return lines.join('\n');
}

const stuck = {
  file: 'components/x.json',
  path: '$.root.layout',
  code: 'component.unknownKeyUse',
  message: 'unknown key "gap"; this format uses "spacing"',
};

describe('metrics.mjs over recorded logs', () => {
  it('lists the resources read in order and says whether the model page came first', async () => {
    const m = await metricsPromise;
    const first = m.resourceReads(
      m.parseLog(
        validationLog([], ['mapping-docs://MODEL.md', 'mapping-docs://GUIDE.md']),
      ),
    );
    expect(first).toEqual(['mapping-docs://MODEL.md', 'mapping-docs://GUIDE.md']);
    expect(m.modelPageFirst(first)).toBe(true);
    expect(m.modelPageFirst(['mapping-docs://GUIDE.md', 'mapping-docs://MODEL.md'])).toBe(
      false,
    );
    expect(m.modelPageFirst([])).toBe(false);
  });

  it('counts the validation rounds and reports a path that kept its problem for three rounds in a row', async () => {
    const m = await metricsPromise;
    const calls = m.toolCalls(
      m.parseLog(
        validationLog([
          { valid: false, errors: [stuck] },
          { valid: false, errors: [stuck] },
          { valid: false, errors: [stuck] },
          { valid: true },
        ]),
      ),
    );
    const rounds = m.validationRounds(calls);
    expect(rounds).toHaveLength(4);
    expect(m.stuckPaths(rounds)).toEqual([
      expect.objectContaining({ file: stuck.file, path: stuck.path, rounds: 3 }),
    ]);
  });

  it('two rounds, or three that are not in a row, are not stuck', async () => {
    const m = await metricsPromise;
    const other = { ...stuck, path: '$.root.fill' };
    const calls = m.toolCalls(
      m.parseLog(
        validationLog([
          { valid: false, errors: [stuck] },
          { valid: false, errors: [stuck] },
          { valid: false, errors: [other] },
          { valid: false, errors: [stuck] },
        ]),
      ),
    );
    expect(m.stuckPaths(m.validationRounds(calls))).toEqual([]);
  });

  it('counts the hints received and the tool errors by code', async () => {
    const m = await metricsPromise;
    const calls = m.toolCalls(
      m.parseLog(
        validationLog([
          { valid: false, errors: [stuck] },
          {
            valid: false,
            errors: [{ ...stuck, code: 'component.expectedSizeUse', message: 'x' }],
          },
          {
            valid: false,
            errors: [{ ...stuck, code: 'component.unknownKeyUseEither', message: 'y' }],
          },
          { valid: true, warnings: [{ message: 'looks like a DTCG document' }] },
        ]),
      ),
    );
    const hints = m.hintsReceived(calls);
    expect(hints['component.unknownKeyUse']).toBe(1);
    expect(hints['component.expectedSizeUse']).toBe(1);
    expect(hints['component.unknownKeyUseEither']).toBe(1);
    expect(hints['looks like a DTCG document']).toBe(1);
    expect(hints['; this format uses']).toBe(1);
    expect(m.errorsByCode(calls)).toEqual({
      'component.unknownKeyUse': 1,
      'component.expectedSizeUse': 1,
      'component.unknownKeyUseEither': 1,
    });
  });

  it('process metrics carry the resources, the rounds, the plan tokens import, time and cost', async () => {
    const m = await metricsPromise;
    const mapping = m.toolCalls(
      m.parseLog(validationLog([{ valid: true }], ['mapping-docs://MODEL.md'])),
    );
    const reads = m.resourceReads(
      m.parseLog(validationLog([{ valid: true }], ['mapping-docs://MODEL.md'])),
    );
    const process = m.processMetrics({
      mapping,
      design: [],
      reads,
      costUsd: 0.5,
      durationMs: 1000,
    });
    expect(process).toMatchObject({
      resources: ['mapping-docs://MODEL.md'],
      modelPageFirst: true,
      validationRounds: 1,
      stuckPaths: [],
      planTokensImportUsed: false,
      costUsd: 0.5,
      durationMs: 1000,
    });
  });
});

describe('the grade', () => {
  it('valid: 2 valid with no warning, 1 valid with warnings, 0 invalid or missing', async () => {
    const m = await metricsPromise;
    expect(m.validScore({ valid: true, errors: [], warnings: [] })).toBe(2);
    expect(m.validScore({ valid: true, errors: [], warnings: [{}] })).toBe(1);
    expect(m.validScore({ valid: false, errors: [{}], warnings: [] })).toBe(0);
    expect(m.validScore(null)).toBe(0);
  });

  it('accepts the reviewer JSON alone or in a fence, and rejects a missing or out-of-range criterion', async () => {
    const m = await metricsPromise;
    const rubric = readJson(path.join(BENCH, 'rubric.json'));
    const scores = Object.fromEntries(
      rubric.criteria.map((c: { id: string }) => [c.id, { score: 2, reason: 'ok' }]),
    );
    expect(m.parseReview(JSON.stringify({ scores }), rubric).ok).toBe(true);
    expect(
      m.parseReview('```json\n' + JSON.stringify({ scores }) + '\n```', rubric).ok,
    ).toBe(true);
    const broken = { ...scores, size: { score: 3, reason: 'x' } };
    delete (broken as Record<string, unknown>).text;
    const result = m.parseReview(JSON.stringify({ scores: broken }), rubric);
    expect(result.ok).toBe(false);
    expect(result.errors.join(' ')).toMatch(/size/);
    expect(result.errors.join(' ')).toMatch(/text/);
  });

  it('totals add the three parts over the cases, and compare flags the ones that moved or dropped', async () => {
    const m = await metricsPromise;
    const rubric = readJson(path.join(BENCH, 'rubric.json'));
    const row = (valid: number, fidelity: number) => ({
      valid,
      fidelity: Object.fromEntries(
        rubric.criteria.map((c: { id: string }) => [c.id, fidelity]),
      ),
    });
    const a = { totals: m.totals([row(0, 0), row(1, 1)], rubric) };
    const b = { totals: m.totals([row(2, 2), row(2, 2)], rubric) };
    expect(b.totals.valid).toEqual({ score: 4, max: 4 });
    expect(b.totals.total).toEqual({ score: 24, max: 24 });
    const comparison = m.compare(a, b);
    expect(
      comparison.rows.find((r: { part: string }) => r.part === 'valid'),
    ).toMatchObject({
      before: 1,
      after: 4,
      diff: 3,
      moved: true,
    });
    expect(comparison.dropped).toEqual([]);
    expect(m.compare(b, a).dropped.length).toBeGreaterThan(0);
    expect(m.renderComparison(comparison)).toContain('Moved');
  });
});

// ---------------------------------------------------------------------------------------------------
// The whole pipeline with --dry-run.

describe('bench.mjs --dry-run (the whole pipeline, no model and no built server)', () => {
  const work = path.join(tmp, 'pipeline', 'work');
  const results = path.join(tmp, 'pipeline', 'results');
  const common = ['--dry-run', '--work', work, '--results', results, '--parallel', '4'];
  const bench = (
    command: string[],
    extra: string[] = [],
    env: Record<string, string> = {},
  ) =>
    spawnSync(process.execPath, [BENCH_JS, ...command, ...common, ...extra], {
      encoding: 'utf8',
      timeout: 90000,
      env: { ...process.env, ...env },
    });
  const runDir = (name: string) => path.join(work, 'runs', name);

  it('--help lists the six commands and the options, and an unknown command is a usage error', () => {
    const help = spawnSync(process.execPath, [BENCH_JS, '--help'], { encoding: 'utf8' });
    expect(help.status).toBe(0);
    for (const word of [
      'prepare',
      'run',
      'collect',
      'review',
      'report',
      'compare',
      '--agent-cmd',
      '--reviewer-cmd',
      '--mcp',
      '--dry-run',
    ])
      expect(help.stdout).toContain(word);
    expect(
      spawnSync(process.execPath, [BENCH_JS, 'bogus'], { encoding: 'utf8' }).status,
    ).toBe(2);
  });

  it('run refuses to start before prepare', () => {
    const early = bench(['run']);
    expect(early.status).toBe(2);
    expect(early.stderr).toContain('prepare');
  });

  it('prepare draws one reference per case and mode with the measured server', () => {
    const out = bench(['prepare']);
    expect(out.status, out.stderr).toBe(0);
    for (const id of ['c1', 'c2', 'c3', 'c4'])
      for (const mode of ['light', 'dark'])
        expect(
          existsSync(path.join(work, 'refs', `${id}-${mode}.png`)),
          `${id}-${mode}`,
        ).toBe(true);
    expect(readJson(path.join(work, 'state.json')).dryRun).toBe(true);
  });

  it('run: one folder per case holding only the two servers, each behind the recorder', () => {
    const ran = bench(['run']);
    expect(ran.status, ran.stderr).toBe(0);
    expect(names(path.join(work, 'runs'))).toEqual(['c1', 'c2', 'c3', 'c4']);
    for (const id of ['c1', 'c2', 'c3', 'c4']) {
      const agent = path.join(runDir(id), 'agent');
      const config = readJson(path.join(agent, '.mcp.json'));
      expect(Object.keys(config.mcpServers).sort(), id).toEqual(['design', 'mapping']);
      for (const server of Object.values(config.mcpServers) as Array<{ args: string[] }>)
        expect(server.args[0], id).toContain('recorder.mjs');
      expect(names(agent), id).not.toContain('AGENTS.md');
      expect(names(agent), id).not.toContain('.claude');
      // `c4` fails before it opens a server, so it leaves no log
      if (id !== 'c4')
        expect(existsSync(path.join(runDir(id), 'mapping.jsonl')), id).toBe(true);
    }
    const prompt = readFileSync(path.join(runDir('c1'), 'prompt.md'), 'utf8');
    expect(prompt).toContain('1:1');
    expect(prompt).toContain('`tag`');
  });

  it('run resumes: a case already done is skipped, not redone', () => {
    const before = readFileSync(path.join(runDir('c1'), 'run.json'), 'utf8');
    const again = bench(['run']);
    expect(again.status, again.stderr).toBe(0);
    expect(again.stdout).toContain('skip c1 (done)');
    expect(readFileSync(path.join(runDir('c1'), 'run.json'), 'utf8')).toBe(before);
  });

  it('collect covers every outcome and reads both logs', () => {
    expect(bench(['collect']).status).toBe(0);
    const collected = (id: string) => readJson(path.join(runDir(id), 'collect.json'));
    expect(collected('c1').outcome).toBe('library');
    expect(collected('c1').validScore).toBe(2);
    expect(collected('c1').process.modelPageFirst).toBe(true);
    expect(collected('c1').drawings.map((d: { mode: string }) => d.mode)).toEqual([
      'light',
      'dark',
    ]);
    expect(collected('c2').validScore).toBe(1);
    expect(collected('c2').process.stuckPaths.length).toBeGreaterThan(0);
    expect(collected('c2').process.modelPageFirst).toBe(false);
    expect(collected('c3').outcome).toBe('no-library');
    expect(collected('c3').validScore).toBe(0);
    expect(collected('c4').outcome).toBe('agent-error');
    expect(collected('c1').process.designCalls).toBeGreaterThan(0);
  });

  it('review scores the cases with a library, retries an invalid answer and skips the rest', () => {
    const reviewed = bench(['review'], [], { DRY_RUN_REVIEW_FLAKY: '1' });
    expect(reviewed.status, reviewed.stderr).toBe(0);
    expect(reviewed.stdout).toContain('(retry)');
    expect(reviewed.stdout).toContain('no library, scores 0');
    for (const id of ['c1', 'c2', 'c3', 'c4'])
      expect(readJson(path.join(runDir(id), 'review.json')).ok, id).toBe(true);
    expect(readJson(path.join(runDir('c3'), 'review.json')).skipped).toBe(true);
    expect(names(path.join(runDir('c1'), 'review'))).toEqual(
      expect.arrayContaining([
        'reference-light.png',
        'candidate-dark.png',
        'rubric.json',
      ]),
    );
  });

  it('report needs a label, writes the numbered result with the four cases, three parts and dryRun, and compare reads two', () => {
    expect(bench(['report']).status).toBe(2);
    const first = bench(['report'], ['--label', 'baseline']);
    expect(first.status, first.stderr).toBe(0);
    const result = readJson(path.join(results, 'run-01-baseline.json'));
    expect(result.dryRun).toBe(true);
    expect(result.cases.map((c: { case: string }) => c.case)).toEqual([
      'c1',
      'c2',
      'c3',
      'c4',
    ]);
    for (const row of result.cases) {
      expect(typeof row.valid.score, row.case).toBe('number');
      expect(row.fidelity.max, row.case).toBe(10);
      expect(row.process.stuckPaths, row.case).toBeDefined();
    }
    expect(result.totals.valid.max).toBe(8);
    expect(result.totals.fidelity.max).toBe(40);
    expect(result.cost.totalUsd).toBeGreaterThan(0);
    expect(first.stdout).toContain('| Part |');

    expect(bench(['report'], ['--label', 'after']).status).toBe(0);
    const compared = bench(['compare', 'baseline', 'after']);
    expect(compared.status, compared.stderr).toBe(0);
    expect(compared.stdout).toContain('Moved');
    expect(compared.stdout).toContain('Dropped');
  });

  it('refuses a numeric option that is not a number and a work folder inside the repository', () => {
    const parallel = bench(['run'], ['--parallel', 'two']);
    expect(parallel.status).toBe(2);
    expect(parallel.stderr).toContain('--parallel');
    const inside = spawnSync(
      process.execPath,
      [BENCH_JS, 'prepare', '--dry-run', '--work', path.join(BENCH, 'work-inside')],
      { encoding: 'utf8' },
    );
    expect(inside.status).toBe(2);
    expect(inside.stderr).toContain('outside the repository');
  });

  it('compare refuses two results that cover different cases', () => {
    const partial = bench(['report'], ['--case', 'c1', '--label', 'partial']);
    expect(partial.status, partial.stderr).toBe(0);
    const out = bench(['compare', 'baseline', 'partial']);
    expect(out.status).toBe(2);
    expect(out.stderr).toContain('different cases');
  });

  it('a new collection drops the review of the drawings it replaces', () => {
    rmSync(path.join(runDir('c1'), 'collect.json'));
    expect(bench(['collect']).status).toBe(0);
    expect(existsSync(path.join(runDir('c1'), 'review.json'))).toBe(false);
  });

  it('report refuses to write while a case has no valid review', () => {
    rmSync(path.join(runDir('c2'), 'review.json'));
    const out = bench(['report'], ['--label', 'incomplete']);
    expect(out.status).toBe(1);
    expect(out.stderr).toContain('c2');
    expect(existsSync(path.join(results, 'run-03-incomplete.json'))).toBe(false);
  });

  it('an agent that hangs hits the limit and reports a timeout', () => {
    const hangWork = path.join(tmp, 'timeout', 'work');
    const args = [
      '--dry-run',
      '--work',
      hangWork,
      '--results',
      path.join(tmp, 'timeout', 'results'),
      '--case',
      'c1',
    ];
    const env = { ...process.env, DRY_RUN_FORCE: 'hang' };
    const go = (command: string) =>
      spawnSync(
        process.execPath,
        [BENCH_JS, command, ...args, '--timeout-seconds', '2'],
        { encoding: 'utf8', timeout: 60000, env },
      );
    expect(go('prepare').status).toBe(0);
    expect(go('run').status).toBe(0);
    expect(go('collect').status).toBe(0);
    expect(readJson(path.join(hangWork, 'runs', 'c1', 'collect.json')).outcome).toBe(
      'timeout',
    );
  });
});
