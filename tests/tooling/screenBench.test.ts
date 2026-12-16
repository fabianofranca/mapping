// @vitest-environment node
// Stage #3584, phase SB3: the screen-quality benchmark (`scripts/testing/screen-bench/`). The recorder, the
// pure metrics, the two data files and the whole pipeline in `--dry-run` (no model, no built server).
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { DESIGN_RULES, designRule } from '../../src/model/design/rules';

const tmp = mkdtempSync(path.join(tmpdir(), 'screen-bench-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

const BENCH = path.resolve('scripts/testing/screen-bench');
const RECORDER = path.join(BENCH, 'recorder.mjs');

function run(args: string[], input?: Buffer | string) {
  return spawnSync(process.execPath, args, { input, timeout: 20000 });
}

function readLog(
  file: string,
): Array<{ t: string; dir: string; msg?: unknown; raw?: string }> {
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

describe('recorder.mjs', () => {
  // An echo server: answers every line with a result that carries the line's multibyte text back.
  const echo = path.join(tmp, 'echo.cjs');
  writeFileSync(
    echo,
    `
const rl = require('node:readline').createInterface({ input: process.stdin });
let queue = Promise.resolve();
rl.on('line', (line) => {
  const m = JSON.parse(line);
  const text = 'añü ✓ ' + (m.params?.text ?? '');
  const buf = Buffer.from(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { text } }) + '\\n');
  // splits the answer in the middle of a multibyte character; answers go one at a time
  const cut = buf.indexOf(Buffer.from('ñ')) + 1;
  queue = queue.then(() => new Promise((resolve) => {
    process.stdout.write(buf.subarray(0, cut));
    setTimeout(() => { process.stdout.write(buf.subarray(cut)); resolve(); }, 30);
  }));
});
`,
  );

  it('passes stdin and stdout through unchanged, multibyte across chunks included', () => {
    const log = path.join(tmp, 'echo.log');
    const request = JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'ping',
      params: { text: 'ö ✓' },
    });
    const r = run([RECORDER, log, '--', process.execPath, echo], request + '\n');
    expect(r.status).toBe(0);
    const expected =
      JSON.stringify({ jsonrpc: '2.0', id: 1, result: { text: 'añü ✓ ö ✓' } }) + '\n';
    expect(r.stdout.toString('utf8')).toBe(expected);
  });

  it('writes one line per message with the direction and the time', () => {
    const log = path.join(tmp, 'echo2.log');
    const lines = [
      JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'a', params: { text: 'x' } }),
      JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'b', params: { text: 'y' } }),
    ];
    run([RECORDER, log, '--', process.execPath, echo], lines.join('\n') + '\n');
    const entries = readLog(log);
    const c2s = entries.filter((e) => e.dir === 'c2s');
    const s2c = entries.filter((e) => e.dir === 's2c');
    expect(entries).toHaveLength(4);
    expect(c2s).toHaveLength(2);
    expect(s2c).toHaveLength(2);
    expect(entries.every((e) => !Number.isNaN(Date.parse(e.t)))).toBe(true);
    expect(c2s[0]?.msg).toMatchObject({ id: 1, method: 'a' });
    expect(s2c[0]?.msg).toMatchObject({ id: 1, result: { text: 'añü ✓ x' } });
  });

  it('keeps a line that is not JSON as raw text', () => {
    const log = path.join(tmp, 'raw.log');
    const cat = path.join(tmp, 'cat.cjs');
    writeFileSync(cat, `process.stdin.pipe(process.stdout);`);
    run([RECORDER, log, '--', process.execPath, cat], 'not json\n');
    const entries = readLog(log);
    expect(entries[0]).toMatchObject({ dir: 'c2s', raw: 'not json' });
  });

  it('exits with the server code', () => {
    const log = path.join(tmp, 'exit.log');
    const bye = path.join(tmp, 'bye.cjs');
    writeFileSync(bye, `process.exit(7);`);
    expect(run([RECORDER, log, '--', process.execPath, bye]).status).toBe(7);
  });

  it('a server that does not exist is a short error, not a stack', () => {
    const log = path.join(tmp, 'missing.log');
    const r = run([RECORDER, log, '--', path.join(tmp, 'no-such-binary')]);
    expect(r.status).not.toBe(0);
    expect(r.stderr.toString()).not.toMatch(/\n\s+at /);
  });

  it('usage error without the log or the server command', () => {
    const r = run([RECORDER]);
    expect(r.status).toBe(2);
    expect(r.stderr.toString()).toMatch(
      /Usage: node recorder\.mjs <log> -- <server command>/,
    );
  });
});

// ---------------------------------------------------------------------------------------------------
// The pure metrics (decisions 22 to 24) over the recorded logs of tests/fixtures/screen-bench/.

type Metrics = typeof import('../../scripts/testing/screen-bench/metrics.mjs');
const metricsPromise =
  import('../../scripts/testing/screen-bench/metrics.mjs') as Promise<Metrics>;
