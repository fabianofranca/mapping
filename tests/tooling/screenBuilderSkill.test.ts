// @vitest-environment node
// Stage #3584, phase SB4 (decision 18): the `screen-builder` skill of the example workspace and the
// "Building a screen" section of the agent guide say the same thing with the same tools.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { describe, expect, it } from 'vitest';
import { operationSchema } from '../../mcp/operations';
import { createServer } from '../../mcp/server';
import { SCREEN_LIBRARIES } from '../support/screenLibraries';
import { treeSamples } from '../support/treeSamples';
import { libraryWorkspace, plan } from '../mcp/createTreeSupport';

const read = (path: string) => readFileSync(path, 'utf8');
const SKILL_PATH = 'examples/workspace/.agents/skills/screen-builder/SKILL.md';
const SKILL = existsSync(SKILL_PATH) ? read(SKILL_PATH) : '';
const GUIDE = read('docs/AGENT-GUIDE.md');
const GUIDE_SECTION_TITLE = '### Building a screen';
const SECTIONS = [
  'When to use',
  'The flow',
  'Design checklist',
  'From a reference image',
  'When the library lacks something',
  'Findings inform, they never block',
];
const STEPS = [
  'Understand the input',
  'Read the library',
  'A plan in words',
  'Choose the components',
  'Build without geometry',
  'Check and fix',
  'Propose with a rationale',
];

/** The frontmatter between the first two `---` lines. */
function frontmatter(text: string): string {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(text);
  if (!match) throw new Error('frontmatter not found');
  return match[1]!;
}

