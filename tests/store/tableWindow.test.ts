import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Project } from '../../src/model';
import { addTypedAnnotation, createMarking } from '../../src/model';
import { channelStorageKey } from '../../src/utils/channel';
import { nestedWorld } from '../model/nestedFixtures';
import { build, type Raw } from '../model/refColumnFixtures';
import { signal } from '@preact/signals';

// State of the Table window: the location, follow selection and the view.

const VIEW_KEY = channelStorageKey('mapping.tableWindow');

async function load() {
  vi.resetModules();
  return import('../../src/store/tableWindow');
}

/** The `modelo` type gets a table field `extra` before `campos`. */
const withExtraTable = (raw: Raw) => {
  raw.layers[0].annotationTypes[0].fields.splice(1, 0, {
    key: 'extra',
    type: 'table',
    columns: [{ key: 'a', type: 'string' }],
  });
};

beforeEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('firstTableLocation', () => {
  it('goes to the first table field of the first typed annotation, level 1 with no row', async () => {
    const m = await load();
    expect(m.firstTableLocation(build(), 'M1')).toEqual({
      annotationId: 'AM',
      fieldKey: 'campos',
      steps: [],
      rowId: null,
    });
  });

  it('follows the type field order', async () => {
    const m = await load();
    expect(m.firstTableLocation(build(1, withExtraTable), 'M1')?.fieldKey).toBe('extra');
  });

  it('follows the project layers before the annotation order', async () => {
    const m = await load();
    let p: Project = build();
    const screens = p.layers.find((l) => l.spec?.layerId === 'telas')!.id;
    // Added after AM in the array, and on a later layer: AM still comes first.
    p = addTypedAnnotation(p, {
      id: 'AL2',
      markingId: 'M1',
      layerId: screens,
      type: { specId: 'rc', typeId: 'lista' },
    });
    expect(m.firstTableLocation(p, 'M1')?.annotationId).toBe('AM');
    // On M2 only the list annotation exists.
    expect(m.firstTableLocation(p, 'M2')).toMatchObject({
      annotationId: 'AL',
      fieldKey: 'alvos',
    });
  });

  it('skips free annotations and gives null with no table field', async () => {
    const m = await load();
    expect(m.firstTableLocation(build(), 'M3')).toBeNull();
    let p = build();
    p = createMarking(p, {
      id: 'M9',
      containerId: 'I1',
      rect: { x: 0, y: 0, width: 100, height: 100 },
    });
    expect(m.firstTableLocation(p, 'M9')).toBeNull();
  });
});

describe('followSelection', () => {
  it('moves to the first table of a newly selected marking', async () => {
    const m = await load();
    m.followSelection(build(), { kind: 'marking', id: 'M2' });
    expect(m.tableLocation.value).toMatchObject({
      annotationId: 'AL',
      fieldKey: 'alvos',
    });
  });

  it('keeps an annotation that belongs to the new selection', async () => {
    const m = await load();
    let p: Project = build();
    const screens = p.layers.find((l) => l.spec?.layerId === 'telas')!.id;
    p = addTypedAnnotation(p, {
      id: 'AL2',
      markingId: 'M1',
      layerId: screens,
      type: { specId: 'rc', typeId: 'lista' },
    });
    m.setTableLocation({
      annotationId: 'AL2',
      fieldKey: 'alvos',
      steps: [],
      rowId: null,
    });
    m.followSelection(p, { kind: 'marking', id: 'M1' });
    expect(m.tableLocation.value?.annotationId).toBe('AL2');
  });

  it('gives null for a container, no selection or an item with no table field', async () => {
    const m = await load();
    const p = build();
    m.followSelection(p, { kind: 'marking', id: 'M1' });
    expect(m.tableLocation.value).not.toBeNull();
    m.followSelection(p, { kind: 'image', id: 'I1' });
    expect(m.tableLocation.value).toBeNull();
    m.followSelection(p, { kind: 'marking', id: 'M1' });
    m.followSelection(p, { kind: 'marking', id: 'M3' });
    expect(m.tableLocation.value).toBeNull();
    m.followSelection(p, { kind: 'marking', id: 'M1' });
    m.followSelection(p, null);
    expect(m.tableLocation.value).toBeNull();
  });

  it('does nothing with follow off', async () => {
    const m = await load();
    const p = build();
    m.followSelection(p, { kind: 'marking', id: 'M1' });
    m.setFollow(false);
    m.followSelection(p, { kind: 'marking', id: 'M2' });
    expect(m.tableLocation.value?.annotationId).toBe('AM');
  });

  it('is on at every load', async () => {
    const m = await load();
    m.setFollow(false);
    expect((await load()).follow.value).toBe(true);
  });
});

