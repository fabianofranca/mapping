import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { decodeImage } from '../../mcp/image/codecs';
import type { ScreenLibrary } from '../support/screenLibraries';
import { pixelAt } from './images';
import { ok, acceptAllAndApply, propose } from './proposalSupport';
import { PROJECT, libraryWorkspace, type Served } from './createTreeSupport';
import { withFullDetail } from './workspace';

// MI7 of stage #5513 (decision 24): the Material 3 `scrim` type drawn at 32% of the scrim color over the content of
// a mirror, and coded as the `scrimColor` of the modal composables or a `Box` with a background.

const M3: ScreenLibrary = {
  id: 'material3-compose',
  dir: 'libraries/material3-compose',
  specFile: 'material3-compose.spec.json',
  nature: 'rich',
  rootType: 'scaffold',
  screens: { team: '', overflow: '', design: '' },
};

describe('a scrim over a mirror', () => {
  let ws: Served;
  let ids: Record<string, string>;

  beforeAll(async () => {
    ws = await libraryWorkspace([M3]);
    const operations = [
      {
        op: 'add_container',
        as: '$base',
        name: 'Base',
        width: 360,
        height: 400,
        background: '#FFFFFF',
      },
      { op: 'add_container', as: '$mirror', name: 'Modal', mirrorOf: '$base' },
      {
        op: 'create_marking',
        as: '$scrim',
        container: '$mirror',
        rect: { x: 0, y: 0, width: 360, height: 400 },
        annotation: { type: 'material3-compose/scrim' },
      },
    ];
    const proposed = await propose(ws.mcp, PROJECT, operations);
    expect(proposed.valid, JSON.stringify(proposed.errors)).toBe(true);
    acceptAllAndApply(ws.dir, proposed.proposal.id);
    ids = Object.fromEntries(proposed.created.map((c) => [c.alias ?? '', c.ref!]));
  }, 60_000);

  afterAll(async () => {
    await ws?.close();
  });

  const draw = async (ref: string) => {
    const result = await ws.mcp.client.callTool({
      name: 'render_container',
      arguments: withFullDetail('render_container', { project: PROJECT, ref }),
    });
    const content = result.content as { type: string; text?: string; data?: string }[];
    expect(result.isError, content[0]!.text).not.toBe(true);
    const image = content.find((c) => c.type === 'image')!;
    return (await decodeImage(Buffer.from(image.data!, 'base64'))).raster;
  };

  it('draws the whole box at 32% of black over the mirrored content', async () => {
    const original = await draw(ids.$base!);
    const mirror = await draw(ids.$mirror!);
    for (const [x, y] of [
      [2, 2],
      [180, 200],
      [357, 397],
    ] as const) {
      expect(pixelAt(original, x, y).slice(0, 3)).toEqual([255, 255, 255]);
      // 255 × 0.68
      const [r, g, b] = pixelAt(mirror, x, y);
      expect(Math.abs(r! - 173)).toBeLessThanOrEqual(1);
      expect([g, b]).toEqual([r, r]);
    }
  });

  it('get_code_hints gives the scrim of the modals or a Box with a background', async () => {
    const hints = ok(
      await ws.mcp.call<{
        types: Record<string, { symbol?: string; notes?: string }>;
      }>('get_code_hints', { ref: ids.$scrim, platform: 'compose' }),
    );
    const code = hints.types['material3-compose/scrim']!;
    expect(code.symbol).toBe('androidx.compose.foundation.layout.Box');
    for (const piece of [
      'MaterialTheme.colorScheme.scrim.copy(alpha = 0.32f)',
      'scrimColor',
      'ModalBottomSheet',
      'ModalNavigationDrawer',
      'ModalWideNavigationRail',
      'Dialog',
      'Box(Modifier.fillMaxSize().background(',
    ])
      expect(code.notes).toContain(piece);
  });
});
