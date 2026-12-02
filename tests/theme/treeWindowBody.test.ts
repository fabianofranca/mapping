import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync('src/theme/editor.css', 'utf8');

describe('Tree window body', () => {
  it('keeps the tree padding and does not clip the rows (the Layers window left)', () => {
    const rule =
      /\.tool-window\[data-window='tree'\] \.tool-window-body\s*\{([^}]*)\}/.exec(css);
    expect(rule).not.toBeNull();
    const body = rule?.[1] ?? '';
    expect(body).toContain('padding: 0 var(--space-1) var(--space-1)');
    expect(body).not.toContain('overflow');
  });

  it('has no rule left for the removed Layers window', () => {
    expect(css).not.toContain("data-window='layers'");
    expect(css).not.toContain('layers-panel');
  });
});
