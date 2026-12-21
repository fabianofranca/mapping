import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addContainer,
  addTypedAnnotation,
  applySpecialization,
  createMarking,
  parseSpecText,
  serialize,
  setFieldValue,
  type Project,
} from '../../src/model';
import { emptyProject } from '../model/fixtures';
import { idGen, layerOf } from '../model/specFixtures';
import { ok, propose, readProposal } from './proposalSupport';
import {
  PNG_1X1,
  allIds,
  codeOf,
  connect,
  uuidFor,
  withUuids,
  type Connection,
} from './workspace';

// Material 3 Library stage (MD5): what script R17 of docs/TESTING.md checks. A screen
// mapped with the library `libraries/material3-compose/` (Scaffold, Top app bar, LazyColumn with
// List items, an outlined Button and a FAB): `get_code_hints` returns the tree with the right
// composables, and `find_by_code` finds the variant by its resolved symbol.

const LIB = join(__dirname, '../../libraries/material3-compose');
const M3 = 'androidx.compose.material3';

interface CodeEntry {
  symbol: string;
  definition: { path: string; url: string | null } | null;
  params?: Record<string, string>;
  notes?: string;
  variants?: unknown;
}
interface HintArg {
  field?: string;
  name: string;
  value?: unknown;
  /** Named slots (SL5 of #1080): the arg of a slot carries the child nodes. */
  slot?: string;
  trailing?: boolean;
  children?: HintNode[];
}
interface HintAnnotation {
  ref: string;
  type: string;
  code?: string;
  args?: HintArg[];
  values?: Record<string, unknown>;
}
interface HintNode {
  ref: string;
  annotations?: HintAnnotation[];
  children?: HintNode[];
}
interface Hints {
  types: Record<string, CodeEntry>;
  codes: Record<string, CodeEntry>;
  tree: HintNode;
}

let root: string;
let mcp: Connection;
const ids: Record<string, string> = {};

const NAMES: Record<string, string> = {
  SC: 'Screen',
  TB: 'Bar',
  LC: 'List',
  L1: 'Ana',
  L2: 'Bruno',
  BT: 'Cancel',
  FB: 'New',
  BAB: 'Bar with actions',
  BI1: 'Action 1',
  BI2: 'Action 2',
  BXF: 'Add',
  BAB0: 'Bar without children',
  TAB: 'Top bar with actions',
  TI1: 'Menu',
  TI2: 'Search',
  TI3: 'More',
};

