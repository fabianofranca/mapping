import { beforeEach, describe, expect, it } from 'vitest';
import {
  addAnnotation,
  createMarking,
  removeMarking,
  renameAnnotation,
  renameMarking,
  setMarkingRect,
  updateEntry,
  type Project,
} from '../../src/model';
import { fieldChangeIndex } from '../../src/store/derived';
import { partsText, type ReviewNames } from '../../src/ui/review/changeText';
import {
  whatChangesCount,
  whatChangesGroups,
  whatChangesLocate,
} from '../../src/ui/review/whatChangesRows';
import { locale } from '../../src/store/settings';
import { sampleProject } from '../model/fixtures';
import { propose } from '../model/proposalFixtures';

// What changes (stage #3206, RV5): the rows and groups of an item. pt-BR kept: shared
// fixture data (names Porta, Amassado, Vidros, Maçaneta of sampleProject).

beforeEach(() => {
  locale.value = 'en-US';
});

function setup(base: Project, after: Project) {
  const proposal = propose(base, after);
  const names: ReviewNames = { current: base, preview: after, proposal };
  return { names, index: fieldChangeIndex(proposal.changes), proposal };
}

describe('whatChangesGroups', () => {
  it('the five changes of a changed marking go in two groups: the item and its annotation', () => {
    const base = sampleProject();
    let after = renameMarking(base, 'M1', 'Porta nova');
    after = setMarkingRect(after, 'M1', { x: 1100, y: 1000, width: 1000, height: 1000 });
    after = renameAnnotation(after, 'A1', 'Amassado fundo');
    after = updateEntry(after, 'A1', 'E1', { key: 'tipo', value: 'risco' });
    after = updateEntry(after, 'A1', 'E2', { key: 'gravidade', value: 'alta' });
    const { names, index } = setup(base, after);
    const groups = whatChangesGroups({ names, index, kind: 'marking', id: 'M1' });
    expect(groups.map((g) => [g.kind, g.rows.length])).toEqual([
      ['item', 2],
      ['annotation', 3],
    ]);
    expect(whatChangesCount(groups)).toBe(5);
    const [item, annotation] = groups;
    const name = item?.rows.find((r) => r.change.field === 'name');
    expect(name?.label).toBe('Name');
    expect(partsText(name?.old ?? [])).toBe('Porta');
    expect(partsText(name?.new ?? [])).toBe('Porta nova');
    // The annotation's group is titled with its type and its layer.
    expect(annotation?.title).toContain('·');
  });

  it('a creation shows only the new values and a removal only the old ones', () => {
    const base = sampleProject();
    const created = addAnnotation(
      createMarking(base, {
        id: 'M9',
        containerId: 'I1',
        rect: { x: 0, y: 0, width: 10, height: 10 },
        name: 'Nova',
      }),
      { id: 'A9', markingId: 'M9', layerId: 'L1', name: 'onClick' },
    );
    const add = setup(base, created);
    const groups = whatChangesGroups({
      names: add.names,
      index: add.index,
      kind: 'marking',
      id: 'M9',
    });
    const rows = groups.flatMap((g) => g.rows);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.old === null && r.new !== null)).toBe(true);

    const removed = setup(base, removeMarking(base, 'M2'));
    const gone = whatChangesGroups({
      names: removed.names,
      index: removed.index,
      kind: 'marking',
      id: 'M2',
    }).flatMap((g) => g.rows);
    expect(gone.length).toBeGreaterThan(0);
    expect(gone.every((r) => r.new === null && r.old !== null)).toBe(true);
  });

  it('an item without changes has no groups', () => {
    const base = sampleProject();
    const { names, index } = setup(base, renameMarking(base, 'M1', 'Outra'));
    expect(whatChangesGroups({ names, index, kind: 'marking', id: 'M3' })).toEqual([]);
  });

  it('the "Other changes" group holds the fields the form does not show (the lock)', () => {
    const base = sampleProject();
    const after = {
      ...base,
      markings: base.markings.map((m) => (m.id === 'M1' ? { ...m, locked: true } : m)),
    };
    const { names, index } = setup(base, after);
    const groups = whatChangesGroups({ names, index, kind: 'marking', id: 'M1' });
    expect(groups.map((g) => g.kind)).toEqual(['others']);
    expect(groups[0]?.title).toBe('Other changes');
  });

  it('locates the group and the row of a change', () => {
    const base = sampleProject();
    const after = setMarkingRect(renameMarking(base, 'M1', 'X'), 'M1', {
      x: 1100,
      y: 1000,
      width: 1000,
      height: 1000,
    });
    const { names, index, proposal } = setup(base, after);
    const groups = whatChangesGroups({ names, index, kind: 'marking', id: 'M1' });
    const rect = proposal.changes.find((c) => c.field === 'rect');
    expect(whatChangesLocate(groups, rect?.id ?? '')).toEqual({
      group: 'item',
      row: groups[0]?.rows.findIndex((r) => r.id === rect?.id),
    });
    expect(whatChangesLocate(groups, 'nope')).toBeNull();
  });
});
