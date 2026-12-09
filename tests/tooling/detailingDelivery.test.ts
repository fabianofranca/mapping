// @vitest-environment node
// Phase DL5 (stage #4639): `detalhar-backlog` asks whether a group is one integrated delivery or separate stages, defaults to the
// delivery, and plans it as workstreams (`A1`, `B1`, ..., `INT`) checked by `phase-plan --streams`. The names of the script's field,
// flag and phase code come from a real run of `painel.py`, never from a regex over its source, so the text and the script stay in sync.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PROTOCOL_TERMS } from './portugueseAllowlist';

const SCRIPT = '.claude/skills/implementar-fila/painel/painel.py';
const SKILL_PATH = '.agents/skills/detalhar-backlog/SKILL.md';
const SKILL = readFileSync(SKILL_PATH, 'utf8');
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

const flat = (text: string): string => text.replace(/\s+/g, ' ');

const ARGUMENTS = flat(between(SKILL, '## Arguments', '## Rule for questions'));
const GROUPING = flat(between(SKILL, '## 2. Grouping', '## 3. Detailing'));
const DETAILING = flat(between(SKILL, '## 3. Detailing', '## 4. During'));
const DURING = flat(between(SKILL, '## 4. During', '## 5. Final summary'));

const RECOMMENDED = 'Entrega integrada (Recomendado)';
const SEPARATE = 'Etapas separadas';

describe('detalhar-backlog: the script names the text quotes (stage #4639)', () => {
  it(
    '`phase-plan` takes `--streams` and the skill quotes it with its value form',
    () => {
      const help = flat(run(['phase-plan', '--help']).stdout);
      expect(help).toContain('--streams A:#<issue>,');
      expect(DETAILING).toContain('phase-plan --streams A:#<issue>,');
    },
    TIMEOUT,
  );

  it(
    'a delivery plan with the skill’s codes passes the script, and the skill names them',
    () => {
      const plan = [
        'A1 | sub=#0 | effort=high | after=none | toca=src/model/a.ts (novo)',
        'B1 | sub=#0 | effort=high | after=none | toca=src/model/b.ts (novo)',
        'INT | sub=#0 | effort=high | after=A1, B1 | toca=docs/FLOW.md#fix-phase',
      ].join('\n');
      const out = run(['phase-plan', '--streams', 'A:#1,B:#2', '-'], plan);
      expect(out.stdout.split('\n')[0]).toBe('ok');
      expect(out.stdout).toContain('fases=A1:#0:high:-,B1:#0:high:-,INT:#0:high:A1+B1');
      expect(DETAILING).toContain('`INT`');
      expect(DETAILING).toContain('`<letter><n>`');
      expect(DURING).toContain('streams=');
    },
    TIMEOUT,
  );
});

describe('detalhar-backlog: "Arguments" (decisions 20 and 22)', () => {
  it('2 or more `#n` are a delivery candidate that is asked', () => {
    expect(ARGUMENTS).toMatch(/2 or more `#n`/);
    expect(ARGUMENTS).toMatch(/integrated delivery/);
    expect(ARGUMENTS).toMatch(/asked|asks/);
  });

  it('`sem-agrupar` keeps every issue its own stage without asking', () => {
    expect(ARGUMENTS).toMatch(
      /`sem-agrupar`: skips the grouping[^.]*each issue becomes its own stage[^.]*(without asking|asks nothing)/,
    );
  });
});

describe('detalhar-backlog: "2. Grouping" (decisions 1, 20 and 22)', () => {
  it('the grouping prompt proposes deliveries: at most 6 issues, a larger group split in two, `ready` yes and `in-progress` never', () => {
    expect(GROUPING).toMatch(/integrated delivery/);
    expect(GROUPING).toMatch(/at most 6 issues/);
    expect(GROUPING).toMatch(/split into as many deliveries as needed/);
    expect(GROUPING).toMatch(/`ready`[^.]*never[^.]*`in-progress`/);
  });

  it('each group question has the two labels, the delivery first and recommended', () => {
    expect(GROUPING).toContain(`${RECOMMENDED}`);
    expect(GROUPING).toContain(SEPARATE);
    expect(GROUPING.indexOf(RECOMMENDED)).toBeLessThan(GROUPING.indexOf(SEPARATE));
  });

  it('a dismissed question or an "Other" without a choice is the integrated delivery, recorded as "default: integrated delivery"', () => {
    expect(GROUPING).toMatch(/dismissed/);
    expect(GROUPING).toMatch(/"Other" without a choice/);
    expect(GROUPING).toContain('default: integrated delivery');
  });
});

describe('detalhar-backlog: "3. Detailing", the frozen message (decisions 19, 21 and 24)', () => {
  it('a delivery gets the `**Workstreams:**` line, `<letter><n>` phases and `INT` last', () => {
    expect(DETAILING).toContain('`**Workstreams:** A #a, B #b`');
    expect(DETAILING).toMatch(/last phase is `INT`, after every other phase/);
  });

  it('one bump phase per format family and schema, every other phase writing under it after it', () => {
    expect(DETAILING).toMatch(/bump phase/);
    expect(DETAILING).toMatch(/one bump phase per format family and schema/i);
    expect(DETAILING).toMatch(/after the bump phase/);
  });

  it('`INT` runs the full gates, `npm run test:e2e` included', () => {
    expect(DETAILING).toContain(
      '`npm run lint && npm run typecheck && npm test && npm run build`',
    );
    expect(DETAILING).toContain('`npm run test:e2e`');
  });

  it('`INT` carries the **Testador** with the scripts per workstream', () => {
    expect(DETAILING).toMatch(
      /`INT` also carries the \*\*Testador\*\* section, with the scripts per workstream/,
    );
    expect(DETAILING).toContain('`A: R111; B: R97, R108`');
  });

  it('every format raise is the family plus "provisional", gated through a named constant', () => {
    expect(DETAILING).toContain('`formato: spec (provisional)`');
    expect(DETAILING).toMatch(/named constant/);
    expect(DETAILING).toMatch(/never a bare number/);
  });

  it('the report carries the delivery line, `Entrega:`', () => {
    expect(DETAILING).toMatch(/Entrega: <streams=A:#a,B:#b of a delivery, or "nenhuma">/);
  });
});

describe('detalhar-backlog: "4. During", the `PRONTA` check of a delivery', () => {
  it('absorbed issues closed as duplicates and `streams=` consistent with the sub-issues', () => {
    expect(DURING).toMatch(
      /A delivery \(`Entrega:` with `streams=`\) also passes the delivery check: the `\*\*Workstreams:\*\*` line of the body says the same/,
    );
    expect(DURING).toMatch(/with the \*\*Testador\*\* section on `INT`/);
    expect(DURING).toMatch(/absorbed[^.]*closed as duplicates/);
    expect(DURING).toMatch(/`streams=`[^.]*(consistent|matches)[^.]*sub-issues/);
    expect(DURING).toContain('phase-plan --streams');
  });
});

describe('detalhar-backlog: the picker labels pass the Portuguese guard', () => {
  it.each([RECOMMENDED, SEPARATE])(
    '"%s" is a protocol term of the owner chat, sourced from the skill',
    (term) => {
      const hit = PROTOCOL_TERMS.find((t) => t.term === term);
      expect(hit).toBeDefined();
      expect(hit?.group).toBe('owner-chat');
      expect(hit?.source).toBe(SKILL_PATH);
    },
  );
});
