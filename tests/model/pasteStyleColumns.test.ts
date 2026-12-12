// A pasted annotation whose style is gone from the target leaves the style (stage #5100, decision 16): it keeps the
// style's resolved custom columns as its own, as `detachStyle` does, so its rows still read under the same columns.
import { describe, expect, it } from 'vitest';
import { addColumn, applyStyle, createStyle, tableColumnsOf } from '../../src/model';
import { copySnapshot } from '../../src/model/copySnapshot';
import { pasteItems } from '../../src/model/pasteItems';
import { ids } from '../support/pasteWorld';
import { FIELD, SPEC_ID, colsProject, counter } from './tableColumnsFixture';

describe('pasteItems: a style that is gone keeps the style columns', () => {
  it('writes the style list into the pasted annotation', () => {
    let p = createStyle(colsProject(), {
      id: 'S1',
      type: { specId: SPEC_ID, typeId: 'chip' },
      name: 'S',
      values: {},
    });
    p = addColumn(p, { styleId: 'S1' }, FIELD, { newId: counter('s') });
    p = applyStyle(p, 'A1', 'S1');
    const styleList = p.styles?.[0]?.columns?.[FIELD];
    expect(styleList).toHaveLength(3);
    const snapshot = copySnapshot(p, [{ kind: 'm', id: 'M1' }]);
    const target = { ...p, styles: [] };
    const { project } = pasteItems(
      target,
      snapshot,
      { kind: 'canvas', pageId: p.pages[0]!.id, point: { x: 900, y: 900 } },
      ids(),
      new Map(),
      {},
    );
    const copy = project.annotations.find((a) => a.id !== 'A1');
    expect(copy?.style).toBeUndefined();
    expect(copy?.columns?.[FIELD]).toEqual(styleList);
    expect(tableColumnsOf(project, copy!, FIELD).columns.map((c) => c.id)).toEqual(
      styleList!.map((c) => c.id),
    );
  });
});