const rubric = JSON.parse(readFileSync(path.join(BENCH, 'rubric.json'), 'utf8'));
const fixture = (name: string) =>
  readFileSync(path.resolve('tests/fixtures/screen-bench', name), 'utf8');

describe('metrics.mjs over the recorded logs', () => {
  it('reads the proposed session: outcome, last proposal and its plan', async () => {
    const m = await metricsPromise;
    const calls = m.toolCalls(m.parseLog(fixture('session-proposed.jsonl')));
    expect(calls.map((c) => c.name)).toEqual([
      'create_project',
      'list_components',
      'plan_changes',
      'plan_changes',
      'render_container',
      'propose_changes',
    ]);
    expect(m.outcome(calls)).toBe('proposed');
    const proposal = m.lastProposal(calls)!;
    expect(proposal.title).toBe('Team');
    expect(proposal.description).toBe('A team screen with one invite button.');
    expect(proposal.operations).toHaveLength(5);
    expect(proposal.ref).toMatch(/^mapping:\/\/bench-fx\/p\/[0-9a-f]{8}$/);
    expect(proposal.issues.map((i: { code: string }) => i.code)).toEqual([
      'component-overflow',
    ]);
    expect(m.overflowCount(proposal)).toBe(1);
    expect(m.overflowScore(proposal)).toBe(1);
    // the containers the proposal creates, with their final reference: what `collect` draws
    expect(proposal.containers).toEqual([
      {
        alias: '$team',
        ref: expect.stringMatching(/^mapping:\/\/bench-fx\/i\/[0-9a-f]{8}$/),
      },
    ]);
  });

  it('counts the containers from `aliases` and `changes` when the answer has no `created` (compact, stage #4002 B2)', async () => {
    const m = await metricsPromise;
    const answer = {
      valid: true,
      proposed: true,
      proposal: { ref: 'mapping://bench-fx/p/3f2a9c1e' },
      aliases: {
        $team: { ref: 'mapping://bench-fx/i/aaaaaaaa', op: 0 },
        $invite: { ref: 'mapping://bench-fx/m/bbbbbbbb', op: 1, node: 'tree' },
      },
      changes: { containers: { created: 2, updated: 0, deleted: 0 } },
    };
    const call = {
      index: 0,
      position: 0,
      id: 1,
      startMs: 0,
      endMs: 1,
      text: '',
      name: 'propose_changes',
      answered: true,
      isError: false,
      args: { project: 'bench-fx', title: 'Team', operations: [] },
      data: answer,
    };
    const proposal = m.lastProposal([call])!;
    expect(proposal.containers).toEqual([
      { alias: '$team', ref: 'mapping://bench-fx/i/aaaaaaaa' },
    ]);
    // one container the batch never aliased: the count comes from `changes`
    expect(proposal.containerCount).toBe(2);
    expect(proposal.unlistedContainers).toBe(1);
    const full = m.lastProposal([
      {
        ...call,
        data: {
          ...answer,
          created: [
            {
              op: 0,
              kind: 'container',
              ref: 'mapping://bench-fx/i/aaaaaaaa',
              alias: '$team',
            },
            { op: 1, kind: 'marking', ref: 'mapping://bench-fx/m/bbbbbbbb' },
          ],
        },
      },
    ])!;
    expect(full.containers).toHaveLength(1);
    expect(full.containerCount).toBe(1);
    expect(full.unlistedContainers).toBe(0);
  });

  it('process metrics: planned and drew before proposing, rounds, reads and errors', async () => {
    const m = await metricsPromise;
    const calls = m.toolCalls(m.parseLog(fixture('session-proposed.jsonl')));
    const p = m.processMetrics(calls, { costUsd: 0.12 });
    expect(p).toMatchObject({
      toolCalls: 6,
      plannedBeforeProposing: true,
      drewBeforeProposing: true,
      rounds: 2,
      libraryReads: 1,
      toolErrors: 2, // the list_components error and the invalid plan
      proposals: 1,
      proposed: true,
      costUsd: 0.12,
    });
    expect(p.durationMs).toBeGreaterThanOrEqual(0);
  });

  it('reads the session without a proposal: no-proposal, overflow 0, nothing drawn', async () => {
    const m = await metricsPromise;
    const calls = m.toolCalls(m.parseLog(fixture('session-none.jsonl')));
    expect(m.outcome(calls)).toBe('no-proposal');
    expect(m.outcome(calls, { timedOut: true })).toBe('timeout');
    expect(m.outcome(calls, { builderError: true })).toBe('builder-error');
    expect(m.lastProposal(calls)).toBeNull();
    expect(m.overflowScore(null)).toBe(0);
    const p = m.processMetrics(calls);
    expect(p).toMatchObject({
      plannedBeforeProposing: true,
      drewBeforeProposing: false,
      rounds: 1,
      proposals: 0,
      proposed: false,
    });
  });

  it('a proposal wins over a timeout that came later', async () => {
    const m = await metricsPromise;
    const calls = m.toolCalls(m.parseLog(fixture('session-proposed.jsonl')));
    expect(m.outcome(calls, { timedOut: true })).toBe('proposed');
  });

  it('a log with several server sessions does not mix the ids', async () => {
    const m = await metricsPromise;
    const both = fixture('session-none.jsonl') + fixture('session-proposed.jsonl');
    const calls = m.toolCalls(m.parseLog(both));
    expect(calls.filter((c) => c.name === 'plan_changes' && c.answered)).toHaveLength(3);
    expect(calls.every((c) => c.answered)).toBe(true);
  });

  it('a half-written last line is skipped', async () => {
    const m = await metricsPromise;
    const entries = m.parseLog(fixture('session-none.jsonl') + '{"t":"2026-12-03T03:2');
    expect(entries.length).toBe(9);
  });

  it('overflow score: 2 for none, 1 for exactly one, 0 for more', async () => {
    const m = await metricsPromise;
    const base = {
      warnings: [],
      operations: [],
      ref: 'x',
      title: null,
      description: null,
    };
    const issue = { code: 'component-overflow' };
    expect(m.overflowScore({ ...base, issues: [] })).toBe(2);
    expect(m.overflowScore({ ...base, issues: [issue] })).toBe(1);
    expect(m.overflowScore({ ...base, issues: [issue, issue] })).toBe(0);
    expect(m.overflowScore({ ...base, issues: [{ code: 'touch-target-small' }] })).toBe(
      2,
    );
  });
});