/** 360 × 800 screen with the tree: Scaffold ⊃ (Top app bar, LazyColumn ⊃ 2 List items, Button, FAB). */
function screen(): Project {
  const spec = parseSpecText(
    readFileSync(join(LIB, 'material3-compose.spec.json'), 'utf8'),
  );
  if (!spec.ok) throw new Error('unreadable library');
  let p = applySpecialization(emptyProject(), spec.spec, {
    newId: idGen('LM'),
    packageSpecName: 'material3-compose.spec.json',
  });
  p = addContainer(p, { id: 'SCREEN', file: 'images/a.png', width: 360, height: 800 });
  // The bars of the slot cases (SL7 of #1080), in another container so that no Scaffold wraps them.
  p = addContainer(p, { id: 'BARS', file: 'images/b.png', width: 360, height: 400 });
  // Marking-to-parent links as the file stores them: a marking drawn by a component type is materialized
  // and the settle no longer picks its children by geometry (stage #3087), so the scene says who contains whom.
  const PARENT: Record<string, string> = {
    TB: 'SC',
    LC: 'SC',
    L1: 'LC',
    L2: 'LC',
    BT: 'SC',
    FB: 'SC',
    BI1: 'BAB',
    BI2: 'BAB',
    BXF: 'BAB',
    TI1: 'TAB',
    TI2: 'TAB',
    TI3: 'TAB',
  };
  const add = (
    id: string,
    typeId: string,
    layer: string,
    rect: { x: number; y: number; width: number; height: number },
    values: Record<string, string>,
    containerId = 'SCREEN',
  ): void => {
    p = createMarking(p, { id: `M${id}`, containerId, rect, name: NAMES[id] });
    p = addTypedAnnotation(p, {
      id,
      markingId: `M${id}`,
      layerId: layerOf(p, 'material3-compose', layer),
      type: { specId: 'material3-compose', typeId },
    });
    for (const [key, value] of Object.entries(values))
      p = setFieldValue(p, id, key, value);
    const parent = PARENT[id];
    if (parent !== undefined)
      p = {
        ...p,
        markings: p.markings.map((m) =>
          m.id === `M${id}` ? { ...m, parentId: `M${parent}` } : m,
        ),
      };
  };
  const r = (x: number, y: number, width: number, height: number) => ({
    x,
    y,
    width,
    height,
  });
  add('SC', 'scaffold', 'layout', r(0, 0, 360, 800), {});
  add('TB', 'top-app-bar', 'components', r(0, 0, 360, 64), { title: 'Contacts' });
  add('LC', 'lazy-column', 'layout', r(0, 64, 360, 560), {});
  add('L1', 'list-item', 'components', r(0, 70, 360, 56), { headlineContent: 'Ana' });
  add('L2', 'list-item', 'components', r(0, 130, 360, 56), { headlineContent: 'Bruno' });
  add('BT', 'button', 'components', r(16, 640, 140, 48), {
    label: 'Cancel',
    style: 'outlined',
  });
  add('FB', 'fab', 'components', r(280, 700, 56, 56), { icon: 'add' });
  // A bottom-app-bar with two icon-buttons in `actions` and an extended-fab in `floatingActionButton`, one
  // with the field icons only, and a top-app-bar with an icon at the left and two at the right.
  const bar = { actionIcon1: 'check', actionIcon2: 'edit', floatingActionButton: 'add' };
  add('BAB', 'bottom-app-bar', 'components', r(0, 0, 360, 80), bar, 'BARS');
  add('BI1', 'icon-button', 'components', r(4, 4, 48, 48), { icon: 'check' }, 'BARS');
  add('BI2', 'icon-button', 'components', r(52, 4, 48, 48), { icon: 'edit' }, 'BARS');
  add(
    'BXF',
    'extended-fab',
    'components',
    r(200, 12, 144, 56),
    { text: 'Add', icon: 'add' },
    'BARS',
  );
  add('BAB0', 'bottom-app-bar', 'components', r(0, 120, 360, 80), bar, 'BARS');
  add('TAB', 'top-app-bar', 'components', r(0, 240, 360, 64), { title: 'Home' }, 'BARS');
  add('TI1', 'icon-button', 'components', r(4, 248, 48, 48), { icon: 'menu' }, 'BARS');
  add(
    'TI2',
    'icon-button',
    'components',
    r(256, 248, 48, 48),
    { icon: 'search' },
    'BARS',
  );
  add(
    'TI3',
    'icon-button',
    'components',
    r(304, 248, 48, 48),
    { icon: 'more_vert' },
    'BARS',
  );
  return p;
}

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'mapping-mcp-m3-'));
  const source = screen();
  for (const id of allIds(source)) ids[id] = uuidFor(id);
  const dir = join(root, 'projetos', 'contacts');
  mkdirSync(join(dir, 'images'), { recursive: true });
  writeFileSync(join(dir, 'images', 'a.png'), PNG_1X1);
  writeFileSync(join(dir, 'images', 'b.png'), PNG_1X1);
  writeFileSync(
    join(dir, 'mapping.json'),
    withUuids(serialize(source), Object.keys(ids)),
  );
  cpSync(LIB, join(dir, 'specs', 'material3-compose'), { recursive: true });
  mcp = await connect([root]);
});

afterAll(async () => {
  await mcp?.close();
});

const mRef = (key: string) => `mapping://contacts/m/${codeOf(ids[key]!)}`;

function flatten(node: HintNode): HintAnnotation[] {
  return [...(node.annotations ?? []), ...(node.children ?? []).flatMap(flatten)];
}

