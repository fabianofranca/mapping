// F1 of #5492 (decisions 42 to 44 and 47): `validate_library` warns `library.fieldOnlyInCode` about a field
// the code uses and the drawing does not. Material 3 marks `codeOnly: true` the fields that do not change
// the look in Compose (accessibility descriptions, gestures and scroll flags, `readOnly`,
// `beyondViewportPageCount`, `propagateMinConstraints`) and the rest are the visual fields still to draw.
// F2 to F5 drew the visual fields of every type; none is left, so Material 3 validates with no `fieldOnlyInCode` warning.
import { describe, expect, it } from 'vitest';
import { validateLibrary } from '../../src/model/library';
import { SPEC_FILE, files, typeOf } from '../support/material3Library';

describe('Material 3: the visual fields only the code uses (F1 of #5492)', () => {
  const report = validateLibrary({ files, specPath: SPEC_FILE });
  const byType = new Map<string, string[]>();
  for (const w of report.warnings) {
    if (w.code !== 'library.fieldOnlyInCode') continue;
    const type = String(w.params?.typeId);
    byType.set(type, [...(byType.get(type) ?? []), String(w.params?.key)]);
  }

  it('has no error and no field that nothing uses', () => {
    expect(report.errors).toEqual([]);
    expect(report.warnings.filter((w) => w.code === 'library.fieldUnused')).toEqual([]);
    expect(report.warnings.filter((w) => w.code === 'library.codeOnlyDrawn')).toEqual([]);
  });

  it('warns library.fieldOnlyInCode for no field: every visual field is drawn or codeOnly', () => {
    expect(Object.fromEntries(byType)).toEqual({});
  });

  // C1 of #5619 (decision 5): the card draws its disabled look, so its three disabled fields are no longer code only;
  // `ListItem` never reads the disabled colors and the grid's `reverseLayout` waits for #5493: those four stay code only.
  const codeOnlyKeys = (id: string) =>
    typeOf(id)
      .fields.filter((f) => (f as unknown as { codeOnly?: boolean }).codeOnly === true)
      .map((f) => f.key);
  it('the card disabled fields are drawn (not codeOnly)', () => {
    const keys = codeOnlyKeys('card');
    for (const key of [
      'disabledContainerColor',
      'disabledContentColor',
      'disabledElevation',
    ])
      expect(keys).not.toContain(key);
  });
  it('list-item disabled colors stay codeOnly; lazy-vertical-grid reverseLayout is drawn', () => {
    expect(codeOnlyKeys('list-item')).toEqual(
      expect.arrayContaining([
        'disabledHeadlineColor',
        'disabledLeadingIconColor',
        'disabledTrailingIconColor',
      ]),
    );
    expect(codeOnlyKeys('lazy-vertical-grid')).not.toContain('reverseLayout');
  });
});
