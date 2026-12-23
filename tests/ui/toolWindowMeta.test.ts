import { describe, expect, it } from 'vitest';
import { TOOL_WINDOWS, WINDOW_SIDE } from '../../src/store/toolWindows';

// Decision 50 of stage #5758: the side icons of the bottom windows keep their order.
describe('order of the bottom windows', () => {
  it('is Incomplete, Proposals, Comments, History, Table', () => {
    expect(TOOL_WINDOWS.filter((id) => WINDOW_SIDE[id] === 'bottom')).toEqual([
      'incomplete',
      'proposals',
      'comments',
      'history',
      'table',
    ]);
  });
});
