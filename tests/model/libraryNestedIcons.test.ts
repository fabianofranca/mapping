// E1 (#5138, decision 27 of #5128): level 3 draws the inner components of `component` nodes with the
// library's icons, so an `icon` node of the inner component is not an "unknown icon".
import { describe, expect, it } from 'vitest';
import { validateLibrary } from '../../src/model/library';
import { wrapperPackage } from '../support/nestedIconsPackage';

const SPEC = 'icons.spec.json';

const unknownIcons = (icon: string): string[] =>
  validateLibrary({ specPath: SPEC, level: 3, files: wrapperPackage(icon) })
    .warnings.map((w) => w.message)
    .filter((m) => m.includes('unknown icon'));

describe('level 3: icons of the inner components', () => {
  it('an icon of the set in the inner component gives no "unknown icon"', () => {
    expect(unknownIcons('close')).toEqual([]);
  });

  it('a real unknown icon in the inner component still warns once, for the wrapper', () => {
    const messages = unknownIcons('cloud');
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('type "wrapper"');
    expect(messages[0]).toContain('unknown icon: cloud');
  });
});
