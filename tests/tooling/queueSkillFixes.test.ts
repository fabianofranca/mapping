// @vitest-environment node
// Phase FQ3 (stage #1791): the queue skill fixes. Checks, by reading the delivery flow files, that
// the resume never reorders the queue (decision 1), that the successor message and the lineage
// limit command do not copy the resume arguments (decision 2, finding 3 of #1789), that the merge
// is asked by text and served late, after the End (decision 3, finding 4), and that the End runs
// `painel.py end` (decision 6).
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { between, section } from '../support/textSlice';

const read = (p: string): string => readFileSync(p, 'utf8');
const skill = read('.claude/skills/implementar-fila/SKILL.md');
const flow = read('docs/FLOW.md');

describe('implementar-fila: resume without reordering (decision 1)', () => {
  const start = section(skill, '## 1. Start');
  const step5 = start.slice(start.indexOf('5. With `retomar`'));

  it('step 5 no longer sends the session back to step 4 of "Queue"', () => {
    expect(step5).not.toMatch(/step 4 of "Queue"/);
  });

  it('step 5 continues where it left off, without steps 4 to 7 of "Queue"', () => {
    expect(step5).toContain('continues where it left off');
    expect(step5).toMatch(/steps 4 to 7 of "2\. Queue"/);
    expect(step5).toContain('Queue changes during the run');
  });

  it("step 5 does not say the `start` both runs and is not redone: the resume's `start` keeps the run's start time (stage #2204, decision 7)", () => {
    expect(step5).not.toMatch(/`start` of the run are not redone/);
    expect(step5).toContain("keeps the run's start time");
    expect(step5).toContain('repeating does not change the start of the run');
    expect(step5).toContain("the run's first `start`");
  });
});

describe('implementar-fila: successor message (decision 2, finding 3 of #1789)', () => {
  const lineage = between(skill, '**Lineage limit.**', '**In the old session:**');
  const oldSession = between(skill, '**In the old session:**', '**In the new session**');
  const message = oldSession.slice(oldSession.indexOf('- message:'));

  it.each([
    ['"Lineage limit" command', lineage],
    ['the successor message', message],
  ])(
    '%s leaves out painel=, importar=, retomar and anterior= from the copied arguments',
    (_n, text) => {
      for (const arg of ['`painel=`', '`importar=`', '`retomar`', '`anterior=`']) {
        expect(text).toContain(arg);
      }
      expect(text).toMatch(/except/);
      expect(text).not.toContain("this session's same arguments");
    },
  );

  it('the successor message still copies `mesclar=auto` only when the owner wrote it', () => {
    expect(message).toContain('`mesclar=auto` only if the owner wrote it');
    expect(message).toContain('`sem-confirmar`');
  });
});

describe('implementar-fila: merge asked by text (decision 3, finding 4 of #1789)', () => {
  const merge = section(skill, '## Merge');
  const dflt = between(merge, '- **Default**', '- **With `mesclar=auto`**');

  it('"Default" does not use the question picker', () => {
    expect(dflt).not.toContain('AskUserQuestion');
    expect(dflt).not.toContain('ask-owner');
    expect(dflt).not.toContain('Mesclar (Recomendado)');
    expect(dflt).toContain('notify-owner');
  });

  it('"Default" writes the chat line with `mesclar #<n>` and `ainda não #<n>`', () => {
    expect(dflt).toContain('#<n> pronta para mesclar: <resumo>. PR: <link>.');
    expect(dflt).toContain('`mesclar #<n>`');
    expect(dflt).toContain('`ainda não #<n>`');
  });

  it('"Default" records the wait on the panel and ends the turn', () => {
    expect(dflt).toContain('wait="merge pedido ao dono: PR #<p>"');
    expect(dflt).toContain('status="esperando dono"');
    expect(dflt).toMatch(/end the turn/);
    expect(dflt).toContain('child= wait=');
  });

  it('"mesclar #<n>" runs the pre-merge check and merges; "ainda não #<n>" only logs', () => {
    expect(merge).toContain('`pode mesclar #<n>`');
    expect(merge).toMatch(/`ainda não #<n>`[^\n]*`log`/);
    expect(merge).toContain('merge_method=merge');
  });

  it('the late merge after the End is served by the registered coordinator', () => {
    expect(merge).toMatch(/after the End/);
    expect(merge).toContain('`painel.py end <folder>`');
  });

  it('`mesclar=auto` keeps merging straight away', () => {
    expect(merge).toContain('**With `mesclar=auto`**');
    expect(merge).toContain('"#<n> mesclada: <resumo>"');
  });
});

describe('implementar-fila: End runs `painel.py end` (decision 6)', () => {
  const end = section(skill, '## End');

  it('step 2 runs `painel.py end <folder>`', () => {
    const step2 = between(end, '2. Run `painel.py end', '3. Send');
    expect(step2).toContain('painel.py end <folder>');
  });

  it('serves a late `mesclar #<n>` after the End', () => {
    expect(end).toContain('`mesclar #<n>`');
    expect(end).toMatch(/late/i);
    expect(end).toContain('merge pedido ao dono:');
  });
});

