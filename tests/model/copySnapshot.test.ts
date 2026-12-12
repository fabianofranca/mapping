// The copy (stage #3249 CP1, decisions 1 and 5): the roots, what they carry, the kind and the frozen snapshot.
import { describe, expect, it } from 'vitest';
import {
  ModelError,
  createMarking,
  moveMarking,
  removeMarking,
  renameMarking,
  settleHierarchy,
  type Project,
} from '../../src/model';
import { copySet, copySnapshot, spaceKey } from '../../src/model/copySnapshot';
import {
  getMarking,
  patchMarking,
  rc,
  withAnnotation,
  world,
} from '../support/pasteWorld';

const m = (id: string) => ({ kind: 'm', id }) as const;
const i = (id: string) => ({ kind: 'i', id }) as const;
const idsOf = (list: readonly { id: string }[]) => list.map((x) => x.id);

function codeOf(op: () => unknown): string | null {
  try {
    op();
    return null;
  } catch (e) {
    if (e instanceof ModelError) return e.code;
    throw e;
  }
}

/** `world()` with the canvas marking `W` around both screens and `N` inside it around `I2` only. */
function wrapped(): Project {
  let p = world();
  p = createMarking(p, { id: 'W', containerId: null, rect: rc(-50, -50, 2100, 900) });
  p = createMarking(p, { id: 'N', containerId: null, rect: rc(1150, -20, 900, 640) });
  return settleHierarchy(p);
}

describe('copySet: the roots and what they carry', () => {
  it('lists the markings of the selection in the order given and carries the subtree', () => {
    const set = copySet(world(), [m('B'), m('A')]);
    expect(set.roots).toEqual([m('B'), m('A')]);
    expect(idsOf(set.markings)).toEqual(['A', 'a1', 'B']);
    expect(set.containers).toEqual([]);
  });

  it('drops a root another root carries, and a repeated one', () => {
    const set = copySet(world(), [m('a1'), m('A'), m('A'), m('S')]);
    expect(set.roots).toEqual([m('A'), m('S')]);
    expect(idsOf(set.markings)).toEqual(['A', 'a1', 'S']);
  });

  it('a container carries its markings, and a marking inside a copied container is dropped', () => {
    const set = copySet(world(), [i('I1'), m('B')]);
    expect(set.roots).toEqual([i('I1')]);
    expect(idsOf(set.markings)).toEqual(['A', 'a1', 'B', 'S']);
    expect(idsOf(set.containers)).toEqual(['I1']);
  });

  it('a canvas marking that wraps two screens lists them and their markings', () => {
    const set = copySet(wrapped(), [m('W')]);
    expect(set.roots).toEqual([m('W')]);
    expect(idsOf(set.containers)).toEqual(['I1', 'I2']);
    expect(idsOf(set.markings)).toEqual(['A', 'a1', 'B', 'S', 'C', 'W', 'N']);
  });

  it('a nested canvas marking lists the containers it wraps itself', () => {
    const set = copySet(wrapped(), [m('N')]);
    expect(idsOf(set.containers)).toEqual(['I2']);
    expect(idsOf(set.markings)).toEqual(['C', 'N']);
  });

  it('a container selected with the canvas marking that wraps it is carried, not a root', () => {
    const set = copySet(wrapped(), [m('W'), i('I1')]);
    expect(set.roots).toEqual([m('W')]);
  });

  it('refuses a missing item and an empty selection', () => {
    expect(codeOf(() => copySet(world(), [m('nope')]))).toBe('not-found');
    expect(codeOf(() => copySet(world(), [i('nope')]))).toBe('not-found');
    expect(codeOf(() => copySet(world(), []))).toBe('invalid-arguments');
  });
});

describe('copySet: the kind (decision 5)', () => {
  it('markings of one container, or of the canvas of one page, are one-space', () => {
    expect(copySet(world(), [m('B'), m('S')]).kind).toBe('one-space');
    expect(copySet(world(), [m('A')]).kind).toBe('one-space');
    expect(copySet(world(), [m('K'), m('BIG')]).kind).toBe('one-space');
  });

  it('markings of two spaces are mixed', () => {
    expect(copySet(world(), [m('B'), m('C')]).kind).toBe('mixed');
    expect(copySet(world(), [m('B'), m('K')]).kind).toBe('mixed');
  });

  it('a floating marking is not one-space', () => {
    const p = patchMarking(world(), 'B', { floating: true });
    expect(copySet(p, [m('B')]).kind).not.toBe('one-space');
  });

  it('a container, or a canvas marking that wraps one, on one page is canvas', () => {
    expect(copySet(world(), [i('I1')]).kind).toBe('canvas');
    expect(copySet(world(), [i('I1'), i('I2'), m('K')]).kind).toBe('canvas');
    expect(copySet(wrapped(), [m('W')]).kind).toBe('canvas');
    expect(copySet(wrapped(), [m('N')]).kind).toBe('canvas');
  });

  it('a container with a marking of a container is mixed', () => {
    expect(copySet(world(), [i('I1'), m('C')]).kind).toBe('mixed');
  });
});

describe('copySnapshot: what is frozen', () => {
  it('holds the annotations of every copied marking and their layers', () => {
    const p = withAnnotation(world());
    const snapshot = copySnapshot(p, [m('A')]);
    expect(idsOf(snapshot.annotations)).toEqual(['AN1']);
    expect(idsOf(snapshot.layers)).toEqual(['L1']);
    expect(idsOf(copySnapshot(p, [m('B')]).annotations)).toEqual([]);
  });

  it('lists no specialization and no icon pack for free annotations (stage #3869)', () => {
    const snapshot = copySnapshot(withAnnotation(world()), [m('A')]);
    expect(snapshot.specs).toEqual([]);
    expect(snapshot.iconPacks).toEqual([]);
  });

  it('records the container each root came from, once per space', () => {
    const snapshot = copySnapshot(world(), [m('B'), m('S')]);
    expect(snapshot.spaces).toHaveLength(1);
    expect(snapshot.spaces[0]).toMatchObject({ containerId: 'I1', pageId: null });
    expect(snapshot.spaces[0]?.container?.id).toBe('I1');
    const onCanvas = copySnapshot(world(), [m('K')]);
    expect(onCanvas.spaces[0]).toMatchObject({
      containerId: null,
      pageId: 'PG1',
      container: null,
    });
    expect(spaceKey(onCanvas.spaces[0] as never)).not.toBe(
      spaceKey(snapshot.spaces[0] as never),
    );
  });

  it('does not change when the project changes afterwards', () => {
    const p = withAnnotation(world());
    const snapshot = copySnapshot(p, [m('A')]);
    const frozen = JSON.stringify(snapshot);
    let next = renameMarking(p, 'A', 'Renamed');
    next = moveMarking(next, 'A', 300, 300);
    next = removeMarking(next, 'A');
    expect(next.markings.some((x) => x.id === 'A')).toBe(false);
    expect(JSON.stringify(snapshot)).toBe(frozen);
    expect(getMarking(p, 'A').name).toBeNull();
    expect(snapshot.markings[0]?.rect).toEqual(rc(100, 100, 200, 100));
  });
});
