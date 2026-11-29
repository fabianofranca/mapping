import { signal } from '@preact/signals';
import { beforeEach, describe, expect, it } from 'vitest';
import { t } from '../../src/i18n';
import type { AnnotationIssue } from '../../src/model/issues';
import { locale } from '../../src/store/settings';
import { fitMarking } from '../../src/ui/fit';
import type { EditorContextValue } from '../../src/ui/EditorContext';
import { libraryHarness } from './libraryHarness';

// V.1: "Already the size of its materialization" never shows while the component still "does not fit".

beforeEach(() => {
  locale.value = 'en-US';
});

describe('Fit notice on a component that does not fit', () => {
  async function fitted(overflow: boolean) {
    const harness = await libraryHarness();
    const added = harness.actions.addComponent({
      containerId: 'I1',
      parentId: null,
      specId: 'material3',
      typeId: 'm3-button',
    });
    if (!added.ok) throw new Error(added.error);
    const markingId = added.value.markingId;
    const annotation = harness
      .project()
      .annotations.find((a) => a.markingId === markingId)!;
    const issues = new Map<string, readonly AnnotationIssue[]>(
      overflow ? [[annotation.id, [{ code: 'component-overflow' }]]] : [],
    );
    const editor = {
      ...harness.context,
      derived: { ...harness.context.derived, issues: signal(issues) },
    } as unknown as EditorContextValue;
    fitMarking(editor, markingId);
    return harness.ui.toast.value;
  }

  it('nothing changes and it does not fit: says so instead of "Already the size of its materialization"', async () => {
    const toast = await fitted(true);
    expect(toast).toBe(t('fit.stillOverflow'));
    expect(toast).not.toBe(t('fit.nothing'));
  });

  it('nothing changes and it fits: "Already the size of its materialization"', async () => {
    expect(await fitted(false)).toBe(t('fit.nothing'));
  });
});
