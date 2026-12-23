import { computed, signal } from '@preact/signals';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildMergeProposal,
  createMarking,
  mergeProjects,
  renameMarking,
  type Change,
  type Project,
} from '../../src/model';
import { watchIncoming } from '../../src/store/incomingReader';
import type { MergeIncoming } from '../../src/store/mergeIncoming';
import { sampleProject } from '../model/fixtures';
import { openHarness } from './proposalHarness';

// The one reader of HEAD during a merge review (#5295): it compares each committed project with
// HEAD, and reads HEAD's tree only when its commit id changed.

const head = sampleProject();
const marking = (project: Project, id: string, x: number) =>
  createMarking(project, {
    id,
    containerId: 'I2',
    rect: { x, y: 200, width: 100, height: 100 },
    name: id,
  });
const merged = marking(head, 'M9', 200);
const next = marking(merged, 'M10', 400);

const settle = () => new Promise<void>((r) => setTimeout(r, 0));

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

function setup() {
  const history = {
    connection: signal({ status: 'ready' as const }),
    readHeadId: vi.fn(() => Promise.resolve<string | null>('aaaaaaa')),
    readHeadProject: vi.fn(() => Promise.resolve<Project | null>(head)),
  };
  const view = {
    conflicts: signal<readonly Change[] | null>([]),
    merged: signal<Project | null>(merged),
    incoming: signal<MergeIncoming | null>(null),
  };
  return { history, view };
}

const ids = (value: MergeIncoming | null) => value?.changes.map((c) => c.entityId);

describe('watchIncoming', () => {
  beforeEach(() => localStorage.clear());

  it('compares a new committed project with the same HEAD without reading the tree', async () => {
    const { history, view } = setup();
    const stop = watchIncoming(history, view);
    await settle();
    expect(ids(view.incoming.value)).toEqual(['M9']);
    view.merged.value = next;
    await settle();
    expect(ids(view.incoming.value)).toEqual(['M9', 'M10']);
    expect(history.readHeadProject).toHaveBeenCalledTimes(1);
    stop();
  });

  it('reads the tree once when the project changes before the first read ends', async () => {
    const { history, view } = setup();
    const read = deferred<Project | null>();
    history.readHeadProject.mockReturnValue(read.promise);
    const stop = watchIncoming(history, view);
    await settle();
    view.merged.value = next;
    await settle();
    read.resolve(head);
    await settle();
    expect(ids(view.incoming.value)).toEqual(['M9', 'M10']);
    expect(history.readHeadProject).toHaveBeenCalledTimes(1);
    stop();
  });

  it('reads again when HEAD moved', async () => {
    const { history, view } = setup();
    const stop = watchIncoming(history, view);
    await settle();
    history.readHeadId.mockResolvedValue('bbbbbbb');
    history.readHeadProject.mockResolvedValue(merged);
    view.merged.value = next;
    await settle();
    expect(history.readHeadProject).toHaveBeenCalledTimes(2);
    expect(view.incoming.value?.head).toBe(merged);
    expect(ids(view.incoming.value)).toEqual(['M10']);
    stop();
  });

  it('keeps the previous value while a read runs', async () => {
    const { history, view } = setup();
    const stop = watchIncoming(history, view);
    await settle();
    const first = view.incoming.value;
    history.readHeadId.mockReturnValue(deferred<string | null>().promise);
    view.merged.value = next;
    await settle();
    expect(first).not.toBeNull();
    expect(view.incoming.value).toBe(first);
    stop();
  });

  it('drops the late answer of an older read', async () => {
    const { history, view } = setup();
    const slow = deferred<string | null>();
    history.readHeadId.mockReturnValueOnce(slow.promise);
    const stop = watchIncoming(history, view);
    view.merged.value = next;
    await settle();
    slow.resolve('aaaaaaa');
    await settle();
    expect(ids(view.incoming.value)).toEqual(['M9', 'M10']);
    stop();
  });

  it('is null when HEAD cannot be read, and tries again on the next project', async () => {
    const { history, view } = setup();
    history.readHeadProject.mockRejectedValueOnce(new Error('unreadable'));
    const stop = watchIncoming(history, view);
    await settle();
    expect(view.incoming.value).toBeNull();
    view.merged.value = next;
    await settle();
    expect(ids(view.incoming.value)).toEqual(['M9', 'M10']);
    stop();
  });

  it('waits for the History to connect', async () => {
    const { history, view } = setup();
    const connection = signal<{ status: 'ready' | 'loading' }>({ status: 'loading' });
    const stop = watchIncoming({ ...history, connection }, view);
    await settle();
    expect(history.readHeadId).not.toHaveBeenCalled();
    connection.value = { status: 'ready' };
    await settle();
    expect(ids(view.incoming.value)).toEqual(['M9']);
    stop();
  });

  it('closing the review clears it, and a read still running writes nothing', async () => {
    const base = sampleProject();
    const result = mergeProjects(
      base,
      renameMarking(base, 'M1', 'Ours'),
      renameMarking(base, 'M1', 'Theirs'),
    );
    if ('refused' in result) throw new Error('merge refused');
    const proposal = {
      ...buildMergeProposal(result, { id: 'P1', createdAt: '2026-11-29T12:00:00.000Z' }),
      baseRevision: 3,
    };
    const h = await openHarness({ project: result.project, proposals: [proposal] });
    const { history } = setup();
    const stop = watchIncoming(history, {
      conflicts: computed(() => h.review.derived.proposal.value?.changes ?? null),
      merged: h.session.store.committed,
      incoming: h.review.incoming,
    });
    expect(h.review.open('P1').ok).toBe(true);
    await settle();
    expect(h.review.incoming.value).not.toBeNull();
    history.readHeadId.mockReturnValue(deferred<string | null>().promise);
    h.review.close();
    expect(h.review.incoming.value).toBeNull();
    const late = deferred<string | null>();
    history.readHeadId.mockReturnValue(late.promise);
    expect(h.review.open('P1').ok).toBe(true);
    h.review.close();
    late.resolve('aaaaaaa');
    await settle();
    expect(h.review.incoming.value).toBeNull();
    stop();
  });
});