describe('screen mapped with the Material 3 (Compose) library', () => {
  it('get_code_hints returns the screen tree with the right composables, each child inside the arg of its slot', async () => {
    const hints = ok(
      await mcp.call<Hints>('get_code_hints', { ref: mRef('MSC'), platform: 'compose' }),
    );
    // The symbol comes from `types` (the base) and, on types with `variants`, from the annotation's `code`.
    const symbolOf = (a: HintAnnotation) =>
      (a.code === undefined ? undefined : hints.codes[a.code]?.symbol) ??
      hints.types[a.type]?.symbol;
    const composable = (node: HintNode): string =>
      (node.annotations ?? []).map((a) => symbolOf(a)).join(',');
    const tree = (node: HintNode): unknown => {
      const slots = (node.annotations ?? [])
        .flatMap((a) => a.args ?? [])
        .filter((arg) => arg.slot !== undefined);
      return {
        composable: composable(node),
        // SL7 of #1080 (decision 18, on purpose): the Scaffold's children come in the args of its slots.
        ...(slots.length > 0
          ? {
              slots: Object.fromEntries(
                slots.map((arg) => [arg.slot, (arg.children ?? []).map(tree)]),
              ),
            }
          : {}),
        ...(node.children?.length ? { children: node.children.map(tree) } : {}),
      };
    };
    // The geometry still wraps (the Scaffold around everything, the LazyColumn around the items), and the type
    // picks the slot: the top bar and the FAB go to the slots that accept them; the LazyColumn and the Button,
    // that no slot names, go to `content`.
    expect(tree(hints.tree)).toEqual({
      composable: `${M3}.Scaffold`,
      slots: {
        topBar: [{ composable: `${M3}.TopAppBar` }],
        floatingActionButton: [{ composable: `${M3}.FloatingActionButton` }],
        content: [
          {
            composable: 'androidx.compose.foundation.lazy.LazyColumn',
            children: [
              { composable: `${M3}.ListItem` },
              { composable: `${M3}.ListItem` },
            ],
          },
          { composable: `${M3}.OutlinedButton` },
        ],
      },
    });
  });

  it('the outlined Button resolves to OutlinedButton in the same file as the base; types brings the raw one', async () => {
    const hints = ok(
      await mcp.call<Hints>('get_code_hints', { ref: mRef('MBT'), platform: 'compose' }),
    );
    const button = flatten(hints.tree)[0]!;
    const block = hints.codes[button.code!]!;
    expect(button.code).toBe('material3-compose/button#outlined');
    expect(block.symbol).toBe(`${M3}.OutlinedButton`);
    expect(block.definition?.path).toMatch(/\/material3\/Button\.kt$/);
    expect(block).not.toHaveProperty('variants');
    expect(hints.types['material3-compose/button']).toMatchObject({
      symbol: `${M3}.Button`,
      variants: { field: 'style' },
    });
  });

  it('find_by_code finds the outlined button by the variant symbol, not the base one', async () => {
    const found = ok(
      await mcp.call<{ matches: { annotations: unknown[] }[] }>('find_by_code', {
        project: 'contacts',
        symbol: `${M3}.OutlinedButton`,
      }),
    );
    expect(found.matches).toHaveLength(1);
    expect(found.matches[0]!.annotations).toHaveLength(1);
    const base = ok(
      await mcp.call<{ matches: { annotations: unknown[] }[] }>('find_by_code', {
        project: 'contacts',
        symbol: `${M3}.Button`,
      }),
    );
    expect(base.matches.flatMap((m) => m.annotations)).toHaveLength(0);
  });
});

