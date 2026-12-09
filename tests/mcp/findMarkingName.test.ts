import { describe, expect, it } from 'vitest';
import { addBackgroundContainer, createMarking } from '../../src/model';
import { Refs } from '../../mcp/items';
import { findMarking } from '../../mcp/markingList';
import type { LoadedProject } from '../../mcp/projects';
import { emptyProject } from '../model/fixtures';

// `findMarking` (scope `marking` of `export_format`, stage #4555): a name only one marking has wins over the
// short-code prefixes and over a name that reads like a reference of another kind.

const rect = (x: number) => ({ x, y: 10, width: 20, height: 20 });

function refsOf(names: Record<string, string | null>): Refs {
  let p = addBackgroundContainer(emptyProject(), {
    id: 'I1',
    width: 400,
    height: 300,
    background: '#FFFFFF',
  });
  let x = 10;
  for (const [id, name] of Object.entries(names)) {
    p = createMarking(p, { id, containerId: 'I1', rect: rect(x), name });
    x += 30;
  }
  return new Refs({ project: p, location: { name: 'proj' } } as unknown as LoadedProject);
}

describe('findMarking', () => {
  it('a name that only one marking has wins over the ids that start with it', () => {
    const refs = refsOf({ b1x: null, b2x: null, zz9: 'B' });
    expect(findMarking(refs, 'B').id).toBe('zz9');
  });

  it('a name that reads like a reference of another kind is still a name', () => {
    const refs = refsOf({ aaa: 'i/o', bbb: null });
    expect(findMarking(refs, 'i/o').id).toBe('aaa');
  });

  it('a short code still works when no name matches, and a shared name stays ambiguous', () => {
    const refs = refsOf({ qq1: 'Twin', qq2: 'Twin', zz9: null });
    expect(findMarking(refs, 'zz9').id).toBe('zz9');
    expect(() => findMarking(refs, 'Twin')).toThrow(/2 markings match/);
  });
});
