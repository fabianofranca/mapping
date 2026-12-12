// B3 (#5107, decision 3 of #5100): a field that declares `placeholder` is born empty; the other `preview` values
// are still written.
import { describe, expect, it } from 'vitest';
import { notesCatalog } from './notesFixtures';
import { previewEntries } from '../../src/model/componentMarkings';

describe('placeholder fields are born empty', () => {
  const catalog = notesCatalog();
  const type = 'note';

  it('previewEntries skips a field with a placeholder and keeps the others', () => {
    const comp = catalog.get('notes')!.byType.get(type)!;
    const specType = {
      id: 'note',
      name: 'Note',
      fields: [
        { key: 'title', type: 'string', placeholder: 'Title' },
        { key: 'other', type: 'string' },
      ],
    } as never;
    const withPreview = { ...comp, preview: { title: 'Sample', other: 'Kept' } } as never;
    expect(previewEntries(specType, withPreview, undefined, 'all')).toEqual([
      ['other', 'Kept'],
    ]);
  });

  it('a required placeholder field is empty too in the MCP mode (`required`)', () => {
    const comp = catalog.get('notes')!.byType.get(type)!;
    const specType = {
      id: 'note',
      name: 'Note',
      fields: [{ key: 'title', type: 'string', required: true, placeholder: 'Title' }],
    } as never;
    const withPreview = { ...comp, preview: { title: 'Sample' } } as never;
    expect(previewEntries(specType, withPreview, undefined, 'required')).toEqual([]);
  });
});
