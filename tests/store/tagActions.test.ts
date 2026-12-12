import { describe, expect, it } from 'vitest';
import { createHarness } from '../components/harness';
import { TAGS, tagProject } from '../support/tagProject';

// The Tags tab's store actions (stage #5100, C4, decisions 28 and 30): rename, merge, recolor, icon, description and
// delete. Each one is one history entry.

function harnessWithValues() {
  const harness = createHarness(tagProject(3, TAGS), false, { copyId: 'tag-actions' });
  harness.actions.assignTag('A1', 'topics', 'T1');
  harness.actions.assignTag('A2', 'topics', 'T1');
  harness.actions.assignTag('A2', 'topics', 'T3');
  harness.actions.assignTag('A3', 'topics', 'T3');
  return harness;
}

const values = (h: ReturnType<typeof harnessWithValues>, id: string) =>
  h.project().annotations.find((a) => a.id === id)?.values?.topics;
const tag = (h: ReturnType<typeof harnessWithValues>, id: string) =>
  h.project().tags?.find((x) => x.id === id);

describe('tag actions of the Tags tab', () => {
  it('renames a tag', () => {
    const h = harnessWithValues();
    expect(h.actions.renameTag('T1', '  Flow ').ok).toBe(true);
    expect(tag(h, 'T1')?.name).toBe('Flow');
  });

  it('refuses an empty name and keeps the project', () => {
    const h = harnessWithValues();
    const before = h.project();
    expect(h.actions.renameTag('T1', '   ').ok).toBe(false);
    expect(h.project()).toBe(before);
  });

  it('renaming onto an existing name merges, as one undo entry', async () => {
    const h = harnessWithValues();
    expect(h.actions.renameTag('T1', 'error').ok).toBe(true);
    expect(tag(h, 'T1')).toBeUndefined();
    expect(values(h, 'A1')).toEqual(['T3']);
    expect(values(h, 'A2')).toEqual(['T3']);
    await h.store.undo();
    expect(tag(h, 'T1')?.name).toBe('Navigation');
    expect(values(h, 'A1')).toEqual(['T1']);
    expect(values(h, 'A2')).toEqual(['T1', 'T3']);
  });

  it('merges two tags without duplicates, as one undo entry', async () => {
    const h = harnessWithValues();
    expect(h.actions.mergeTags('T1', 'T3').ok).toBe(true);
    expect(values(h, 'A2')).toEqual(['T3']);
    await h.store.undo();
    expect(values(h, 'A2')).toEqual(['T1', 'T3']);
    expect(tag(h, 'T1')).toBeDefined();
  });

  it('recolors, sets the icon and the description', () => {
    const h = harnessWithValues();
    expect(h.actions.recolorTag('T2', '#abcdef').ok).toBe(true);
    expect(tag(h, 'T2')?.color).toBe('#ABCDEF');
    expect(h.actions.setTagIcon('T2', 'star').ok).toBe(true);
    expect(tag(h, 'T2')?.icon).toBe('star');
    expect(h.actions.setTagIcon('T2', null).ok).toBe(true);
    expect(tag(h, 'T2')?.icon).toBeUndefined();
    expect(h.actions.setTagDescription('T2', ' About cafés ').ok).toBe(true);
    expect(tag(h, 'T2')?.description).toBe('About cafés');
    expect(h.actions.setTagDescription('T2', '').ok).toBe(true);
    expect(tag(h, 'T2')?.description).toBeUndefined();
  });

  it('refuses a color that is not #RRGGBB', () => {
    const h = harnessWithValues();
    expect(h.actions.recolorTag('T2', 'red').ok).toBe(false);
    expect(tag(h, 'T2')?.color).toBe('#1E88E5');
  });

  it('deletes a tag from every value, as one undo entry', async () => {
    const h = harnessWithValues();
    expect(h.actions.deleteTag('T3').ok).toBe(true);
    expect(tag(h, 'T3')).toBeUndefined();
    expect(values(h, 'A2')).toEqual(['T1']);
    expect(values(h, 'A3')).toBeUndefined();
    await h.store.undo();
    expect(tag(h, 'T3')).toBeDefined();
    expect(values(h, 'A2')).toEqual(['T1', 'T3']);
    expect(values(h, 'A3')).toEqual(['T3']);
  });
});
