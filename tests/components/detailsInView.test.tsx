import { act, cleanup, render, screen } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EditorPanel } from '../../src/app/EditorPanel';
import type { EditorDialogs } from '../../src/app/useEditorDialogs';
import { t } from '../../src/i18n';
import { locale } from '../../src/store/settings';
import { selectItems, setEditing } from '../../src/store/ui';
import { EditorContext } from '../../src/ui/EditorContext';
import { sampleProject } from '../model/fixtures';
import { cadastroProject } from '../model/specFixtures';
import { createHarness, type Harness } from './harness';

// VE2 (stage #3181, decision 21): in View Details changes the content (annotations, names,
// Confirm review) and nothing structural; every Edit-only control is disabled with the hint.

beforeEach(() => {
  locale.value = 'en-US';
});
afterEach(cleanup);

function renderPanel(harness: Harness) {
  return render(
    <EditorContext.Provider value={harness.context}>
      <EditorPanel
        busy={false}
        dialogs={{ show: vi.fn() } as unknown as EditorDialogs}
        onReplace={vi.fn()}
        onGoToAnnotation={vi.fn()}
      />
    </EditorContext.Provider>,
  );
}

function inView(select: Harness['ui']['selection']['value']) {
  const harness = createHarness(cadastroProject());
  act(() => {
    setEditing(harness.ui, false);
    harness.ui.selection.value = select;
  });
  renderPanel(harness);
  return harness;
}

const disabledByView = (el: HTMLElement) => {
  expect(el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true').toBe(
    true,
  );
};

describe('Details in View — marking', () => {
  it('keeps the name enabled and blocks the structural controls', () => {
    inView({ kind: 'marking', id: 'MN' });
    expect((screen.getByLabelText(t('marking.name')) as HTMLInputElement).disabled).toBe(
      false,
    );
    for (const label of [
      t('marking.x'),
      t('marking.width'),
      t('marking.floating'),
      t('marking.decorative'),
    ]) {
      disabledByView(screen.getByLabelText(label));
    }
    disabledByView(screen.getByRole('button', { name: t('lock.markingLock') }));
    const link = screen.getByRole('button', { name: t('arrow.linkTo') });
    disabledByView(link);
    expect(link.getAttribute('title')).toBe(t('editor.editOnly'));
    const del = screen.getByRole('button', { name: t('marking.delete') });
    disabledByView(del);
    expect(del.getAttribute('title')).toBe(t('editor.editOnly'));
  });

  it('titles the X and Y labels with the Edit-only hint, in View and after Edit and back', () => {
    const harness = inView({ kind: 'marking', id: 'MN' });
    const titleOf = (label: string) =>
      screen.getByLabelText(label).closest('label')?.getAttribute('title');
    expect(titleOf(t('marking.x'))).toBe(t('editor.editOnly'));
    expect(titleOf(t('marking.y'))).toBe(t('editor.editOnly'));
    act(() => setEditing(harness.ui, true));
    expect(titleOf(t('marking.x'))).toBe(t('marking.x'));
    act(() => setEditing(harness.ui, false));
    expect(titleOf(t('marking.x'))).toBe(t('editor.editOnly'));
    expect(titleOf(t('marking.y'))).toBe(t('editor.editOnly'));
  });

  it('keeps Add annotation enabled', () => {
    inView({ kind: 'marking', id: 'MN' });
    const add = screen.getAllByRole('button', { name: /Add annotation|\+ Annotation/ });
    expect(add.length).toBeGreaterThan(0);
    for (const b of add) expect(b.hasAttribute('disabled')).toBe(false);
  });
});

describe('Details in View — container', () => {
  it('keeps the name and blocks size, replace, lock and delete', () => {
    inView({ kind: 'image', id: 'I1' });
    const buttons = screen
      .getAllByRole('button')
      .filter((b) => b.hasAttribute('disabled'));
    const titles = buttons.map((b) => b.getAttribute('title'));
    expect(titles).toContain(t('editor.editOnly'));
  });
});

describe('Details in View — arrow', () => {
  it('keeps the name enabled and blocks style, lock and delete', () => {
    const harness = createHarness(sampleProject());
    const added = harness.actions.addArrow('M1', 'M4');
    if (!added.ok) throw new Error('addArrow failed');
    act(() => {
      setEditing(harness.ui, false);
      harness.ui.selection.value = { kind: 'arrow', id: added.value };
    });
    renderPanel(harness);
    expect((screen.getByLabelText(t('arrow.name')) as HTMLInputElement).disabled).toBe(
      false,
    );
    disabledByView(screen.getByRole('button', { name: t('arrow.lock') }));
    const del = screen.getByRole('button', { name: t('arrow.delete') });
    disabledByView(del);
    expect(del.getAttribute('title')).toBe(t('editor.editOnly'));
  });
});

describe('Details in View — multiple selection', () => {
  it('blocks Wrap, lock, unlock and delete', () => {
    const harness = createHarness(sampleProject());
    act(() => {
      setEditing(harness.ui, false);
      selectItems(harness.ui, [
        { kind: 'marking', id: 'M1' },
        { kind: 'marking', id: 'M4' },
      ]);
    });
    renderPanel(harness);
    for (const key of [
      'multi.wrap',
      'multi.lock',
      'multi.unlock',
      'multi.delete',
    ] as const) {
      disabledByView(screen.getByRole('button', { name: t(key) }));
    }
  });
});

describe('Details in View — outside View nothing changes', () => {
  it('in Edit the marking controls stay enabled', () => {
    const harness = createHarness(cadastroProject());
    act(() => {
      harness.ui.selection.value = { kind: 'marking', id: 'MN' };
    });
    renderPanel(harness);
    expect(
      screen.getByRole('button', { name: t('marking.delete') }).hasAttribute('disabled'),
    ).toBe(false);
    expect(
      screen.getByRole('button', { name: t('arrow.linkTo') }).hasAttribute('disabled'),
    ).toBe(false);
  });
});
