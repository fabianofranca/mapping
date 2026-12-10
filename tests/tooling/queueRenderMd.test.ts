// @vitest-environment node
// Phase QS2 (stage #3402, issue #3408): Mobile Markdown renderer (`render-md`) for
// `README.md` and Control Tower in `painel.py`, plus `apply` batch exclusion.
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = '.claude/skills/implementar-fila/painel/painel.py';
const NOW = '2026-11-30T12:00:00Z';
const SUBPROCESS_TIMEOUT = 30_000;
const HOLD_PAUSED = 'pausada pelo dono';
const STATUS_DONE = 'concluída';
const CANARY_EVAL = 'em avaliação';

let root = '';

function runPainel(...args: string[]) {
  return spawnSync('python3', [SCRIPT, '--now', NOW, ...args], {
    encoding: 'utf8',
    timeout: SUBPROCESS_TIMEOUT,
  });
}

function runPainelWithInput(input: string, ...args: string[]) {
  return spawnSync('python3', [SCRIPT, '--now', NOW, ...args], {
    encoding: 'utf8',
    input,
    timeout: SUBPROCESS_TIMEOUT,
  });
}

function writeJson(filePath: string, data: unknown) {
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, JSON.stringify(data, null, 2) + '\n', 'utf8');
}

/** Splits a Markdown table line on unescaped `|` characters. */
function splitMarkdownRow(line: string): string[] {
  const trimmed = line.trim();
  expect(trimmed.startsWith('|')).toBe(true);
  expect(trimmed.endsWith('|')).toBe(true);
  const inner = trimmed.slice(1, -1);
  return inner.split(/(?<!\\)\|/u).map((cell) => cell.trim());
}