describe('wrong-component share', () => {
  const ops = (types: string[]) => [
    { op: 'create_marking', annotation: { type: 'ui/screen' } },
    ...types.map((type) => ({
      op: 'create_marking',
      annotation: { type },
      inside: '$s',
    })),
  ];

  it('typesOf reads the nodes of a create_tree, leaving its root out', async () => {
    const m = await import('../../scripts/testing/screen-bench/metrics.mjs');
    const tree = {
      op: 'create_tree',
      container: '$a',
      tree: {
        type: 'ui/screen',
        children: [
          { type: 'ui/button' },
          { type: 'ui/column', children: [{ type: 'ui/text' }] },
        ],
      },
    };
    expect(m.typesOf([tree])).toEqual(['ui/button', 'ui/column', 'ui/text']);
    expect(m.typesOf([tree], { roots: true })).toHaveLength(4);
  });

  it('typesOf leaves the root out and counts the markings that sit inside one', async () => {
    const m = await metricsPromise;
    expect(m.typesOf(ops(['ui/button', 'ui/button', 'ui/text-field']))).toEqual([
      'ui/button',
      'ui/button',
      'ui/text-field',
    ]);
    expect(m.typesOf(ops(['ui/button']), { roots: true })).toHaveLength(2);
  });

  it('counts the regions of the key without a matching type', async () => {
    const m = await metricsPromise;
    const key = m.typesOf(ops(['ui/button', 'ui/button', 'ui/text-field', 'ui/list']));
    const built = m.typesOf(ops(['ui/button', 'ui/text-field', 'ui/card']));
    expect(m.wrongComponents(built, key)).toEqual({ regions: 4, wrong: 2, share: 0.5 });
    expect(m.wrongComponents([], [])).toEqual({ regions: 0, wrong: 0, share: null });
  });

  it('is summed per library and flagged above 20%', async () => {
    const m = await metricsPromise;
    const share = m.wrongComponentShare([
      { library: 'ui', built: ['a', 'b', 'c', 'd'], key: ['a', 'b', 'c', 'd'] },
      { library: 'ui', built: ['a', 'x', 'x', 'x'], key: ['a', 'b', 'c', 'd'] },
      {
        library: 'blocks',
        built: ['a', 'b', 'c', 'd', 'e'],
        key: ['a', 'b', 'c', 'd', 'e'],
      },
    ]);
    expect(share.ui).toMatchObject({ regions: 8, wrong: 3, flagged: true });
    expect(share.ui?.share).toBeCloseTo(0.375);
    expect(share.blocks).toMatchObject({
      regions: 5,
      wrong: 0,
      share: 0,
      flagged: false,
    });
  });
});

