import { cleanup, render, waitFor } from '@testing-library/preact';
import { afterEach, describe, expect, it } from 'vitest';
import { NOTES_FILES } from '../../libraries/notes';
import { buildCatalog, findEntry, type Style } from '../../src/model';
import type { SceneNode } from '../../src/model/components/scene';
import { StylePreview } from '../../src/ui/StylePreview';
import type { CatalogRenderer } from '../../src/ui/catalog/renderer';

afterEach(cleanup);

/** Every text of a drawn tree, in drawing order. */
function textsOf(node: SceneNode): string[] {
  if (node.type === 'text') return [node.text];
  return node.type === 'frame' ? node.children.flatMap(textsOf) : [];
}

describe('StylePreview', () => {
  it("draws the note's kind chip with the style's name", async () => {
    const files = [...NOTES_FILES].map(([path, text]) => ({ path, text }));
    const entry = findEntry(buildCatalog(files), 'note')!;
    const drawn: SceneNode[] = [];
    const renderer = {
      measure: (text: string) => ({ width: text.length * 7, height: 16 }),
      rasterize: (root: SceneNode) => {
        drawn.push(root);
        return 'data:image/png;base64,';
      },
    } as unknown as CatalogRenderer;
    const style: Style = {
      id: 's1',
      type: { specId: 'notes', typeId: 'note' },
      name: 'Event',
      values: { accent: '#7C3AED', icon: 'bolt' },
    };
    render(<StylePreview entry={entry} style={style} renderer={renderer} />);
    await waitFor(() => expect(drawn.length).toBeGreaterThan(0));
    expect(textsOf(drawn.at(-1)!)).toContain('Event');
  });
});
