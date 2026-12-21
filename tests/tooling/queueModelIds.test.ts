// @vitest-environment node
// Fast track #5727: every session of the delivery workflow is created with an exact model id. "Model use" of
// `docs/PROCESS.md` holds the current ids; the other texts and the panel's default tiers follow it.
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { painel, painelOk } from '../support/painel';
import { section } from '../support/textSlice';

const read = (file: string) => readFileSync(file, 'utf8');
const skill = (name: string) => `.agents/skills/${name}/SKILL.md`;
const PAINEL = '.agents/skills/implementar-fila/painel/painel.py';
const FLOW = read('docs/FLOW.md');

/** The bullet or paragraph (one line) that has `marker`. */
function lineWith(text: string, marker: string): string {
  const found = text.split('\n').filter((l) => l.includes(marker));
  expect(found, marker).toHaveLength(1);
  return found[0]!;
}

const RULE = lineWith(
  section(read('docs/PROCESS.md'), '## Model use (saving quota without losing quality)'),
  '**Exact model id in every created session.**',
);

function currentId(family: string): string {
  const m = RULE.match(new RegExp(`${family} \`(claude-[a-z0-9-]+)\``));
  expect(m, family).not.toBeNull();
  return m![1]!;
}

const SONNET = currentId('Sonnet');
const OPUS = currentId('Opus');
const HAIKU = currentId('Haiku');

describe('exact model ids of the workflow (#5727)', () => {
  it('"Model use" holds one id per family and says the alias stays only in subagents', () => {
    expect([SONNET, OPUS, HAIKU]).toEqual([
      'claude-sonnet-5-6',
      'claude-opus-5-6',
      'claude-haiku-5-5',
    ]);
    expect(RULE).toContain('never the alias');
    expect(RULE).toContain('subagents');
  });

  it('no text of the workflow names another version', () => {
    // `spec-author` is an input of the MCP release: it changes with a version of its own.
    const skills = readdirSync('.agents/skills').filter((n) => n !== 'spec-author');
    const files = [
      ...skills.map(skill),
      'docs/FLOW.md',
      'docs/PROCESS.md',
      '.github/workflows/tester-api.yml',
      PAINEL,
    ];
    const stale = files.flatMap((file) =>
      (read(file).match(/claude-(?:sonnet|opus|haiku)-[0-9][0-9-]*/g) ?? [])
        .filter((id) => ![SONNET, OPUS, HAIKU].includes(id))
        .map((id) => `${file}: ${id}`),
    );
    expect(stale).toEqual([]);
  });

  it('implementar-fila turns every family name into the id, and a successor keeps the id of its child', () => {
    const rule = lineWith(
      section(read(skill('implementar-fila')), '## 3. Per stage'),
      '**Exact model id in each session**',
    );
    for (const id of [SONNET, OPUS, HAIKU]) expect(rule).toContain(`\`${id}\``);
    expect(rule).toContain('never the alias');
    expect(rule).toContain('`last_served_model`');
  });

  it('the sessions created outside the queue also get the id', () => {
    const review = section(FLOW, '## Code review');
    expect(lineWith(review, 'it creates up to 3 reviewer sessions per night')).toContain(
      `\`${SONNET}\``,
    );
    expect(lineWith(review, 'the title "CR — coordenador (não arquivar)"')).toContain(
      `\`${SONNET}\``,
    );
    expect(
      lineWith(read(skill('supervisionar-fila')), 'titled `Detalhamento #<n>`'),
    ).toContain(`\`${SONNET}\``);
    expect(
      lineWith(
        read(skill('via-rapida')),
        'also creates this session when the owner asks',
      ),
    ).toContain(`\`${SONNET}\``);
  });

  it('the cost command of the archiving carries `served=`', () => {
    const cost = lineWith(
      read(skill('implementar-fila')),
      "- **Cost:** each child's cost",
    );
    expect(cost).toContain('model=… effort=… [served=…]');
  });
});

describe('painel.py cost with an alias in model= (#5727)', () => {
  let dir = '';
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'painel-model-'));
    painelOk(['init', dir]);
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const cost = (...pairs: string[]) =>
    painel(['cost', dir, 'sess_a', 'usd=1', 'ctx=100000', 'kind=fase', ...pairs]);
  const written = () =>
    (
      JSON.parse(read(path.join(dir, 'meta.json'))) as Array<{
        sessions: Array<{ cost: Record<string, unknown> }>;
      }>
    )[0]!.sessions[0]!.cost;

  it('without served= it writes and warns', () => {
    const r = cost('model=sonnet');
    expect(r.code).toBe(0);
    expect(r.out).toContain('model=sonnet is an alias: add served=');
    expect(written()).toMatchObject({ usd: 1, model: 'sonnet' });
  });

  it.each([
    [['model=sonnet', `served=${SONNET}`]],
    [[`model=${SONNET}`]],
    [['model=antigravity-runner']],
    [[]],
  ])('%j gives no warning', (pairs) => {
    const r = cost(...pairs);
    expect(r.code).toBe(0);
    expect(r.out).not.toContain('is an alias');
  });
});
