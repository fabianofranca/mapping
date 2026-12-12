import { describe, expect, it } from 'vitest';
import {
  createMarking,
  createPage,
  mergeProjects,
  renameMarking,
  renamePage,
  type AuthorStamp,
  type MergeResult,
  type Project,
} from '../../src/model';
import { expectValid, sampleProject } from './fixtures';

// Authorship in the merge (stage #4196, AU2, decision 15): `created` from ours, else theirs; `edited` three-way, the later
// `at` winning when both sides changed it; never a conflict or a change of the merge proposal.

const ANA = { name: 'Ana Costa', email: 'ana@example.com' };
const BRUNO = { name: 'Bruno Lima', email: 'bruno@example.com' };
const stamp = (by: typeof ANA | undefined, at: string): AuthorStamp =>
  by === undefined ? { at } : { by, at };

const withStamps = (
  p: Project,
  id: string,
  stamps: { created?: AuthorStamp; edited?: AuthorStamp },
): Project => ({
  ...p,
  markings: p.markings.map((m) => (m.id === id ? { ...m, ...stamps } : m)),
});

const merged = (base: Project, ours: Project, theirs: Project): MergeResult => {
  const result = mergeProjects(base, ours, theirs);
  if ('refused' in result) throw new Error(result.refused);
  return result;
};
const find = (p: Project, id: string) => p.markings.find((m) => m.id === id);

describe('merge: authorship', () => {
  it("theirs' new marking keeps its `created`", () => {
    const base = sampleProject();
    const made = createMarking(base, {
      id: 'MN',
      containerId: 'I1',
      rect: { x: 10, y: 10, width: 50, height: 50 },
      name: 'New',
    });
    const theirs = withStamps(made, 'MN', {
      created: stamp(BRUNO, '2026-12-10T10:00:00.000Z'),
    });
    const result = merged(base, base, theirs);
    expect(find(result.project, 'MN')?.created).toEqual(
      stamp(BRUNO, '2026-12-10T10:00:00.000Z'),
    );
    expect(result.conflicts).toEqual([]);
  });

  it('`edited` changed on one side only takes that side', () => {
    const base = sampleProject();
    const theirsEdit = stamp(BRUNO, '2026-12-10T11:00:00.000Z');
    const theirs = withStamps(renameMarking(base, 'M1', 'Theirs door'), 'M1', {
      edited: theirsEdit,
    });
    expect(find(merged(base, base, theirs).project, 'M1')?.edited).toEqual(theirsEdit);

    const oursEdit = stamp(ANA, '2026-12-10T11:00:00.000Z');
    const ours = withStamps(renameMarking(base, 'M2', 'Ours handle'), 'M2', {
      edited: oursEdit,
    });
    expect(find(merged(base, ours, base).project, 'M2')?.edited).toEqual(oursEdit);
  });

  it('both sides changed: the later `at` wins, ours on a tie', () => {
    const base = sampleProject();
    const early = stamp(ANA, '2026-12-10T10:00:00.000Z');
    const late = stamp(BRUNO, '2026-12-10T12:00:00.000Z');
    const a = withStamps(base, 'M1', { edited: early });
    const b = withStamps(base, 'M1', { edited: late });
    expect(find(merged(base, a, b).project, 'M1')?.edited).toEqual(late);
    expect(find(merged(base, b, a).project, 'M1')?.edited).toEqual(late);
    const tie = stamp(BRUNO, early.at);
    const c = withStamps(base, 'M1', { edited: tie });
    expect(find(merged(base, a, c).project, 'M1')?.edited).toEqual(early);
  });

  it('authorship never makes a conflict or a merge-proposal change', () => {
    const base = sampleProject();
    const a = withStamps(base, 'M1', {
      created: stamp(ANA, '2026-12-10T10:00:00.000Z'),
      edited: stamp(ANA, '2026-12-10T10:00:00.000Z'),
    });
    const b = withStamps(base, 'M1', {
      created: stamp(BRUNO, '2026-12-10T11:00:00.000Z'),
      edited: stamp(BRUNO, '2026-12-10T11:00:00.000Z'),
    });
    const result = merged(base, a, b);
    expect(result.conflicts).toEqual([]);
    expect(result.kept).toEqual([]);
    expect(result.fallback).toBe(false);
    expect(find(result.project, 'M1')?.created).toEqual(
      stamp(ANA, '2026-12-10T10:00:00.000Z'),
    );
  });

  it('a `fallback` merge keeps ours', () => {
    const base = expectValid(createPage(sampleProject(), { id: 'PG2', name: 'Second' }));
    const oursEdit = stamp(ANA, '2026-12-10T10:00:00.000Z');
    // Each side renames a different page; together the names collide, so the merge falls back to ours.
    const ours = withStamps(renamePage(base, 'PG1', 'Same'), 'M1', { edited: oursEdit });
    const theirs = withStamps(renamePage(base, 'PG2', 'same'), 'M1', {
      edited: stamp(BRUNO, '2026-12-10T12:00:00.000Z'),
    });
    const result = merged(base, ours, theirs);
    expect(result.fallback).toBe(true);
    expect(find(result.project, 'M1')?.edited).toEqual(oursEdit);
  });
});
