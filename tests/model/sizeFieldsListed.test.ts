// B3 (#5107, decision 10 of #5100): the numeric fields a component's `sizing` reads through `$field`, in any branch, are
// found by a static scan (`sizingFieldKeys`), so Details leaves them out of the field list.
import { describe, expect, it } from 'vitest';
import { sizingFieldKeys } from '../../src/model/sizeFields';
import { notesCatalog } from './notesFixtures';
import { catalog as m3Catalog } from '../support/material3Adoption';
import type { ComponentCatalog } from '../../src/model';
import { NOTES_FILES, NOTES_SPEC_FILE } from '../../libraries/notes';
import { parseSpecText } from '../../src/model';

function typeOf(spec: ReturnType<typeof parseSpecText>, typeId: string) {
  if (!spec.ok) throw new Error('spec');
  const type = spec.spec.layers
    .flatMap((l) => l.annotationTypes)
    .find((t) => t.id === typeId);
  if (!type) throw new Error(typeId);
  return type;
}

describe('sizingFieldKeys', () => {
  const notes = parseSpecText(NOTES_FILES.get(NOTES_SPEC_FILE) ?? '');
  const catalog = notesCatalog();
  const byType = (id: string) => catalog.get('notes')!.byType.get(id)!;

  it("names the note's width and height, also the one read only in the compact branch", () => {
    expect([...sizingFieldKeys(byType('note'), typeOf(notes, 'note'))].sort()).toEqual([
      'height',
      'width',
    ]);
  });

  it("names the Text's fixedWidth and no enum read by `$switch`", () => {
    expect([...sizingFieldKeys(byType('text'), typeOf(notes, 'text'))]).toEqual([
      'fixedWidth',
    ]);
  });

  it('names the width and height of a Frame', () => {
    expect([...sizingFieldKeys(byType('frame'), typeOf(notes, 'frame'))].sort()).toEqual([
      'height',
      'width',
    ]);
  });

  it('names nothing for a field that is not a number of the type', () => {
    const note = typeOf(notes, 'note');
    const fake = {
      ...byType('note'),
      sizing: { width: { $field: 'title' }, height: 10 },
    } as never;
    expect(sizingFieldKeys(fake, note).size).toBe(0);
  });

  it('reads a Material 3 component (the fixed text and box)', () => {
    const all = m3Catalog as ComponentCatalog;
    let found = 0;
    for (const [, comps] of all) {
      for (const [, comp] of comps.byType) {
        if (JSON.stringify(comp.sizing ?? {}).includes('$field')) found++;
      }
    }
    expect(found).toBeGreaterThan(0);
  });
});
