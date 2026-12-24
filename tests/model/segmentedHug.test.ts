// CL1 (1.4): segmented-button with labels of different widths: the hugging row is as wide as equal tracks of the
// widest segment, and no label goes past its track. Since A5 of #5493 the segments are child markings. A width
// smaller than the content is covered by segmentedNarrow.test.ts.
import { describe, expect, it } from 'vitest';
import { absoluteBoxes, walk } from '../../src/model/components/scene';
import { drawComposed } from '../support/material3Composed';

const options = (...labels: string[]) =>
  labels.map((label, i) => ({ label, icon: '', selected: i === 1 ? 'true' : 'false' }));

function hug(...labels: string[]) {
  const { root, parent } = drawComposed(
    'segmented-button',
    { options: options(...labels) },
    'light',
    { width: 600, height: 48 },
  );
  const boxes = absoluteBoxes(root);
  const nodes = [...walk(root)];
  const texts = nodes.filter((n) => n.name === 'label' && n.type === 'text');
  return {
    width: parent.width,
    rows: nodes
      .filter((n) => n.name === 'segment')
      .map((cell, i) => ({
        cell: boxes.get(cell.id)!,
        text: boxes.get(texts[i]!.id)!,
      })),
  };
}

describe('segmented-button hug: the track covers the widest label', () => {
  it('without a limit: three equal tracks by the largest segment and each label inside its own', () => {
    const { width, rows } = hug('A', 'Whole week', 'Mon');
    expect(rows).toHaveLength(3);
    for (const { cell, text } of rows) {
      expect(text.x).toBeGreaterThanOrEqual(cell.x - 0.5);
      expect(text.x + text.width).toBeLessThanOrEqual(cell.x + cell.width + 0.5);
    }
    const widths = rows.map((r) => r.cell.width);
    expect(Math.max(...widths) - Math.min(...widths)).toBeLessThanOrEqual(1);
    // A row of the widest segment alone gives the width each of the three tracks needs.
    expect(width).toBeGreaterThanOrEqual(3 * hug('Whole week').width - 3);
  });
});
