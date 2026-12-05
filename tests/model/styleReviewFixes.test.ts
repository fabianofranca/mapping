// Fixes of the TS2 review (stage #4147): a styled annotation that a proposal retypes or a paste carries into a project
// without its style leaves the style (no `style-type-mismatch`/`style-missing`), and a bad icon pack id reaches the
// invariants instead of being refused by the schema.
import { describe, expect, it } from 'vitest';
import {
  deserialize,
  migrations,
  serialize,
  specFiles,
  validateProject,
  type Annotation,
  type Project,
} from '../../src/model';
import { applyAccepted } from '../../src/model/proposalApply';
import { copySnapshot } from '../../src/model/copySnapshot';
import { pasteItems } from '../../src/model/pasteItems';
import { ids } from '../support/pasteWorld';
import { AT, decided, propose } from './proposalFixtures';
import { addChip, addStyle, ann, chipProject, TYPE } from './styleFixtures';

const styled = (): Project =>
  addChip(addStyle(chipProject(), 'S1', { tint: '#ff0000', glyph: 'bolt' }), 'A1', {
    style: 'S1',
  });

describe('a proposal that retypes a styled annotation', () => {
  it('drops the style with the old type and leaves a valid project', () => {
    const base = styled();
    const a = ann(base, 'A1');
    const { style: _style, ...rest } = a;
    void _style;
    const retyped: Annotation = {
      ...rest,
      type: { ...TYPE, typeId: 'other' },
      values: { tint: null },
    };
    const after: Project = {
      ...base,
      annotations: base.annotations.map((x) => (x.id === 'A1' ? retyped : x)),
    };
    const proposal = decided(
      propose(base, after),
      base,
      { level: 'proposal', id: null },
      'accepted',
    );
    const result = applyAccepted(base, proposal, AT);
    if (!result.ok) throw new Error(JSON.stringify(result.issues));
    expect(ann(result.project, 'A1').style).toBeUndefined();
    expect(ann(result.project, 'A1').type?.typeId).toBe('other');
    expect(validateProject(result.project)).toEqual([]);
  });
});

describe('pasting a styled annotation', () => {
  const paste = (target: Project, source: Project): Annotation => {
    const snapshot = copySnapshot(source, [{ kind: 'm', id: 'M1' }]);
    const result = pasteItems(
      target,
      snapshot,
      { kind: 'marking', markingId: 'M1' },
      ids(),
      new Map(),
    );
    const copy = result.project.annotations.find((x) => x.id !== 'A1');
    if (!copy) throw new Error('no pasted annotation');
    return copy;
  };

  it('keeps the style while the target still has it', () => {
    const source = styled();
    const copy = paste(source, source);
    expect(copy.style).toBe('S1');
  });

  it('writes the style values into the copy when the style is gone', () => {
    const source = styled();
    const target: Project = { ...source, styles: [] };
    const copy = paste(target, source);
    expect(copy.style).toBeUndefined();
    expect(copy.values?.tint).toBe('#ff0000');
    expect(copy.values?.glyph).toBe('bolt');
  });
});

describe('an icon pack with a bad id', () => {
  it('reaches the invariants (so the repair can run), not the schema refusal', () => {
    const p: Project = {
      ...styled(),
      iconPacks: [
        { id: 'My Pack', name: 'Mine', file: 'icons/My Pack.json', icons: null },
      ],
    };
    const parsed = deserialize(serialize(p), migrations, specFiles(p));
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.error).toMatchObject({
      code: 'invariant-violation',
      issues: [{ code: 'icon-pack-id', id: 'My Pack' }],
    });
  });
});