describe('reviewer answers', () => {
  const full = (extra: Record<string, unknown> = {}) => ({
    scores: Object.fromEntries(
      [
        'component',
        'hierarchy',
        'spacing',
        'alignment',
        'contrast',
        'states',
        'content',
        'rationale',
      ].map((id) => [id, { score: 2, reason: `${id} is fine` }]),
    ),
    ...extra,
  });

  it('reviewedCriteria leaves overflow out, and states when the case expects none', async () => {
    const m = await metricsPromise;
    expect(m.reviewedCriteria(rubric, ['empty'])).toHaveLength(8);
    expect(m.reviewedCriteria(rubric, [])).toEqual([
      'component',
      'hierarchy',
      'spacing',
      'alignment',
      'contrast',
      'content',
      'rationale',
    ]);
  });

  it('accepts JSON alone, in a code fence or after a sentence', async () => {
    const m = await metricsPromise;
    const body = JSON.stringify(full());
    for (const text of [
      body,
      '```json\n' + body + '\n```',
      'Here is my review:\n' + body,
    ]) {
      const r = m.parseReview(text, rubric, ['empty']);
      expect(r.errors).toEqual([]);
      expect(r.ok).toBe(true);
      expect(r.scores.component).toBe(2);
      expect(r.reasons.states).toBe('states is fine');
    }
  });

  it('rejects a missing criterion, a score out of range and an empty reason', async () => {
    const m = await metricsPromise;
    const bad = full();
    delete (bad.scores as Record<string, unknown>).alignment;
    (bad.scores as Record<string, unknown>).spacing = {
      score: 3,
      reason: 'too many points',
    };
    (bad.scores as Record<string, unknown>).contrast = { score: 1, reason: '  ' };
    const r = m.parseReview(JSON.stringify(bad), rubric, ['empty']);
    expect(r.ok).toBe(false);
    expect(r.errors).toHaveLength(3);
    expect(r.scores.component).toBe(2);
    expect(m.parseReview('no json here', rubric, []).ok).toBe(false);
  });

  it('a state the case does not expect is not asked for', async () => {
    const m = await metricsPromise;
    const noStates = full();
    delete (noStates.scores as Record<string, unknown>).states;
    expect(m.parseReview(JSON.stringify(noStates), rubric, []).ok).toBe(true);
  });
});

describe('scores, totals and compare', () => {
  const review = {
    component: 2,
    hierarchy: 1,
    spacing: 2,
    alignment: 2,
    contrast: 2,
    states: 1,
    content: 2,
    rationale: 0,
  };
  const proposal = {
    issues: [],
    warnings: [],
    operations: [],
    ref: 'x',
    title: null,
    description: null,
  };

  it('pairScores: the reviewer plus the log; no proposal scores 0 in every criterion', async () => {
    const m = await metricsPromise;
    const ok = m.pairScores({ review, proposal, expectedStates: ['error'], rubric });
    expect(ok).toMatchObject({ component: 2, states: 1, overflow: 2, rationale: 0 });
    const none = m.pairScores({
      review: null,
      proposal: null,
      expectedStates: ['error'],
      rubric,
    });
    expect(Object.values(none).every((v) => v === 0)).toBe(true);
    const noState = m.pairScores({ review, proposal, expectedStates: [], rubric });
    expect(noState.states).toBeNull();
  });

  it('totals leave a states of a case that expects none out of the score and the maximum', async () => {
    const m = await metricsPromise;
    const pairs = [
      {
        case: 'w1',
        library: 'ui',
        scores: m.pairScores({ review, proposal, expectedStates: ['empty'], rubric }),
      },
      {
        case: 'w4',
        library: 'ui',
        scores: m.pairScores({ review, proposal, expectedStates: [], rubric }),
      },
    ];
    const t = m.totals(pairs, rubric);
    expect(t.ui?.criteria.states).toEqual({ score: 1, max: 2 });
    expect(t.ui?.criteria.component).toEqual({ score: 4, max: 4 });
    expect(t.ui?.total.max).toBe(9 * 2 + 8 * 2);
  });

  const result = (ui: number, blocks: number, extra = {}) => ({
    libraries: {
      ui: {
        criteria: {
          component: { score: ui, max: 20 },
          spacing: { score: 10, max: 20 },
          ...extra,
        },
        total: { score: ui + 10, max: 40 },
      },
      blocks: {
        criteria: {
          component: { score: blocks, max: 20 },
          spacing: { score: 10, max: 20 },
        },
        total: { score: blocks + 10, max: 40 },
      },
    },
  });

  it('compare flags moved (3 or more), uneven and dropped', async () => {
    const m = await metricsPromise;
    const c = m.compare(result(10, 10), result(14, 11));
    const component = c.rows.filter(
      (r: { criterion: string }) => r.criterion === 'component',
    );
    expect(component.find((r: { library: string }) => r.library === 'ui')).toMatchObject({
      diff: 4,
      moved: true,
      uneven: true,
    });
    expect(
      component.find((r: { library: string }) => r.library === 'blocks'),
    ).toMatchObject({ diff: 1, moved: false, uneven: false });
    expect(c.moved).toHaveLength(1);
    expect(c.uneven).toHaveLength(1);
    expect(c.dropped).toHaveLength(0);
    const even = m.compare(result(10, 10), result(13, 14));
    expect(even.moved).toHaveLength(2);
    expect(even.uneven).toHaveLength(0);
    const drop = m.compare(result(10, 10), result(9, 10));
    expect(
      drop.dropped.map(
        (r: { library: string; criterion: string }) => `${r.library}/${r.criterion}`,
      ),
    ).toEqual(['ui/component']);
    expect(drop.moved).toHaveLength(0);
  });

  it('designTotals sums the audit counts of the containers, and is null with no answer', async () => {
    const m = await metricsPromise;
    expect(m.designTotals([])).toBeNull();
    expect(m.designTotals([null, undefined])).toBeNull();
    expect(
      m.designTotals([
        { must: 1, should: 2, checks: { 'contrast-low': 1, 'spacing-off-scale': 2 } },
        null,
        { must: 0, should: 1, checks: { 'spacing-off-scale': 1 } },
      ]),
    ).toEqual({
      must: 1,
      should: 3,
      checks: { 'contrast-low': 1, 'spacing-off-scale': 3 },
    });
  });

  it('designPerLibrary sums the cases of a library and skips the pairs with no audit', async () => {
    const m = await metricsPromise;
    const rows: Array<{
      library: string;
      design: { must: number; should: number; checks: Record<string, number> } | null;
    }> = [
      { library: 'ui', design: { must: 1, should: 1, checks: { a: 2 } } },
      { library: 'ui', design: { must: 0, should: 2, checks: { a: 1, b: 1 } } },
      { library: 'ui', design: null },
      { library: 'blocks', design: null },
    ];
    expect(m.designPerLibrary(rows)).toEqual({
      ui: { must: 1, should: 3, checks: { a: 3, b: 1 }, pairs: 2 },
    });
  });

  it('compare carries the audit counts side by side, with — for a result that predates the metric', async () => {
    const m = await metricsPromise;
    const old = result(10, 10);
    const next = {
      ...result(10, 10),
      design: { ui: { must: 2, should: 3, checks: {}, pairs: 5 } },
    };
    const c = m.compare(old, next);
    expect(c.design).toEqual([
      {
        library: 'ui',
        before: null,
        after: { must: 2, should: 3, checks: {}, pairs: 5 },
      },
      { library: 'blocks', before: null, after: null },
    ]);
    const text = m.renderComparison(c);
    expect(text).toContain('Design audit (findings summed over the proposals)');
    expect(text).toContain('| ui | — | must 2, should 3 |');
    expect(text).toContain('| blocks | — | — |');
    expect(m.renderDesign(next.design, ['ui', 'blocks'])).toContain('| ui | 2 | 3 |');
  });

  it('renders the table and the comparison as Markdown', async () => {
    const m = await metricsPromise;
    const table = m.renderTable(result(10, 12), rubric);
    expect(table).toContain('| Criterion | ui | blocks |');
    expect(table).toContain('| Right component | 10/20 | 12/20 |');
    expect(table).toContain('| **Total** | **20/40** | **22/40** |');
    const text = m.renderComparison(m.compare(result(10, 10), result(14, 11)));
    expect(text).toContain('Moved (+3 or more): ui/component');
    expect(text).toContain(
      'Uneven (moved on one library, not on the other): ui/component',
    );
    expect(text).toContain('Dropped: none');
  });
});

