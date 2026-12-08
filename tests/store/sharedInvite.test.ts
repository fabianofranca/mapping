import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SharedLink } from '../../src/model';
import { SHARED_FORMAT_VERSION, SHARED_LINK_FORMAT } from '../../src/model';
import type { KnownSharedFolder } from '../../src/storage/sharedFolders';
import {
  NOT_NOW_KEY,
  NOT_NOW_LIMIT,
  inviteFolder,
  readNotNow,
  rememberNotNow,
  type InviteInput,
} from '../../src/store/sharedInvite';
import { channelStorageKey } from '../../src/utils/channel';

// The invite of the shared folder (stage #4378, SF5, decision 34): its condition and the
// device's "Not now" list.

const KNOWN: KnownSharedFolder[] = [
  { id: 'team', name: 'shared', path: '../../shared' },
  { id: 'old', name: 'older', path: '../shared' },
];
const LINK: SharedLink = {
  format: SHARED_LINK_FORMAT,
  formatVersion: SHARED_FORMAT_VERSION,
  id: 'team',
  path: '../../shared',
};
const input = (over: Partial<InviteInput> = {}): InviteInput => ({
  kind: 'folder',
  readOnly: false,
  link: null,
  linkErrors: [],
  projectId: 'proj-a',
  known: KNOWN,
  ...over,
});

beforeEach(() => localStorage.clear());
afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('inviteFolder', () => {
  it('offers the most recently used known folder to a writable folder project with no declaration', () => {
    expect(inviteFolder(input())?.id).toBe('team');
  });

  it('offers nothing outside a folder project, in a read-only one, or with no known folder', () => {
    expect(inviteFolder(input({ kind: 'local' }))).toBeNull();
    expect(inviteFolder(input({ kind: 'zip' }))).toBeNull();
    expect(inviteFolder(input({ readOnly: true }))).toBeNull();
    expect(inviteFolder(input({ known: [] }))).toBeNull();
  });

  it('offers nothing to a project that already declares one, valid or not', () => {
    expect(inviteFolder(input({ link: LINK }))).toBeNull();
    expect(inviteFolder(input({ linkErrors: ['id: invalid id'] }))).toBeNull();
  });

  it('offers nothing to a project in the "Not now" list', () => {
    rememberNotNow('proj-a');
    expect(inviteFolder(input())).toBeNull();
    expect(inviteFolder(input({ projectId: 'proj-b' }))?.id).toBe('team');
  });
});

describe('the "Not now" list', () => {
  it('is kept per device, one entry per project', () => {
    rememberNotNow('a');
    rememberNotNow('b');
    rememberNotNow('a');
    expect(readNotNow()).toEqual(['b', 'a']);
  });

  it('keeps the last 200, the least recent first out', () => {
    for (let i = 0; i < NOT_NOW_LIMIT + 5; i += 1) rememberNotNow(`p${i}`);
    const list = readNotNow();
    expect(list).toHaveLength(NOT_NOW_LIMIT);
    expect(list[0]).toBe('p5');
    expect(list.at(-1)).toBe(`p${NOT_NOW_LIMIT + 4}`);
  });

  it('reads garbage as an empty list', () => {
    localStorage.setItem(channelStorageKey(NOT_NOW_KEY), '{oops');
    expect(readNotNow()).toEqual([]);
    localStorage.setItem(channelStorageKey(NOT_NOW_KEY), '[1,"a",null]');
    expect(readNotNow()).toEqual(['a']);
  });

  it('does not break when localStorage fails', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(() => rememberNotNow('a')).not.toThrow();
    expect(readNotNow()).toEqual([]);
    expect(inviteFolder(input())?.id).toBe('team');
  });
});
