import { signal } from '@preact/signals';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sampleThread } from '../model/threadFixtures';
import type { Thread } from '../../src/model';
import { createProjectStore } from '../../src/store/history';
import { createEditorUi } from '../../src/store/ui';
import { ANA, BRUNO, project } from '../support/mentionProject';

// The mention inbox of the open project (stage #4149, MN6, decisions 20 to 22): the person's items with their seen
// state, the new count, what marks an item seen and what leaves it new.

const NOW = '2026-12-05T10:00:00.000Z';
const COPY = 'copy-1';

// The seen state lives in module state: every test starts from fresh modules and an empty storage.
async function setup(values: Record<string, string> = {}, threads: Thread[] = []) {
  const { createMentionInbox } = await import('../../src/store/mentionInbox');
  const store = createProjectStore();
  store.load(project(values));
  const ui = createEditorUi();
  const thread = signal<readonly Thread[]>(threads);
  const identity = signal<{ name: string; email: string } | null>({
    name: 'Ana',
    email: ANA,
  });
  const inbox = createMentionInbox({
    project: store.committed,
    revision: store.revision,
    threads: thread,
    identity,
    copyId: COPY,
    ui,
    now: () => NOW,
  });
  return { store, ui, thread, identity, inbox };
}

const withNote = (id: string) => (p: ReturnType<typeof project>) => ({
  ...p,
  annotations: p.annotations.map((a) =>
    a.id === id ? { ...a, values: { ...a.values, note: '@[ana@x.org]' } } : a,
  ),
});

const mention = (text: string): Thread =>
  sampleThread({
    id: 'T1',
    messages: [
      {
        id: 'm1',
        author: BRUNO,
        at: '2026-12-04T09:00:00.000Z',
        text,
        proposal: null,
      },
    ],
  });

beforeEach(() => {
  localStorage.clear();
  vi.resetModules();
});

describe('what the open project holds', () => {
  it('is new when found on opening, with the device finding time as its date', async () => {
    const { inbox } = await setup({ note: '@[ana@x.org]' });
    expect(inbox.rows.value.map((r) => [r.item.key, r.isNew, r.when])).toEqual([
      ['t:A1:note', true, NOW],
    ]);
    expect(inbox.newCount.value).toBe(1);
    inbox.dispose();
  });

  it('has nothing without a current person', async () => {
    const { inbox, identity } = await setup({ note: '@[ana@x.org]' });
    identity.value = null;
    expect(inbox.rows.value).toEqual([]);
    expect(inbox.newCount.value).toBe(0);
    inbox.dispose();
  });

  it('lists a message as new until its conversation is read past it, with its own date', async () => {
    const { inbox } = await setup({}, [mention('hi @[ana@x.org]')]);
    expect(inbox.rows.value[0]).toMatchObject({
      isNew: true,
      when: '2026-12-04T09:00:00.000Z',
    });
    inbox.dispose();
  });

  it('treats a message as seen when the conversation was read at or after it', async () => {
    const { markThreadRead } = await import('../../src/store/threadReads');
    markThreadRead(COPY, 'T1', '2026-12-04T09:00:00.000Z');
    const { inbox } = await setup({}, [mention('hi @[ana@x.org]')]);
    expect(inbox.rows.value[0]?.isNew).toBe(false);
    expect(inbox.newCount.value).toBe(0);
    inbox.dispose();
  });

  it('orders New before Earlier and the newest first inside each', async () => {
    const { inbox, thread } = await setup({ note: '@[ana@x.org]' });
    thread.value = [mention('hi @[ana@x.org]')];
    inbox.markSeen(['t:A1:note']);
    // Newest first: the note was found now, the message came the day before.
    expect(inbox.rows.value.map((r) => r.item.key)).toEqual(['t:A1:note', 'm:T1:m1']);
    expect(inbox.newItems.value.map((r) => r.item.key)).toEqual(['m:T1:m1']);
    expect(inbox.earlierItems.value.map((r) => r.item.key)).toEqual(['t:A1:note']);
    inbox.dispose();
  });
});

describe('without a project copy', () => {
  it('has no inbox: there is nowhere on this device to remember what was seen', async () => {
    const { createMentionInbox } = await import('../../src/store/mentionInbox');
    const store = createProjectStore();
    store.load(project({ note: '@[ana@x.org]' }));
    const inbox = createMentionInbox({
      project: store.committed,
      revision: store.revision,
      threads: signal<readonly Thread[]>([]),
      identity: signal({ name: 'Ana', email: ANA }),
      copyId: null,
      ui: createEditorUi(),
    });
    expect(inbox.email.value).toBeNull();
    expect(inbox.rows.value).toEqual([]);
    expect(inbox.newCount.value).toBe(0);
    inbox.dispose();
  });
});

describe('through an operation of this session or from outside', () => {
  it('a mention added by a store action is seen at once', async () => {
    const { inbox, store } = await setup();
    expect(inbox.newCount.value).toBe(0);
    store.apply(withNote('A1'));
    expect(inbox.rows.value.map((r) => [r.item.key, r.isNew])).toEqual([
      ['t:A1:note', false],
    ]);
    inbox.dispose();
  });

  it('a mention found on a reload of the files is new', async () => {
    const { inbox, store } = await setup();
    store.apply((p) => ({ ...p, project: { ...p.project, name: 'edited' } }));
    store.load(withNote('A1')(project({})));
    expect(inbox.rows.value.map((r) => [r.item.key, r.isNew])).toEqual([
      ['t:A1:note', true],
    ]);
    inbox.dispose();
  });

  it('keeps what the device saw across a new session', async () => {
    const first = await setup({ note: '@[ana@x.org]' });
    first.inbox.markAllSeen();
    first.inbox.dispose();
    vi.resetModules();
    const again = await setup({ note: '@[ana@x.org]' });
    expect(again.inbox.newCount.value).toBe(0);
    again.inbox.dispose();
  });
});

