// @vitest-environment node
// Stage #4565 (SW1): guards for the shared-board swarm harness operating model in
// docs/HARNESSES.md, its cross-references in docs/FLOW.md and the workflow skills,
// dynamic painel.py CLI validation, and third-party neutrality.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { between, section } from '../support/textSlice';

const HARNESSES_PATH = 'docs/HARNESSES.md';
const FLOW_PATH = 'docs/FLOW.md';
const DETALHAR_PATH = '.agents/skills/detalhar-backlog/SKILL.md';
const IMPLEMENTAR_PATH = '.agents/skills/implementar-fila/SKILL.md';
const SUPERVISIONAR_PATH = '.agents/skills/supervisionar-fila/SKILL.md';
const PAINEL_PY = '.agents/skills/implementar-fila/painel/painel.py';

const TOUCHED_DOCS = [
  HARNESSES_PATH,
  FLOW_PATH,
  DETALHAR_PATH,
  IMPLEMENTAR_PATH,
  SUPERVISIONAR_PATH,
] as const;

const BANNED_THIRD_PARTY: readonly RegExp[] = [
  /gemini/i,
  /antigravity/i,
  /openai/i,
  /codex/i,
  /gpt-?\d/i,
  /\bgrok\b/i,
];

const EXPECTED_PORTABLE_ACTIONS = [
  'ask-owner',
  'notify-owner',
  'spawn-subagent',
  'message-subagent',
  'spawn-session',
  'message-session',
  'read-session',
  'name-session',
  'stop-session',
  'archive-session',
  'schedule-wakeup',
  'cancel-wakeup',
  'schedule-recurring',
  'publish-page',
  'load-tool',
  'watch-pr',
] as const;

const SWARM_SUBSECTIONS = [
  '### When this pattern applies',
  '### Portable actions in a swarm',
  '### Queue and local main chat — inverted role split',
  '### Backlog detailing (/detalhar-backlog) in a swarm',
  '### Trust boundary and owner commands',
  '### Coordinator handoff and context hygiene',
  '### Known limits and boundaries',
] as const;

const CORE_MULTI_QUEUE_SUBCOMMANDS = [
  'lock',
  'take',
  'renew',
  'drop',
  'queues',
  'reservations',
] as const;

function extractTableActions(markdown: string): string[] {
  const actions: string[] = [];
  for (const line of markdown.split('\n')) {
    const m = line.match(/^\|\s*`([a-z][a-z0-9-]+)`\s*\|/);
    if (m?.[1]) actions.push(m[1]);
  }
  return actions;
}

function extractPainelCitations(markdown: string): Map<string, Set<string>> {
  const cited = new Map<string, Set<string>>();
  for (const span of markdown.matchAll(/`([^`]+)`/g)) {
    const match = span[1]!.match(/(?:^|[\s/])painel\.py\s+([^\s]+)(.*)/);
    if (!match) continue;
    const subcommand = match[1]!;
    const rest = match[2] ?? '';
    const flags = cited.get(subcommand) ?? new Set<string>();
    for (const flagMatch of rest.matchAll(/(--[^\s=`]+)/g)) {
      flags.add(flagMatch[1]!);
    }
    cited.set(subcommand, flags);
  }
  return cited;
}

function extractLongOptions(helpText: string): Set<string> {
  const options = new Set<string>();
  for (const match of helpText.matchAll(
    /^\s+(?:-[a-zA-Z],\s+)?(--[a-z][a-z0-9-]*)(?=$|[\s,=])/gm,
  )) {
    options.add(match[1]!);
  }
  return options;
}

function hasHelpFlag(helpText: string, flag: string): boolean {
  return extractLongOptions(helpText).has(flag);
}

function assertAllPresent(
  text: string,
  needles: readonly string[],
  context: string,
): void {
  for (const needle of needles) {
    expect(text, `${context} missing "${needle}"`).toContain(needle);
  }
}

