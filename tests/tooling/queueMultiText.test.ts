// @vitest-environment node
// Phase MQ6 (stage #4476, issue #4549): `implementar-fila/SKILL.md` carries the multi-queue rules (the key and the lock,
// entry by `take`, renewal, `drop`, and the slot rules over every queue) without growing in lines (decision 30). The CLI
// terms come from a real run of `painel.py` on a temporary store (`queue-add`, `queues`, `lock`, `take`, `renew`, `drop`,
// `reservations`, `show`), never from a regex over its source, as `queueEarlyStartText.test.ts` does.
import { execFileSync } from 'node:child_process';
import { painel } from '../support/painel';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const SKILL = readFileSync('.agents/skills/implementar-fila/SKILL.md', 'utf8');
const TIMEOUT = 30_000;

/** The text of a `## <title>` section (up to the next `## `). */
function section(doc: string, title: string): string {
  const lines = doc.split('\n');
  const start = lines.findIndex((l) => l === `## ${title}`);
  if (start < 0) throw new Error(`no section "${title}"`);
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => l.startsWith('## '));
  return (end < 0 ? rest : rest.slice(0, end)).join('\n');
}

/** The first line of a text that starts with the prefix. */
const lineStarting = (text: string, prefix: string): string => {
  const line = text.split('\n').find((l) => l.startsWith(prefix));
  if (line === undefined) throw new Error(`no line starting with "${prefix}"`);
  return line;
};

/** The marker a `painel.py` output line opens with: the words before the first colon (`reserved:`). */
const marker = (output: string, prefix: string): string => {
  const line = output.split('\n').find((l) => l.startsWith(prefix));
  const found = /^([a-z ]+:)/.exec(line ?? '')?.[1];
  if (found === undefined) throw new Error(`no "${prefix}" line in:\n${output}`);
  return found;
};

let root = '';
let now = '2026-12-07T10:00:00Z';
const out = (cwd: string | undefined, ...args: string[]): string => {
  const res = painel(['--now', now, ...args], { cwd });
  return `${res.out}${res.err}`;
};
const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', timeout: TIMEOUT });

/** The terms of the real run, by command. */
const terms: Record<string, string> = {};

