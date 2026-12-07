import { describe, expect, it } from 'vitest';
import {
  idInUse,
  materializedIds,
  projectIndex,
  releaseRecentProjects,
  settleHierarchy,
  shortCodes,
} from '../../src/model';
import { collectGarbage } from '../support/perfReport';
import { buildLargeProject } from './largeProject';

// The "recent versions" rings hold strong references on purpose (a `WeakRef` would keep a batch's intermediate
// versions alive until its end), so a closed project would stay reachable from the model's modules until enough
// other versions pushed it out. `releaseRecentProjects()` empties them (stage #4157, CM5, decisions 14 and 15).

/** Reads a large project through every module that keeps a ring; returns a `WeakRef` to its marking list only. */
function readLargeProject(): WeakRef<object> {
  const project = buildLargeProject({ images: 30, materialized: true });
  const ref = new WeakRef(project.markings);
  projectIndex(project);
  idInUse(project, 'not-an-id');
  materializedIds(project);
  settleHierarchy(project);
  shortCodes(project, 'm');
  return ref;
}

async function collected(ref: WeakRef<object>): Promise<boolean> {
  // A `WeakRef` target lives to the end of the current job: wait for a macrotask before collecting.
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  collectGarbage();
  return ref.deref() === undefined;
}

describe('releaseRecentProjects', () => {
  it('lets a closed project’s marking list be collected', async () => {
    const ref = readLargeProject();
    releaseRecentProjects();
    expect(await collected(ref)).toBe(true);
  });

  it('control: without the release, the rings keep the list reachable', async () => {
    const ref = readLargeProject();
    expect(await collected(ref)).toBe(false);
    releaseRecentProjects();
  });

  it('derivations still work right after a release', () => {
    const first = buildLargeProject({ images: 5, materialized: true });
    projectIndex(first);
    releaseRecentProjects();
    const again = projectIndex(first);
    expect(again.project).toBe(first);
    expect(materializedIds(first).size).toBeGreaterThan(0);
    expect(idInUse(first, first.markings[0]?.id ?? '')).toBe(true);
    expect(settleHierarchy(first).markings.length).toBe(first.markings.length);
  });
});