/** The body of the `## <title>` section of the skill, up to the next `## `. */
function skillSection(title: string): string {
  const start = SKILL.indexOf(`\n## ${title}\n`);
  if (start < 0) return '';
  const rest = SKILL.slice(start + 1);
  const next = rest.slice(3).search(/\n## /);
  return next < 0 ? rest : rest.slice(0, next + 3);
}

/** The guide's section, up to the next heading of level 1 to 3. */
function guideSection(): string {
  const start = GUIDE.indexOf(`\n${GUIDE_SECTION_TITLE}\n`);
  if (start < 0) return '';
  const rest = GUIDE.slice(start + 1);
  const next = rest.slice(3).search(/\n#{1,3} /);
  return next < 0 ? rest : rest.slice(0, next + 3);
}

async function toolNames(): Promise<string[]> {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createServer({ roots: [] }).connect(serverSide);
  const client = new Client({ name: 'teste', version: '0' });
  await client.connect(clientSide);
  const { tools } = await client.listTools();
  await client.close();
  return tools.map((tool) => tool.name);
}

const operationNames = (): string[] =>
  operationSchema.options.map((option) => String(option.shape.op.value));

/** Every backticked token of the text. */
function backticked(text: string): string[] {
  return [...text.matchAll(/`([^`\n]+)`/g)].map((match) => match[1]!);
}

/** The tools and batch operations a text cites in backticks, sorted. */
async function cited(text: string): Promise<string[]> {
  const known = new Set([...(await toolNames()), ...operationNames()]);
  return [...new Set(backticked(text).filter((token) => known.has(token)))].sort();
}

/** Backticked tokens written like a tool or an operation (`snake_case`) that the server does not have. */
async function unknownToolLike(text: string): Promise<string[]> {
  const known = new Set([...(await toolNames()), ...operationNames()]);
  return [
    ...new Set(
      backticked(text).filter(
        (token) => /^[a-z][a-z0-9]*(_[a-z0-9]+)+$/.test(token) && !known.has(token),
      ),
    ),
  ];
}

/** The texts no skill or guide section may carry: another library, a platform or a benchmark case. */
function forbiddenTexts(): string[] {
  const libraries = readdirSync('libraries', { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name !== 'notes')
    .map((entry) => entry.name);
  const cases = JSON.parse(read('scripts/testing/screen-bench/cases.json')) as {
    request?: string;
    reference?: { name?: string };
  }[];
  const caseTexts = cases
    .flatMap((c) => [c.request, c.reference?.name])
    .filter((t) => !!t) as string[];
  return [...libraries, ...caseTexts];
}

const PLATFORM_WORDS = /\b(android|ios|kotlin|compose|material|flutter|swiftui|figma)\b/i;

describe('screen-builder skill', () => {
  it('is in the example workspace', () => {
    expect(existsSync(SKILL_PATH)).toBe(true);
  });

  it('has the name and an English printable-ASCII description with the four triggers', () => {
    const fm = frontmatter(SKILL);
    expect(fm).toMatch(/^name: screen-builder$/m);
    const description = /^description: (.+)$/m.exec(fm)?.[1] ?? '';
    expect(/^[ -~]+$/.test(description)).toBe(true);
    expect(description).toMatch(/written request/i);
    expect(description).toMatch(/reference image/i);
    expect(description).toMatch(/screenshot/i);
    expect(description).toMatch(/mockup/i);
    expect(description).toMatch(/convert/i);
    expect(description).toMatch(/existing screen/i);
  });

  it('has the six sections, in order', () => {
    const titles = [...SKILL.matchAll(/^## (.+)$/gm)].map((match) => match[1]);
    expect(titles).toEqual(SECTIONS);
  });

  it('has the seven steps of the flow, in order, and no "Later:" line', () => {
    const flow = skillSection('The flow');
    const steps = [...flow.matchAll(/^### (\d+)\. (.+)$/gm)];
    expect(steps.map((match) => match[1])).toEqual(['1', '2', '3', '4', '5', '6', '7']);
    expect(steps.map((match) => match[2])).toEqual(STEPS);
    const bodies = flow.split(/^### /m).slice(1);
    // No step waits for a later tool: step 4 chooses with the field sheet, `get_component` and `render_catalog` (#5409, C2).
    const withLater = bodies
      .map((body, index) => (/^Later: .+\.$/m.test(body) ? index + 1 : 0))
      .filter((n) => n > 0);
    expect(withLater).toEqual([]);
  });

  it('has the design checklist of version 1', () => {
    const checklist = skillSection('Design checklist');
    for (const text of [
      'tokens',
      'closer',
      'margin',
      'start edge',
      'primary action',
      'three text levels',
      '4.5:1',
      '3:1',
      'touch target',
      'label',
      'sentence case',
    ]) {
      expect(checklist.toLowerCase(), text).toContain(text.toLowerCase());
    }
  });

  it('has the missing-library order and its neutral defaults', () => {
    const missing = skillSection('When the library lacks something');
    for (const text of [
      'multiples of 4',
      '360',
      '800',
      '1280',
      '#FFFFFF',
      'open_thread',
    ]) {
      expect(missing, text).toContain(text);
    }
    expect(missing.indexOf('tokens')).toBeLessThan(missing.indexOf('neutral default'));
  });

  it('says "Seven steps", has no States step and keeps the how-to as a paragraph after step 5 (decision 18)', () => {
    const flow = skillSection('The flow');
    expect(flow).toMatch(/^Seven steps\./m);
    expect(flow).not.toMatch(/in this order|silent skip/);
    expect(flow).not.toMatch(/^### \d+\. States/m);
    const three = flow.split(/^### /m).find((body) => body.startsWith('3. ')) ?? '';
    expect(three).not.toMatch(/states the screen needs/i);
    const paragraph = flow
      .split('\n')
      .find((line) => line.startsWith('**States, when the person asks.**'));
    expect(paragraph, 'the how-to paragraph').toBeDefined();
    for (const text of ['`variantOf`', '`get_tree`', '`create_tree`', '`omitted`'])
      expect(paragraph, text).toContain(text);
    expect(flow.indexOf('**States, when the person asks.**')).toBeGreaterThan(
      flow.indexOf('### 5. Build without geometry'),
    );
    expect(flow.indexOf('**States, when the person asks.**')).toBeLessThan(
      flow.indexOf('### 6. Check and fix'),
    );
    expect(skillSection('Design checklist')).not.toMatch(/Every state of the data/);
  });

  it('builds with what the libraries offer and offers no library of its own pieces (decisions 21 and 22)', () => {
    const missing = skillSection('When the library lacks something');
    expect(missing).toMatch(/what their components accept/i);
    expect(missing).toMatch(/limited to what the libraries offer/i);
    expect(missing).toMatch(/plain marking with a free annotation/i);
    expect(missing).toMatch(/library work/i);
    expect(missing).toContain('`spec-author`');
    expect(missing).not.toMatch(/own pieces|\$tokenNamed|The project's own pieces/);
  });

  it('never makes a finding block the build', () => {
    const findings = skillSection('Findings inform, they never block');
    expect(findings).toMatch(/never refuse to build/i);
    expect(findings).toContain('open_thread');
    expect(findings).toMatch(/rationale/i);
  });

  it('describes the reference-image resources and prescribes no step, order or strategy', () => {
    const reference = skillSection('From a reference image');
    const first = reference.replace(/^## .+\n+/, '').split(/(?<=\.)\s/)[0]!;
    expect(first).toMatch(/resources/i);
    expect(reference).toMatch(/decides? the strategy with the user/i);
    expect(reference).not.toMatch(/^\s*\d+\.\s/m);
    expect(reference).not.toMatch(/^### /m);
    for (const text of [
      'add_container',
      'density',
      'beside',
      'get_container_file',
      'get_marking_image',
      'outlineChildren',
      'create_marking',
      'create_layer',
      'create_annotation',
      'create_arrow',
      'render_container',
      'compare',
    ]) {
      expect(reference, text).toContain(text);
    }
  });

  it('cites only tools and operations that exist', async () => {
    expect(await unknownToolLike(SKILL)).toEqual([]);
    expect(await unknownToolLike(guideSection())).toEqual([]);
  });

  it('cites, in "The flow" and "From a reference image", the same tools as the guide section', async () => {
    const skill = await cited(
      `${skillSection('The flow')}\n${skillSection('From a reference image')}`,
    );
    const guide = await cited(guideSection());
    expect(skill.length).toBeGreaterThan(12);
    expect(guide).toEqual(skill);
  });

  it('names no other library, platform or benchmark case, and its only example is Team in ui', () => {
    const guide = guideSection();
    for (const [name, text] of [
      ['skill', SKILL],
      ['guide', guide],
    ] as const) {
      expect(text.length, name).toBeGreaterThan(0);
      const lower = text.toLowerCase();
      for (const forbidden of forbiddenTexts()) {
        expect(
          lower.includes(forbidden.toLowerCase()),
          `${name} cites "${forbidden}"`,
        ).toBe(false);
      }
      expect(PLATFORM_WORDS.test(text), `${name} names a platform`).toBe(false);
    }
    expect(SKILL).toMatch(/ui\/[a-z-]+/);
    expect(SKILL).toContain('Team');
  });

  it('builds with one tree: step 5 names `create_tree` and step 6 reads the node', () => {
    const flow = skillSection('The flow');
    const step = (n: number) =>
      flow.split(/^### /m).find((body) => body.startsWith(`${n}. `)) ?? '';
    expect(step(5)).toContain('`create_tree`');
    expect(step(5)).not.toMatch(/Later:/);
    expect(step(6)).toContain('`errors[].node`');
    expect(step(6)).toContain('`issues.new[].node`');
    expect(SKILL).not.toMatch(/intent tree will/i);
  });

  it('shows the Team screen as a tree, valid on the `ui` library and with no geometry', async () => {
    const blocks = [...SKILL.matchAll(/```json\n([\s\S]*?)\n```/g)].map(
      (match) => match[1]!,
    );
    expect(blocks.length).toBeGreaterThan(0);
    await expectExamplesAreTheFixture(blocks);
  });
});

/** The fixture's `add_container` operations, by their `as`. */
function fixtureContainers(): Map<unknown, Record<string, unknown>> {
  const fixture = JSON.parse(
    read('tests/fixtures/screen-libraries/screens/ui-team.operations.json'),
  ) as Record<string, unknown>[];
  return new Map(
    fixture.filter((op) => op.op === 'add_container').map((op) => [op.as, op]),
  );
}

/**
 * Every json block of an example is a batch of `add_container` (as in the fixture) and `create_tree` operations;
 * the first tree is the Team sample of the `ui` library, no node has geometry, and the whole batch is valid.
 */
async function expectExamplesAreTheFixture(blocks: string[]): Promise<void> {
  const containers = fixtureContainers();
  const ui = SCREEN_LIBRARIES.find((lib) => lib.id === 'ui')!;
  const ws = await libraryWorkspace([ui]);
  try {
    for (const block of blocks) {
      const ops = JSON.parse(block) as Record<string, unknown>[];
      expect(
        ops.every((op) => op.op === 'add_container' || op.op === 'create_tree'),
      ).toBe(true);
      for (const op of ops.filter((o) => o.op === 'add_container'))
        expect(containers.get(op.as), JSON.stringify(op)).toEqual(op);
      const trees = ops.filter((o) => o.op === 'create_tree');
      expect(trees.length).toBeGreaterThan(0);
      expect(trees[0]!.tree).toEqual(treeSamples(ui).team);
      expect(JSON.stringify(trees)).not.toMatch(/"(rect|at)"/);
      const planned = await plan(ws.mcp, ops);
      expect(planned.valid, JSON.stringify(planned.errors)).toBe(true);
      expect(planned.issues.new).toEqual([]);
    }
  } finally {
    await ws.close();
  }
}

describe('guide section "Building a screen"', () => {
  it('sits inside "Changing a project", right after "Assembling a container with components"', () => {
    const changing = GUIDE.indexOf('\n## Changing a project: proposals for review\n');
    const assembling = GUIDE.indexOf('\n### Assembling a container with components\n');
    const building = GUIDE.indexOf(`\n${GUIDE_SECTION_TITLE}\n`);
    expect(changing).toBeGreaterThan(0);
    expect(assembling).toBeGreaterThan(changing);
    expect(building).toBeGreaterThan(assembling);
    const between = GUIDE.slice(changing + 1, building);
    expect(between.match(/^## /gm)).toEqual(['## ']);
    const headings = [
      ...GUIDE.slice(assembling + 1, building).matchAll(/^#{2,3} (.+)$/gm),
    ].map((match) => match[1]);
    expect(headings).toEqual(['Assembling a container with components']);
  });

  it('carries the seven steps, the checklist, the resources, the missing-library rules and the Team example', () => {
    const section = guideSection();
    for (const step of STEPS) expect(section, step).toContain(step);
    for (const text of [
      '4.5:1',
      'multiples of 4',
      'open_thread',
      'never refuse',
      '`ui/',
      'Team',
    ]) {
      expect(section.toLowerCase(), text).toContain(text.toLowerCase());
    }
    expect(section).toMatch(/screen-builder/);
    expect(section).toMatch(/decides? the strategy with the user/i);
    expect(section).toMatch(/resources/i);
  });

  it('has no States step, no checklist line on states and no pointer to own pieces (decision 18)', () => {
    const section = guideSection();
    expect(section).not.toMatch(/^7\. \*\*States\.\*\*/m);
    expect(section).not.toMatch(/states the screen needs/i);
    expect(section).not.toMatch(/Every state of the data covered/);
    expect(section.split('\n').filter((line) => /^\d+\. \*\*/.test(line))).toHaveLength(
      7,
    );
    expect(GUIDE).not.toContain("### The project's own pieces");
    expect(GUIDE).not.toMatch(/#5322/);
  });

  it('puts the how-to of a state in "Linking variants" and builds with what the libraries offer (decisions 18, 21)', () => {
    const link = GUIDE.slice(
      GUIDE.indexOf('### Linking variants'),
      GUIDE.indexOf('### Assembling a container'),
    );
    expect(link).toContain('When the person asks for the states of a screen');
    for (const text of ['`get_tree`', '`create_tree`', '`variantOf`', '`omitted`'])
      expect(link, text).toContain(text);
    const lacks = guideSection()
      .split('\n')
      .find((l) => l.startsWith('**When the library lacks something**'))!;
    expect(lacks).toMatch(/what their components accept/i);
    expect(lacks).toMatch(/limited to what the libraries offer/i);
    expect(lacks).toMatch(/library work/i);
    expect(lacks).not.toMatch(/own pieces/i);
    const best = GUIDE.slice(GUIDE.indexOf('\n## Best practices\n'));
    expect(best).not.toMatch(/project's own pieces/);
    expect(best).toContain('Beyond correctness');
  });

  it('shows the Team example as trees, with its empty state linked by `variantOf`', async () => {
    const section = guideSection();
    const block = /```json\n([\s\S]*?)\n```/.exec(section)?.[1];
    expect(block, 'a json block').toBeDefined();
    const shown = JSON.parse(block!) as Record<string, unknown>[];
    expect(shown.filter((op) => op.op === 'create_tree')).toHaveLength(2);
    expect(
      shown.some((op) => op.op === 'add_container' && op.variantOf === '$team'),
    ).toBe(true);
    await expectExamplesAreTheFixture([block!]);
  });

  it('builds with one tree and revises with `get_tree`, in steps 1, 5 and 6 and in the best practices', () => {
    const section = guideSection();
    const step = (n: number) =>
      section.split('\n').find((line) => line.startsWith(`${n}. `)) ?? '';
    expect(step(1)).toContain('`get_tree`');
    expect(step(5)).toContain('`create_tree`');
    expect(step(6)).toContain('`errors[].node`');
    const best = GUIDE.slice(GUIDE.indexOf('\n## Best practices\n'));
    expect(best).toContain('`create_tree`');
    expect(best).toContain('`get_tree`');
  });

  it('assembles a container with one tree and an example in `ui`, naming no other library', () => {
    const start = GUIDE.indexOf('\n### Assembling a container with components\n');
    const end = GUIDE.indexOf(`\n${GUIDE_SECTION_TITLE}\n`);
    const assembling = GUIDE.slice(start, end);
    expect(assembling).toContain('`create_tree`');
    expect(assembling).toContain('"type": "ui/screen"');
    expect(assembling).not.toMatch(/material3\/m3-column/);
  });
});

