// Stage #4537, C3: a mention chip run draws its avatar: the initials on the person's color, or the
// photo covering the circle once it is decoded.
import Konva from 'konva';
import { beforeAll, describe, expect, it } from 'vitest';
import { installFakeCanvas } from '../harness';
import { renderScene } from '../../../src/canvas/components/renderScene';
import type { PersonPhotoResult } from '../../../src/canvas/components/renderScene';
import type { ComponentFile } from '../../../src/model/components/componentFormat';
import {
  approximateMeasurer,
  instantiate,
} from '../../../src/model/components/instantiate';
import { walk, type Scene, type TextNode } from '../../../src/model/components/scene';

beforeAll(() => installFakeCanvas());

const FACE = { initials: 'AB', color: 'blue', person: 'p-ana', photo: 'p-ana.webp' };

function scene(): Scene {
  const file: ComponentFile = {
    format: 'mapping-component',
    formatVersion: 4,
    id: 'm',
    name: 'M',
    size: { width: 200, height: 40 },
    template: {
      type: 'frame',
      layout: { type: 'none' },
      children: [
        {
          type: 'text',
          name: 't',
          anchors: { left: 0, top: 0 },
          width: 200,
          height: 40,
          font: { size: 10, lineHeight: 12, family: 'Roboto' },
          color: '#111111',
          runs: [{ text: 'See ' }, { text: 'Ana', mention: FACE }],
        },
      ],
    } as ComponentFile['template'],
  };
  const { root } = instantiate(
    file,
    {},
    { x: 0, y: 0, width: 200, height: 40 },
    { measure: approximateMeasurer },
  );
  const text = [...walk(root)].find((n): n is TextNode => n.type === 'text');
  if (!text?.runs?.[1]?.avatar) throw new Error('the engine gave no avatar');
  return { root, warnings: [] };
}

function bitmap(): ImageBitmap {
  return { width: 256, height: 256, close: () => undefined } as unknown as ImageBitmap;
}

describe('the mention chip in Konva', () => {
  it('draws the background, the avatar circle with white initials and the name', () => {
    const result = renderScene(scene());
    const circles = result.root.find('.mention-avatar') as Konva.Circle[];
    expect(circles).toHaveLength(1);
    expect(circles[0]?.fill()).toMatch(/^#/);
    const initials = result.root.find('.mention-initials') as Konva.Text[];
    expect(initials.map((t) => t.text())).toEqual(['AB']);
    expect(initials[0]?.fill()).toBe('#ffffff');
    expect(initials[0]?.fontStyle()).toContain('700');
    const names = (result.root.find('Text') as Konva.Text[]).map((t) => t.text());
    expect(names.some((n) => n.includes('Ana'))).toBe(true);
    expect(result.people).toEqual(['p-ana']);
  });

  it('draws the photo clipped to the circle, with no initials, when it is ready', () => {
    const image = bitmap();
    const asked: string[] = [];
    const personPhoto = (id: string): PersonPhotoResult => {
      asked.push(id);
      return { state: 'ready', image };
    };
    const { root } = renderScene(scene(), { personPhoto });
    expect(root.find('.mention-photo')).toHaveLength(1);
    expect(root.find('.mention-initials')).toHaveLength(0);
    expect(asked).toEqual(['p-ana']);
  });

  it('draws the initials while the photo decodes or after it failed', () => {
    for (const state of ['loading', 'failed', 'none'] as const) {
      const { root } = renderScene(scene(), { personPhoto: () => ({ state }) });
      expect(root.find('.mention-photo')).toHaveLength(0);
      expect(root.find('.mention-initials')).toHaveLength(1);
    }
  });

  it('does not ask for a photo when the face has none', () => {
    const s = scene();
    const text = [...walk(s.root)].find((n): n is TextNode => n.type === 'text');
    const run = text?.runs?.[1];
    if (!run?.avatar) throw new Error('no avatar');
    (run as { avatar: unknown }).avatar = { ...run.avatar, photo: '' };
    const asked: string[] = [];
    renderScene(s, {
      personPhoto: (id) => {
        asked.push(id);
        return { state: 'loading' };
      },
    });
    expect(asked).toEqual([]);
  });
});
