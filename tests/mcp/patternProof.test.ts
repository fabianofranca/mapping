import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { IntentNode } from '../../src/model/intentTree';
import {
  SCREEN_LIBRARIES,
  readOperations,
  readSpecJson,
} from '../support/screenLibraries';
import { TEAM_BY_ROLES } from '../support/roleTreeSamples';
import { runOperations } from './designAuditSupport';
import {
  PROJECT,
  applyBatch,
  libraryWorkspace,
  plan,
  type Served,
} from './createTreeSupport';

// The proof by creation of the reference patterns of `ui` (stage #3591, decision 15): each pattern file is
// created with `create_tree` in a container of a class the pattern applies in, each state in a container linked
// with `variantOf`, and the batch plans with no error and no pending item. `team-list` has no design finding;
// `team-list-wide` has the three of the library's own screen margin (see below). `team-list` is also the fixture's Team screen read back.

const UI = SCREEN_LIBRARIES.find((l) => l.id === 'ui')!;

interface PatternFile {
  tree: IntentNode;
  states?: { id: string; name?: string; tree: IntentNode }[];
}

interface Entry {
  id: string;
  file: string;
  appliesIn: Record<string, string[]>;
}

/** Where `get_pattern` reads the library: its folder under the roots, or the copy the project applied. */
const SOURCES = [
  { name: 'by path', args: { path: `${PROJECT}/specs/ui` } },
  { name: 'from the applied copy', args: { project: PROJECT, specId: 'ui' } },
] as const;

/** The pattern as `get_pattern` returns it: the trees an agent would hand to `create_tree`. */
async function fetchPattern(
  ws: Served,
  source: (typeof SOURCES)[number],
  id: string,
): Promise<PatternFile> {
  const result = await ws.mcp.call<PatternFile>('get_pattern', { ...source.args, id });
  expect(result.isError, `${source.name}: ${id}`).not.toBe(true);
  return result.data;
}

const patterns = readSpecJson(UI).patterns as Entry[];
const containerOf = (id: string): { name: string; width: number; height: number } => {
  const sizes = (
    readSpecJson(UI).containers as { name: string; width: number; height: number }[]
  ).reduce<Record<string, { name: string; width: number; height: number }>>(
    (all, c) => ({ ...all, [c.name]: c }),
    {},
  );
  // The class each pattern applies in: Phone is compact, Desktop is expanded.
  return sizes[id === 'team-list' ? 'Phone' : 'Desktop']!;
};

/** The batch that creates a pattern: its container, its tree and one linked container per state. */
function creation(entry: Entry, file: PatternFile): Record<string, unknown>[] {
  const size = containerOf(entry.id);
  const frame = (as: string, name: string, extra: object = {}) => ({
    op: 'add_container',
    as,
    name,
    width: size.width,
    height: size.height,
    background: { $token: 'surface' },
    ...extra,
  });
  return [
    frame('$main', entry.id),
    { op: 'create_tree', container: '$main', tree: file.tree },
    ...(file.states ?? []).flatMap((state, i) => [
      frame(`$s${i}`, `${entry.id} — ${state.id}`, { variantOf: '$main' }),
      { op: 'create_tree', container: `$s${i}`, tree: state.tree },
    ]),
  ];
}

describe('the reference patterns of ui are created without a problem', () => {
  let ws: Served;
  // `source name` → pattern id → what `get_pattern` returned.
  const fetched = new Map<string, Map<string, PatternFile>>();
  beforeAll(async () => {
    ws = await libraryWorkspace([UI]);
    for (const source of SOURCES) {
      const byId = new Map<string, PatternFile>();
      for (const entry of patterns)
        byId.set(entry.id, await fetchPattern(ws, source, entry.id));
      fetched.set(source.name, byId);
    }
  }, 60_000);
  afterAll(async () => {
    await ws?.close();
  });
  const fileOf = (source: string, id: string): PatternFile =>
    fetched.get(source)!.get(id)!;

  it('lists the two patterns of the table', () => {
    expect(patterns.map((p) => p.id)).toEqual(['team-list', 'team-list-wide']);
    for (const source of SOURCES)
      expect(
        patterns.map((p) => (fileOf(source.name, p.id).states ?? []).map((s) => s.id)),
      ).toEqual([['empty', 'loading', 'error'], []]);
  });

  it('get_pattern gives the same trees by path and from the applied copy', () => {
    for (const entry of patterns)
      expect(fileOf('by path', entry.id)).toEqual(
        fileOf('from the applied copy', entry.id),
      );
  });

  it.each(
    SOURCES.flatMap((source) =>
      patterns.map((p) => [`${source.name}: ${p.id}`, source.name, p] as const),
    ),
  )('%s: plan_changes gives no error and no new item', async (_label, source, entry) => {
    const planned = await plan(ws.mcp, creation(entry, fileOf(source, entry.id)));
    expect(planned.errors ?? []).toEqual([]);
    expect(planned.valid).toBe(true);
    expect(planned.issues.new).toEqual([]);
  });

  it.each(SOURCES.map((s) => [s.name] as const))(
    'team-list %s: the design audit gives no finding on any of its four containers',
    async (source) => {
      const entry = patterns[0]!;
      const { containers } = await runOperations(
        UI,
        creation(entry, fileOf(source, entry.id)),
      );
      expect(containers).toHaveLength(4);
      for (const { name, audit } of containers) {
        expect(audit.findings, name).toEqual([]);
        expect(audit.skipped, name).toEqual([]);
      }
    },
    60_000,
  );

  // `ui`'s `screen` pads its content by 16 units and the design guide of `ui` asks for 24 in an expanded window
  // (`design.spacing.screenMargin`), so every tree that is rooted at a `screen` gives the same three `edge-crowded`
  // findings on a desktop container: the title of the app bar and the content, on its two sides. The tree cannot
  // fix it (a `screen` has no field for it, and a tree without the `screen` is not a screen), and the phase changes
  // neither the audit nor the library, so the findings are pinned as observed, each read and judged right.
  it.each(SOURCES.map((s) => [s.name] as const))(
    'team-list-wide %s: the design audit gives only the three edge-crowded findings of the screen margin',
    async (source) => {
      const entry = patterns[1]!;
      const { containers } = await runOperations(
        UI,
        creation(entry, fileOf(source, entry.id)),
      );
      expect(containers).toHaveLength(1);
      const { audit } = containers[0]!;
      expect(audit.skipped).toEqual([]);
      expect(
        audit.findings.map((f) => [f.check, f.rule, f.discriminator, f.measured]),
      ).toEqual([
        [
          'edge-crowded',
          'spacing.screen-margin',
          'left',
          { side: 'left', distance: 16, text: 'Team' },
        ],
        ['edge-crowded', 'spacing.screen-margin', 'left', { side: 'left', distance: 16 }],
        [
          'edge-crowded',
          'spacing.screen-margin',
          'right',
          { side: 'right', distance: 16 },
        ],
      ]);
    },
    60_000,
  );
});

