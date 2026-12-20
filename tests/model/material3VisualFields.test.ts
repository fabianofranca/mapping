// F1 of #5492 (decisions 42 to 44 and 47): `validate_library` warns `library.fieldOnlyInCode` about a field
// the code uses and the drawing does not. Material 3 marks `codeOnly: true` the fields that do not change
// the look in Compose (accessibility descriptions, gestures and scroll flags, `readOnly`,
// `beyondViewportPageCount`, `propagateMinConstraints`) and the rest are the visual fields still to draw.
// This pins the exact remaining list by type; F2 to F5 each remove their types from it (F2 and F3 are gone), and F5 empties it.
import { describe, expect, it } from 'vitest';
import { validateLibrary } from '../../src/model/library';
import { SPEC_FILE, files } from '../support/material3Library';

/** The visual fields of each type that only the code uses, in the order the specialization declares them. */
const REMAINING: Record<string, string[]> = {
  'top-app-bar': ['expandedHeight', 'scrolledContainerColor', 'collapsedHeight'],
  'text-field': ['minLines', 'shape'],
  'navigation-bar': ['containerColor', 'contentColor', 'tonalElevation'],
  'bottom-sheet': [
    'sheetMaxWidth',
    'shape',
    'containerColor',
    'contentColor',
    'tonalElevation',
    'scrimColor',
    'sheetShape',
    'sheetContainerColor',
    'sheetContentColor',
    'sheetTonalElevation',
    'sheetShadowElevation',
  ],
  'search-bar': [
    'shape',
    'containerColor',
    'dividerColor',
    'tonalElevation',
    'shadowElevation',
  ],
  'date-picker': [
    'containerColor',
    'titleContentColor',
    'headlineContentColor',
    'weekdayContentColor',
    'subheadContentColor',
    'navigationContentColor',
    'yearContentColor',
    'disabledYearContentColor',
    'currentYearContentColor',
    'selectedYearContentColor',
    'disabledSelectedYearContentColor',
    'selectedYearContainerColor',
    'disabledSelectedYearContainerColor',
    'dayContentColor',
    'disabledDayContentColor',
    'selectedDayContentColor',
    'disabledSelectedDayContentColor',
    'selectedDayContainerColor',
    'disabledSelectedDayContainerColor',
    'todayContentColor',
    'todayDateBorderColor',
    'dayInSelectionRangeContentColor',
    'dayInSelectionRangeContainerColor',
    'dividerColor',
  ],
  'time-picker': [
    'clockDialColor',
    'clockDialSelectedContentColor',
    'clockDialUnselectedContentColor',
    'selectorColor',
    'containerColor',
    'periodSelectorBorderColor',
    'periodSelectorSelectedContainerColor',
    'periodSelectorUnselectedContainerColor',
    'periodSelectorSelectedContentColor',
    'periodSelectorUnselectedContentColor',
    'timeSelectorSelectedContainerColor',
    'timeSelectorUnselectedContainerColor',
    'timeSelectorSelectedContentColor',
    'timeSelectorUnselectedContentColor',
  ],
  snackbar: [
    'shape',
    'containerColor',
    'contentColor',
    'actionContentColor',
    'dismissActionContentColor',
  ],
  tooltip: [
    'maxWidth',
    'shape',
    'contentColor',
    'containerColor',
    'tonalElevation',
    'shadowElevation',
    'colorsContainerColor',
    'colorsContentColor',
    'titleContentColor',
    'actionContentColor',
  ],
  'secure-text-field': ['shape', 'horizontal', 'vertical'],
  'alert-dialog': [
    'style',
    'shape',
    'containerColor',
    'iconContentColor',
    'titleContentColor',
    'textContentColor',
    'tonalElevation',
  ],
  'dropdown-menu': [
    'shape',
    'containerColor',
    'tonalElevation',
    'shadowElevation',
    'width',
    'color',
  ],
  'navigation-rail': [
    'containerColor',
    'contentColor',
    'shape',
    'colorsContainerColor',
    'colorsContentColor',
    'modalContainerColor',
    'modalScrimColor',
    'modalContentColor',
    'hideOnCollapse',
    'collapsedShape',
    'expandedShape',
    'colorsContainerColor2',
    'colorsContentColor2',
    'expandedHeaderTopPadding',
  ],
  'short-navigation-bar': ['containerColor', 'contentColor'],
  'navigation-drawer': ['scrimColor'],
  tabs: [
    'selectedTabIndex',
    'containerColor',
    'contentColor',
    'edgePadding',
    'minTabWidth',
  ],
  'bottom-app-bar': [
    'containerColor',
    'contentColor',
    'tonalElevation',
    'horizontal',
    'vertical',
  ],
  carousel: [
    'minSmallItemWidth',
    'maxSmallItemWidth',
    'horizontal',
    'vertical',
    'maxItemWidth',
  ],
};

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

  it('warns library.fieldOnlyInCode for exactly the pinned fields, by type', () => {
    expect(Object.fromEntries(byType)).toEqual(REMAINING);
  });
});
