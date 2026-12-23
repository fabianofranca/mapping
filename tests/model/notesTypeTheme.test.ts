// Notes library v14 (stage #5789, phase A1; decisions 2 to 6, 22 and 23): the note chooses its Type (`sticky`,
// `card`, `compact card`) apart from its Theme (`light`, `dark`, `system`); `system` reads the library's `light` and
// `dark` tokens and so follows the drawing mode, while `light` and `dark` keep their fixed colors.
import { describe, expect, it } from 'vitest';
import { NOTES_ID } from '../../libraries/notes';
import {
  declaredDrawingAxes,
  addTypedAnnotation,
  createMarking,
  setFieldValue,
  type Project,
} from '../../src/model';
import { fieldDisplay } from '../../src/model/specFieldDisplay';
import { approximateMeasurer, instantiate } from '../../src/model/components/instantiate';
import { walk, type SceneNode } from '../../src/model/components/scene';
import { applyTokens } from '../../src/model/components/tokens';
import { notesCatalog, notesProject } from './notesFixtures';

const component = notesCatalog().get(NOTES_ID)!.byType.get('note')!;
const type = notesProject().specializations[0]!.spec!.layers[0]!.annotationTypes.find(
  (t) => t.id === 'note',
)!;

const BOX = { x: 0, y: 0, width: 300, height: 360 };
const EMPTY = {
  title: null,
  tags: null,
  text: null,
  rows: null,
  details: null,
  links: null,
  noteType: null,
  theme: null,
  color: null,
  accent: null,
  icon: null,
  author: null,
  '$tags:tags': [],
};

const CONTENT = {
  title: 'T',
  text: 'Body with `code` and a [link](https://a.test).',
  rows: [{ key: 'a', value: '"x"' }],
  links: [{ label: 'Spec', address: 'https://example.com' }],
};

function scene(values: Record<string, unknown>, mode: 'light' | 'dark'): SceneNode {
  const tokens = component.tokenTables!.get({ mode });
  return instantiate(
    applyTokens(component, tokens),
    { ...EMPTY, ...CONTENT, ...values } as never,
    BOX,
    { measure: approximateMeasurer, tokens },
  ).root;
}

/** Every solid color the drawing paints, in drawing order. */
function paints(root: SceneNode): string[] {
  const out: string[] = [];
  for (const node of walk(root)) {
    if (!node.visible) continue;
    for (const fill of 'fills' in node ? node.fills : [])
      if (fill.type === 'solid') out.push(`${node.name}:${fill.color}`);
    for (const paint of ('stroke' in node && node.stroke?.paints) || [])
      if (paint.type === 'solid') out.push(`${node.name}:s:${paint.color}`);
  }
  return out;
}

function noteProject(): Project {
  let p = createMarking(notesProject(), {
    id: 'M1',
    containerId: null,
    rect: { x: 0, y: 0, width: 240, height: 120 },
    floating: true,
  });
  p = addTypedAnnotation(p, {
    id: 'A1',
    markingId: 'M1',
    layerId: 'LN',
    type: { specId: NOTES_ID, typeId: 'note' },
  });
  return p;
}

const values = (p: Project) => p.annotations.find((a) => a.id === 'A1')!.values!;

describe('the Type and the Theme of a note', () => {
  it('a new note is a sticky, with the theme system', () => {
    expect(values(noteProject())).toMatchObject({ noteType: 'sticky', theme: 'system' });
  });

  it('declares noteType and theme, the theme default system', () => {
    const field = (key: string) => type.fields.find((f) => f.key === key)!;
    expect(field('noteType')).toMatchObject({
      label: 'Type',
      type: 'enum',
      options: ['sticky', 'card', 'compact card'],
      default: 'sticky',
      group: 'look',
    });
    expect(field('theme')).toMatchObject({
      label: 'Theme',
      type: 'enum',
      options: ['light', 'dark', 'system'],
      default: 'system',
      group: 'look',
    });
    expect(type.fields.map((f) => f.key)).not.toContain('card');
  });

  it.each(['card', 'compact card'])(
    'a %s with an empty theme draws like system',
    (kind) => {
      for (const mode of ['light', 'dark'] as const) {
        expect(paints(scene({ noteType: kind }, mode))).toEqual(
          paints(scene({ noteType: kind, theme: 'system' }, mode)),
        );
      }
    },
  );

  it.each(['card', 'compact card'])(
    'system %s: light colors in the light drawing mode, dark colors in the dark one',
    (kind) => {
      expect(paints(scene({ noteType: kind, theme: 'system' }, 'light'))).toEqual(
        paints(scene({ noteType: kind, theme: 'light' }, 'light')),
      );
      expect(paints(scene({ noteType: kind, theme: 'system' }, 'dark'))).toEqual(
        paints(scene({ noteType: kind, theme: 'dark' }, 'dark')),
      );
      expect(paints(scene({ noteType: kind, theme: 'system' }, 'light'))).not.toEqual(
        paints(scene({ noteType: kind, theme: 'system' }, 'dark')),
      );
    },
  );

  it.each(['card', 'compact card'])(
    'light and dark %s do not change with the drawing mode',
    (kind) => {
      for (const theme of ['light', 'dark']) {
        expect(paints(scene({ noteType: kind, theme }, 'light'))).toEqual(
          paints(scene({ noteType: kind, theme }, 'dark')),
        );
      }
    },
  );

  it('a sticky does not change with the drawing mode', () => {
    expect(paints(scene({ noteType: 'sticky' }, 'light'))).toEqual(
      paints(scene({ noteType: 'sticky' }, 'dark')),
    );
  });

  it.each([
    ['sticky', ['color', 'author'], ['theme', 'accent']],
    ['card', ['theme', 'accent', 'author'], ['color']],
    ['compact card', ['theme', 'accent'], ['color', 'author']],
  ])('the %s shows its fields', (kind, shown, hidden) => {
    const p = setFieldValue(noteProject(), 'A1', 'noteType', kind);
    const display = fieldDisplay(type, values(p), new Set());
    for (const key of shown) expect(display.hidden.includes(key), key).toBe(false);
    for (const key of hidden) expect(display.hidden.includes(key), key).toBe(true);
  });

  it('a project with notes offers the drawing mode', () => {
    expect(declaredDrawingAxes(notesProject()).get('mode')).toEqual(['light', 'dark']);
  });
});