beforeAll(() => {
  root = mkdtempSync(path.join(tmpdir(), 'mapping-mq6-'));
  const bare = path.join(root, 'origin.git');
  const seed = path.join(root, 'seed');
  execFileSync('git', ['-c', 'init.defaultBranch=main', 'init', '--bare', bare]);
  execFileSync('git', ['-c', 'init.defaultBranch=main', 'init', seed]);
  for (const dir of [seed]) {
    git(dir, 'config', 'user.name', 'Test Agent');
    git(dir, 'config', 'user.email', 'test@example.com');
  }
  git(seed, 'remote', 'add', 'origin', bare);
  out(undefined, 'init-store', seed);
  const cfg = path.join(seed, 'config', 'queue.json');
  const queueCfg = JSON.parse(readFileSync(cfg, 'utf8')) as Record<string, unknown>;
  queueCfg.stage_reservation_ttl_hours = 1;
  writeFileSync(cfg, `${JSON.stringify(queueCfg, null, 2)}\n`);
  const added = out(undefined, 'queue-add', seed, '--owner', 'maria', '--label', 'maria');
  terms['queue-add'] = marker(added, 'queue added:');
  const key = /^queue added: (q-[0-9a-f]{8}) /m.exec(added)?.[1] ?? '';
  git(seed, 'add', '.');
  git(seed, 'commit', '-m', 'store');
  git(seed, 'push', '-u', 'origin', 'main');
  const cloneA = path.join(root, 'a');
  const cloneB = path.join(root, 'b');
  for (const dir of [cloneA, cloneB]) {
    execFileSync('git', ['clone', '--branch', 'main', bare, dir]);
    git(dir, 'config', 'user.name', 'Test Agent');
    git(dir, 'config', 'user.email', 'test@example.com');
  }
  const stateA = path.join(cloneA, 'state');
  const stateB = path.join(cloneB, 'queues', key, 'state');
  const push = (dir: string, message: string): void => {
    git(dir, 'add', '-A');
    git(dir, 'commit', '-m', message);
    git(dir, 'push', 'origin', 'main');
  };

  // queues: the registry lines, the login filter, the holder filter and the key filter
  terms.queues = marker(out(undefined, 'queues', cloneA, '--login', 'maria'), 'folder:');
  terms.noQueue =
    /^no queue/.exec(out(undefined, 'queues', cloneA, '--holder', 'nobody'))?.[0] ?? '';
  expect(out(undefined, 'queues', cloneA, '--key', 'nonexistent')).toContain('no queue');

  // lock: acquire, refuse, wrong login, release
  const lock = (session: string, ...more: string[]): string =>
    out(undefined, 'lock', cloneA, '--queue', 'default', '--session', session, ...more);
  terms.lock = marker(lock('s1', '--login', 'fabianofranca'), 'lock:');
  terms.locked = marker(lock('s2', '--login', 'fabianofranca'), 'locked:');
  terms.notYours = marker(
    out(
      undefined,
      'lock',
      cloneA,
      '--queue',
      key,
      '--session',
      's2',
      '--login',
      'fabianofranca',
    ),
    'not your queue:',
  );
  expect(lock('s3', '--login', 'fabianofranca', '--previous', 's1')).toContain(
    'held by s3',
  );
  terms.release = marker(lock('s3', '--release'), 'lock released:');

  // take and renew: two rows, one of them lost to the other queue after its reservation expired
  const NO = 'n\u00e3o';
  const planShared = `dep=nenhuma | nivel=impact: medium | mcp=${NO} | schema=${NO} | formato=${NO} | toca=src/model/shared.ts | fases=F1:#101:medium`;
  terms.reserved = marker(
    out(undefined, 'take', stateA, '#3', '#4', '--session', 's3'),
    'reserved:',
  );
  out(undefined, 'row', stateA, '#3', 'title=Three', 'kind=etapa', `plan=${planShared}`);
  out(undefined, 'row', stateA, '#4', 'title=Four', 'kind=etapa', `plan=${planShared}`);
  push(cloneA, 'rows 3 and 4');
  now = '2026-12-07T10:30:00Z';
  terms.renewed = marker(out(undefined, 'renew', stateA), 'renewed:');
  git(cloneB, 'pull', '--rebase', 'origin', 'main');
  now = '2026-12-07T12:00:00Z';
  out(undefined, 'take', stateB, '#3', '--session', 'm1');
  // Start #3 in guest queue B on the same file so queue A sees a real cross-queue slot conflict and `other queues:`
  out(
    undefined,
    'row',
    stateB,
    '#3',
    'title=Three',
    'kind=etapa',
    'status=em andamento',
    'started=now',
    `plan=${planShared}`,
  );
  // Guest-queue guards: exclusive=sim and pin are refused in guest queue B
  const exclRefused = out(undefined, 'row', stateB, '#3', 'exclusive=sim');
  terms.exclusiveRefused = /(exclusive: [^\n]+)/.exec(exclRefused)?.[1]?.trim() ?? '';
  const pinRaw = painel(['--now', now, 'pin', stateB, '#3', 'codex']);
  const pinRefused = { status: pinRaw.code, stdout: pinRaw.out, stderr: pinRaw.err };
  expect(pinRefused.status).toBe(2);
  push(cloneB, 'start #3 in guest queue');
  // Started-stage drop is refused
  const dropStarted = out(undefined, 'drop', stateB, '#3');
  expect(dropStarted).toContain('started');
  git(cloneA, 'pull', '--rebase', 'origin', 'main');
  terms.taken = marker(out(undefined, 'take', stateA, '#3', '--session', 's3'), 'taken:');
  now = '2026-12-07T12:30:00Z';
  terms.lost = marker(out(undefined, 'renew', stateA), 'lost:');

  // `drop` of a not-started stage, and a row written before the rule, with no reservation
  out(undefined, 'take', stateA, '#5', '--session', 's3');
  terms.dropped = marker(out(undefined, 'drop', stateA, '#5'), 'dropped:');
  out(undefined, 'start', stateA, '--paralelo', '2');
  const queueFile = path.join(stateA, 'queue.json');
  const rows = JSON.parse(readFileSync(queueFile, 'utf8')) as Record<string, unknown>[];
  rows.push({ ...rows[0], issue: '#6', title: 'Six', order: rows.length + 1 });
  writeFileSync(queueFile, `${JSON.stringify(rows, null, 2)}\n`);
  expect(out(undefined, 'reservations', cloneA)).toContain('#4 queue default');
  const shown = out(undefined, 'show', stateA);
  terms.showQueue = marker(shown, 'queue:');
  terms.showLock = marker(shown, 'lock:');
  terms.otherQueues = marker(shown, 'other queues:');
  terms.reservationsLine = marker(shown, 'reservations:');
  terms.without = marker(shown, 'without reservation:');
  expect(shown).toContain('other queues: maria 1 started (#3)');
  const vagasLine = lineStarting(shown, 'vagas:');
  terms.queueSuffix = /( \(queue )maria\)/.exec(vagasLine)?.[1] ?? '';
}, TIMEOUT * 4);