describe('team-list is the Team screen of the fixture', () => {
  let ws: Served;
  beforeAll(async () => {
    ws = await libraryWorkspace([UI]);
  }, 60_000);
  afterAll(async () => {
    await ws?.close();
  });

  it('its tree and its three states equal the trees get_tree reads from the four containers', async () => {
    const { created } = await applyBatch(ws, readOperations(UI.screens.team));
    const refs = created.filter((c) => c.kind === 'container').map((c) => c.ref!);
    expect(refs).toHaveLength(4);
    const read: IntentNode[] = [];
    for (const ref of refs) {
      const result = await ws.mcp.call<{
        trees: { tree: IntentNode; omitted: unknown[] }[];
      }>('get_tree', { project: PROJECT, ref });
      expect(result.isError).not.toBe(true);
      expect(result.data.trees).toHaveLength(1);
      expect(result.data.trees[0]!.omitted).toEqual([]);
      read.push(result.data.trees[0]!.tree);
    }
    const file = await fetchPattern(ws, SOURCES[1], patterns[0]!.id);
    expect(read[0]).toEqual(file.tree);
    expect((file.states ?? []).map((s) => s.tree)).toEqual(read.slice(1));
  });
});

/**
 * What the plan and the audit give for the translated Team sample, as observed and judged. On `ui` there is
 * nothing. On `blocks` (nothing declared) the library's own Team screen gives the same `edge-crowded` findings
 * (its `pane` pads its content by less than the margin the server infers) and the same skipped `type-scale`
 * check (no `design.typography.roles`), so they come from the library and not from the translation; the plan
 * has no pending item.
 */
const EDGE = (side: string) => ['edge-crowded', 'spacing.screen-margin', side];
const OBSERVED: Record<
  string,
  { pending: string[]; findings: unknown[]; skipped: unknown[] }
> = {
  ui: { pending: [], findings: [], skipped: [] },
  blocks: {
    pending: [],
    findings: [
      'left',
      'right',
      'left',
      'right',
      'left',
      'right',
      'left',
      'right',
      'left',
    ].map(EDGE),
    skipped: [
      {
        check: 'type-scale',
        inputs: ['typography.roles'],
        message: expect.stringContaining('The type roles of the library are unknown'),
        reason: 'unknown-input',
        rule: 'typography.roles-only',
      },
    ],
  },
};

// The proof of the role translation (stage #3591, SP5, decision 25): the Team sample, translated by
// `translate_roles` on each shared library and created in the container of the library's own Team screen. The
// tool returns a starting tree (the content is filled by the caller), so the tree is created as the tool gave it.
describe.each(SCREEN_LIBRARIES)('the translated Team sample on $id', (lib) => {
  let ws: Served;
  beforeAll(async () => {
    ws = await libraryWorkspace([lib]);
  }, 60_000);
  afterAll(async () => {
    await ws?.close();
  });

  /** The container of the library's own Team screen and the trees the tool returned, as one batch. */
  async function creation(): Promise<Record<string, unknown>[]> {
    const answer = await ws.mcp.call<{ trees: { tree: IntentNode }[] }>(
      'translate_roles',
      { path: `${PROJECT}/specs/${lib.id}`, tree: TEAM_BY_ROLES },
    );
    expect(answer.isError).not.toBe(true);
    expect(answer.data.trees).toHaveLength(1);
    const frame = readOperations(lib.screens.team)[0]!;
    return [
      frame,
      { op: 'create_tree', container: frame.as, tree: answer.data.trees[0]!.tree },
    ];
  }

  it('is created by create_tree with no error', async () => {
    const planned = await plan(ws.mcp, await creation());
    expect(planned.errors ?? []).toEqual([]);
    expect(planned.valid).toBe(true);
  });

  it('gives what the audit and the plan observe, pinned', async () => {
    const operations = await creation();
    const planned = await plan(ws.mcp, operations);
    const { containers } = await runOperations(lib, operations);
    expect(containers).toHaveLength(1);
    const { audit } = containers[0]!;
    const observed = {
      pending: planned.issues.new.flatMap((i) => i.issues.map((x) => x.code)).sort(),
      findings: audit.findings.map((f) => [f.check, f.rule, f.discriminator]),
      // `messageText` is the model message of `message` (stage #3637, A1); the pin keeps what was observed.
      skipped: audit.skipped.map((s) => ({ ...s, messageText: undefined })),
    };
    expect(observed).toEqual(OBSERVED[lib.id]);
  }, 60_000);
});