describe('variants are also states', () => {
  it('the guide says it in "When to link", in the concepts and in the `missingTypes` hint', () => {
    const link = GUIDE.slice(
      GUIDE.indexOf('### Linking variants'),
      GUIDE.indexOf('### Assembling a container'),
    );
    expect(link).toMatch(
      /another size or in another state\*\* \(empty, loading, error\)/,
    );
    expect(link).toMatch(/Do not link screens that merely look alike/);
    const hint = link
      .split('\n')
      .find((line) => line.startsWith('- **`missingTypes` is a hint'))!;
    expect(hint).toMatch(/empty state/);
    const concept = GUIDE.split('\n').find((line) =>
      line.startsWith('- **Variants of a screen.**'),
    )!;
    expect(concept).toMatch(/or in another state \(empty, loading, error\)/);
  });

  it('`variantOf` says "the same screen in another size or state" in the batch schema', async () => {
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await createServer({ roots: [] }).connect(serverSide);
    const client = new Client({ name: 'teste', version: '0' });
    await client.connect(clientSide);
    // The tools list only the op names (stage #4002, B1): the operations' shapes come from `get_operations`.
    const listed = await client.callTool({ name: 'get_operations', arguments: {} });
    const names = (
      JSON.parse((listed.content as { text: string }[])[0]!.text) as {
        operations: { op: string }[];
      }
    ).operations.map((entry) => entry.op);
    let text = '';
    for (let at = 0; at < names.length; at += 20) {
      const part = await client.callTool({
        name: 'get_operations',
        arguments: { ops: names.slice(at, at + 20) },
      });
      text += (part.content as { text: string }[])[0]!.text;
    }
    await client.close();
    expect(text).toContain('the same screen in another size or state');
    expect(text).not.toContain('the same screen in another size)');
  });
});

