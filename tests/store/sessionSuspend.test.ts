import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { serialize } from '../../src/model';
import { clearReportedErrors } from '../../src/utils/report';
import { setIdentity } from '../../src/store/identity';
import { sampleProject } from '../model/fixtures';
import { sampleThread } from '../model/threadFixtures';
import { richScenario, openHarness } from './proposalHarness';

// BR3, decision 16: `session.suspend()` hands the project's files to a switch (the second writer of
// `mapping.json`, decision 15) and `resume()` takes them back.

beforeEach(() => {
  localStorage.clear();
  setIdentity('Marina Alves', 'marina@example.com');
});
afterEach(() => clearReportedErrors());

describe('session.suspend / resume', () => {
  it('suspends an idle session: read-only, every write job refuses `read-only`', async () => {
    const { session, root } = await openHarness({ proposals: [] });
    expect(await session.suspend()).toEqual({ ok: true });
    expect(session.suspended.peek()).toBe(true);
    expect(session.store.readOnly.peek()).toBe(true);
    expect(session.actions.renameProject('Nope')).toEqual({
      ok: false,
      error: 'read-only',
    });
    const proposal = richScenario('P9').proposal;
    expect(await session.proposals.create(proposal)).toEqual({
      ok: false,
      error: 'read-only',
    });
    expect(await session.threads.create(sampleThread({ id: 'T1' }))).toEqual({
      ok: false,
      error: 'read-only',
    });
    expect(
      await session.people.create({ name: 'Ann', email: 'ann@example.com' }),
    ).toEqual({ ok: false, error: 'read-only' });
    expect(await session.adoptProject(sampleProject())).toEqual({
      ok: false,
      error: 'read-only',
    });
    expect(await root.read('proposals/P9/proposal.json')).toBeNull();
    await session.close();
  });

  it('the external-change check does not run while suspended', async () => {
    const { session, root } = await openHarness();
    await session.suspend();
    const outside = { ...sampleProject(), revision: 9 };
    root.put('mapping.json', serialize(outside));
    expect(await session.sync()).toBe('unchanged');
    expect(session.store.project.peek()?.revision).not.toBe(9);
    await session.close();
  });

  it('resume restores the writes', async () => {
    const { session } = await openHarness({ proposals: [] });
    await session.suspend();
    session.resume();
    expect(session.suspended.peek()).toBe(false);
    expect(session.actions.renameProject('Again').ok).toBe(true);
    expect(await session.proposals.create(richScenario('P9').proposal)).toMatchObject({
      ok: true,
    });
    await session.close();
  });

  it('refuses `busy` when it is already suspended: one switch at a time', async () => {
    const { session } = await openHarness();
    expect(await session.suspend()).toEqual({ ok: true });
    expect(await session.suspend()).toEqual({ ok: false, error: 'busy' });
    expect(session.suspended.peek()).toBe(true);
    await session.close();
  });

  it('a read-only project stays read-only after resume', async () => {
    const { session } = await openHarness({ readOnly: true });
    await session.suspend();
    session.resume();
    expect(session.store.readOnly.peek()).toBe(true);
    await session.close();
  });

  it('refuses `busy` with a gesture in progress', async () => {
    const { session } = await openHarness();
    expect(session.actions.beginGesture().ok).toBe(true);
    expect(await session.suspend()).toEqual({ ok: false, error: 'busy' });
    expect(session.suspended.peek()).toBe(false);
    await session.close();
  });

  it('refuses `busy` with a save in error', async () => {
    const { session, storage } = await openHarness();
    storage.saveMapping = () => Promise.reject(new Error('disk full'));
    session.actions.renameProject('Pending');
    expect((await session.flush()).ok).toBe(false);
    expect(session.saveStatus.peek()).toBe('error');
    expect(await session.suspend()).toEqual({ ok: false, error: 'busy' });
    expect(session.suspended.peek()).toBe(false);
    await session.close().catch(() => undefined);
  });

  it('refuses `busy` with the conflict dialog open', async () => {
    const { session, root, storage } = await openHarness();
    storage.saveMapping = () => Promise.reject(new Error('disk full'));
    session.actions.renameProject('Pending');
    await session.flush();
    root.put('mapping.json', serialize({ ...sampleProject(), revision: 9 }));
    await session.sync();
    expect(session.conflict.peek()).not.toBeNull();
    expect(await session.suspend()).toEqual({ ok: false, error: 'busy' });
    await session.close().catch(() => undefined);
  });

  it('flushes a pending change before suspending', async () => {
    const { session, root } = await openHarness();
    session.actions.renameProject('Saved first');
    expect(await session.suspend()).toEqual({ ok: true });
    expect(await root.read('mapping.json')).toContain('Saved first');
    await session.close();
  });
});