describe('bars with child markings in their slots (SL7 of #1080, R3 and R17)', () => {
  const argsOf = (hints: Hints): HintArg[] => hints.tree.annotations?.[0]?.args ?? [];
  const slotArgs = (hints: Hints): HintArg[] =>
    argsOf(hints).filter((arg) => arg.slot !== undefined);
  const symbols = (arg: HintArg, hints: Hints): (string | undefined)[] =>
    (arg.children ?? []).map((c) => {
      const a = c.annotations?.[0];
      return (
        (a?.code === undefined ? undefined : hints.codes[a.code]?.symbol) ??
        (a === undefined ? undefined : hints.types[a.type]?.symbol)
      );
    });
  const hintsOf = async (key: string) =>
    ok(await mcp.call<Hints>('get_code_hints', { ref: mRef(key), platform: 'compose' }));

  it('the bottom-app-bar with two icon-buttons and an extended-fab: the calls are in the slots, with no actionIcon args', async () => {
    const hints = await hintsOf('MBAB');
    expect(slotArgs(hints).map((a) => [a.name, a.slot])).toEqual([
      ['actions', 'actions'],
      ['floatingActionButton', 'floatingActionButton'],
    ]);
    expect(symbols(slotArgs(hints)[0]!, hints)).toEqual([
      `${M3}.IconButton`,
      `${M3}.IconButton`,
    ]);
    expect(symbols(slotArgs(hints)[1]!, hints)).toEqual([
      `${M3}.ExtendedFloatingActionButton`,
    ]);
    // The default content's fields (the icons and the button of the fields) are no args with the slots filled;
    // they stay in the node's `values` (the mapping's, as always) and the type's `notes` say they mean nothing then.
    expect(argsOf(hints).filter((arg) => arg.field !== undefined)).toEqual(
      expect.not.arrayContaining([expect.objectContaining({ field: 'actionIcon1' })]),
    );
    const code = hints.types['material3-compose/bottom-app-bar']!;
    expect(code.notes).toMatch(/actions = \{/);
    expect(code.notes).toMatch(/child markings/i);
  });

  it('the bottom-app-bar without children: the args of always (the icons of the fields, no slot arg)', async () => {
    const hints = await hintsOf('MBAB0');
    expect(slotArgs(hints)).toEqual([]);
    // Today's answer: the field args (the ones the type maps) and the icons of the fields in `values`.
    expect(argsOf(hints).map((arg) => arg.field)).toEqual([
      'containerColor',
      'contentColor',
      'tonalElevation',
    ]);
    expect(hints.tree.annotations![0]).toMatchObject({
      values: { actionIcon1: 'check', actionIcon2: 'edit', floatingActionButton: 'add' },
    });
  });

  it('the top-app-bar: the icon at the left in navigationIcon and the two at the right in actions', async () => {
    const hints = await hintsOf('MTAB');
    expect(slotArgs(hints).map((a) => [a.slot, (a.children ?? []).length])).toEqual([
      ['navigationIcon', 1],
      ['actions', 2],
    ]);
    const fields = argsOf(hints)
      .map((a) => a.field)
      .filter((f) => f !== undefined);
    expect(fields).not.toContain('navigationIcon');
    expect(fields).not.toContain('actionIcon1');
    // The title stays a field: only the slot's own default content leaves the node.
    expect(hints.tree.annotations![0]!).toMatchObject({ values: { title: 'Home' } });
  });
});

describe('Top app bar without rect: born with the style height (TB1, decision 1 of #1335)', () => {
  // The `SCREEN` screen is 360 × 800. The batch goes through `propose_changes` (the same prepared batch as
  // `plan_changes`), and the new marking's rectangle is read from the proposal.
  const topAppBar = (extra: Record<string, unknown> = {}, values?: unknown) => ({
    op: 'create_marking',
    as: '$bar',
    container: `mapping://contacts/i/${codeOf(ids['SCREEN']!)}`,
    annotation: {
      type: 'material3-compose/top-app-bar',
      ...(values ? { values } : {}),
    },
    ...extra,
  });
  const created = async (operation: unknown) => {
    const proposed = await propose(mcp, 'contacts', [operation]);
    expect(proposed.errors ?? []).toEqual([]);
    const proposal = readProposal(
      join(root, 'projetos', 'contacts'),
      proposed.proposal.id,
    );
    const marking = proposal.changes.find(
      (c) => c.entity === 'marking' && c.kind === 'create',
    );
    return (marking?.to ?? {}) as { rect?: { width: number; height: number } };
  };

  it('without rect, the small style is born with height 64 and the width tied to the screen 360', async () => {
    const m = await created(topAppBar());
    expect(m.rect).toMatchObject({ width: 360, height: 64 });
  });

  it.each([
    ['medium', 112],
    ['large', 152],
  ])('the %s style is born with height %i', async (style, height) => {
    const m = await created(topAppBar({}, { style }));
    expect(m.rect).toMatchObject({ width: 360, height });
  });

  it('with an explicit rect, the position wins and the size is still the style height', async () => {
    const rect = { x: 0, y: 700, width: 360, height: 90 };
    const m = await created(topAppBar({ rect }));
    // The layout of a materialized marking overwrites the size (small style: 64 high, `fill` width of the 360
    // screen). The `topBar` slot is a column (library version 24), so the bar goes where the column puts it, below
    // the screen's own bar (0..64), not at the given corner.
    expect(m.rect).toEqual({ x: 0, y: 64, width: 360, height: 64 });
  });
});