describe('the docs cite the skill', () => {
  const BEGIN =
    '<!-- mapping:begin (gerenciado pelo setup.sh; não edite entre estas linhas) -->';
  const END = '<!-- mapping:end -->';
  const blockOf = (path: string): string => {
    const text = read(path);
    return text.slice(text.indexOf(BEGIN), text.indexOf(END) + END.length);
  };

  it('the workspace README and the skills README name the third skill and the summary line', () => {
    const readme = read('examples/workspace/README.md');
    expect(readme).toContain('screen-builder');
    expect(readme).toContain('screen-builder.SKILL.md');
    expect(readme).toContain('.agents/skills/screen-builder');
    expect(readme).toContain('`Screen skill:`');
    const skills = read('examples/workspace/.agents/skills/README.md');
    expect(skills).toContain('`screen-builder`');
    expect(skills).toContain('`Screen skill:`');
  });

  it('the Portuguese workspace README mentions the skill', () => {
    expect(read('mappings-workspace/README.md')).toContain('screen-builder');
  });

  it.each(['examples/workspace/AGENTS.md', 'mappings-workspace/AGENTS.md'])(
    'the managed block of %s has the section, the flow item and the structure row',
    (path) => {
      const block = blockOf(path);
      const spec = block.indexOf('## Skill `spec-author`');
      const screen = block.indexOf('## Skill `screen-builder`');
      expect(spec).toBeGreaterThan(-1);
      expect(screen).toBeGreaterThan(spec);
      expect(screen).toBeLessThan(block.indexOf('## The tools at a glance'));
      const section = block.slice(screen, block.indexOf('## The tools at a glance'));
      expect(section).toContain('.agents/skills/screen-builder/SKILL.md');
      const flow = block.slice(block.indexOf('## The tools at a glance'));
      expect(flow).toContain('`screen-builder`');
      const row = block.split('\n').find((l) => l.startsWith('| `.agents/skills/`'))!;
      for (const name of ['spec-author', 'watch-conversations', 'screen-builder']) {
        expect(row).toContain(name);
      }
    },
  );

  it('the two managed blocks are the same', () => {
    expect(blockOf('mappings-workspace/AGENTS.md')).toBe(
      blockOf('examples/workspace/AGENTS.md'),
    );
  });

  it('docs/MCP.md cites the skill in the installation and in the release assets', () => {
    const mcp = read('docs/MCP.md');
    expect(mcp.split('screen-builder.SKILL.md').length - 1).toBeGreaterThanOrEqual(2);
    expect(mcp).toContain('.agents/skills/screen-builder');
  });
});