// ---------------------------------------------------------------------------------------------------
// The data files: the shapes the runner and the metrics rely on.

const cases = JSON.parse(readFileSync(path.join(BENCH, 'cases.json'), 'utf8')) as Array<{
  id: string;
  kind: string;
  request?: string;
  reference?: { name: string; drawnWith: string; operations: string };
  expectedStates: string[];
}>;

describe('cases.json and rubric.json', () => {
  it('has the ten cases of decision 21, in order, with the requests as written', () => {
    expect(cases.map((c) => c.id)).toEqual([
      'w1',
      'w2',
      'w3',
      'w4',
      'w5',
      'r1',
      'r2',
      'r3',
      'r4',
      'r5',
    ]);
    const byId = Object.fromEntries(cases.map((c) => [c.id, c]));
    expect(byId.w1).toMatchObject({
      kind: 'request',
      request: 'an order list with search and a filter',
      expectedStates: ['empty', 'loading', 'error'],
    });
    expect(byId.w2).toMatchObject({
      request: 'sign in with email and password',
      expectedStates: ['error'],
    });
    expect(byId.w3).toMatchObject({
      request: 'profile settings with sections',
      expectedStates: ['loading', 'error'],
    });
    expect(byId.w4).toMatchObject({ request: 'an empty cart', expectedStates: [] });
    expect(byId.w5).toMatchObject({
      request: 'a form with a validation error',
      expectedStates: [],
    });
  });

  it('the references: names, the library each is drawn with, no state expected', () => {
    const refs = cases.filter((c) => c.kind === 'reference');
    expect(refs.map((c) => [c.id, c.reference?.name, c.reference?.drawnWith])).toEqual([
      ['r1', 'Notification settings', 'ui'],
      ['r2', 'Product details', 'ui'],
      ['r3', 'Inbox', 'blocks'],
      ['r4', 'New contact', 'blocks'],
      ['r5', 'Dashboard', 'notes'],
    ]);
    for (const c of refs) {
      expect(c.expectedStates).toEqual([]);
      expect(c.request).toBeUndefined();
      expect(existsSync(path.join(BENCH, c.reference!.operations))).toBe(true);
    }
  });

  it('has the nine criteria of decision 22 with the anchors for 2, 1 and 0 and the rules of decision 31', () => {
    expect(rubric.scale).toEqual({ min: 0, max: 2 });
    expect(rubric.criteria.map((c: { id: string }) => c.id)).toEqual([
      'component',
      'hierarchy',
      'spacing',
      'alignment',
      'contrast',
      'states',
      'content',
      'overflow',
      'rationale',
    ]);
    for (const c of rubric.criteria) {
      expect(Object.keys(c.anchors).sort()).toEqual(['0', '1', '2']);
      expect(
        Object.values(c.anchors).every((a) => typeof a === 'string' && a.length > 0),
      ).toBe(true);
    }
    expect(
      rubric.criteria
        .filter((c: { computed: boolean }) => c.computed)
        .map((c: { id: string }) => c.id),
    ).toEqual(['overflow']);
  });

  it('gives each criterion the rule ids of decision 31, all live rules of DESIGN_RULES', () => {
    const live = (prefix: string) =>
      DESIGN_RULES.filter((r) => r.id.startsWith(prefix) && r.retired !== true).map(
        (r) => r.id,
      );
    const expected: Record<string, string[]> = {
      component: [
        'components.right-type',
        'components.destructive-apart',
        'components.one-icon-set',
        'components.max-actions-in-bar',
      ],
      hierarchy: [...live('hierarchy.'), 'typography.roles-only', 'typography.max-sizes'],
      spacing: live('spacing.'),
      alignment: live('alignment.'),
      contrast: [
        'color.text-contrast',
        'color.non-text-contrast',
        'color.not-only-signal',
      ],
      states: live('states.'),
      content: live('content.'),
      overflow: [],
      rationale: [],
    };
    expect(
      Object.fromEntries(
        rubric.criteria.map((c: { id: string; rules: string[] }) => [c.id, c.rules]),
      ),
    ).toEqual(expected);
    expect(live('spacing.')).toHaveLength(7);
    for (const c of rubric.criteria) {
      for (const id of c.rules as string[]) {
        const rule = designRule(id);
        expect(rule, id).toBeDefined();
        expect(rule?.retired, id).toBeUndefined();
      }
    }
  });

  it('the references use only the type prefix of their library', () => {
    for (const c of cases.filter((x) => x.kind === 'reference')) {
      const text = readFileSync(path.join(BENCH, c.reference!.operations), 'utf8');
      const prefixes = new Set(
        [...text.matchAll(/"type": "([a-z-]+)\//g)].map((m) => m[1]),
      );
      expect([...prefixes]).toEqual([c.reference!.drawnWith]);
    }
  });
});

describe('the prompts are generic', () => {
  const read = (name: string) => readFileSync(path.join(BENCH, name), 'utf8');

  it('the builder prompt says nothing about method, skills, checks or the measurement', () => {
    const text = read('prompt-builder.md');
    expect(text).toContain('{{project}}');
    expect(text).toContain('{{library}}');
    expect(text).toContain('{{subject}}');
    expect(text).not.toMatch(
      /skill|guide|checklist|rubric|benchmark|baseline|measure|plan_changes|render|check|review it/i,
    );
  });

  it('neither prompt names a library or a case', () => {
    for (const name of ['prompt-builder.md', 'prompt-reviewer.md']) {
      const text = read(name);
      expect(text, name).not.toMatch(/\b(ui|blocks|notes)\b/);
      for (const c of cases) expect(text, name).not.toContain(c.request ?? '<none>');
    }
  });

  it('the reviewer prompt asks for JSON only and never names the measurement', () => {
    const text = read('prompt-reviewer.md');
    expect(text).toMatch(/JSON only/);
    expect(text).not.toMatch(
      /benchmark|baseline|measurement|measure|label|before the skill|run-\d/i,
    );
  });
});

describe('bench.mjs --dry-run (the whole pipeline, no model and no built server)', () => {
  const BENCH_JS = path.join(BENCH, 'bench.mjs');
  const work = path.join(tmp, 'pipeline', 'work');
  const results = path.join(tmp, 'pipeline', 'results');
  const common = ['--dry-run', '--work', work, '--results', results, '--parallel', '6'];
  const bench = (
    command: string[],
    extra: string[] = [],
    env: Record<string, string> = {},
  ) =>
    spawnSync(process.execPath, [BENCH_JS, ...command, ...common, ...extra], {
      encoding: 'utf8',
      timeout: 60000,
      env: { ...process.env, ...env },
    });
  const readJson = (file: string) => JSON.parse(readFileSync(file, 'utf8'));
  const runDir = (name: string) => path.join(work, 'runs', name);

  it('--help lists the six commands and an unknown command is a usage error', () => {
    const help = spawnSync(process.execPath, [BENCH_JS, '--help'], { encoding: 'utf8' });
    expect(help.status).toBe(0);
    for (const command of ['prepare', 'run', 'collect', 'review', 'report', 'compare']) {
      expect(help.stdout).toContain(command);
    }
    const unknown = spawnSync(process.execPath, [BENCH_JS, 'bogus'], {
      encoding: 'utf8',
    });
    expect(unknown.status).toBe(2);
  });

  it('run refuses to start before prepare', () => {
    const early = bench(['run'], [], {});
    expect(early.status).toBe(2);
    expect(early.stderr).toContain('prepare');
  });

  it('prepare builds the workspace, draws the references and puts the recorder in .mcp.json', () => {
    const out = bench(['prepare']);
    expect(out.status, out.stderr).toBe(0);
    const config = readJson(path.join(work, 'workspace', '.mcp.json'));
    expect(JSON.stringify(config)).toContain('recorder.mjs');
    for (const id of ['r1', 'r2', 'r3', 'r4', 'r5']) {
      expect(
        existsSync(path.join(work, 'workspace', 'scratch', 'refs', `${id}.png`)),
        id,
      ).toBe(true);
    }
    for (const library of ['ui', 'blocks']) {
      expect(
        existsSync(path.join(work, 'workspace', 'specializations', library)),
        library,
      ).toBe(true);
    }
    expect(readJson(path.join(work, 'state.json')).dryRun).toBe(true);
  });

  it('run, collect and review cover every outcome, and run resumes without redoing a pair', () => {
    const ran = bench(['run']);
    expect(ran.status, ran.stderr).toBe(0);
    expect(readdirNames(path.join(work, 'runs'))).toHaveLength(20);
    const before = readFileSync(path.join(runDir('w1-ui'), 'run.json'), 'utf8');
    const again = bench(['run']);
    expect(again.stdout).toContain('skip w1-ui (done)');
    expect(readFileSync(path.join(runDir('w1-ui'), 'run.json'), 'utf8')).toBe(before);

    expect(bench(['collect']).status).toBe(0);
    const outcomes = new Set(
      readdirNames(path.join(work, 'runs')).map(
        (name) => readJson(path.join(runDir(name), 'collect.json')).outcome,
      ),
    );
    expect(outcomes).toEqual(new Set(['proposed', 'no-proposal', 'builder-error']));

    const proposed = readdirNames(path.join(work, 'runs')).find(
      (name) => readJson(path.join(runDir(name), 'collect.json')).outcome === 'proposed',
    )!;
    const collected = readJson(path.join(runDir(proposed), 'collect.json'));
    expect(collected.drawings.length).toBeGreaterThan(0);
    expect(collected.proposal.operations.length).toBeGreaterThan(0);
    expect(collected.design).toMatchObject({ must: expect.any(Number) });
    expect(existsSync(path.join(runDir(proposed), collected.drawings[0].file))).toBe(
      true,
    );

    const reviewed = bench(['review'], [], { DRY_RUN_REVIEW_FLAKY: '1' });
    expect(reviewed.status, reviewed.stderr).toBe(0);
    expect(reviewed.stdout).toContain('(retry)');
    expect(reviewed.stdout).toContain('no proposal, scores 0');
    for (const name of readdirNames(path.join(work, 'runs'))) {
      expect(readJson(path.join(runDir(name), 'review.json')).ok, name).toBe(true);
    }
  });

  it('report writes the numbered result with the 20 pairs, and compare reads two results', () => {
    const missing = bench(['report']);
    expect(missing.status).toBe(2);

    const first = bench(['report'], ['--label', 'baseline']);
    expect(first.status, first.stderr).toBe(0);
    expect(first.stdout).toContain('| Criterion | ui | blocks |');
    expect(first.stdout).toContain('Design audit');
    expect(first.stdout).toContain('| Library | must | should |');
    const file = path.join(results, 'run-01-baseline.json');
    const result = readJson(file);
    expect(result.cases).toHaveLength(20);
    expect(result.dryRun).toBe(true);
    expect(Object.keys(result.libraries).sort()).toEqual(['blocks', 'ui']);
    expect(result.cost.totalUsd).toBeGreaterThan(0);
    expect(result.design.ui.pairs).toBeGreaterThan(0);
    expect(result.design.ui.must).toBeGreaterThan(0);
    for (const row of result.cases) {
      if (row.outcome === 'proposed') expect(row.design).not.toBeNull();
      else expect(row.design ?? null).toBeNull();
      expect(row.outcome).toMatch(/^(proposed|no-proposal|builder-error)$/);
      expect(row.process).toBeDefined();
    }

    const second = bench(['report'], ['--label', 'after']);
    expect(second.status, second.stderr).toBe(0);
    expect(existsSync(path.join(results, 'run-02-after.json'))).toBe(true);

    const compared = bench(['compare', 'baseline', 'after']);
    expect(compared.status, compared.stderr).toBe(0);
    expect(compared.stdout).toContain('Moved (+3 or more)');
    expect(compared.stdout).toContain('Dropped');
    expect(compared.stdout).toContain('Design audit');
  });

  it('report refuses to write when a pair has no review', () => {
    rmSync(path.join(runDir('w2-ui'), 'review.json'));
    const out = bench(['report'], ['--label', 'incomplete']);
    expect(out.status).toBe(1);
    expect(out.stderr).toContain('w2-ui');
    expect(existsSync(path.join(results, 'run-03-incomplete.json'))).toBe(false);
  });

  it('a builder that hangs hits the limit and a failing one is a builder error', () => {
    const hangWork = path.join(tmp, 'timeout', 'work');
    const args = [
      '--dry-run',
      '--work',
      hangWork,
      '--results',
      path.join(tmp, 'timeout', 'results'),
    ];
    const go = (command: string[], extra: string[], env: Record<string, string> = {}) =>
      spawnSync(
        process.execPath,
        [BENCH_JS, ...command, ...args, '--case', 'w1', '--library', 'ui', ...extra],
        {
          encoding: 'utf8',
          timeout: 60000,
          env: { ...process.env, ...env },
        },
      );
    expect(go(['prepare'], []).status).toBe(0);
    expect(
      go(['run'], ['--timeout-seconds', '1'], { DRY_RUN_FORCE: 'hang' }).status,
    ).toBe(0);
    const run = readJson(path.join(hangWork, 'runs', 'w1-ui', 'run.json'));
    expect(run.timedOut).toBe(true);
    go(['collect'], []);
    expect(readJson(path.join(hangWork, 'runs', 'w1-ui', 'collect.json')).outcome).toBe(
      'timeout',
    );

    rmSync(path.join(hangWork, 'runs'), { recursive: true });
    expect(go(['run'], [], { DRY_RUN_FORCE: 'error' }).status).toBe(0);
    go(['collect'], []);
    expect(readJson(path.join(hangWork, 'runs', 'w1-ui', 'collect.json')).outcome).toBe(
      'builder-error',
    );
  });
});

function readdirNames(dir: string): string[] {
  return readdirSync(dir).sort();
}

describe('revised proposals and server-initiated requests', () => {
  const entry = (dir: string, msg: unknown, second: number) => ({
    t: new Date(Date.UTC(2026, 0, 1, 0, 0, second)).toISOString(),
    dir,
    msg,
  });
  const reply = (id: number, data: unknown) => ({
    jsonrpc: '2.0',
    id,
    result: { content: [{ type: 'text', text: JSON.stringify(data) }] },
  });
  const call = (id: number, name: string, args: unknown) => ({
    jsonrpc: '2.0',
    id,
    method: 'tools/call',
    params: { name, arguments: args },
  });

  it('a revise_proposal after the proposal appends its operations and takes its plan', async () => {
    const m = await metricsPromise;
    const first = [{ op: 'add_container', as: '$a', name: 'A' }];
    const fix = [{ op: 'create_marking', as: '$b' }];
    const log = [
      entry(
        'c2s',
        call(1, 'propose_changes', { title: 'T', description: 'D', operations: first }),
        0,
      ),
      entry(
        's2c',
        reply(1, {
          proposal: { ref: 'mapping://p/p/1' },
          issues: {
            new: [{ annotation: 'a', issues: [{ code: 'component-overflow' }] }],
          },
        }),
        1,
      ),
      entry('c2s', call(2, 'revise_proposal', { operations: fix }), 2),
      entry('s2c', reply(2, { issues: { new: [] } }), 3),
      entry(
        'c2s',
        call(3, 'revise_proposal', { operations: [{ op: 'ignored' }], dryRun: true }),
        4,
      ),
      entry('s2c', reply(3, { issues: { new: [] } }), 5),
    ]
      .map((e) => JSON.stringify(e))
      .join('\n');
    const proposal = m.lastProposal(m.toolCalls(m.parseLog(log)))!;
    expect(proposal.operations).toEqual([...first, ...fix]);
    expect(proposal.revisions).toBe(1);
    expect(m.overflowCount(proposal)).toBe(0);
  });

  it('revisions of a proposal that used operationsFile are kept apart, inline and by file', async () => {
    const m = await metricsPromise;
    const fix = [{ op: 'create_marking', as: '$b' }];
    const log = [
      entry(
        'c2s',
        call(1, 'propose_changes', { title: 'T', operationsFile: 'ops.json' }),
        0,
      ),
      entry('s2c', reply(1, { proposal: { ref: 'mapping://p/p/1' } }), 1),
      entry('c2s', call(2, 'revise_proposal', { operations: fix }), 2),
      entry('s2c', reply(2, { issues: { new: [] } }), 3),
      entry('c2s', call(3, 'revise_proposal', { operationsFile: 'fix.json' }), 4),
      entry('s2c', reply(3, { issues: { new: [] } }), 5),
    ]
      .map((e) => JSON.stringify(e))
      .join('\n');
    const proposal = m.lastProposal(m.toolCalls(m.parseLog(log)))!;
    expect(proposal.operations).toBeNull();
    expect(proposal.operationsFile).toBe('ops.json');
    expect(proposal.revisionOperations).toEqual(fix);
    expect(proposal.revisionFiles).toEqual(['fix.json']);
  });

  it('a request the server sends with the same id is not the answer of a tool call', async () => {
    const m = await metricsPromise;
    const log = [
      entry('c2s', call(3, 'propose_changes', { title: 'T', operations: [] }), 0),
      entry('s2c', { jsonrpc: '2.0', id: 3, method: 'roots/list' }, 1),
      entry('s2c', reply(3, { proposal: { ref: 'mapping://p/p/1' } }), 2),
    ]
      .map((e) => JSON.stringify(e))
      .join('\n');
    const calls = m.toolCalls(m.parseLog(log));
    expect(calls[0]?.answered).toBe(true);
    expect(m.lastProposal(calls)?.ref).toBe('mapping://p/p/1');
  });
});