afterAll(() => {
  if (root) rmSync(root, { recursive: true, force: true });
});

describe('the terms of a real `painel.py` run are the ones the skill uses', () => {
  it('every marker the commands print is written in the skill, in backticks', () => {
    for (const [name, term] of [
      ['queue-add', terms['queue-add']],
      ['queues', terms.queues],
      ['lock', terms.lock],
      ['showLock', terms.showLock],
      ['locked', terms.locked],
      ['notYours', terms.notYours],
      ['release', terms.release],
      ['reserved', terms.reserved],
      ['taken', terms.taken],
      ['renewed', terms.renewed],
      ['lost', terms.lost],
      ['dropped', terms.dropped],
      ['showQueue', terms.showQueue],
      ['otherQueues', terms.otherQueues],
      ['reservationsLine', terms.reservationsLine],
      ['without', terms.without],
      ['exclusiveRefused', terms.exclusiveRefused],
      ['queueSuffix', terms.queueSuffix],
    ] as const) {
      expect(term, `a term of the run is missing: ${name}`).toBeTruthy();
      expect(SKILL, `${name}: ${term}`).toContain(`\`${term}`);
    }
    expect(terms.noQueue).toBe('no queue');
    expect(SKILL).toContain(`\`${terms.noQueue} for <login>\``);
  });
});

