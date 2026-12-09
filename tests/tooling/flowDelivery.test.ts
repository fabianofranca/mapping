// @vitest-environment node
// Phase DL4 (stage #4639): `docs/FLOW.md` ("For the owner, in the three chats", "Orchestrator — step by step", "For the tester"),
// `docs/PROCESS.md` ("Workflow") and the `supervisionar-fila` skill ("Diagnosing the queue") carry the terms that `painel.py` prints for an
// integrated delivery and for merge-back. The terms come from a real run of the script (`phases to start:`, `stream out:`, `bring main:`,
// `SM<k>=ok`), never from a regex over its source, as `queueEarlyStartText.test.ts` does.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const SCRIPT = '.agents/skills/implementar-fila/painel/painel.py';
const NOW = '2026-12-09T10:00:00Z';
const TIMEOUT = 30_000;
const NO = 'não';
const FLOW = readFileSync('docs/FLOW.md', 'utf8');
const PROCESS = readFileSync('docs/PROCESS.md', 'utf8');
const SUPERVISOR = readFileSync('.agents/skills/supervisionar-fila/SKILL.md', 'utf8');
const CHANGELOG = readFileSync('changelog/2026-12-09-integrated-delivery.md', 'utf8');

/** The text of a `## <title>` section (up to the next `## `). */
function section(doc: string, title: string): string {
  const lines = doc.split('\n');
  const start = lines.findIndex((l) => l === `## ${title}`);
  if (start < 0) throw new Error(`no section "${title}"`);
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => l.startsWith('## '));
  return (end < 0 ? rest : rest.slice(0, end)).join('\n');
}

/** The text of a `### <title>` subsection (up to the next `## ` or `### `). */
function subsection(doc: string, title: string): string {
  const lines = doc.split('\n');
  const start = lines.findIndex((l) => l === `### ${title}`);
  if (start < 0) throw new Error(`no subsection "${title}"`);
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => l.startsWith('## ') || l.startsWith('### '));
  return (end < 0 ? rest : rest.slice(0, end)).join('\n');
}

/** The first fenced `text` block of a subsection (the frozen session message). */
function template(sub: string): string {
  return sub.match(/```text\n([\s\S]*?)\n```/)?.[1] ?? '';
}

let dir = '';
const run = (...args: string[]): string => {
  const r = spawnSync('python3', [SCRIPT, '--now', NOW, ...args], {
    encoding: 'utf8',
    timeout: TIMEOUT,
  });
  if (r.status !== 0) throw new Error(`exit ${r.status}: ${r.stderr}${r.stdout}`);
  return r.stdout;
};
const lineOf = (text: string, prefix: string): string =>
  text.split('\n').find((l) => l.startsWith(prefix)) ?? '';

const ficha = (toca: string, extra = ''): string =>
  `dep=nenhuma | nivel=impact: low | mcp=${NO} | schema=${NO} | formato=${NO} | toca=${toca} | ${extra}testador=nenhum`;

// What `painel.py` prints in the moments the new FLOW text describes.
const seen = {
  mergeBack: false,
  toStart: '',
  out: '',
  allMerged: '',
  bring: '',
  bringShow: '',
  afterOk: '',
};

beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'flow-delivery-'));
  run('init', dir);
  run('start', dir, '--paralelo', '3', '--phase-slots', '3', '--merge-back');
  const meta = JSON.parse(readFileSync(path.join(dir, 'meta.json'), 'utf8')) as {
    mergeBack?: boolean;
  }[];
  seen.mergeBack = meta[0]?.mergeBack === true;
  // A delivery: A2 is after B1 (a real dependency between workstreams), C is independent, INT is last.
  run(
    'row',
    dir,
    '#7',
    'title=Delivery',
    `plan=${ficha('src/a.ts', 'streams=A:#1,B:#2,C:#3 | fases=A1:#20:high:-,B1:#21:high:-,A2:#22:high:A1+B1,C1:#24:high:-,INT:#23:high:A2+B1+C1 | ')}`,
  );
  run('row', dir, '#7', 'status=em andamento', `started=${NOW}`, 'stage=Fases');
  seen.toStart = lineOf(run('show', dir), 'phases to start:');
  seen.out = lineOf(
    run('stream', dir, '#7', 'B', '--out', 'reason=B failed after the 5th round'),
    'stream out:',
  );
  // Another stage, sharing a counted file with the delivery, reaches `main`.
  run(
    'row',
    dir,
    '#3',
    'title=Started',
    `plan=${ficha('src/a.ts', 'fases=P1:#11:high:- | ')}`,
  );
  run('row', dir, '#3', 'status=em andamento', `started=${NOW}`, 'stage=Fases');
  run(
    'row',
    dir,
    '#9',
    'title=Merged',
    `plan=${ficha('src/a.ts', 'fases=P1:#12:high:- | ')}`,
    'status=concluída',
  );
  seen.bring = lineOf(run('merged', dir, '#9'), 'bring main:');
  seen.bringShow = lineOf(run('show', dir), 'bring main:');
  seen.afterOk = lineOf(run('phase', dir, '#3', 'SM1=ok'), 'phases to start:');
}, TIMEOUT);

afterAll(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
});

describe('what painel.py prints (the terms below are not vacuous)', () => {
  it('prints the terms the FLOW text names', () => {
    expect(seen.mergeBack).toBe(true);
    expect(seen.toStart).toBe('phases to start: #7 A1, B1, C1');
    expect(seen.out).toBe('stream out: #7 B (+A: after B1)');
    expect(seen.bring).toMatch(/^bring main: /);
    expect(seen.bringShow).toBe(seen.bring);
    expect(seen.afterOk).toContain('#3 P1');
  });
});

