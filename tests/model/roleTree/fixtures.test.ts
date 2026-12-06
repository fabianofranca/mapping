import { describe, expect, it } from 'vitest';
import {
  checkRoleTree,
  parseSpec,
  translateRoles,
  type ResultNode,
  type RoleAnswer,
  type RoleNode,
  type SearchLibrary,
} from '../../../src/model';
import {
  DEEP,
  TEAM_BY_ROLES,
  TEAM_WITH_SUBSTITUTES,
  withGivenType,
} from '../../support/roleTreeSamples';
import {
  SCREEN_LIBRARIES,
  loadScreenLibrary,
  readSpecJson,
  type ScreenLibrary,
} from '../../support/screenLibraries';
import { createTreeIn } from '../../support/treeHarness';

// The role tree translation on the two shared libraries of #3584 (stage #3591, SP4, decision 25). `ui` is rich
// (declares roles, emphasis and slots); `blocks` is bare (only types, read by name). The whole answer of each
// sample is pinned, and the answers satisfy the table of the phase: no term or special case is made for a
// library or for a sample.

function searchLibrary(lib: ScreenLibrary): SearchLibrary {
  const loaded = loadScreenLibrary(lib);
  return { spec: loaded.spec, components: loaded.catalog.get(lib.id)!.byType };
}

/** The translated tree as indented lines: `type`, then ` @slot` and the values when there are some. */
function treeLines(node: ResultNode, depth = 0): string[] {
  const slot = node.slot === undefined ? '' : ` @${node.slot}`;
  const values = node.values === undefined ? '' : ` ${JSON.stringify(node.values)}`;
  return [
    `${'  '.repeat(depth)}${node.type}${slot}${values}`,
    ...(node.children ?? []).flatMap((c) => treeLines(c, depth + 1)),
  ];
}

interface Digest {
  tree: string[];
  mapped: string[];
  unmapped: string[];
  counts: RoleAnswer['counts'];
}

/** What the answer says, in text: the tree, how each node was mapped, what stayed out and why. */
function digest(answer: RoleAnswer): Digest {
  expect(answer.trees).toHaveLength(1);
  return {
    tree: treeLines(answer.trees[0]!.tree),
    mapped: answer.mapped.map(
      (m) =>
        `${m.node} → ${m.type} (${m.source}${
          m.substituteFor === undefined ? '' : `, for ${JSON.stringify(m.substituteFor)}`
        })`,
    ),
    unmapped: answer.unmapped.map(
      (u) =>
        `${u.node}: ${u.reason}; into ${u.childrenTo ?? '-'}; candidates [${u.candidates
          .map((c) => c.type)
          .join(', ')}]`,
    ),
    counts: answer.counts,
  };
}

const listItemOf = (lib: ScreenLibrary): string =>
  lib.id === 'ui' ? 'ui/list-item' : 'blocks/entry';

const SAMPLES = (lib: ScreenLibrary): Record<string, RoleNode> => ({
  'team by roles': TEAM_BY_ROLES,
  'team with substitutes': TEAM_WITH_SUBSTITUTES,
  deep: DEEP,
  'with a given type': withGivenType(listItemOf(lib)),
});

const COUNTS = (
  nodes: number,
  mapped: number,
  substituted: number,
  given: number,
  unmapped: number,
): RoleAnswer['counts'] => ({ nodes, mapped, substituted, given, unmapped });

const UI_TEAM: Digest = {
  tree: [
    'ui/screen',
    '  ui/app-bar @top',
    '  ui/search-field @content',
    '  ui/list @content',
    '    ui/list-item',
    '    ui/list-item',
    '    ui/list-item',
    '  ui/button @content {"variant":"primary"}',
  ],
  mapped: [
    'tree → ui/screen (inferred)',
    'tree.children[0] → ui/app-bar (inferred)',
    'tree.children[1] → ui/search-field (declared)',
    'tree.children[2] → ui/list (inferred)',
    'tree.children[2].children[0] → ui/list-item (inferred)',
    'tree.children[2].children[1] → ui/list-item (inferred)',
    'tree.children[2].children[2] → ui/list-item (inferred)',
    'tree.children[3] → ui/button (declared)',
  ],
  unmapped: [],
  counts: COUNTS(8, 8, 0, 0, 0),
};