describe('clampTableLocation', () => {
  it('clears the row that left and drops a location whose annotation is gone', async () => {
    const m = await load();
    const p = build();
    m.setTableLocation({
      annotationId: 'AM',
      fieldKey: 'campos',
      steps: [],
      rowId: 'R9',
    });
    m.clampTableLocation(p);
    expect(m.tableLocation.value?.rowId).toBeNull();
    m.setTableLocation({
      annotationId: 'GONE',
      fieldKey: 'campos',
      steps: [],
      rowId: null,
    });
    m.clampTableLocation(p);
    expect(m.tableLocation.value).toBeNull();
  });

  it('keeps a row that is still there', async () => {
    const m = await load();
    m.setTableLocation({
      annotationId: 'AM',
      fieldKey: 'campos',
      steps: [],
      rowId: 'R1',
    });
    m.clampTableLocation(build());
    expect(m.tableLocation.value?.rowId).toBe('R1');
  });
});

describe('the view', () => {
  it('is two levels by default', async () => {
    expect((await load()).tableView.value).toBe('two');
  });
  it('survives a reload of the module', async () => {
    const m = await load();
    m.setTableView('columns');
    expect((await load()).tableView.value).toBe('columns');
  });
  it.each(['{oops', JSON.stringify({ view: 'x' }), JSON.stringify([1]), 'null'])(
    'a corrupted mapping.tableWindow (%s) falls back to two',
    async (text) => {
      localStorage.setItem(VIEW_KEY, text);
      expect((await load()).tableView.value).toBe('two');
    },
  );
  it('survives a localStorage that throws', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    const m = await load();
    expect(() => m.setTableView('columns')).not.toThrow();
    expect(m.tableView.value).toBe('columns');
  });
});

describe('rowLocation (decision 25 of #4119)', () => {
  it('a top-level row is level 1 with the row selected', async () => {
    const m = await load();
    const p = nestedWorld();
    expect(m.rowLocation(p, 'P', 'variations', 'V2')).toEqual({
      annotationId: 'P',
      fieldKey: 'variations',
      steps: [],
      rowId: 'V2',
    });
  });

  it('a nested row carries the rows above it as steps', async () => {
    const m = await load();
    const p = nestedWorld();
    expect(m.rowLocation(p, 'P', 'variations', 'X1')).toEqual({
      annotationId: 'P',
      fieldKey: 'variations',
      steps: [
        { rowId: 'V1', column: 'options' },
        { rowId: 'O1', column: 'extras' },
      ],
      rowId: 'X1',
    });
  });

  it('a row that is gone stays on level 1, and clampTableLocation cuts it', async () => {
    const m = await load();
    const p = nestedWorld();
    const location = m.rowLocation(p, 'P', 'variations', 'GONE');
    expect(location.steps).toEqual([]);
    m.setTableLocation(location);
    m.clampTableLocation(p);
    expect(m.tableLocation.value?.rowId).toBeNull();
  });

  it('revealTableRow lands the window on a nested row', async () => {
    const m = await load();
    const p = nestedWorld();
    const ui = { selection: signal<unknown>(null) } as unknown as Parameters<
      typeof m.revealTableRow
    >[0];
    expect(
      m.revealTableRow(ui, p, m.rowLocation(p, 'P', 'variations', 'O2'), {
        column: null,
      }),
    ).toBe(true);
    expect(m.tableLocation.value).toEqual({
      annotationId: 'P',
      fieldKey: 'variations',
      steps: [{ rowId: 'V1', column: 'options' }],
      rowId: 'O2',
    });
    expect(m.tableFocus.value).toEqual({ column: null });
  });
});
