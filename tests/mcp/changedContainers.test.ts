// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { addContainer, createMarking, type Project } from '../../src/model';
import { changedContainers } from '../../mcp/drawingProof';
import { NOW } from '../model/fixtures';
import { projectWithLayer } from '../support/projectWithLayer';

// The containers the design audit reads after a batch (stage #3587, DA6, decision 20): the ones that hold a marking the
// batch created, changed or deleted, and the ones the batch changed itself.

const A = 'aaaaaaaa-0000-4000-8000-000000000001';
const B = 'bbbbbbbb-0000-4000-8000-000000000002';
const C = 'cccccccc-0000-4000-8000-000000000003';
const M = 'dddddddd-0000-4000-8000-000000000004';
const N = 'eeeeeeee-0000-4000-8000-000000000005';

function base(): Project {
  let p = projectWithLayer({
    name: 'Containers',
    now: NOW,
    firstLayer: {
      id: 'cccccccc-0000-4000-8000-0000000000aa',
      name: 'L',
      color: '#D32F2F',
    },
  });
  for (const id of [A, B, C]) {
    p = addContainer(p, {
      id,
      file: `images/${id.slice(0, 2)}.png`,
      width: 100,
      height: 100,
    });
  }
  p = createMarking(p, {
    id: M,
    containerId: A,
    rect: { x: 0, y: 0, width: 10, height: 10 },
    name: 'm',
  });
  return createMarking(p, {
    id: N,
    containerId: C,
    rect: { x: 0, y: 0, width: 10, height: 10 },
    name: 'n',
  });
}

const moveTo = (p: Project, id: string, containerId: string): Project => ({
  ...p,
  markings: p.markings.map((m) => (m.id === id ? { ...m, containerId } : m)),
});

describe('changedContainers', () => {
  it('a marking that moves to another container names both: the one it joined and the one it left', () => {
    const before = base();
    const after = moveTo(before, M, B);
    expect(changedContainers(before, after, new Set([M]))).toEqual([A, B]);
  });

  it('a changed marking names its container only, and a deleted one the container it left', () => {
    const before = base();
    expect(changedContainers(before, before, new Set([N]))).toEqual([C]);
    const after = { ...before, markings: before.markings.filter((m) => m.id !== M) };
    expect(changedContainers(before, after, new Set())).toEqual([A]);
  });

  it('a container the batch changed names itself, and a batch that changes nothing names none', () => {
    const before = base();
    const after = {
      ...before,
      containers: before.containers.map((c) => (c.id === B ? { ...c, width: 200 } : c)),
    };
    expect(changedContainers(before, after, new Set())).toEqual([B]);
    expect(changedContainers(before, before, new Set())).toEqual([]);
  });
});