describe('shared-board swarm harness documentation (#4565, SW1)', () => {
  const harnesses = readFileSync(HARNESSES_PATH, 'utf8');
  const flow = readFileSync(FLOW_PATH, 'utf8');
  const detalhar = readFileSync(DETALHAR_PATH, 'utf8');
  const implementar = readFileSync(IMPLEMENTAR_PATH, 'utf8');
  const supervisionar = readFileSync(SUPERVISIONAR_PATH, 'utf8');

  it('places ## Shared-board swarm harnesses after ## Portable actions and reconciles fallbacks', () => {
    const portableIdx = harnesses.indexOf('\n## Portable actions\n');
    const swarmIdx = harnesses.indexOf('\n## Shared-board swarm harnesses\n');
    expect(portableIdx).toBeGreaterThan(-1);
    expect(swarmIdx).toBeGreaterThan(portableIdx);

    const portable = section(harnesses, '## Portable actions');
    expect(extractTableActions(portable).sort()).toEqual(
      [...EXPECTED_PORTABLE_ACTIONS].sort(),
    );
    expect(portable).toContain('#shared-board-swarm-harnesses');

    for (const action of [
      'spawn-session',
      'message-session',
      'read-session',
      'archive-session',
      'schedule-wakeup',
      'cancel-wakeup',
      'watch-pr',
    ]) {
      const row = portable.split('\n').find((line) => line.startsWith(`| \`${action}\``));
      expect(row, `missing row for ${action}`).toBeDefined();
      expect(row, `unreconciled fallback for ${action}`).toContain('Shared-board swarm');
    }
  });

  it('defines all seven subsections and maps all 16 portable actions with bounded CI wait', () => {
    const swarm = section(harnesses, '## Shared-board swarm harnesses');
    for (const heading of SWARM_SUBSECTIONS) {
      expect(section(swarm, heading).length, heading).toBeGreaterThan(0);
    }

    const portableInSwarm = section(swarm, '### Portable actions in a swarm');
    const mapped = extractTableActions(portableInSwarm);
    expect(mapped.sort()).toEqual([...EXPECTED_PORTABLE_ACTIONS].sort());
    assertAllPresent(
      portableInSwarm,
      [
        'scripts/ci/ciStatus.mjs',
        'scripts/ci/ciRerun.mjs',
        'non-polling',
        'mergeable_state',
      ],
      '### Portable actions in a swarm',
    );
  });

  it('states the explicit swarm precedence rule in ### When this pattern applies', () => {
    const applies = section(harnesses, '### When this pattern applies');
    assertAllPresent(
      applies,
      [
        'takes precedence',
        'implementar-fila',
        'supervisionar-fila',
        'docs/FLOW.md',
        'Owner authorization',
        'claude-design',
        'testador=actions',
      ],
      '### When this pattern applies',
    );
  });

  it('separates local queue main chat from global Supervisor and covers pre-PR review, P2, and P3', () => {
    const split = section(
      harnesses,
      '### Queue and local main chat — inverted role split',
    );
    assertAllPresent(
      split,
      [
        '/supervisionar-fila',
        '#4476',
        'roles.supervisor',
        'handoffs/supervisor.md',
        '`SUP-<k>`',
        'queue-coord-<n>',
        'never recalculating',
        'git fetch',
        'without opening a PR',
        '## Sincronização',
        'Sem impacto',
        '## Ficou sem gravar',
        'Motivo:',
        'Origem: etapa #<n>',
        '#1390',
        'DS impact: none',
        'DISPLAY=:99',
        '8080',
        '9222',
        'pgrep chrome',
        'cloud-up.sh',
        'exit code `14`',
        'time not measured',
        '`contexto sem medida`',
        '`testador=actions`',
        '`esperando dono`',
      ],
      '### Queue and local main chat — inverted role split',
    );
  });

  it('documents swarm /detalhar-backlog, board trust boundary, handoff, and known limits', () => {
    const detailing = section(
      harnesses,
      '### Backlog detailing (/detalhar-backlog) in a swarm',
    );
    assertAllPresent(
      detailing,
      [
        '`ask-owner`',
        '`PERGUNTAS #<n>`',
        '`RESPOSTAS #<n>`',
        '`PRONTA #<n>`',
        '`Conferência:`',
        'read-only',
      ],
      '### Backlog detailing (/detalhar-backlog) in a swarm',
    );

    const trust = section(harnesses, '### Trust boundary and owner commands');
    assertAllPresent(
      trust,
      [
        'main chat identity',
        '`free`',
        'read-only',
        '`config/`',
        'Owner authorization',
        '`Esperando o dono:',
        '`O dono respondeu:',
        '240',
        '`Defeitos pendentes`',
        'owner_login',
        '--force',
        '`exclusive=sim`',
        '`SUP-<k>`',
      ],
      '### Trust boundary and owner commands',
    );

    const handoff = section(harnesses, '### Coordinator handoff and context hygiene');
    assertAllPresent(
      handoff,
      ['[done]', 'queue-coord-1', '--previous', '--release', '@<phase>', 'inherited'],
      '### Coordinator handoff and context hygiene',
    );

    const limits = section(harnesses, '### Known limits and boundaries');
    assertAllPresent(
      limits,
      [
        'lock_ttl_minutes',
        'stage_reservation_ttl_hours',
        'DISPLAY=:99',
        'claude-design',
        'fabianofranca/mapping-queue',
      ],
      '### Known limits and boundaries',
    );
  });

  it('documents silent worker stalls, mid-swarm restarts, and the coordinator CI wait rule (#4617)', () => {
    const portableInSwarm = section(harnesses, '### Portable actions in a swarm');
    const ciWaitLine = portableInSwarm
      .split('\n')
      .find((line) => line.startsWith('**Waiting for external GitHub Actions CI'));
    expect(ciWaitLine, 'missing CI wait rule paragraph').toBeDefined();
    assertAllPresent(
      ciWaitLine!,
      [
        '`queue-coord-<n>`',
        'never park on board wait',
        'zero active helpers',
        'scripts/ci/ciStatus.mjs',
        '`[done]`',
        'before parking',
      ],
      'coordinator CI wait rule',
    );

    const handoff = section(harnesses, '### Coordinator handoff and context hygiene');
    const stallLine = handoff
      .split('\n')
      .find((line) => line.startsWith('- **Silent worker stall'));
    expect(stallLine, 'missing silent worker stall bullet').toBeDefined();
    assertAllPresent(
      stallLine!,
      [
        '`post_message`',
        '`waiting`',
        'never ending with plain text only',
        '`status`',
        '`kill`',
        'new roster name',
        'worktree',
      ],
      'silent worker stall rule',
    );

    const restartLine = handoff
      .split('\n')
      .find((line) => line.startsWith('- **Environment restart mid-swarm'));
    expect(restartLine, 'missing environment restart bullet').toBeDefined();
    assertAllPresent(
      restartLine!,
      [
        '`killed`',
        'not reusable',
        'worktrees',
        'open PRs',
        'queue-coord-<n+1>',
        'painel.py lock',
        '--previous',
        'remaining steps',
      ],
      'environment restart mid-swarm rule',
    );
  });

  it('dynamically verifies every painel.py subcommand and flag cited in ## Shared-board swarm harnesses', () => {
    const swarm = section(harnesses, '## Shared-board swarm harnesses');
    const cited = extractPainelCitations(swarm);

    for (const core of CORE_MULTI_QUEUE_SUBCOMMANDS) {
      expect(cited.has(core), `missing core painel.py subcommand "${core}"`).toBe(true);
    }

    for (const [subcommand, flags] of cited) {
      const help = execFileSync('python3', [PAINEL_PY, subcommand, '--help'], {
        encoding: 'utf8',
      });
      for (const flag of flags) {
        expect(
          hasHelpFlag(help, flag),
          `painel.py ${subcommand} --help missing cited flag ${flag}`,
        ).toBe(true);
      }
    }
  }, 30_000);

  it('rejects truncated prefix flags and captures underscore typos and path-prefixed painel.py citations', () => {
    const sampleHelp = [
      'options:',
      '  -h, --help           show this help message and exit',
      '  --session SESSION    coordinator session id',
      '  --login LOGIN        GitHub login',
      '  --previous PREVIOUS  previous coordinator session id',
      '  --force              release another reservation',
    ].join('\n');

    for (const exact of ['--help', '--session', '--login', '--previous', '--force']) {
      expect(hasHelpFlag(sampleHelp, exact), `expected exact flag ${exact}`).toBe(true);
    }
    for (const prefixTypo of ['--log', '--prev', '--for', '--sess']) {
      expect(
        hasHelpFlag(sampleHelp, prefixTypo),
        `prefix typo ${prefixTypo} must not match`,
      ).toBe(false);
    }

    const cited = extractPainelCitations(
      [
        'Use `painel.py lock_ttl <store> --session_id foo --queue=default`.',
        'Or `python3 .agents/skills/implementar-fila/painel/painel.py bad_sub --bad_flag=1`.',
      ].join('\n'),
    );

    expect(cited.has('lock_ttl')).toBe(true);
    expect(cited.has('lock')).toBe(false);
    expect([...(cited.get('lock_ttl') ?? [])].sort()).toEqual([
      '--queue',
      '--session_id',
    ]);

    expect(cited.has('bad_sub')).toBe(true);
    expect([...(cited.get('bad_sub') ?? [])]).toEqual(['--bad_flag']);

    const crossSpan = extractPainelCitations(
      'See `foo`, where painel.py lock runs, and `painel.py bogus --bad`.',
    );
    expect(crossSpan.has('lock')).toBe(false);
    expect(crossSpan.has('bogus')).toBe(true);
    expect([...(crossSpan.get('bogus') ?? [])]).toEqual(['--bad']);
  });

  it('links docs/FLOW.md and the three workflow skills to HARNESSES.md#shared-board-swarm-harnesses', () => {
    const flowIntro = between(
      flow,
      '### Harness mapping',
      '\n## For the owner, in the three chats',
    );
    expect(flowIntro).toContain('HARNESSES.md#shared-board-swarm-harnesses');
    expect(flowIntro).toContain('precedence');

    const detalharIntro = between(detalhar, '### Harness mapping', '\n## Arguments');
    expect(detalharIntro).toContain('HARNESSES.md#shared-board-swarm-harnesses');

    const implementarIntro = between(
      implementar,
      '### Harness mapping',
      '\n## Arguments',
    );
    expect(implementarIntro).toContain('HARNESSES.md#shared-board-swarm-harnesses');
    expect(implementarIntro).toContain('precedence');
    // 620 before stage #4639, which may add 4 lines (decision 25 of #4639); the 625 ceiling of contextUsage.test.ts follows.
    expect(implementar.split('\n').length).toBeLessThanOrEqual(624);

    const supervisionarIntro = between(
      supervisionar,
      '### Harness mapping',
      '\n## Arguments',
    );
    expect(supervisionarIntro).toContain('HARNESSES.md#shared-board-swarm-harnesses');
    expect(supervisionarIntro).toContain('precedence');
  });

  it('names no third-party product or model across all five touched doc and skill files', () => {
    for (const path of TOUCHED_DOCS) {
      const content = readFileSync(path, 'utf8');
      for (const re of BANNED_THIRD_PARTY) {
        expect(content, `${path} matched banned pattern ${re}`).not.toMatch(re);
      }
    }
  });
});
