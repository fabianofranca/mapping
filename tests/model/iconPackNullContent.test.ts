// TS5-a: a pack with no content (`icons: null`) that gets icons keeps its `viewBox` and header through the
// changes of a proposal (diff, then apply of each `icons.<name>` update).
import { describe, expect, it } from 'vitest';
import { iconPackChanges, packWithField } from '../../src/model/proposalStyles';
import type { Project, ProjectIconPack } from '../../src/model/types';
import { resolveIcon, type IconSet } from '../../src/model/components/icons';

const set = {
  format: 'mapping-icons',
  formatVersion: 4,
  viewBox: [16, 16],
  icons: { star: { paths: [{ d: 'M0 0h4v4z' }] } },
} as unknown as IconSet;

const withPack = (icons: IconSet | null): Project =>
  ({
    iconPacks: [{ id: 'mine', name: 'Mine', file: 'icons/mine.json', icons }],
  }) as unknown as Project;

describe('TS5-a: icon pack with icons null', () => {
  it('the updates from a pack with no content rebuild the same set on apply', () => {
    const base = withPack(null);
    const after = withPack(set);
    let pack: ProjectIconPack | null = base.iconPacks![0]!;
    for (const draft of iconPackChanges(base, after)) {
      if (draft.field === null || pack === null) continue;
      pack = packWithField(pack, draft.field, draft.to);
    }
    const rebuilt = pack?.icons ?? undefined;
    expect((rebuilt as unknown as { format: string }).format).toBe('mapping-icons');
    expect(resolveIcon(rebuilt, 'star')?.viewBox).toEqual([16, 16]);
    expect(Object.keys(rebuilt?.icons ?? {})).toEqual(['star']);
  });
});