describe('painel.py render-md (QS2, #3408)', { timeout: SUBPROCESS_TIMEOUT }, () => {
  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'mapping-qs2-'));
  });

  afterEach(() => {
    if (root && existsSync(root)) {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('renders empty initialized state cleanly to stdout when neither --out nor --tower is given', () => {
    const stateDir = path.join(root, 'state');
    mkdirSync(stateDir, { recursive: true });
    const initRes = runPainel('init', stateDir);
    expect(initRes.status).toBe(0);

    const res = runPainel('render-md', stateDir);
    expect(res.status).toBe(0);
    expect(res.stderr).toBe('');

    const md = res.stdout;
    expect(md).toContain('# Development Queue');
    expect(md).toContain('**Status:** —');
    expect(md).toContain('**Slots:** —');
    expect(md).toContain('**Merge mode:** `manual`');
    expect(md).toContain('**Total cost:** —');
    expect(md).toContain('2026-11-30 12:00 UTC');
    expect(md).toContain('2026-11-30 09:00 BRT (UTC-3)');

    // Needs Owner Attention must be omitted when empty.
    expect(md).not.toContain('## Needs Owner Attention');
    expect(md).toContain('## Active & Waiting Queue');
    expect(md).toContain('<details>');
    expect(md).toContain('<summary>Completed (0)</summary>');
    expect(md).toContain('<summary>Rules in Force (0)</summary>');
    expect(md).toContain('<summary>Canaries (0)</summary>');
    expect(md).toMatch(/<summary>Recent Log \(\d+\)<\/summary>/u);
    // Control Tower commands only appear in --tower output.
    expect(md).not.toContain('<summary>Owner Commands');
  });

  it('renders active queue header, attention items, active table, rules, canaries, and honors --repo and auto_merge', () => {
    const storeDir = path.join(root, 'store');
    const stateDir = path.join(storeDir, 'state');
    writeJson(path.join(storeDir, 'config', 'queue.json'), {
      target_repo: 'fabianofranca/mapping',
      owner_login: 'fabianofranca',
      paralelo: 4,
      auto_merge: true,
    });

    writeJson(path.join(stateDir, 'queue.json'), [
      {
        order: 1,
        issue: '#100',
        title: 'Holder stage already merged',
        kind: 'etapa',
        status: STATUS_DONE,
        pr: '500',
        ended: '2026-11-30T23:00:00Z',
        phasesDone: 2,
        phasesTotal: 2,
      },
      {
        order: 2,
        issue: '#101',
        title: 'Active implementation stage',
        kind: 'etapa',
        status: 'em andamento',
        stage: 'Fases',
        step: 'Phase A2 running',
        pr: '501',
        phases: 'A1:ok|A2:open|A3:todo',
        phasesDone: 1,
        phasesTotal: 3,
      },
      {
        order: 3,
        issue: '#102',
        title: 'Stage waiting merge confirmation',
        kind: 'bug',
        status: 'esperando dono',
        stage: 'Fechamento',
        pr: '#502',
        wait: 'merge pedido ao dono: PR #502',
        phasesDone: 2,
        phasesTotal: 2,
      },
      {
        order: 4,
        issue: '#103',
        title: 'Early stage ready to sync',
        kind: 'etapa',
        status: 'esperando entrega',
        pr: 'https://github.com/acme/widgets/pull/503',
        cedo: '#100',
        step: 'ready to sync',
        phasesDone: 2,
        phasesTotal: 2,
      },
      {
        order: 5,
        issue: '#104',
        title: 'Paused waiting stage',
        kind: 'etapa',
        status: 'aguardando',
        hold: HOLD_PAUSED,
        phasesDone: 0,
        phasesTotal: 4,
      },
      {
        order: 6,
        issue: '#105',
        title: 'Early stage still waiting on active holder',
        kind: 'etapa',
        status: 'esperando entrega',
        cedo: '#101',
        step: 'waiting on #101',
        phasesDone: 1,
        phasesTotal: 1,
      },
    ]);

    writeJson(path.join(stateDir, 'meta.json'), [
      {
        current: 'Running #101; #102 awaiting owner merge',
        vagas: 'Vagas 1/4',
        vagasItens: ['Vagas 1/4', `#104 ${HOLD_PAUSED}`],
        paralelo: 4,
        updatedAt: '2026-12-01T01:30:00Z',
        grafoNos: [
          {
            issue: '#101',
            titulo: 'Active implementation stage',
            onda: 0,
            rank: null,
            estado: 'rodando',
            motivo: 'Phase A2 running',
            fase: 'A2',
            feitas: 1,
            total: 3,
          },
          {
            issue: '#104',
            titulo: 'Paused waiting stage',
            onda: 1,
            rank: null,
            estado: 'segurada',
            motivo: HOLD_PAUSED,
            fase: '',
            feitas: 0,
            total: 4,
          },
        ],
        perguntas: [
          {
            issue: '#104',
            verbo: 'segurar',
            texto: 'Keep #104 held until v2 lands?',
            at: '2026-12-01T00:45:00Z',
          },
        ],
        requests: [
          {
            id: 'SUP-1',
            tipo: 'A',
            pedido: 'Register supervisor session',
            estado: 'enviado',
            at: '2026-12-01T00:10:00Z',
          },
          {
            id: 'SUP-2',
            tipo: 'B',
            pedido: 'Enable canary C on tester',
            estado: 'perguntado ao dono',
            at: '2026-12-01T00:20:00Z',
          },
          {
            id: 'SUP-3',
            tipo: 'B',
            pedido: 'Adjust retry threshold',
            estado: 'aprovado',
            at: '2026-12-01T00:30:00Z',
          },
          {
            id: 'SUP-4',
            tipo: 'A',
            pedido: 'Already closed supervisor request',
            estado: 'aplicado',
            at: '2026-11-30T20:00:00Z',
          },
        ],
        sessions: [
          {
            id: 'sess-1',
            issue: '#100',
            kind: 'fase',
            created: '2026-11-30T20:00:00Z',
            cost: { usd: 3.25, ctx: 120000 },
          },
          {
            id: 'sess-2',
            issue: '#101',
            kind: 'fase',
            created: '2026-12-01T00:00:00Z',
            cost: { usd: 1.5, ctx: 95000 },
          },
        ],
        rules: [
          {
            id: 'R1',
            texto: 'Drain current epics before starting exclusive stage',
            origem: 'dono',
            at: '2026-11-30T18:00:00Z',
            saida: 'owner resumes normal queue',
          },
          {
            id: 'R2',
            texto: 'Retired rule that must not appear',
            origem: 'SUP-4',
            at: '2026-11-29T18:00:00Z',
            endedAt: '2026-11-30T10:00:00Z',
          },
        ],
        canarios: [
          {
            id: 'B',
            papel: 'fase',
            de: 'Sonnet high',
            modelo: 'Sonnet',
            esforco: 'medium',
            n: 5,
            volta: 2,
            estado: CANARY_EVAL,
            contadas: 5,
            retrabalhos: ['sess-2'],
            resumo: { veredito: 'sem base' },
          },
        ],
      },
    ]);

    writeJson(path.join(stateDir, 'log.json'), [
      { at: '2026-12-01T01:00:00Z', text: 'Started #101 phase A2' },
    ]);

    const res = runPainel('render-md', stateDir, '--repo', 'acme/widgets');
    expect(res.status).toBe(0);
    const md = res.stdout;

    // Header checks (including UTC -> UTC-3 date rollover across midnight)
    expect(md).toContain('Running #101; #102 awaiting owner merge');
    expect(md).toContain('Vagas 1/4');
    expect(md).toContain('`auto`');
    expect(md).toContain('US$ 4.75 in 2 sessions');
    expect(md).toContain('2026-12-01 01:30 UTC');
    expect(md).toContain('2026-11-30 22:30 BRT (UTC-3)');

    // Needs Owner Attention checks
    expect(md).toContain('## Needs Owner Attention');
    const attentionSection = md.split('## Active & Waiting Queue')[0] ?? '';
    expect(attentionSection).toContain(
      '[#102](https://github.com/acme/widgets/issues/102)',
    );
    expect(attentionSection).toContain(
      '[#502](https://github.com/acme/widgets/pull/502)',
    );
    expect(attentionSection).toContain('Keep #104 held until v2 lands?');
    expect(attentionSection).toContain('SUP-1');
    expect(attentionSection).toContain('SUP-2');
    expect(attentionSection).toContain('SUP-3');
    expect(attentionSection).not.toContain('SUP-4');
    // #103 holder (#100) is resolved -> ready to sync; #105 holder (#101) is still running -> not ready
    expect(attentionSection).toContain(
      '[#103](https://github.com/acme/widgets/issues/103)',
    );
    expect(attentionSection).not.toContain(
      '[#105](https://github.com/acme/widgets/issues/105)',
    );

    // Active & Waiting Queue table checks
    const activeSection =
      md.split('## Active & Waiting Queue')[1]?.split('<details>')[0] ?? '';
    expect(activeSection).toContain('[#101](https://github.com/acme/widgets/issues/101)');
    expect(activeSection).toContain('[#501](https://github.com/acme/widgets/pull/501)');
    expect(activeSection).toContain('1/3');
    expect(activeSection).toContain('Phase A2 running');
    expect(activeSection).toContain('[#503](https://github.com/acme/widgets/pull/503)');
    expect(activeSection).toContain('[#104](https://github.com/acme/widgets/issues/104)');
    expect(activeSection).toContain(HOLD_PAUSED);
    expect(activeSection).not.toContain(
      '[#100](https://github.com/acme/widgets/issues/100)',
    );

    // Rules in Force & Canaries checks
    const rulesSection =
      md.split('<summary>Rules in Force')[1]?.split('<summary>Canaries')[0] ?? '';
    expect(rulesSection).toContain('R1');
    expect(rulesSection).toContain('Drain current epics before starting exclusive stage');
    expect(rulesSection).toContain('owner resumes normal queue');
    expect(rulesSection).not.toContain('R2');
    expect(rulesSection).not.toContain('Retired rule');

    const canarySection =
      md.split('<summary>Canaries')[1]?.split('<summary>Recent Log')[0] ?? '';
    expect(canarySection).toContain('**B**');
    expect(canarySection).toContain('Sonnet high');
    expect(canarySection).toContain('Sonnet medium');
    expect(canarySection).toContain('5/5');
    expect(canarySection).toContain('1/2');
    expect(canarySection).toContain(CANARY_EVAL);
    expect(canarySection).toContain('sem base');
  });

  it('collapses Rules in Force, Canaries, Recent Log and Owner Commands in their own <details>, keeping the Active table open', () => {
    const stateDir = path.join(root, 'state');
    writeJson(path.join(stateDir, 'queue.json'), [
      {
        order: 1,
        issue: '#101',
        title: 'Stage 101',
        kind: 'etapa',
        status: 'em andamento',
        phases: 'A1',
        done: 0,
      },
    ]);
    writeJson(path.join(stateDir, 'meta.json'), [
      {
        current: 'Running',
        updatedAt: NOW,
        rules: [{ id: 'R1', texto: 'A rule', origem: 'dono', at: NOW }],
        canarios: [
          {
            id: 'B',
            papel: 'fase',
            de: 'Sonnet high',
            n: 5,
            volta: 2,
            estado: CANARY_EVAL,
          },
        ],
      },
    ]);
    writeJson(path.join(stateDir, 'log.json'), [
      { at: NOW, text: 'one' },
      { at: NOW, text: 'two' },
    ]);
    const towerPath = path.join(root, 'tower.md');
    expect(runPainel('render-md', stateDir, '--tower', towerPath).status).toBe(0);
    const md = readFileSync(towerPath, 'utf8');

    const blocks = [
      ...md.matchAll(
        /<details>\n<summary>(.*?)<\/summary>\n\n([\s\S]*?)\n\n<\/details>/gu,
      ),
    ];
    expect(blocks.map((b) => b[1])).toEqual([
      'Completed (0)',
      'Rules in Force (1)',
      'Canaries (1)',
      'Recent Log (2)',
      'Owner Commands',
    ]);
    expect(md.match(/<details>/gu)).toHaveLength(5);
    expect(md.match(/<\/details>/gu)).toHaveLength(5);
    expect(blocks[1]?.[2]).toContain('**R1**');
    expect(blocks[2]?.[2]).toContain('**B**');
    expect(blocks[3]?.[2]).toContain('- `');
    expect(blocks[4]?.[2]).toContain('| Command | Action |');
    expect(md).not.toMatch(/^## (Rules in Force|Canaries|Recent Log|Owner Commands)/mu);

    // The Active & Waiting Queue table stays outside every <details>.
    const outside = md.replace(/<details>[\s\S]*?<\/details>/gu, '');
    expect(outside).toContain('## Active & Waiting Queue');
    expect(outside).toContain('Stage 101');
  });

  it('PP3: the Phases cell lists every open phase as `<done>/<total> (open: P2, P3)`, and only `<done>/<total>` with none open', () => {
    const stateDir = path.join(root, 'state');
    const row = (order: number, issue: string, phases: string, done: number) => ({
      order,
      issue,
      title: `Stage ${issue}`,
      kind: 'etapa',
      status: 'em andamento',
      stage: 'Fases',
      phases,
      phasesDone: done,
      phasesTotal: 4,
    });
    writeJson(path.join(stateDir, 'queue.json'), [
      row(1, '#101', 'P1:ok|P2:open|P3:open|P4:todo', 1),
      row(2, '#102', 'P1:ok|P2:ok|P3:open|P4:todo', 2),
      row(3, '#103', 'P1:ok|P2:ok|P3:ok|P4:todo', 3),
    ]);
    writeJson(path.join(stateDir, 'meta.json'), [{ paralelo: 4, merged: [] }]);
    writeJson(path.join(stateDir, 'log.json'), []);

    const res = runPainel('render-md', stateDir);
    expect(res.status, res.stderr).toBe(0);
    const phasesCell = (issue: string): string => {
      const line = res.stdout
        .split('\n')
        .find((l) => l.includes(`issues/${issue.slice(1)})`));
      expect(line, issue).toBeTruthy();
      return splitMarkdownRow(line ?? '')[4] ?? '';
    };
    expect(phasesCell('#101')).toBe('1/4 (open: P2, P3)');
    expect(phasesCell('#102')).toBe('2/4 (open: P3)');
    expect(phasesCell('#103')).toBe('3/4');
  });

  it('caps Completed collapsible section at 20 most recent items and formats per-stage costs', () => {
    const stateDir = path.join(root, 'state');
    const rows = [];
    for (let i = 1; i <= 25; i++) {
      const day = String(i).padStart(2, '0');
      rows.push({
        order: i,
        issue: `#${200 + i}`,
        title: `Completed item ${i}`,
        kind: i === 25 ? 'via-rapida' : 'etapa',
        status: i === 25 ? 'recusada' : STATUS_DONE,
        pr: i === 25 ? '' : String(600 + i),
        ended: `2026-11-${day}T15:00:00Z`,
        phasesDone: 2,
        phasesTotal: 2,
      });
    }

    writeJson(path.join(stateDir, 'queue.json'), rows);
    writeJson(path.join(stateDir, 'meta.json'), [
      {
        current: 'Idle',
        updatedAt: NOW,
        sessions: [
          {
            id: 's-225a',
            issue: '#225',
            kind: 'via-rapida',
            cost: { usd: 1.1 },
          },
          {
            id: 's-225b',
            issue: '#225',
            kind: 'via-rapida',
            cost: { usd: 1.4 },
          },
          {
            id: 's-224',
            issue: '#224',
            kind: 'fase',
            cost: { usd: 4.0 },
          },
        ],
      },
    ]);
    writeJson(path.join(stateDir, 'log.json'), []);

    const res = runPainel('render-md', stateDir);
    expect(res.status).toBe(0);
    const md = res.stdout;

    expect(md).toContain('<summary>Completed (25)</summary>');
    const detailsBlock = md.split('<details>')[1]?.split('</details>')[0] ?? '';
    const tableLines = detailsBlock
      .split('\n')
      .filter((line) => line.trim().startsWith('|'));
    // 1 header row + 1 separator row + 20 data rows = 22 table lines
    expect(tableLines).toHaveLength(22);

    // Most recent 20 (#225 down to #206) are included; oldest 5 (#201..#205) are excluded
    expect(detailsBlock).toContain(
      '[#225](https://github.com/fabianofranca/mapping/issues/225)',
    );
    expect(detailsBlock).toContain('recusada / via-rapida');
    expect(detailsBlock).toContain('US$ 2.50');
    expect(detailsBlock).toContain(
      '[#224](https://github.com/fabianofranca/mapping/issues/224)',
    );
    expect(detailsBlock).toContain('US$ 4.00');
    expect(detailsBlock).toContain(
      '[#206](https://github.com/fabianofranca/mapping/issues/206)',
    );
    expect(detailsBlock).not.toContain('#205');
    expect(detailsBlock).not.toContain('#201');

    // #223 had no cost sessions -> cost cell is `—`
    const row223 = tableLines.find((l) => l.includes('#223'));
    expect(row223).toBeDefined();
    const cells223 = splitMarkdownRow(row223!);
    expect(cells223[4]).toBe('—');
  });

  it('the Running for column shows the time since `started`, the step age from `childAt`, and `—` without `started`', () => {
    const stateDir = path.join(root, 'state');
    const row = (order: number, issue: string, extra: Record<string, unknown>) => ({
      order,
      issue,
      title: `Stage ${issue}`,
      kind: 'etapa',
      status: 'em andamento',
      ...extra,
    });
    writeJson(path.join(stateDir, 'queue.json'), [
      row(1, '#301', {
        started: '2026-11-30T06:48:00Z',
        child: 'P2',
        childAt: '2026-11-30T11:20:00Z',
      }),
      row(2, '#302', { started: '2026-11-30T11:20:00Z' }),
      row(3, '#303', {
        started: '2026-11-29T08:30:00Z',
        child: 'P1',
        childAt: '2026-11-30T11:55:00Z',
      }),
      row(4, '#304', { status: 'aguardando' }),
    ]);
    writeJson(path.join(stateDir, 'meta.json'), [
      { paralelo: 4, merged: [], updatedAt: NOW },
    ]);
    writeJson(path.join(stateDir, 'log.json'), []);
    const res = runPainel('render-md', stateDir);
    expect(res.status, res.stderr).toBe(0);
    const cell = (line: string): string => splitMarkdownRow(line)[3] ?? '';
    const lines = res.stdout.split('\n');
    expect(cell(lines.find((l) => l.startsWith('| Issue |')) ?? '')).toBe('Running for');
    const running = (n: number) =>
      cell(lines.find((l) => l.includes(`issues/${n})`)) ?? '');
    expect([301, 302, 303, 304].map(running)).toEqual([
      '5h 12m (step 40m)',
      '40m',
      '1d 3h (step 5m)',
      '—',
    ]);
  });

  it('caps Recent Log at 15 entries ordered newest first', () => {
    const stateDir = path.join(root, 'state');
    writeJson(path.join(stateDir, 'queue.json'), []);
    writeJson(path.join(stateDir, 'meta.json'), [{ current: 'Idle', updatedAt: NOW }]);
    const logEntries = [];
    for (let i = 1; i <= 20; i++) {
      const min = String(i).padStart(2, '0');
      logEntries.push({
        at: `2026-11-30T10:${min}:00Z`,
        text: `Log event number ${i}`,
      });
    }
    writeJson(path.join(stateDir, 'log.json'), logEntries);

    const res = runPainel('render-md', stateDir);
    expect(res.status).toBe(0);

    const logSection = res.stdout.split('<summary>Recent Log')[1] ?? '';
    const bulletLines = logSection
      .split('\n')
      .filter((line) => line.trim().startsWith('- '));
    expect(bulletLines).toHaveLength(15);
    expect(bulletLines[0]).toContain('Log event number 20');
    expect(bulletLines[1]).toContain('Log event number 19');
    expect(bulletLines[14]).toContain('Log event number 6');
    expect(logSection).not.toContain('Log event number 5');
    expect(logSection).not.toContain('Log event number 1\n');
  });

  it('writes --out and --tower atomically without stdout dump and includes Control Tower owner commands and owner_login', () => {
    const stateDir = path.join(root, 'state');
    mkdirSync(stateDir, { recursive: true });
    expect(runPainel('init', stateDir).status).toBe(0);

    const cfgPath = path.join(root, 'custom-config.json');
    writeJson(cfgPath, {
      target_repo: 'fabianofranca/mapping',
      owner_login: 'queue-owner',
      paralelo: 6,
      auto_merge: false,
    });

    const outPath = path.join(root, 'nested', 'out', 'README.md');
    const towerPath = path.join(root, 'nested', 'tower', 'control-tower.md');

    const res = runPainel(
      'render-md',
      stateDir,
      '--out',
      outPath,
      '--tower',
      towerPath,
      '--config',
      cfgPath,
    );
    expect(res.status).toBe(0);
    expect(res.stdout).toBe('');
    expect(res.stderr).toBe('');

    expect(existsSync(outPath)).toBe(true);
    expect(existsSync(towerPath)).toBe(true);
    // No temporary files left behind in either destination directory
    expect(readdirSync(path.dirname(outPath))).toEqual(['README.md']);
    expect(readdirSync(path.dirname(towerPath))).toEqual(['control-tower.md']);

    const readmeMd = readFileSync(outPath, 'utf8');
    const towerMd = readFileSync(towerPath, 'utf8');

    expect(readmeMd).toContain('Vagas 0/6');
    expect(readmeMd).toContain('`manual`');
    expect(readmeMd).not.toContain('<summary>Owner Commands');

    expect(towerMd).toContain('## Active & Waiting Queue');
    expect(towerMd).toContain('<summary>Owner Commands</summary>');
    expect(towerMd).toContain('`mesclar #<n>`');
    expect(towerMd).toContain('`ainda não #<n>`');
    expect(towerMd).toContain('`mesclar=auto`');
    expect(towerMd).toContain('`mesclar=manual`');
    expect(towerMd).toContain('`aprovar SUP-<k>`');
    expect(towerMd).toContain('`negar SUP-<k>`');
    expect(towerMd).toContain('`segurar #<n>`');
    expect(towerMd).toContain('`seguir #<n>`');
    expect(towerMd).toContain('`reabrir #<n>`');
    expect(towerMd).toContain('`esperar #<n>`');
    expect(towerMd).toContain('`pausa`');
    expect(towerMd).toContain('`continua`');
    expect(towerMd).toContain('`drene a fila`');
    expect(towerMd).toContain('`retomar fila`');
    expect(towerMd).toContain('`fixar #<n> <tool>`');
    expect(towerMd).toContain('`liberar ferramenta #<n>`');
    expect(towerMd).toContain('@queue-owner');

    // Without --config, owner_login defaults to fabianofranca
    const defaultTowerPath = path.join(root, 'default-tower.md');
    const resDefault = runPainel('render-md', stateDir, '--tower', defaultTowerPath);
    expect(resDefault.status).toBe(0);
    expect(readFileSync(defaultTowerPath, 'utf8')).toContain('@fabianofranca');
  });

  it('escapes pipes, brackets, backslashes, and newlines safely in tables and lists', () => {
    const stateDir = path.join(root, 'state');
    writeJson(path.join(stateDir, 'queue.json'), [
      {
        order: 1,
        issue: '#301',
        title: 'Fix A | B \\| C [click](https://example.com)\r\nLine two',
        kind: 'bug',
        status: 'aguardando',
        hold: 'blocked | by [x]\nnext line',
        phasesDone: 0,
        phasesTotal: 2,
      },
      {
        order: 2,
        issue: '#302',
        title: 'Done | [tag]\nsecond line',
        kind: 'etapa',
        status: STATUS_DONE,
        pr: '701',
        ended: NOW,
      },
    ]);
    writeJson(path.join(stateDir, 'meta.json'), [
      {
        current: 'Status | [check]\nnow',
        updatedAt: NOW,
        perguntas: [
          {
            issue: '#301',
            verbo: 'segurar',
            texto: 'Question | with [brackets]\nand newline',
            at: NOW,
          },
        ],
        rules: [
          {
            id: 'R1',
            origem: 'dono',
            texto: 'Rule | with [brackets]\nand newline',
            at: NOW,
          },
        ],
      },
    ]);
    writeJson(path.join(stateDir, 'log.json'), [
      {
        at: NOW,
        text: 'Log | entry [link](https://example.com)\r\nwrapped',
      },
    ]);

    const res = runPainel('render-md', stateDir);
    expect(res.status).toBe(0);
    const md = res.stdout;

    // Active table row has exactly 7 columns despite `|`, `\|`, `[...]`, and `\r\n`
    const activeLines = (
      md.split('## Active & Waiting Queue')[1]?.split('<details>')[0] ?? ''
    )
      .split('\n')
      .filter((l) => l.trim().startsWith('|'));
    expect(activeLines).toHaveLength(3);
    for (const line of activeLines) {
      expect(splitMarkdownRow(line)).toHaveLength(7);
    }

    // Completed table row has exactly 5 columns
    const doneLines = (md.split('<details>')[1]?.split('</details>')[0] ?? '')
      .split('\n')
      .filter((l) => l.trim().startsWith('|'));
    expect(doneLines).toHaveLength(3);
    for (const line of doneLines) {
      expect(splitMarkdownRow(line)).toHaveLength(5);
    }

    // Injected Markdown links from user/title/log text are escaped
    expect(md).not.toContain('[click](https://example.com)');
    expect(md).not.toContain('[link](https://example.com)');
    expect(md).toContain('\\[click\\]');
    expect(md).toContain('\\[link\\]');
  });

  it('degrades gracefully on legacy partial state and exits 2 with English stderr on invalid inputs', () => {
    const stateDir = path.join(root, 'legacy-state');
    // Minimal legacy state missing vagasItens, grafoNos, canarios, perguntas, requests, sessions, rules, updatedAt
    writeJson(path.join(stateDir, 'queue.json'), [
      { issue: '#10', title: 'Minimal waiting item', status: 'aguardando' },
      { issue: '#11', title: 'Minimal completed item', status: STATUS_DONE },
    ]);
    writeJson(path.join(stateDir, 'meta.json'), [{}]);
    writeJson(path.join(stateDir, 'log.json'), []);

    const okRes = runPainel('render-md', stateDir);
    expect(okRes.status).toBe(0);
    expect(okRes.stdout).toContain('**Status:** —');
    expect(okRes.stdout).toContain('**Slots:** —');
    expect(okRes.stdout).toContain('**Total cost:** —');
    expect(okRes.stdout).toContain('**Updated:** —');
    expect(okRes.stdout).toContain(
      '[#10](https://github.com/fabianofranca/mapping/issues/10)',
    );
    expect(okRes.stdout).toContain(
      '[#11](https://github.com/fabianofranca/mapping/issues/11)',
    );

    // Missing state directory -> exit code 2 with English stderr
    const missingDirRes = runPainel('render-md', path.join(root, 'does-not-exist'));
    expect(missingDirRes.status).toBe(2);
    expect(missingDirRes.stderr).toMatch(/state directory does not exist/i);

    // Missing log.json -> exit code 2 with English stderr
    const incompleteDir = path.join(root, 'incomplete');
    writeJson(path.join(incompleteDir, 'queue.json'), []);
    writeJson(path.join(incompleteDir, 'meta.json'), [{}]);
    const missingFileRes = runPainel('render-md', incompleteDir);
    expect(missingFileRes.status).toBe(2);
    expect(missingFileRes.stderr).toMatch(/missing state file/i);

    // Missing explicit --config file -> exit code 2 with English stderr
    const badCfgRes = runPainel(
      'render-md',
      stateDir,
      '--config',
      path.join(root, 'missing-config.json'),
    );
    expect(badCfgRes.status).toBe(2);
    expect(badCfgRes.stderr).toMatch(/config file not found/i);

    // Invalid --repo -> exit code 2 with English stderr
    const badRepoRes = runPainel('render-md', stateDir, '--repo', 'invalid-repo-format');
    expect(badRepoRes.status).toBe(2);
    expect(badRepoRes.stderr).toMatch(/invalid --repo/i);
  });

  it('rejects render-md inside painel.py apply batches with exit code 2', () => {
    const stateDir = path.join(root, 'state');
    mkdirSync(stateDir, { recursive: true });
    expect(runPainel('init', stateDir).status).toBe(0);

    const res = runPainelWithInput('render-md --out README.md\n', 'apply', stateDir, '-');
    expect(res.status).toBe(2);
    expect(res.stderr).toContain('`render-md`');
    expect(res.stderr).toContain('não entra no lote');
  });

  it('persists start --merge-mode in meta.json and resolves per-queue mergeMode in multi-queue render-md', () => {
    const storeDir = path.join(root, 'multi-store');
    const defaultDir = path.join(storeDir, 'state');
    const secondaryDir = path.join(storeDir, 'queues', 'q-11111111', 'state');
    writeJson(path.join(storeDir, 'config', 'queue.json'), {
      target_repo: 'fabianofranca/mapping',
      owner_login: 'fabianofranca',
      auto_merge: true,
    });
    writeJson(path.join(storeDir, 'config', 'queues.json'), {
      queues: {
        default: { owner_login: 'fabianofranca', label: 'default', folder: 'state' },
        'q-11111111': {
          owner_login: 'fabianofranca',
          label: 'secondary',
          folder: 'queues/q-11111111/state',
        },
      },
    });
    expect(runPainel('init', defaultDir).status).toBe(0);
    expect(runPainel('init', secondaryDir).status).toBe(0);
    expect(runPainel('start', defaultDir).status).toBe(0);

    const startRes = runPainel('start', secondaryDir, '--merge-mode', 'manual');
    expect(startRes.status).toBe(0);
    const secondaryMeta = JSON.parse(
      readFileSync(path.join(secondaryDir, 'meta.json'), 'utf8'),
    ) as [Record<string, unknown>];
    expect(secondaryMeta[0].mergeMode).toBe('manual');

    const mdRes = runPainel('render-md', defaultDir);
    expect(mdRes.status).toBe(0);
    const [defaultSection, secondarySection] = mdRes.stdout.split('## Queue secondary');
    expect(defaultSection).toContain('- **Merge mode:** `auto`');
    expect(secondarySection).toContain('- **Merge mode:** `manual`');

    writeJson(path.join(storeDir, 'config', 'queue.json'), {
      target_repo: 'fabianofranca/mapping',
      owner_login: 'fabianofranca',
      auto_merge: false,
    });
    expect(runPainel('start', secondaryDir, '--merge-mode', 'auto').status).toBe(0);
    writeJson(path.join(defaultDir, 'meta.json'), [{ mergeMode: 'invalid' }]);
    const mdRes2 = runPainel('render-md', defaultDir);
    expect(mdRes2.status).toBe(0);
    const [defaultSec2, secondarySec2] = mdRes2.stdout.split('## Queue secondary');
    expect(defaultSec2).toContain('- **Merge mode:** `manual`');
    expect(secondarySec2).toContain('- **Merge mode:** `auto`');
  });
});