describe('docs/FLOW.md "Orchestrator — step by step": Integrated delivery', () => {
  const orchestrator = section(FLOW, 'Orchestrator — step by step');
  const sub = subsection(FLOW, 'Integrated delivery');

  it('is a subsection of the orchestrator section', () => {
    expect(orchestrator).toContain('### Integrated delivery');
    expect(orchestrator).toContain('### Provisional format version');
  });

  it('names the unit, the ficha field, the workstream phase codes, INT and the size limit', () => {
    for (const term of [
      '`streams=<letter>:#<issue>,…`',
      '`streams=A:#4557,B:#4150`',
      'one `epic/<name>`',
      'integration branch',
      '`<letter><n>`',
      '`INT`',
      'the integration phase',
      '`**After:**`',
      'never a hold on the whole delivery',
      'at most 6 workstreams and 16 phases',
      '`painel.py phase-plan --streams',
      'splits',
    ]) {
      expect(sub, term).toContain(term);
    }
  });

  it('says one phase per workstream, what `phases to start:` and `all merged` print and that overlaps inside hold nothing', () => {
    for (const term of [
      'one phase per active workstream',
      '`phase-slots=`',
      '`phases to start:`',
      '`all merged`',
      'item 6 of "For the phase session"',
      'continuous merge-back',
      'never hold anything',
    ]) {
      expect(sub, term).toContain(term);
    }
    expect(seen.toStart).toContain('A1, B1, C1');
  });

  it('says one bump per format, schema and MCP, and the full gates of INT', () => {
    for (const term of [
      'one bump phase',
      'format, schema and MCP',
      'npm run test:e2e',
      '`INT`',
    ]) {
      expect(sub, term).toContain(term);
    }
  });

  it('describes the integration round of decision 24: the union of the scripts per workstream', () => {
    for (const term of [
      'integration round',
      '**Testador**',
      '`A: R111; B: R97, R108`',
      'up to 200 steps without R0',
      '`round-guide.mjs --grupos`',
      'up to 5 groups',
      'full round in blocks',
      '`testador=actions`',
      '`tester-api.yml`',
      '"Retest together"',
      'up to 5 rounds',
    ]) {
      expect(sub, term).toContain(term);
    }
  });

  it('says when a workstream leaves (decision 10) and the command exactly as painel.py prints it (decision 11)', () => {
    for (const term of [
      'A workstream leaves',
      '5th fix round',
      'data loss',
      '`mapping.json` integrity',
      'security',
      '`tirar #<issue>`',
      'belongs to no single workstream',
      '`painel.py stream <folder> \'#n\' <letter> --out reason="…"`',
      '`apply`',
      '`out`',
      '`streamsOut`',
      'rule 1 of the queue',
    ]) {
      expect(sub, term).toContain(term);
    }
    expect(seen.out).toMatch(/^stream out: #7 [A-H] \(\+[A-H]: after [A-H]\d+\)$/);
    expect(sub).toContain('`stream out: #n A (+C: after A2)`');
  });

  it('says what happens to the revert and to the issue that leaves (decisions 12 and 13)', () => {
    for (const term of [
      '"Workstream out (revert)"',
      '"Retest together"',
      'not a new fix round',
      "reopens the out workstream's issue",
      '`Origem: etapa #<delivery>`',
      '`replace_parent=true`',
      '`**Depende de:** #<delivery>`',
      '`ready`',
      '`take`',
    ]) {
      expect(sub, term).toContain(term);
    }
  });

  it('says what holds between deliveries: `--merge-back`, `bring main:` and the SM<k> before the next session', () => {
    for (const term of [
      'start <folder> --merge-back`',
      '`--file-hold`',
      'bring main:',
      '"Main before a session (merge-back)"',
      '`schema com #N`',
      'exclusive',
    ]) {
      expect(sub, term).toContain(term);
    }
  });

  it('the orchestrator step runs the merge-back check next to the hook one', () => {
    expect(orchestrator).toContain('Main before a session (merge-back)');
    expect(orchestrator).toContain('Integrated delivery');
  });
});

describe('docs/FLOW.md "Orchestrator — step by step": Provisional format version', () => {
  const sub = subsection(FLOW, 'Provisional format version');

  it('says provisional at the start, renumbered at the closing, what it changes and the named constant', () => {
    for (const term of [
      '`formato=`',
      '`spec`',
      '`component`',
      '`proposal`',
      '`comment`',
      '`signature`',
      '`icons`',
      'provisional',
      'next free version of each family it raises on `origin/main`',
      'git merge origin/main',
      'greater than or equal',
      'next free one',
      'current-version constant and accepted list',
      'named constant',
      'version rows and headings',
      'the messages, the fixtures',
      'current format version is N',
      '`tests/tooling/agentDocs.test.ts`',
      'rule 3 of `implementar-fila`',
      '`PROPOSAL_STYLES_FORMAT_VERSION = 18`',
      '`formatVersion >= 35`',
      'family plus "provisional"',
      'The schema is not provisional',
    ]) {
      expect(sub, term).toContain(term);
    }
  });
});

describe('docs/FLOW.md "For the tester": merge-back and workstream out', () => {
  const tester = section(FLOW, 'For the tester');

  it('the early start block stays and both new blocks follow the hook-sync block under "For the tester"', () => {
    const early = tester.indexOf('### Main before the tester (early start)');
    const hook = tester.indexOf('### Main before a session (hook files)');
    const back = tester.indexOf('### Main before a session (merge-back)');
    const out = tester.indexOf('### Workstream out (revert)');
    expect(early).toBeGreaterThan(0);
    expect(hook).toBeGreaterThan(early);
    expect(back).toBeGreaterThan(hook);
    expect(out).toBeGreaterThan(back);
  });

  describe('Main before a session (merge-back)', () => {
    const sub = subsection(FLOW, 'Main before a session (merge-back)');
    const block = template(sub);

    it('is the same shape as the hook-sync SM<k> block: Sonnet medium on the epic, no review, never plan', () => {
      expect(sub).toMatch(/Sonnet/);
      expect(sub).toMatch(/`effort` `medium`/);
      expect(sub).toContain('`source_revision` = `epic/<name>`');
      expect(sub).toMatch(/no `\/code-review` item/);
      expect(sub).toMatch(/never `permission_mode: plan`/);
      expect(sub).toContain('`SM<k> — main com #S (#<stage>)`');
      expect(sub).toContain('reason `main com #S`');
    });

    it('says when it runs: `bring main:` of painel.py, `--merge-back`, nothing before the next session, a running session is never interrupted', () => {
      for (const term of [
        '`bring main:`',
        'start <folder> --merge-back`',
        '`mainSync`',
        '`phases to start:`',
        'never interrupted',
        'closing already brings `main` in',
      ]) {
        expect(sub, term).toContain(term);
      }
      expect(seen.bring).toMatch(/^bring main: #\d+ \(#9\)(; #\d+ \(#9\))*$/);
      expect(sub).toContain('`bring main: #E (#S, #T); …`');
    });

    it('the message has the fixed lines and ends with the coordinator', () => {
      expect(block.length).toBeGreaterThan(0);
      for (const line of [
        'Você é o agente da sincronização SM<k> — main com #S da etapa #<etapa>',
        'Branch `sync/<name>-sm<k>`',
        'Already up to date',
        'git merge origin/main',
        'never rebase',
        'keeping both deliveries',
        'product decision',
        'item 8 of "For the phase session"',
        'npm run lint && npm run typecheck && npm test && npm run build',
        'title "SM<k> — main com #S"',
        'body starting with "Parte de #<etapa>"',
        'the conflicting files and how each was resolved',
        'items 3 (context), 5 to 7 and 9 of "For the phase session"',
        'Notice: `Sincronização SM<k> pronta: <PR>; conflitos: <k> (<files>|nenhum)',
      ]) {
        expect(block, line).toContain(line);
      }
      expect(block.trimEnd().split('\n').pop()).toBe(
        'Coordenador: `<id da sessão do orquestrador>`',
      );
    });

    it('stage #4639 defect inherited from DL3: SM<k>=ok moves all of mainSync, so the message rereads `bring main:` first and `ok` waits for all of it', () => {
      // painel.py moves the whole `mainSync` into `mainSeen` at `SM<k>=ok`, an issue merged after the session began included.
      expect(seen.afterOk).toContain('#3 P1');
      for (const term of [
        'git fetch origin main',
        'merged after you began',
        '`incluídas:',
      ]) {
        expect(block, term).toContain(term);
      }
      for (const term of [
        'rereads `bring main:`',
        "before `phase '#<stage>' SM<k>=ok`",
        'only with every issue it lists',
        '`incluídas:`',
        '`SM<k+1>`',
        'moves all of `mainSync`',
      ]) {
        expect(sub, term).toContain(term);
      }
    });
  });

  describe('review fixes (/code-review high)', () => {
    const back = subsection(FLOW, 'Main before a session (merge-back)');
    const out = subsection(FLOW, 'Workstream out (revert)');

    it('the merge-back message rechecks `origin/main` before the gates, while the PR is not yet open', () => {
      const block = template(back);
      const fetch = block.indexOf('git fetch origin main` again');
      expect(fetch).toBeGreaterThan(0);
      expect(fetch).toBeLessThan(block.indexOf('npm run lint'));
      expect(fetch).toBeLessThan(block.indexOf('4. PR with base'));
    });

    it('a missing issue keeps `SM<k>` open and both `ok` are recorded together, never `ok` for the first alone', () => {
      expect(back).toContain('keeps `SM<k>` open');
      expect(back).toContain("`phase '#<stage>' SM<k>=ok SM<k+1>=ok`");
      expect(out).toContain('keeps `SM<k>` open');
      expect(out).toContain('records both `ok` together');
    });

    it('the revert message tells how to see a PR is already reverted', () => {
      expect(template(out)).toContain('This reverts commit <sha>');
    });

    it('the workstream letters are `A` to `H`, with no stray exception', () => {
      expect(subsection(FLOW, 'Integrated delivery')).toContain(
        'letters `A` to `H`, one per issue',
      );
      expect(FLOW).not.toContain('except `I`');
    });
  });

  describe('Workstream out (revert)', () => {
    const sub = subsection(FLOW, 'Workstream out (revert)');
    const block = template(sub);

    it('says who creates it and when: the coordinator after `stream … --out`, Sonnet medium on the epic', () => {
      for (const term of [
        '`stream … --out`',
        '`stream out:`',
        'SM<k>',
        'Sonnet',
        '`effort` `medium`',
        '`source_revision` = `epic/<name>`',
        'no `/code-review` item',
        'never `permission_mode: plan`',
        '`SM<k> — workstream out (#<stage>)`',
      ]) {
        expect(sub, term).toContain(term);
      }
    });

    it('the message reverts the merge commits of the out phases, newest first, keeps the other workstreams, runs the gates and lists the reverted files', () => {
      expect(block.length).toBeGreaterThan(0);
      for (const line of [
        'Você é o agente da sincronização SM<k> — workstream out da etapa #<etapa>',
        'git revert -m 1',
        'newest first',
        'never rebase or force-push',
        'the other workstreams',
        'already reverted',
        'npm run lint && npm run typecheck && npm test && npm run build',
        'title "SM<k> — workstream out"',
        'body starting with "Parte de #<etapa>"',
        'items 3 (context), 5 to 7 and 9 of "For the phase session"',
        'Notice: `Workstream out SM<k> pronto: <PR>; revertidos: <k> (<files>)',
      ]) {
        expect(block, line).toContain(line);
      }
      expect(block.trimEnd().split('\n').pop()).toBe(
        'Coordenador: `<id da sessão do orquestrador>`',
      );
    });

    it('after the notice the coordinator records the out workstream, archives, and retests the scripts that cite a reverted file together', () => {
      for (const term of [
        "`phase '#<stage>' SM<k>=ok`",
        'not listed in `bring main:`',
        '`SM<k+1>`',
        '"Retest together"',
        'cite a reverted file',
        'not a new fix round',
      ]) {
        expect(sub, term).toContain(term);
      }
    });
  });
});

describe('docs/FLOW.md "For the owner, in the three chats"', () => {
  it('says in the detailing paragraph that issues become one integrated delivery, with the picker labels', () => {
    const owner = section(FLOW, 'For the owner, in the three chats');
    for (const term of [
      '`Entrega integrada (Recomendado)`',
      '`Etapas separadas`',
      'integrated delivery',
      '"Integrated delivery"',
    ]) {
      expect(owner, term).toContain(term);
    }
  });
});

describe('docs/PROCESS.md "Workflow"', () => {
  it('stays at most 26,000 bytes', () => {
    expect(Buffer.byteLength(PROCESS, 'utf8')).toBeLessThanOrEqual(26_000);
  });

  it('points "Detailing a stage" and "Automated flow" to the FLOW integrated delivery', () => {
    const workflow = section(PROCESS, 'Workflow');
    const detailing =
      workflow.split('\n').find((l) => l.includes('**Detailing a stage:**')) ?? '';
    const flow = workflow.split('\n').find((l) => l.includes('**Automated flow**')) ?? '';
    expect(detailing).toContain('"Integrated delivery"');
    expect(flow).toContain('Integrated delivery');
    expect(flow).toContain('merge-back');
  });
});

describe('supervisionar-fila "Diagnosing the queue"', () => {
  it('the file-hold bullet covers merge-back mode: `bring main:` and no file hold to diagnose', () => {
    const diag = section(SUPERVISOR, 'Diagnosing the queue');
    const bullet = diag.split('\n').find((l) => l.includes('`arquivo X com #N`')) ?? '';
    for (const term of [
      '--merge-back`',
      'bring main:',
      'no file hold',
      '`meta.mergeBack`',
    ]) {
      expect(bullet, term).toContain(term);
    }
  });
});

describe('changelog', () => {
  it('has the DL4 item', () => {
    expect(CHANGELOG).toMatch(/- DL4 \(#4647\):/);
  });
});