const BLOCKS_TEAM_TREE = [
  'blocks/pane',
  '  blocks/header',
  '  blocks/entry',
  '  blocks/entry',
  '  blocks/entry',
  '  blocks/action {"tone":"solid"}',
];

const ANSWERS: Record<string, Record<string, Digest>> = {
  ui: {
    'team by roles': UI_TEAM,
    // A role that has a type needs no substitute: the same answer.
    'team with substitutes': UI_TEAM,
    deep: {
      tree: [
        'ui/screen',
        '  ui/section @content',
        '    ui/card',
        '      ui/row',
        '        ui/button {"variant":"primary"}',
        '        ui/button {"variant":"ghost"}',
      ],
      mapped: [
        'tree → ui/screen (inferred)',
        'tree.children[0] → ui/section (inferred)',
        'tree.children[0].children[0] → ui/card (inferred)',
        'tree.children[0].children[0].children[0] → ui/row (inferred)',
        'tree.children[0].children[0].children[0].children[0] → ui/button (declared)',
        'tree.children[0].children[0].children[0].children[1] → ui/button (declared)',
      ],
      unmapped: [],
      counts: COUNTS(6, 6, 0, 0, 0),
    },
    'with a given type': {
      tree: UI_TEAM.tree,
      mapped: UI_TEAM.mapped.map((line) =>
        line.includes('list-item (inferred)')
          ? line.replace('(inferred)', '(given)')
          : line,
      ),
      unmapped: ['tree.children[2].children[3]: unknown-type; into -; candidates []'],
      counts: COUNTS(9, 8, 0, 3, 1),
    },
  },
  blocks: {
    'team by roles': {
      tree: BLOCKS_TEAM_TREE,
      mapped: [
        'tree → blocks/pane (structure)',
        'tree.children[0] → blocks/header (inferred)',
        'tree.children[2].children[0] → blocks/entry (inferred)',
        'tree.children[2].children[1] → blocks/entry (inferred)',
        'tree.children[2].children[2] → blocks/entry (inferred)',
        'tree.children[3] → blocks/action (inferred)',
      ],
      unmapped: [
        'tree.children[1]: no-type; into -; candidates []',
        'tree.children[2]: no-type; into trees[0].tree; candidates [blocks/pane, blocks/stack, blocks/strip]',
      ],
      counts: COUNTS(8, 6, 0, 0, 2),
    },
    'team with substitutes': {
      tree: [
        'blocks/pane',
        '  blocks/header',
        '  blocks/input',
        '  blocks/stack',
        '    blocks/entry',
        '    blocks/entry',
        '    blocks/entry',
        '  blocks/action {"tone":"solid"}',
      ],
      mapped: [
        'tree → blocks/pane (structure)',
        'tree.children[0] → blocks/header (inferred)',
        'tree.children[1] → blocks/input (inferred, for {"role":"searchbox"})',
        'tree.children[2] → blocks/stack (inferred, for {"kind":"list"})',
        'tree.children[2].children[0] → blocks/entry (inferred)',
        'tree.children[2].children[1] → blocks/entry (inferred)',
        'tree.children[2].children[2] → blocks/entry (inferred)',
        'tree.children[3] → blocks/action (inferred)',
      ],
      unmapped: [],
      counts: COUNTS(8, 8, 2, 0, 0),
    },
    deep: {
      tree: [
        'blocks/pane',
        '  blocks/tile',
        '    blocks/action {"tone":"solid"}',
        '    blocks/action {"tone":"plain"}',
      ],
      mapped: [
        'tree → blocks/pane (structure)',
        'tree.children[0].children[0] → blocks/tile (inferred)',
        'tree.children[0].children[0].children[0].children[0] → blocks/action (inferred)',
        'tree.children[0].children[0].children[0].children[1] → blocks/action (inferred)',
      ],
      unmapped: [
        'tree.children[0]: no-type; into trees[0].tree; candidates [blocks/pane, blocks/stack, blocks/strip]',
        'tree.children[0].children[0].children[0]: no-type; into trees[0].tree.children[0]; candidates [blocks/pane, blocks/stack, blocks/strip]',
      ],
      counts: COUNTS(6, 4, 0, 0, 2),
    },
    'with a given type': {
      tree: BLOCKS_TEAM_TREE,
      mapped: [
        'tree → blocks/pane (structure)',
        'tree.children[0] → blocks/header (inferred)',
        'tree.children[2].children[0] → blocks/entry (given)',
        'tree.children[2].children[1] → blocks/entry (given)',
        'tree.children[2].children[2] → blocks/entry (given)',
        'tree.children[3] → blocks/action (inferred)',
      ],
      unmapped: [
        'tree.children[1]: no-type; into -; candidates []',
        'tree.children[2]: no-type; into trees[0].tree; candidates [blocks/pane, blocks/stack, blocks/strip]',
        'tree.children[2].children[3]: unknown-type; into -; candidates []',
      ],
      counts: COUNTS(9, 6, 0, 3, 3),
    },
  },
};

