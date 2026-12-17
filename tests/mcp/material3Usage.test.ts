import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { searchComponents, type SearchLibrary } from '../../src/model';
import { loadScreenLibrary, type ScreenLibrary } from '../support/screenLibraries';

// Phase C2 of the Material 3 delivery (#5319, decision 21): every type of `material3-compose` declares `usage`,
// so the Catalog's search answers the purpose questions with the right type first. The ranking is the model's
// (`searchComponents`, what the Catalog reads); the library is the distributed one.

const LIBRARY: ScreenLibrary = {
  id: 'material3-compose',
  dir: 'libraries/material3-compose',
  specFile: 'material3-compose.spec.json',
  nature: 'rich',
  rootType: 'scaffold',
  screens: { team: '', overflow: '', design: '' },
};

function searchLibrary(): SearchLibrary {
  const loaded = loadScreenLibrary(LIBRARY);
  const documents = new Map<string, string>();
  for (const layer of loaded.spec.layers) {
    for (const type of layer.annotationTypes) {
      if (typeof type.doc === 'string') {
        documents.set(type.id, readFileSync(join(LIBRARY.dir, type.doc), 'utf8'));
      }
    }
  }
  return {
    spec: loaded.spec,
    components: loaded.catalog.get(LIBRARY.id)!.byType,
    ...(documents.size === 0 ? {} : { documents }),
  };
}

const library = searchLibrary();

/** Each question and the types accepted as the first answer. */
const QUESTIONS: readonly (readonly [string, readonly string[]])[] = [
  ['the main action of the screen', ['fab']],
  ['pick one of a few options', ['radio-button', 'segmented-button']],
  ['a short message after an action', ['snackbar']],
  ['switch between the main destinations on a phone', ['navigation-bar']],
  ['confirm a destructive action', ['alert-dialog']],
  ['choose a date', ['date-picker']],
  ['choose a time of day', ['time-picker']],
  ['adjust a value along a range', ['slider']],
  ['show that content is loading', ['progress-indicator']],
  ['a field to type a password', ['secure-text-field']],
  ['a count of unread notifications on an icon', ['badge']],
  ['a menu of destinations on a tablet', ['navigation-rail', 'navigation-drawer']],
  ['swipe an item to delete it', ['swipe-to-dismiss']],
  ['pull down to reload the list', ['pull-to-refresh']],
  ['a line that separates items', ['divider']],
  ['search the content', ['search-bar']],
  ['a menu of options that opens from a button', ['dropdown-menu']],
  ['an icon that turns on and off', ['icon-toggle-button']],
  ['a short explanation when hovering an element', ['tooltip']],
  ['switch between views at the same level', ['tabs']],
  ['a row of images to scroll sideways', ['carousel']],
];

describe('material3-compose usage', () => {
  it('declares usage on every type', () => {
    const types = library.spec.layers
      .flatMap((layer) => layer.annotationTypes)
      .filter((type) => type.component !== undefined);
    expect(types.length).toBeGreaterThan(0);
    expect(types.filter((type) => type.usage === undefined).map((t) => t.id)).toEqual([]);
  });

  it('has at least 10 purpose questions', () => {
    expect(QUESTIONS.length).toBeGreaterThanOrEqual(10);
  });

  it.each(QUESTIONS)('"%s" returns the expected type first', (question, accepted) => {
    const result = searchComponents([library], { query: question });
    expect(accepted).toContain(result.matches[0]?.type.split('/').pop());
  });
});
