import { describe, expect, it } from 'vitest';
import { assignTag, typedDisplayLines } from '../../src/model';
import { TAGS, tagProject } from '../support/tagProject';

// Fix CL1 (2.15): a `tagSet` value shows the tag names in the display lines (the List's Content column), not the ids.
describe('display lines of a tagSet field', () => {
  it('shows the tag names, as the chips and get_annotation do', () => {
    let p = tagProject(1, TAGS);
    p = assignTag(p, 'A1', 'topics', 'T1');
    p = assignTag(p, 'A1', 'topics', 'T3');
    const a = p.annotations.find((x) => x.id === 'A1')!;
    const lines = typedDisplayLines(p, a, { tables: 'full' });
    const topics = lines.find((l) => l.kind === 'value' && l.key === 'topics');
    expect(topics).toMatchObject({ text: 'Navigation, Error' });
  });
});
