// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import 'fake-indexeddb/auto';
import {
  createMarking,
  createPerson,
  personFilePath,
  renameMarking,
  serializePerson,
  type Project,
} from '../../src/model';
import { createProjectStore } from '../../src/store/history';
import { clearIdentity, setIdentity } from '../../src/store/identity';
import { createProjectActions } from '../../src/store/project';
import { clearReportedErrors } from '../../src/utils/report';
import { componentProject, testCatalog } from '../model/componentFixtures';
import { sampleProject } from '../model/fixtures';
import { propose } from '../model/proposalFixtures';
import { addChip, addStyle, chipProject } from '../model/styleFixtures';
import { openHarness, REVIEW_AT } from './proposalHarness';

// Authorship through the session (stage #4196, AU2, decisions 11 to 14): the store stamps with the effective identity,
// read at each apply. The `now` of the harness is `REVIEW_AT`.

beforeEach(() => {
  clearIdentity();
});
afterEach(() => {
  clearReportedErrors();
  vi.restoreAllMocks();
});

const AT = '2026-12-04T12:00:00.000Z';
const ANA = { name: 'Ana Costa', email: 'ana@example.com' };
const bruno = createPerson({
  id: 'B',
  name: 'Bruno Lima',
  email: 'bruno@example.com',
  photo: null,
  at: AT,
});

const marking = (p: Project | null, id: string) => {
  const found = p?.markings.find((m) => m.id === id);
  if (!found) throw new Error(`no marking ${id}`);
  return found;
};

describe('session authorship: who signs', () => {
  it('without people, the Settings identity signs', async () => {
    setIdentity(ANA.name, ANA.email);
    const { session } = await openHarness();
    session.actions.renameMarking('M1', 'Door');
    expect(marking(session.store.project.value, 'M1').edited).toEqual({
      by: ANA,
      at: REVIEW_AT,
    });
    await session.close();
  });

  it('with a profile chosen, the profile signs', async () => {
    setIdentity(ANA.name, ANA.email);
    const { session } = await openHarness({
      files: { [personFilePath('B')]: serializePerson(bruno) },
    });
    session.who.choosePerson(bruno, false);
    session.actions.renameMarking('M1', 'Door');
    expect(marking(session.store.project.value, 'M1').edited?.by).toEqual({
      name: 'Bruno Lima',
      email: 'bruno@example.com',
    });
    await session.close();
  });

  it('"Just read for now" or no identity stamps dates only, and an edit drops the previous editor', async () => {
    const { session } = await openHarness({
      files: { [personFilePath('B')]: serializePerson(bruno) },
    });
    session.who.choosePerson(bruno, false);
    session.actions.renameMarking('M1', 'Door');
    session.who.readOnlyForNow();
    session.actions.renameMarking('M1', 'Door 2');
    expect(marking(session.store.project.value, 'M1').edited).toEqual({ at: REVIEW_AT });
    await session.close();
  });

  it('a save writes the stamps and the revision check is unchanged', async () => {
    setIdentity(ANA.name, ANA.email);
    const { session, root } = await openHarness();
    session.actions.renameMarking('M1', 'Door');
    await session.flush();
    const disk = JSON.parse((await root.read('mapping.json')) ?? '{}');
    expect(disk.revision).toBe(4);
    expect(disk.markings.find((m: { id: string }) => m.id === 'M1').edited).toEqual({
      by: { name: 'Ana Costa', email: 'ana@example.com' },
      at: REVIEW_AT,
    });
    await session.close();
  });
});

describe('session authorship: paste, proposals and project-wide actions', () => {
  it('a duplicate is a new marking created by whoever pasted', async () => {
    setIdentity(ANA.name, ANA.email);
    const { session } = await openHarness();
    session.actions.renameMarking('M1', 'Door');
    const before = new Set(session.store.project.value?.markings.map((m) => m.id));
    const result = await session.duplicateItems([{ kind: 'm', id: 'M1' }]);
    expect(result.ok).toBe(true);
    const copies = (session.store.project.value?.markings ?? []).filter(
      (m) => !before.has(m.id),
    );
    expect(copies.length).toBeGreaterThan(0);
    for (const copy of copies) {
      expect(copy.created).toEqual({ by: ANA, at: REVIEW_AT });
      expect(copy.edited).toBeUndefined();
    }
    await session.close();
  });

  it('applying a proposal is signed by whoever applies it', async () => {
    setIdentity(ANA.name, ANA.email);
    const base = sampleProject();
    let after = renameMarking(base, 'M1', 'Door');
    after = createMarking(after, {
      id: 'M9',
      containerId: 'I1',
      rect: { x: 10, y: 10, width: 100, height: 50 },
      name: 'Button',
    });
    const proposal = propose(base, after, { id: 'P1' });
    const { session } = await openHarness({ proposals: [proposal] });
    const result = await session.proposalActions.quickAccept(proposal.id);
    expect(result.ok).toBe(true);
    const p = session.store.project.value;
    expect(marking(p, 'M9').created).toEqual({ by: ANA, at: REVIEW_AT });
    expect(marking(p, 'M1').edited).toEqual({ by: ANA, at: REVIEW_AT });
    await session.close();
  });
});

describe('store authorship: project-wide actions record no edits', () => {
  function setup(initial: Project) {
    const store = createProjectStore({ now: () => AT, author: () => ANA });
    let n = 0;
    const actions = createProjectActions(store, {
      newId: () => `N${++n}`,
      components: () => testCatalog(),
    });
    store.load(initial);
    return { store, actions };
  }
  const styled = () =>
    addChip(addStyle(chipProject(), 'S1', { tint: '#FF0000' }), 'A1', { style: 'S1' });

  it('deleting a style detaches its annotations and records no edit', () => {
    const { store, actions } = setup(styled());
    expect(actions.deleteStyle('S1').ok).toBe(true);
    expect(marking(store.project.value, 'M1').edited).toBeUndefined();
  });

  it('editing a style name and values records no edit', () => {
    const { store, actions } = setup(styled());
    actions.renameStyle('S1', 'Renamed');
    actions.setStyleValues('S1', { tint: '#00FF00' });
    expect(marking(store.project.value, 'M1').edited).toBeUndefined();
  });

  it('applying a style to one annotation records an edit', () => {
    const { store, actions } = setup(
      addStyle(addChip(chipProject(), 'A1'), 'S1', { tint: '#FF0000' }),
    );
    expect(actions.applyStyle('A1', 'S1').ok).toBe(true);
    expect(marking(store.project.value, 'M1').edited).toEqual({ by: ANA, at: AT });
  });

  it('deleting an icon pack and removing its icons record no edit', () => {
    const { store, actions } = setup(componentProject());
    const created = actions.createIconPack('Pack', {
      format: 'mapping-icons',
      formatVersion: 1,
      icons: {},
    } as never);
    if (created.ok) {
      actions.removeIconPackIcons(created.value, ['x']);
      actions.deleteIconPack(created.value);
    }
    expect(store.project.value?.markings.every((m) => m.edited === undefined)).toBe(true);
  });
});
