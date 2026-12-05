import { beforeEach, describe, expect, it } from 'vitest';
import {
  activatePin,
  composingAnchor,
  placeComment,
  selectedThreadId,
  selectThread,
  startComposing,
} from '../../src/store/threadUi';
import { hideToolWindow, isToolWindowOpen } from '../../src/store/toolWindows';
import { tableFocus, tableLocation, setTableLocation } from '../../src/store/tableWindow';
import { createEditorUi } from '../../src/store/ui';
import { summaryProject } from '../components/tableSummaryFixtures';
import { sampleProject } from '../model/fixtures';
import { sampleThread } from '../model/threadFixtures';

// Stage #1881, CV2 (decisions 6 and 7): `ui.conversation` is the Conversation window's own
// state. The opening functions set it and open the window; the selection does not change it.

const POINT = { kind: 'point', containerId: null, x: 5, y: 6 } as const;
const MARKING = { kind: 'marking', id: 'M1' } as const;

beforeEach(() => {
  hideToolWindow('conversation');
  hideToolWindow('table');
  setTableLocation(null);
});

describe('opening a conversation', () => {
  it('selectThread sets the conversation and opens the window', () => {
    const ui = createEditorUi();
    selectThread(ui, sampleProject(), sampleThread({ id: 'p', anchor: POINT }));
    expect(ui.conversation.value).toEqual({ kind: 'thread', id: 'p' });
    expect(selectedThreadId(ui)).toBe('p');
    expect(isToolWindowOpen('conversation')).toBe(true);
  });

  it('startComposing sets a new-conversation target and opens the window', () => {
    const ui = createEditorUi();
    startComposing(ui, sampleProject(), POINT);
    expect(ui.conversation.value).toEqual({ kind: 'new', anchor: POINT });
    expect(composingAnchor(ui)).toEqual(POINT);
    expect(isToolWindowOpen('conversation')).toBe(true);
  });

  it('placeComment opens the draft in the window', () => {
    const ui = createEditorUi();
    placeComment(ui, sampleProject(), MARKING);
    expect(composingAnchor(ui)).toEqual(MARKING);
    expect(isToolWindowOpen('conversation')).toBe(true);
  });

  it('activatePin with one conversation opens it; with several, leaves the window alone', () => {
    const ui = createEditorUi();
    const project = sampleProject();
    const a = sampleThread({ id: 'a', anchor: MARKING });
    const b = sampleThread({ id: 'b', anchor: MARKING });
    activatePin(ui, project, [a, b]);
    expect(ui.conversation.value).toBeNull();
    expect(isToolWindowOpen('conversation')).toBe(false);
    activatePin(ui, project, [a]);
    expect(selectedThreadId(ui)).toBe('a');
    expect(isToolWindowOpen('conversation')).toBe(true);
  });
});

describe('the window does not follow the selection', () => {
  it('the conversation stays when the selection changes', () => {
    const ui = createEditorUi();
    selectThread(ui, sampleProject(), sampleThread({ id: 'p', anchor: POINT }));
    ui.selection.value = { kind: 'marking', id: 'M1' };
    ui.selection.value = null;
    expect(selectedThreadId(ui)).toBe('p');
  });

  it('the new draft and its text stay when the selection changes', () => {
    const ui = createEditorUi();
    startComposing(ui, sampleProject(), POINT);
    ui.threadDrafts.value = new Map([[`new:${JSON.stringify(POINT)}`, 'text']]);
    ui.selection.value = { kind: 'marking', id: 'M1' };
    ui.selection.value = null;
    expect(composingAnchor(ui)).toEqual(POINT);
    expect(ui.threadDrafts.value.get(`new:${JSON.stringify(POINT)}`)).toBe('text');
  });

  it('asking again for the same anchor creates a new target object (focus request)', () => {
    const ui = createEditorUi();
    startComposing(ui, sampleProject(), POINT);
    const first = ui.conversation.value;
    startComposing(ui, sampleProject(), POINT);
    expect(ui.conversation.value).not.toBe(first);
  });
});

describe('a conversation anchored at a table row (TW4, decision 14 of #4118)', () => {
  const ROW = { kind: 'row', annotationId: 'A1', key: 'items', rowId: 'r2' } as const;

  it('selectThread opens the Conversation window and the Table window at the row', () => {
    const ui = createEditorUi();
    const project = summaryProject({ items: ['a', 'b'] });
    selectThread(ui, project, sampleThread({ id: 'p', anchor: ROW }));
    expect(selectedThreadId(ui)).toBe('p');
    expect(isToolWindowOpen('conversation')).toBe(true);
    expect(isToolWindowOpen('table')).toBe(true);
    expect(ui.selection.value).toEqual({ kind: 'marking', id: 'M1' });
    expect(tableLocation.value).toEqual({
      annotationId: 'A1',
      fieldKey: 'items',
      steps: [],
      rowId: 'r2',
    });
    expect(tableFocus.value).toEqual({ column: null });
    // The Details are not asked to focus the field: the row lives in the window.
    expect(ui.focusField.value).toBeNull();
  });

  it('a field anchor does not open the Table window', () => {
    const ui = createEditorUi();
    const project = summaryProject({ items: ['a'] });
    selectThread(
      ui,
      project,
      sampleThread({
        id: 'q',
        anchor: { kind: 'field', annotationId: 'A1', key: 'items' },
      }),
    );
    expect(isToolWindowOpen('table')).toBe(false);
    expect(ui.focusField.value).toBe('items');
  });

  it('a row of a table that is gone leaves the Details focus as before', () => {
    const ui = createEditorUi();
    const project = summaryProject({ items: ['a'] });
    selectThread(
      ui,
      project,
      sampleThread({
        id: 'r',
        anchor: { kind: 'row', annotationId: 'A1', key: 'mode', rowId: 'zz' },
      }),
    );
    expect(isToolWindowOpen('table')).toBe(false);
    expect(ui.focusField.value).toBe('mode');
  });
});