describe('multi-queue rules of the implementar-fila skill (MQ6, #4549)', () => {
  it('"Arguments": `fila=<key>` and `MAPPING_QUEUE` pick the queue, `#n ...` is the explicit entry (a `take` of each), and without it the queue starts empty', () => {
    const args = section(SKILL, 'Arguments');
    expect(lineStarting(args, '`/implementar-fila')).toContain('[fila=<key>]');
    const entry = lineStarting(args, '- `#n ...`:');
    for (const term of [
      'explicit entry',
      '`take`',
      'starts empty',
      '`fila=<key>`',
      '`MAPPING_QUEUE`',
    ]) {
      expect(entry, term).toContain(term);
    }
    expect(args).not.toContain('Without the list, all the `ready` ones');
  });

  it('"1. Start": the queue resolution, then the lock replaces the session list, with the `free` line shown once', () => {
    const start = section(SKILL, '1. Start');
    const step = lineStarting(start, '2. ');
    for (const term of [
      '`fila=<key>`',
      '`MAPPING_QUEUE`',
      '`queues <store> --holder <id>`',
      '`retomar`',
      '`queues <store> --login <login>`',
      '`gh api user --jq .login`',
      'no queue for',
      '`painel.py lock <store> --queue <key> --session <id> --login <login>`',
      '`--previous <anterior>`',
      `\`${terms.locked}\``,
      `\`${terms.notYours}\``,
      'one line to the owner',
      '`free`',
      'once',
      'not a password',
    ]) {
      expect(step, term).toContain(term);
    }
    expect(start).not.toContain('`mine: true`');
    expect(start).not.toContain('Another coordinator running?');
  });

  it('"2. Queue": rows enter only through `take`, the listing is information only, and `without reservation:` rows are taken once', () => {
    const queue = section(SKILL, '2. Queue');
    const step = lineStarting(queue, '1. ');
    for (const term of [
      "`painel.py take <folder> '#n' ['#m' …] --session <id>`",
      `\`${terms.reserved}\``,
      `\`${terms.taken}\``,
      'information only',
      `\`${terms.without}\``,
      'the coordinator itself',
      'a `take` before `reentra`',
    ]) {
      expect(step, term).toContain(term);
    }
    expect(step).toMatch(/ficha[^.]*after `reserved:`|after `reserved:`[^.]*ficha/);
  });

  it('"3. Per stage": the dependent fix `bug` is reserved by the queue itself, and the check runs `lock`, `renew` and reports each `lost:`', () => {
    const per = section(SKILL, '3. Per stage');
    const bug =
      per.split('\n').find((l) => l.includes('- panel: the `bug` enters as a row')) ?? '';
    expect(bug).toContain('`painel.py take <folder>');
    expect(bug).toContain('itself');
    expect(bug).toContain('`log`');
    const fallback = per.slice(
      per.indexOf('**Fallback checks:**'),
      per.indexOf('**Red CI on the epic PR**'),
    );
    const check = lineStarting(fallback, '- At every check, ');
    for (const term of [
      '`painel.py lock <store> --queue <key> --session <id> --login <login>`',
      '`painel.py renew <folder>`',
      `\`${terms.locked}\``,
      'stops acting',
      `each \`${terms.lost}\` line`,
      '`notify-owner`',
      '`log`',
    ]) {
      expect(check, term).toContain(term);
    }
    expect(fallback).toContain('- At the check, the **first step** is the context');
    expect(per).toContain('7. **Between stages:**');
    const between = lineStarting(
      per,
      '   - list the `ready` ones and the released fast tracks (`labels=via-rapida`',
    );
    expect(between).toContain('information only');
  });

  it('"Queue changes during the run": the owner\'s own `take`, `drop` and `free`, a started stage is never dropped, and the exclusive and `pin` limits', () => {
    const changes = section(SKILL, 'Queue changes during the run');
    const commands = lineStarting(changes, "- **Entry by the owner's command**");
    for (const term of [
      '`take #<n> [#<m> …]`',
      '`drop #<n>`',
      '`free`',
      'queue chat',
      'relayed',
      `\`${terms.taken}\``,
      'names the queue that holds the stage',
      'never dropped',
      '#4478',
      '`recusada`',
      'needs a `take`',
    ]) {
      expect(commands, term).toContain(term);
    }
    expect(lineStarting(changes, '- **Exclusive stage**')).toMatch(
      /only the repository owner's queues[^.]*`exclusive=sim`|`exclusive=sim`[^.]*only the repository owner's queues/,
    );
    expect(lineStarting(changes, '- **Pin to the second harness**')).toMatch(
      /only in the default queue/,
    );
    expect(changes).toContain('information only');
  });

  it('"Supervisor requests": only the default queue receives `SUP-<n>`', () => {
    const sup = section(SKILL, 'Supervisor requests');
    expect(sup).toMatch(
      /only the default queue[^\n]*`SUP-<n>`|`SUP-<n>`[^\n]*only to the default queue/,
    );
  });

  it('"Merge": the queue owner approves, and `mesclar=auto` is per queue', () => {
    const merge = section(SKILL, 'Merge');
    expect(merge).toMatch(/queue owner[^\n]*approv/);
    expect(merge).toMatch(/`mesclar=auto`[^\n]*per queue|per queue[^\n]*`mesclar=auto`/);
  });

  it('"Parallel": other queues\' started stages hold candidates but take no slot, with the accepted race and the `other queues:` line', () => {
    const parallel = section(SKILL, 'Parallel');
    for (const term of [
      '` (queue <label>)`',
      'take no slot',
      'accepted race',
      `\`${terms.otherQueues}`,
    ]) {
      expect(parallel, term).toContain(term);
    }
    expect(parallel).toMatch(/only the reservation is atomic/);
  });

  it('"Panel": the folder of a guest queue, the command lines, README trigger and show markers', () => {
    const panel = section(SKILL, 'Panel');
    expect(panel).toContain('`queues/<key>/state`');
    expect(panel).toContain('`queues` and `reservations`');
    expect(panel).toContain('state` or `queues`');
    expect(panel).toContain('mutate `<folder>`');
    for (const command of [
      'queue-add',
      'queues',
      'lock',
      'take',
      'renew',
      'drop',
      'reservations',
    ]) {
      expect(panel, command).toContain(`painel.py ${command} `);
    }
    const mqLine = lineStarting(panel, 'painel.py queue-add ');
    expect(mqLine).toContain('writes locally');
    expect(mqLine).toContain('(--login <login> [--previous <anterior>] | --release)');
    expect(mqLine).toMatch(/`lock`\/`take`\/`renew`\/`drop`[^#]*push themselves/);
    const showLine = lineStarting(panel, 'painel.py show <folder> ');
    for (const m of [
      terms.showQueue,
      terms.showLock,
      terms.otherQueues,
      terms.reservationsLine,
      terms.without,
    ]) {
      expect(showLine, m).toContain(`\`${m}\``);
    }
  });

  it('"Session switch": the message carries `fila=<key>` of its own queue (including Lineage limit and the spawner request), the call\'s `fila=` is not copied as written, the successor locks with `--previous` and stops on a live lock of another session', () => {
    const sw = section(SKILL, 'Session switch');
    const message = lineStarting(sw, '   - message: **only**');
    expect(message).toContain(
      "retomar anterior=<this session's id> store=<store> fila=<key>",
    );
    expect(message).toMatch(
      /`fila=<key>` is the key of this session's own queue, always written/,
    );
    expect(message).toMatch(/call's own `fila=` is not copied as written/);
    expect(message).toMatch(
      /lock held by a live session other than `anterior` stops without acting, the `locked:` rule/,
    );
    const lineage = lineStarting(sw, '**Lineage limit.**');
    expect(lineage).toContain(
      "`fila=<key>` of this session's own queue after `store=<store>`",
    );
    expect(lineage).toMatch(/legacy Artifact mode[^.]*`fila=<key>`[^.]*left out/);
    expect(lineStarting(sw, '**Through the spawner**')).toContain('`fila=<key>`');
    expect(sw).toContain('`painel.py show <folder>`');
    expect(sw).toContain('`painel.py upgrade <folder>`');
    expect(sw).not.toContain('`painel.py show <store>/state`');
    expect(sw).not.toContain('`painel.py upgrade <store>/state`');
    expect(sw).toContain('`queues <store> --holder <id>`');
    expect(sw).toContain('`--previous <id>`');
  });

  it('"Drain" and "End" push before releasing the lock, and "Resume" / "Late answers" re-acquire the lock', () => {
    const release = '`lock <store> --queue <key> --session <id> --release`';
    const changes = section(SKILL, 'Queue changes during the run');
    const drain = lineStarting(changes, '- **Drain**');
    expect(drain).toContain('`painel.py push <store>`');
    expect(drain).toContain(release);
    expect(drain.indexOf('`painel.py push <store>`')).toBeLessThan(
      drain.indexOf(release),
    );
    const end = lineStarting(section(SKILL, 'End'), '2. Run `painel.py end <folder>`');
    expect(end).toContain('`painel.py push <store>`');
    expect(end).toContain(release);
    expect(end.indexOf('`painel.py push <store>`')).toBeLessThan(end.indexOf(release));
    const pauseResume = lineStarting(changes, '- **Pause**');
    expect(pauseResume).toContain(
      '`painel.py lock <store> --queue <key> --session <id> --login <login>`',
    );
    expect(pauseResume).toContain(`\`${terms.locked}\``);
    const late = lineStarting(section(SKILL, 'End'), '**Late answers, after the End:**');
    expect(late).toContain(
      '`painel.py lock <store> --queue <key> --session <id> --login <login>`',
    );
    expect(late).toContain(`\`${terms.locked}\``);
  });

  it('eligibility comes before `take`, and leftover auto-entry wording is removed', () => {
    const queue = section(SKILL, '2. Queue');
    const step1 = lineStarting(queue, '1. ');
    expect(step1).not.toContain('A named issue that is not open `ready` is left out');
    expect(step1).toMatch(/before `painel\.py take`|eligible[^.]*`painel\.py take`/);
    const changes = section(SKILL, 'Queue changes during the run');
    const newReady = lineStarting(changes, '- **New `ready`.**');
    expect(newReady).toContain('only of the reserved ones not yet in the panel');
    const stopped = lineStarting(changes, '- **An issue that stopped being `ready`**');
    expect(stopped).toContain("`painel.py drop <folder> '#n'`");
    expect(stopped).toContain("only after the owner's `take`");
    const start5 = lineStarting(section(SKILL, '1. Start'), '5. ');
    expect(start5).toContain("only through the owner's `take`");
  });

  it('"Panel" documents the `drop --force` exception to writing only its own folder', () => {
    const panel = section(SKILL, 'Panel');
    const primary = lineStarting(panel, '**Primary store');
    expect(primary).toContain('writes only its own folder');
    expect(primary).toContain('`drop --force`');
    expect(primary).toContain('meta.json');
    expect(primary).toContain('README.md');
    expect(primary).toContain('`without reservation`');
  });

  it('the skill grows by at most the 4 lines of stage #4639 (decision 25 of #4639; was 620 `split` items, decision 30 of #4549)', () => {
    expect(SKILL.split('\n').length).toBeLessThanOrEqual(624);
  });
});