describe.each(SCREEN_LIBRARIES)('the role tree samples on $id', (lib) => {
  const library = searchLibrary(lib);

  it.each(Object.keys(SAMPLES(lib)))(
    'the sample "%s" is checked and its answer pinned',
    (name) => {
      const tree = SAMPLES(lib)[name]!;
      expect(checkRoleTree(tree)).toMatchObject({ ok: true });
      expect(digest(translateRoles(tree, [library]))).toEqual(ANSWERS[lib.id]![name]);
    },
  );

  it('is the same answer twice, and with the library read again', () => {
    for (const tree of Object.values(SAMPLES(lib))) {
      const first = translateRoles(tree, [library]);
      expect(translateRoles(tree, [library])).toEqual(first);
      expect(translateRoles(tree, [searchLibrary(lib)])).toEqual(first);
    }
  });

  it('every translated tree is accepted by the creation of an intent tree', () => {
    const loaded = loadScreenLibrary(lib);
    for (const tree of Object.values(SAMPLES(lib))) {
      for (const result of translateRoles(tree, [library]).trees) {
        const { created } = createTreeIn(loaded.catalog, loaded.base, {
          container: 'I1',
          tree: result.tree,
        });
        expect(created).toHaveLength(result.nodes);
      }
    }
  });
});

describe('the two libraries together', () => {
  const [ui, blocks] = SCREEN_LIBRARIES.map(searchLibrary) as [
    SearchLibrary,
    SearchLibrary,
  ];
  const section = (...children: RoleNode[]): RoleNode => ({ kind: 'section', children });

  /** The `ui` library without the type `progress`: the role `progressbar` is then only in `blocks`. */
  function uiWithoutProgress(): SearchLibrary {
    const lib = SCREEN_LIBRARIES[0]!;
    const json = readSpecJson(lib) as {
      layers: {
        annotationTypes: {
          id: string;
          usage?: { related?: string[] };
        }[];
      }[];
    };
    for (const layer of json.layers) {
      layer.annotationTypes = layer.annotationTypes.filter((t) => t.id !== 'progress');
      for (const type of layer.annotationTypes) {
        const usage = type.usage;
        if (usage?.related !== undefined) {
          usage.related = usage.related.filter((r) => r !== 'progress');
        }
      }
    }
    const parsed = parseSpec(json);
    if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
    return { spec: parsed.spec, components: ui.components };
  }

  it('the children of a ui parent take the ui types first', () => {
    const answer = translateRoles(
      section(
        { role: 'button', emphasis: 'high' },
        { role: 'textbox' },
        { kind: 'chip' },
      ),
      [ui, blocks],
    );
    expect(treeLines(answer.trees[0]!.tree)).toEqual([
      'ui/section',
      '  ui/button {"variant":"primary"}',
      '  ui/text-field',
      '  ui/chip',
    ]);
    expect(answer.unmapped).toEqual([]);
  });

  it('a role only blocks has takes the blocks type in a slot of the ui parent that accepts it', () => {
    const answer = translateRoles(section({ role: 'progressbar' }), [
      uiWithoutProgress(),
      blocks,
    ]);
    expect(treeLines(answer.trees[0]!.tree)).toEqual(['ui/section', '  blocks/loader']);
    expect(answer.unmapped).toEqual([]);
    expect(answer.types.map((t) => t.type)).toEqual(['ui/section', 'blocks/loader']);
    expect(answer.libraries.map((l) => l.spec)).toEqual(['ui', 'blocks']);
  });

  it('with the order of the libraries changed, a root takes the first library', () => {
    const answer = translateRoles(section({ role: 'button', emphasis: 'high' }), [
      blocks,
      ui,
    ]);
    expect(answer.trees[0]!.tree.type).toBe('ui/section');
    expect(answer.libraries.map((l) => l.spec)).toEqual(['blocks', 'ui']);
  });
});
