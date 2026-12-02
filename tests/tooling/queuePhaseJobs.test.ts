// @vitest-environment node
// Phase PP3 (stage #3536, decision 10): `jobs` derives one `phase` job per plan phase that is `open` or starts now (decision 7),
// and `reconcile` of a `phase` event moves the row on only when every plan phase is `ok`.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = '.claude/skills/implementar-fila/painel/painel.py';
const NOW = '2026-12-02T10:00:00Z';
const TIMEOUT = 30_000;
const NA = 'n' + '\u00e3' + 'o';
const STARTED = 'em andamento';

type JsonObj = Record<string, unknown>;

let root = '';
let store = '';

function runPainel(...args: string[]) {
  return spawnSync('python3', [SCRIPT, '--now', NOW, ...args], {
    encoding: 'utf8',
    timeout: TIMEOUT,
  });
}

function writeJson(filePath: string, data: unknown) {
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, JSON.stringify(data, null, 2) + '\n', 'utf8');
}

function readJson<T = unknown>(filePath: string): T {
  return JSON.parse(readFileSync(filePath, 'utf8')) as T;
}

// P1 first, P2 and P3 after P1, P4 after both: the diamond of decision 3.
const DIAMOND = 'P1:#201:high:-,P2:#202:medium:P1,P3:#203:medium:P1,P4:#204:high:P2+P3';
// A ficha written before this stage: no fourth parts, one phase at a time.
const OLD_FICHA = 'P1:#201:high,P2:#202:medium,P3:#203:medium';

function makeRow(fases: string, phases: string, extra: JsonObj = {}): JsonObj {
  const plan = [
    'dep=nenhuma',
    'nivel=impact: medium',
    `mcp=${NA}`,
    `schema=${NA}`,
    `formato=${NA}`,
    'epico=epic/alpha',
    `fases=${fases}`,
    'toca=src/a.ts',
    'testador=R1 ; visual=nenhuma ; fast low',
  ].join(' | ');
  return {
    order: 1,
    issue: '#101',
    title: 'Stage 101',
    kind: 'etapa',
    step: '',
    status: STARTED,
    pr: '',
    started: NOW,
    ended: '',
    phases,
    phasesTotal: 0,
    phasesDone: 0,
    stage: 'Fases',
    plan,
    child: '',
    childAt: '',
    ciWait: '',
    ciWaitAt: '',
    wait: '',
    sessions: '',
    hold: '',
    exclusive: '',
    cedo: '',
    toolPin: '',
    ...extra,
  };
}

function writeState(queue: JsonObj[], metaOverrides: JsonObj = {}) {
  writeJson(path.join(store, 'state', 'queue.json'), queue);
  writeJson(path.join(store, 'state', 'meta.json'), [
    {
      runStart: NOW,
      waitingSince: '',
      updatedAt: NOW,
      current: '',
      paralelo: 4,
      merged: [],
      ...metaOverrides,
    },
  ]);
}

/** The `jobs --write` ids of kind `phase`, in output order. */
function phaseJobs(): string[] {
  const r = runPainel('jobs', store, '--write');
  expect(r.status, r.stderr + r.stdout).toBe(0);
  return r.stdout
    .split('\n')
    .map((l) => l.split(' ')[0] ?? '')
    .filter((id) => /-phase-/u.test(id));
}

function jobEvent(name: string, job: string, pr: number) {
  writeJson(path.join(store, 'events', 'inbox', name), {
    v: 1,
    type: 'job_result',
    job,
    tool: 'tool-a',
    runner: 'r1',
    attempt: 1,
    outcome: 'done',
    pr,
    at: NOW,
  });
}

function queueRow(issue: string): JsonObj {
  const r = readJson<JsonObj[]>(path.join(store, 'state', 'queue.json')).find(
    (x) => x.issue === issue,
  );
  if (!r) throw new Error(`${issue} is not in the queue`);
  return r;
}

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'mapping-pp3-'));
  store = path.join(root, 'store');
  expect(runPainel('init-store', store).status).toBe(0);
  const qPath = path.join(store, 'config', 'queue.json');
  writeJson(qPath, { ...readJson<JsonObj>(qPath), job_board: 'on' });
});

afterEach(() => {
  if (root) rmSync(root, { recursive: true, force: true });
});

