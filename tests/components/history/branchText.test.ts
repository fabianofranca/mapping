import { beforeEach, describe, expect, it } from 'vitest';
import {
  deleteRefusalText,
  refusalText,
  summaryText,
  switchFailureText,
} from '../../../src/ui/history/branchText';
import { locale } from '../../../src/store/settings';

beforeEach(() => {
  locale.value = 'en-US';
});

const local = { kind: 'local', name: 'feature' } as const;
const remote = { kind: 'remote', remote: 'origin', name: 'fix' } as const;
const unsupported = (reason: string, path?: string) =>
  ({
    kind: 'unsupported-write',
    reason,
    ...(path === undefined ? {} : { path }),
  }) as never;

describe('summaryText', () => {
  it('uses the History rows words', () => {
    expect(
      summaryText({ created: 2, removed: 0, moved: 0, changed: 1, replaced: 0 }),
    ).toBe('2 created, 1 changed');
  });
  it('says the project did not change', () => {
    expect(
      summaryText({ created: 0, removed: 0, moved: 0, changed: 0, replaced: 0 }),
    ).toBe('The project did not change');
  });
});

describe('refusalText', () => {
  it('a merge in progress gives the switch command', () => {
    const r = refusalText(unsupported('merge-in-progress'), local);
    expect(r.reason).toMatch(/merge is in progress/i);
    expect(r.command).toBe('git switch feature');
  });
  it('a lock names the file', () => {
    const r = refusalText({ kind: 'locked', file: 'index.lock' }, local);
    expect(r.reason).toContain('index.lock');
    expect(r.command).toBe('git switch feature');
  });
  it('the index-lock reason reads as the lock text, with the command (finding 1.3)', () => {
    const r = refusalText(unsupported('index-lock'), local);
    expect(r.reason).toContain('index.lock');
    expect(r.reason).not.toContain('(index-lock)');
    expect(r.command).toBe('git switch feature');
  });
  it('in the way lists the path', () => {
    const r = refusalText(unsupported('in-the-way', 'a/b.txt'), local);
    expect(r.reason).toContain('a/b.txt');
  });
  it('a remote target uses --track', () => {
    const r = refusalText(unsupported('config-write'), remote);
    expect(r.command).toBe('git switch --track origin/fix');
  });
  it('config-write says the app cannot write .git/config and points to the terminal (switch and delete)', () => {
    const sw = refusalText(unsupported('config-write'), remote);
    expect(sw.reason).toContain('.git/config');
    expect(sw.reason).toContain('Run this in the terminal:');
    const del = deleteRefusalText(unsupported('config-write'), 'old');
    expect(del.reason).toContain('settings in .git/config');
    expect(del.reason).toContain('Run this in the terminal:');
    expect(del.command).toBe('git branch -D old');
  });
  it.each(['filter', 'symlink', 'submodule', 'executable', 'sparse-checkout'])(
    '%s has its own sentence and the command',
    (reason) => {
      const r = refusalText(unsupported(reason, 'x'), local);
      expect(r.reason).not.toContain('history.switch');
      expect(r.command).toBe('git switch feature');
    },
  );
  it('a worktree branch', () => {
    const r = refusalText(unsupported('checked-out-elsewhere', 'feature'), local);
    expect(r.reason).toMatch(/another worktree/i);
  });
  it('the folder changed: no command', () => {
    expect(refusalText({ kind: 'ref-moved', ref: 'HEAD' }, local)).toEqual({
      reason: 'The folder changed between the check and the write. Nothing was written.',
      command: null,
    });
    expect(refusalText({ kind: 'index-changed' }, local).command).toBeNull();
  });
  it('quotes an odd branch name', () => {
    expect(
      refusalText(unsupported('filter'), { kind: 'local', name: 'a b' }).command,
    ).toBe("git switch 'a b'");
  });
});

describe('switchFailureText', () => {
  it.each(['busy', 'permission', 'error'] as const)('%s', (status) => {
    expect(switchFailureText({ status })).toBeTruthy();
  });
  it('invalid names the branch', () => {
    expect(switchFailureText({ status: 'invalid', name: 'x' })).toContain('x');
  });
  it('is null for a final outcome', () => {
    expect(switchFailureText({ status: 'current' })).toBeNull();
  });
});
