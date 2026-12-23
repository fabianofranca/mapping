// R97.4 / R108.3: the bundled Note's Text reads `$field` behind an `$if` (its placeholder branch), and each
// mention in it is still a chip.
import { describe, expect, it } from 'vitest';
import { NOTES_ID } from '../../libraries/notes';
import { approximateMeasurer, instantiate } from '../../src/model/components/instantiate';
import { walk, type TextNode } from '../../src/model/components/scene';
import { notesCatalog } from './notesFixtures';

const component = notesCatalog().get(NOTES_ID)!.byType.get('note')!;
const BRUNO = {
  email: 'bruno@x.org',
  name: 'Bruno Lima',
  initials: 'BL',
  color: 'teal',
  person: '',
  photo: '',
};

describe('the note mention chip', () => {
  it.each(['text', 'details'])('draws a chip for a mention in %s', (key) => {
    const values = {
      [key]: 'Ping @Bruno Lima',
      [`$mentionText.${key}`]: 'Ping @[bruno@x.org]',
      $mentionFaces: [BRUNO],
    };
    const { root } = instantiate(
      component,
      values as never,
      { x: 0, y: 0, width: 240, height: 160 },
      { measure: approximateMeasurer },
    );
    const runs = [...walk(root)]
      .filter((n): n is TextNode => n.type === 'text' && n.visible)
      .flatMap((n) => n.runs ?? []);
    expect(runs.filter((r) => r.avatar).map((r) => r.text)).toEqual(['Bruno Lima']);
  });
});
