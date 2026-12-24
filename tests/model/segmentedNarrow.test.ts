// CL2 (1.4 of the retest): the `fit_marking` of a segmented-button near the container edge gets
// only the width that is left (209 of 360, the marking at x = 151) and the equal tracks (70) are smaller
// than the selected one's "check + label". The label (`ellipsis`) shrinks inside the track instead of
// going past the neighboring segment, and the row does not report "content larger than the box".
import { describe, expect, it } from 'vitest';
import { absoluteBoxes, walk } from '../../src/model/components/scene';
import { drawComposed } from '../support/material3Composed';

const VALUES = {
  options: ['A', 'Whole week', 'Mon'].map((label, i) => ({
    label,
    icon: '',
    selected: i === 1 ? 'true' : 'false',
  })),
};

function rows(width: number, mode: 'light' | 'dark') {
  const { root, warnings } = drawComposed('segmented-button', VALUES, mode, {
    width,
    height: 48,
  });
  const boxes = absoluteBoxes(root);
  const nodes = [...walk(root)];
  const texts = nodes.filter((n) => n.name === 'label' && n.type === 'text');
  const cells = nodes.filter((n) => n.name === 'segment');
  return {
    messages: warnings.map((w) => JSON.stringify(w)),
    rows: cells.map((cell, i) => ({
      cell: boxes.get(cell.id)!,
      text: boxes.get(texts[i]!.id)!,
    })),
  };
}

describe('segmented-button at a width smaller than the content (1.4 of the retest)', () => {
  for (const mode of ['light', 'dark'] as const) {
    it(`209 wide (${mode}): each label stays inside its track and there is no warning`, () => {
      const { rows: found, messages } = rows(209, mode);
      expect(found).toHaveLength(3);
      for (const { cell, text } of found) {
        expect(text.x).toBeGreaterThanOrEqual(cell.x - 0.5);
        expect(text.x + text.width).toBeLessThanOrEqual(cell.x + cell.width + 0.5);
      }
      expect(messages.filter((m) => m.includes('larger than the box'))).toEqual([]);
    });
  }
});