describe('the seen state while the project is not available', () => {
  it('keeps the seen marks when the project closes and comes back', async () => {
    const { inbox, store, ui } = await setup({ note: '@[ana@x.org]' });
    ui.selection.value = { kind: 'marking', id: 'M1' };
    expect(inbox.newCount.value).toBe(0);
    const opened = store.project.peek();
    store.close();
    expect(store.project.peek()).toBeNull();
    store.load(opened!);
    expect(inbox.newCount.value).toBe(0);
    inbox.dispose();
  });
});

describe('closing the project and opening it again (stage #4752, A1)', () => {
  // The app builds a new inbox for the reopened project in the same browser: the module state is shared.
  async function reopen(values: Record<string, string>) {
    const { createMentionInbox } = await import('../../src/store/mentionInbox');
    const store = createProjectStore();
    store.load(project(values));
    const inbox = createMentionInbox({
      project: store.committed,
      revision: store.revision,
      threads: signal<readonly Thread[]>([]),
      identity: signal({ name: 'Ana', email: ANA }),
      copyId: COPY,
      ui: createEditorUi(),
      now: () => NOW,
    });
    return { store, inbox };
  }

  const rows = (inbox: {
    rows: { value: readonly { item: { key: string }; isNew: boolean }[] };
  }) => inbox.rows.value.map((r) => [r.item.key, r.isNew]).sort();

  it('keeps what was seen, and a text changed while closed is new again', async () => {
    const first = await setup({ note: '@[ana@x.org]' });
    first.store.apply((p) => ({
      ...p,
      annotations: p.annotations.map((a) => ({
        ...a,
        values: { ...a.values, owner: 'ana@x.org' },
      })),
    }));
    // Both items are seen: the owner came through this session, the note is selected.
    first.ui.selection.value = { kind: 'marking', id: 'M1' };
    expect(first.inbox.newCount.value).toBe(0);
    // The project closes with the inbox still alive, and only then the editor goes.
    first.store.close();
    first.inbox.dispose();

    vi.resetModules();
    const unchanged = await reopen({ note: '@[ana@x.org]', owner: 'ana@x.org' });
    expect(rows(unchanged.inbox)).toEqual([
      ['a:A1:owner', false],
      ['t:A1:note', false],
    ]);
    unchanged.store.close();
    unchanged.inbox.dispose();

    vi.resetModules();
    const changed = await reopen({ note: '@[ana@x.org] again', owner: 'ana@x.org' });
    expect(rows(changed.inbox)).toEqual([
      ['a:A1:owner', false],
      ['t:A1:note', true],
    ]);
    expect(changed.inbox.newCount.value).toBe(1);
    changed.inbox.dispose();
  });

  it('a text changed by this session after it was seen stays seen', async () => {
    const { inbox, store } = await setup({ note: '@[ana@x.org]' });
    inbox.markAllSeen();
    store.apply((p) => ({
      ...p,
      annotations: p.annotations.map((a) => ({
        ...a,
        values: { ...a.values, note: '@[ana@x.org] edited' },
      })),
    }));
    expect(inbox.newCount.value).toBe(0);
    inbox.dispose();
  });

  it('a text changed on disk while the project is open is new again', async () => {
    const { inbox, store } = await setup({ note: '@[ana@x.org]' });
    inbox.markAllSeen();
    store.load(project({ note: '@[ana@x.org] edited elsewhere' }));
    expect(inbox.rows.value.map((r) => [r.item.key, r.isNew])).toEqual([
      ['t:A1:note', true],
    ]);
    inbox.dispose();
  });

  it('an assignment that leaves and comes back stays seen', async () => {
    const { inbox, store } = await setup({ owner: 'ana@x.org' });
    inbox.markAllSeen();
    store.load(project({}));
    expect(inbox.rows.value).toEqual([]);
    store.load(project({ owner: 'ana@x.org' }));
    expect(inbox.rows.value.map((r) => [r.item.key, r.isNew])).toEqual([
      ['a:A1:owner', false],
    ]);
    inbox.dispose();
  });
});

describe('marking seen', () => {
  it('selecting the marking marks the items of its annotations seen', async () => {
    const { inbox, ui } = await setup({ note: '@[ana@x.org]', owner: 'ana@x.org' });
    expect(inbox.newCount.value).toBe(2);
    ui.selection.value = { kind: 'marking', id: 'M1' };
    expect(inbox.newCount.value).toBe(0);
    inbox.dispose();
  });

  it('selecting another marking leaves them new', async () => {
    const { inbox, ui } = await setup({ note: '@[ana@x.org]' });
    ui.selection.value = { kind: 'marking', id: 'other' };
    expect(inbox.newCount.value).toBe(1);
    inbox.dispose();
  });

  it('markSeen marks one item and markAllSeen every new one, the conversations read up to their last message', async () => {
    const { inbox } = await setup({ note: '@[ana@x.org]' }, [mention('hi @[ana@x.org]')]);
    inbox.markSeen(['t:A1:note']);
    expect(inbox.newCount.value).toBe(1);
    inbox.markAllSeen();
    expect(inbox.newCount.value).toBe(0);
    const { lastReadAt } = await import('../../src/store/threadReads');
    expect(lastReadAt(COPY, 'T1')).toBe('2026-12-04T09:00:00.000Z');
    inbox.dispose();
  });
});