describe('docs/FLOW.md: the merge is requested by text (decision 3)', () => {
  it('the sentence about the merge of each epic cites `mesclar #<n>`, not the question picker', () => {
    expect(flow).toContain('The merge of each epic is requested from the owner by text');
    expect(flow).toContain('`mesclar #<n>`');
    expect(flow).not.toContain('requested from the owner through the question picker');
  });
});

describe('implementar-fila: the merge recipe produces a row that `show` lists', () => {
  const SCRIPT = '.claude/skills/implementar-fila/painel/painel.py';
  const NOW = '2026-11-10T10:00:00Z';
  const py = (...args: string[]): string =>
    execFileSync('python3', [SCRIPT, '--now', NOW, ...args], { encoding: 'utf8' });

  it('a row that still has the closing phase `child` is listed after the recipe command', () => {
    const merge = section(skill, '## Merge');
    expect(merge).toContain(
      `status="esperando dono" child= wait="merge pedido ao dono: PR #<p>"`,
    );
    const dir = mkdtempSync(path.join(tmpdir(), 'skill-fixes-'));
    try {
      py('init', dir);
      py('start', dir, '--paralelo', '2');
      py(
        'row',
        dir,
        '#5',
        'title=Item',
        'status=esperando dono',
        'child=sess-1',
        'wait=CI esperando',
      );
      py(
        'row',
        dir,
        '#5',
        'status=esperando dono',
        'child=',
        'wait=merge pedido ao dono: PR #9',
      );
      const line = py('show', dir)
        .split('\n')
        .find((l) => l.startsWith('merge pedido ao dono:'));
      expect(line).toMatch(/^merge pedido ao dono: #5 \(PR #9, /);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('implementar-fila: a `painel/` change reaches a running coordinator (#2353)', () => {
  const newSkill = between(skill, '**New skill on `main`.**', '**Lineage limit.**');
  const supervisor = read('.claude/skills/supervisionar-fila/SKILL.md');
  const sources = section(supervisor, '## Reading the sources');

  it('the check covers the whole skill folder, not only `SKILL.md`', () => {
    expect(newSkill).toContain(
      'git diff --quiet HEAD origin/main -- .agents/skills/implementar-fila/`',
    );
    expect(newSkill).not.toContain(
      'origin/main -- .agents/skills/implementar-fila/SKILL.md',
    );
  });

  it('no longer says that a change only in `painel/` triggers nothing', () => {
    expect(newSkill).not.toContain('triggers nothing');
  });

  it('classifies a `painel/`-only change as small, with the pull and the proof in the `log`', () => {
    expect(newSkill).toContain('**Only `painel/`');
    expect(newSkill).toMatch(/small by definition/);
    expect(newSkill).toContain('painel.py <commit>: atualizado');
  });

  it('the resume records the `painel.py` commit in the `log`', () => {
    const resume = section(skill, '## Session switch').split(
      '**In the new session**',
    )[1]!;
    expect(resume).toContain('painel.py <commit>: <data>');
  });

  it('the supervisor runs `painel.py` from `main`, not from its own checkout', () => {
    expect(sources).toContain(
      'git show origin/main:.agents/skills/implementar-fila/painel/painel.py',
    );
  });
});

describe('implementar-fila: `mesclar=auto` through the coordinator lineage (#3035)', () => {
  const args = section(skill, '## Arguments');
  const bullet = between(args, '- **Merge into `main`.**', '- `modelo=tabela`');
  const oldSession = between(skill, '**In the old session:**', '**In the new session**');
  const message = oldSession.slice(oldSession.indexOf('- message:'));

  it('"Arguments" counts `mesclar=auto` in a successor call created under "Session switch"', () => {
    expect(bullet).toContain('copy rule of "Session switch"');
    expect(bullet).toContain('registered predecessor');
  });

  it('"Arguments" still never lets a relayed message turn it on', () => {
    expect(bullet).toContain('any other message written by a session');
    expect(bullet).toContain('never counts');
    expect(bullet).toContain('Never add `mesclar=auto` on your own');
  });

  it('"Arguments" no longer says it counts only in the owner\'s own call (it contradicted the copy rule)', () => {
    expect(bullet).not.toContain(
      'only counts when the owner themself writes it in the message that calls the skill.',
    );
  });

  it('the successor message copies it when the owner wrote it or this session got it by the same rule', () => {
    expect(message).toContain('`mesclar=auto` only if the owner wrote it');
    expect(message).toContain('this session got it by this same copy rule');
  });

  it('"Merge" counts an inherited `mesclar=auto` too, not only the owner\'s own call', () => {
    const merge = section(skill, '## Merge');
    expect(merge).toContain(
      '**With `mesclar=auto`** (written by the owner in the call, or inherited',
    );
    expect(merge).toContain('copy rule of "Session switch"');
  });

  it('an inherited `mesclar=auto` counts only when `anterior=` is the registered predecessor', () => {
    expect(bullet).toContain(
      '`anterior=` is the coordinator that `painel.py roles` shows as registered',
    );
    expect(bullet).toContain('otherwise the flag is ignored');
  });

  it('the successor message drops `mesclar=auto` once the owner told the session to stop', () => {
    expect(message).toContain('never after the owner told this session to stop');
  });
});