describe('PP3: jobs derives one phase job per startable phase (decision 10 of #3536)', () => {
  it('derives every phase that starts now, with the ids <issue>-phase-<code>', () => {
    writeState([makeRow(DIAMOND, 'P1:ok|P2:todo|P3:todo|P4:todo')]);
    expect(phaseJobs()).toEqual(['101-phase-P2', '101-phase-P3']);
    const job = readJson<JsonObj>(path.join(store, 'jobs', '101-phase-P3.json'));
    expect(job).toMatchObject({
      kind: 'phase',
      issue: '#101',
      code: 'P3',
      effort: 'medium',
    });
    expect(job.inputs).toEqual({ sub_issue: '#203' });
  });

  it('derives the open phase and the one that starts now, never one whose After is not ok', () => {
    writeState([makeRow(DIAMOND, 'P1:ok|P2:open|P3:todo|P4:todo')]);
    expect(phaseJobs()).toEqual(['101-phase-P2', '101-phase-P3']);
    writeState([makeRow(DIAMOND, 'P1:ok|P2:ok|P3:open|P4:todo')]);
    expect(phaseJobs()).toEqual(['101-phase-P3']);
    writeState([makeRow(DIAMOND, 'P1:ok|P2:ok|P3:ok|P4:todo')]);
    expect(phaseJobs()).toEqual(['101-phase-P4']);
  });

  it('the stage phase slots limit what starts now, never what is already open', () => {
    writeState([makeRow(DIAMOND, 'P1:ok|P2:todo|P3:todo|P4:todo')], { phaseSlots: 1 });
    expect(phaseJobs()).toEqual(['101-phase-P2']);
    writeState([makeRow(DIAMOND, 'P1:ok|P2:open|P3:open|P4:todo')], { phaseSlots: 1 });
    expect(phaseJobs()).toEqual(['101-phase-P2', '101-phase-P3']);
  });

  it('a ficha without fourth parts derives one phase, as today', () => {
    writeState([makeRow(OLD_FICHA, 'P1:ok|P2:todo|P3:todo')]);
    expect(phaseJobs()).toEqual(['101-phase-P2']);
    writeState([makeRow(OLD_FICHA, 'P1:ok|P2:open|P3:todo')]);
    expect(phaseJobs()).toEqual(['101-phase-P2']);
    writeState([makeRow(OLD_FICHA, '')]);
    expect(phaseJobs()).toEqual(['101-phase-P1']);
  });

  it('an open SM<k> holds the new phases of its row; the open ones keep their jobs', () => {
    writeState([makeRow(DIAMOND, 'P1:ok|P2:open|P3:todo|P4:todo|SM1:open')]);
    expect(phaseJobs()).toEqual(['101-phase-P2']);
  });

  it('a phase with a live lease keeps its job when the queue phase slots fill up before it is opened', () => {
    const rows = [
      makeRow(DIAMOND, 'P1:ok|P2:todo|P3:todo|P4:todo'),
      makeRow(DIAMOND, 'P1:open|P2:todo|P3:todo|P4:todo', { order: 2, issue: '#102' }),
    ];
    writeState(rows, { paralelo: 1, phaseSlots: 1 });
    expect(phaseJobs()).toEqual(['102-phase-P1']);
    writeJson(path.join(store, 'leases', '101-phase-P2.json'), {
      v: 1,
      job: '101-phase-P2',
      tool: 'tool-a',
      runner: 'r1',
      attempt: 1,
      claimed_at: '2026-12-02T09:50:00Z',
      heartbeat_at: '2026-12-02T09:55:00Z',
      expires_at: '2026-12-02T11:00:00Z',
    });
    expect(phaseJobs()).toEqual(['101-phase-P2', '102-phase-P1']);
  });

  it('a row that is not em andamento in Fases derives no phase job', () => {
    writeState([
      makeRow(DIAMOND, 'P1:ok|P2:todo|P3:todo|P4:todo', { stage: 'Testador' }),
    ]);
    expect(phaseJobs()).toEqual([]);
  });
});

describe('PP3: reconcile of a phase event moves the row only when every plan phase is ok', () => {
  it('keeps the row in Fases until the last plan phase is merged, then moves it on', () => {
    writeState([makeRow(DIAMOND, 'P1:ok|P2:open|P3:open|P4:todo')]);
    expect(phaseJobs()).toEqual(['101-phase-P2', '101-phase-P3']);

    jobEvent('20261202T100100Z-tool-a-101-phase-P2.json', '101-phase-P2', 512);
    expect(runPainel('reconcile', store).status).toBe(0);
    expect(queueRow('#101').stage).toBe('Fases');
    expect(queueRow('#101').phases).toBe('P1:ok|P2:ok|P3:open|P4:todo');
    expect(phaseJobs()).toEqual(['101-phase-P3']);

    jobEvent('20261202T100200Z-tool-a-101-phase-P3.json', '101-phase-P3', 513);
    expect(runPainel('reconcile', store).status).toBe(0);
    expect(queueRow('#101').stage).toBe('Fases');
    expect(phaseJobs()).toEqual(['101-phase-P4']);

    jobEvent('20261202T100300Z-tool-a-101-phase-P4.json', '101-phase-P4', 514);
    expect(runPainel('reconcile', store).status).toBe(0);
    expect(queueRow('#101').stage).toBe('Testador');
    expect(phaseJobs()).toEqual([]);
  });
});
