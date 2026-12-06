// The pattern file (`formatVersion` 32, stage #3591, SP2; decisions 12 and 13): its strict shape, level 1 of
// `validateLibrary`. The node shape is the intent tree's (`intentTree.ts`); the checks that need the types
// are `libraryPatterns.test.ts`.
import { describe, expect, it } from 'vitest';
import { parsePatternFile, readPatternFile } from '../../src/model/patternFile';

const NODE = { type: 'screen' };
const STATE = { id: 'empty', tree: { type: 'screen' } };

const lines = (json: unknown): string[] =>
  parsePatternFile(json).problems.map((p) => `${p.path}|${p.message}`);

describe('parsePatternFile: the file', () => {
  it('reads a file with a tree alone', () => {
    const read = parsePatternFile({ tree: NODE });
    expect(read.problems).toEqual([]);
    expect(read.file).toEqual({ tree: NODE, states: [] });
  });

  it('reads a file with states', () => {
    const read = parsePatternFile({
      tree: { type: 'screen', children: [{ type: 'text', values: { text: 'Hi' } }] },
      states: [
        { ...STATE, name: 'Empty' },
        { id: 'loading', tree: NODE },
      ],
    });
    expect(read.problems).toEqual([]);
    expect(read.file?.states.map((s) => s.id)).toEqual(['empty', 'loading']);
    expect(read.file?.states[0]?.name).toBe('Empty');
  });

  it('refuses what is not an object', () => {
    for (const json of [[], 'x', 3, null]) {
      expect(lines(json)).toEqual(['|must be an object']);
    }
  });

  it('refuses an unknown key and a missing tree', () => {
    expect(lines({ tree: NODE, version: 1 })).toEqual(['|unknown property: "version"']);
    expect(lines({})).toEqual(['tree|required']);
    expect(lines({ states: [STATE] })).toEqual(['tree|required']);
  });

  it('gives invalid JSON for text that is not JSON', () => {
    const read = readPatternFile('{ "tree": ');
    expect(read.file).toBeNull();
    expect(read.problems).toHaveLength(1);
    expect(read.problems[0]?.path).toBe('');
    expect(read.problems[0]?.message).toMatch(/^invalid JSON: /);
    expect(readPatternFile('{"tree":{"type":"screen"}}').problems).toEqual([]);
  });
});

describe('parsePatternFile: the states', () => {
  it('refuses an empty list, a non-list and more than 12 states', () => {
    expect(lines({ tree: NODE, states: [] })).toEqual([
      'states|cannot be empty; remove the key or list at least one item',
    ]);
    expect(lines({ tree: NODE, states: 'x' })).toEqual([
      'states|must be a list of states',
    ]);
    const many = Array.from({ length: 13 }, (_v, i) => ({ id: `s${i}`, tree: NODE }));
    expect(lines({ tree: NODE, states: many })).toEqual(['states|at most 12 states']);
  });

  it('checks each state: its keys, id, name and tree', () => {
    expect(
      lines({
        tree: NODE,
        states: [
          'x',
          { id: 'a', tree: NODE, extra: 1 },
          { tree: NODE },
          { id: 'Bad Id', tree: NODE },
          { id: 'a', tree: NODE },
          { id: 'b', name: '  ', tree: NODE },
          { id: 'c', name: 4, tree: NODE },
          { id: 'd' },
        ],
      }),
    ).toEqual([
      'states[0]|must be an object',
      'states[1]|unknown property: "extra"',
      'states[2].id|required',
      'states[3].id|invalid id; use [a-z0-9-]+',
      'states[4].id|id "a" repeated',
      'states[5].name|cannot be empty',
      'states[6].name|must be text',
      'states[7].tree|required',
    ]);
  });
});

describe('parsePatternFile: the nodes', () => {
  it('gives the shape problems of a tree by its path, at the root and in a state', () => {
    expect(
      lines({
        tree: { type: 'screen', children: [{ type: 'text', rect: { x: 1 } }, 5] },
        states: [{ id: 'a', tree: { type: 3 } }],
      }),
    ).toEqual([
      expect.stringMatching(
        /^tree\.children\[0\]\|`rect` is not a key of a node: a tree carries no geometry/,
      ),
      'tree.children[1]|a node is an object (`type`, `values`, `children`, …); got a number',
      'states[0].tree|`type` of a node must be a text (the annotation type)',
    ]);
    expect(lines({ tree: { type: 'screen', children: 'x' } })).toEqual([
      'tree|`children` of a node must be a list of nodes',
    ]);
    expect(lines({ tree: { type: 'screen', values: 'x' } })).toEqual([
      "tree|`values` of a node must be an object (the type's fields)",
    ]);
    expect(lines({ tree: { values: {} } })).toEqual([
      'tree|`type` is required in a node',
    ]);
  });

  it('refuses an alias at the key', () => {
    expect(
      lines({
        tree: {
          type: 'screen',
          as: '$root',
          children: [{ type: 'text', annotationAs: '$t' }],
        },
        states: [{ id: 'a', tree: { type: 'screen', as: '$s' } }],
      }),
    ).toEqual([
      'tree.as|a pattern stores no alias',
      'tree.children[0].annotationAs|a pattern stores no alias',
      'states[0].tree.as|a pattern stores no alias',
    ]);
  });

  it('gives the limits of the tree format, at the tree', () => {
    const wide = {
      type: 'screen',
      children: Array.from({ length: 1000 }, () => ({ type: 'text' })),
    };
    expect(lines({ tree: wide })[0]).toMatch(
      /^tree\|the tree has 1001 nodes; a tree has at most 1000/,
    );
    let deep: Record<string, unknown> = { type: 'text' };
    for (let i = 0; i < 32; i++) deep = { type: 'column', children: [deep] };
    expect(lines({ tree: NODE, states: [{ id: 'a', tree: deep }] })[0]).toMatch(
      /^states\[0\]\.tree\|the tree has 33 levels; a tree has at most 32/,
    );
  });

  it('gives every problem at once and no file', () => {
    const read = parsePatternFile({
      tree: {
        type: 'screen',
        children: [
          { type: 'a', rect: 1 },
          { type: 'b', as: '$x' },
        ],
      },
      states: [{ id: 'Bad', tree: { type: 'c', slot: 3 } }],
    });
    expect(read.file).toBeNull();
    expect(read.problems.map((p) => p.path)).toEqual([
      'tree.children[0]',
      'tree.children[1].as',
      'states[0].id',
      'states[0].tree',
    ]);
  });
});
