import type { SwitchPlan, UncommittedChange } from '../../../src/storage/git/switchPlan';

/** A complete `SwitchPlan` with every choice open; a test overrides what it checks. */
export function switchPlan(patch: Partial<SwitchPlan> = {}): SwitchPlan {
  return {
    paths: [],
    uncommitted: [],
    blocking: [],
    unchecked: [],
    inTheWay: [],
    projectInTarget: true,
    choices: { takeAlong: true, discard: true },
    objectReads: 0,
    ...patch,
  };
}

export function changed(
  path: string,
  worktree: UncommittedChange['worktree'] = 'modified',
): UncommittedChange {
  return { path, staged: null, worktree };
}
