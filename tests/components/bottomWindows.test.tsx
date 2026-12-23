import { act, cleanup, render, screen, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../src/i18n';
import { locale } from '../../src/store/settings';
import {
  hideToolWindow,
  isToolWindowOpen,
  showToolWindow,
} from '../../src/store/toolWindows';
import { EditorContext } from '../../src/ui/EditorContext';
import { IncompleteView } from '../../src/ui/IncompleteView';
import { ToolStrip } from '../../src/ui/ToolStrip';
import { ToolWindow } from '../../src/ui/ToolWindow';
import { toolWindowMeta } from '../../src/ui/toolWindowMeta';
import { clearReportedErrors, reportError } from '../../src/utils/report';
import { sampleProject } from '../model/fixtures';
import { cadastroProject } from '../model/specFixtures';
import { createHarness, type Harness } from './harness';

// Bottom window (R7): Incomplete (B5).
// pt-BR kept: shared fixture data (Porta, Maçaneta, Vidros, amassado, trinca, Título, Clique) asserted by tests/model

beforeEach(() => {
  locale.value = 'en-US';
  clearReportedErrors();
  hideToolWindow('incomplete');
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function withContext(harness: Harness, ui: preact.ComponentChildren) {
  return render(
    <EditorContext.Provider value={harness.context}>{ui}</EditorContext.Provider>,
  );
}

describe('Incomplete (B5)', () => {
  it('has the layer line in the Marking cell, titled headers and a titled layer name', () => {
    const harness = createHarness(cadastroProject());
    withContext(harness, <IncompleteView onGoToAnnotation={vi.fn()} />);
    const table = screen.getByRole('table', { name: t('incomplete.title') });
    const markingCell = table.querySelector('.list-cell-marking');
    const line = markingCell?.querySelector('.incomplete-layer-line');
    expect(line).toBeTruthy();
    const name = line?.querySelector('.list-layer-name');
    expect(name?.getAttribute('title')).toBe(name?.textContent);
    const heads = Array.from(table.querySelectorAll('thead th'));
    expect(heads.length).toBe(4);
    for (const th of heads) expect(th.getAttribute('title')).toBe(th.textContent);
    expect(
      table.querySelector('.list-cell-layer .list-layer-name')?.getAttribute('title'),
    ).toBeTruthy();
  });

  it('lists the pending items per image, with the reasons', () => {
    const harness = createHarness(cadastroProject());
    withContext(harness, <IncompleteView onGoToAnnotation={vi.fn()} />);
    const table = screen.getByRole('table', { name: t('incomplete.title') });
    // The Text of the Título lacks the required `id` field.
    expect(within(table).getByText('Título')).toBeTruthy();
    expect(within(table).getAllByRole('listitem').length).toBeGreaterThan(0);
    expect(derivedCount(harness)).toBe(within(table).getAllByRole('listitem').length);
  });

  it('clicking leads to the annotation', async () => {
    const harness = createHarness(cadastroProject());
    const onGoTo = vi.fn();
    withContext(harness, <IncompleteView onGoToAnnotation={onGoTo} />);
    await userEvent.click(
      screen.getByRole('button', { name: t('incomplete.go', { name: 'Título' }) }),
    );
    expect(onGoTo).toHaveBeenCalledWith(expect.objectContaining({ id: 'AT' }));
  });

  it('with no pending items it says so', () => {
    const harness = createHarness(sampleProject());
    withContext(harness, <IncompleteView onGoToAnnotation={vi.fn()} />);
    expect(screen.getByText(t('incomplete.empty'))).toBeTruthy();
  });
});

function derivedCount(harness: Harness): number {
  const issues = harness.context.derived.issues.value;
  return [...issues.values()].reduce((sum, list) => sum + list.length, 0);
}

// pt-BR kept: the count on the icon is checked in both locales
describe.each(['pt-BR', 'en-US'] as const)(
  'Incomplete count on the side icon (%s)',
  (lang) => {
    beforeEach(() => {
      locale.value = lang;
    });

    const strip = (container: Element) =>
      container.querySelector<HTMLElement>('[data-strip-window="incomplete"]')!;

    it('shows the gray count with the window closed and open, in the accessible name', () => {
      const harness = createHarness(cadastroProject());
      const { container } = withContext(harness, <ToolStrip side="left" />);
      const count = harness.context.derived.incompleteCount.value;
      expect(count).toBe(1);
      const suffix = lang === 'pt-BR' ? '(1 incompleta)' : '(1 incomplete)';
      for (const open of [false, true]) {
        if (open) act(() => showToolWindow('incomplete'));
        const badge = strip(container).querySelector('.icon-button-badge');
        expect(badge?.textContent).toBe(String(count));
        expect(badge?.classList.contains('icon-button-badge-muted')).toBe(true);
        expect(strip(container).getAttribute('aria-label')).toBe(
          `${t('incomplete.title')} ${suffix}`,
        );
        expect(strip(container).getAttribute('aria-pressed')).toBe(String(open));
      }
    });

    it('nothing at 0', () => {
      const harness = createHarness(sampleProject());
      const { container } = withContext(harness, <ToolStrip side="left" />);
      expect(strip(container).querySelector('.icon-button-badge')).toBeNull();
      expect(strip(container).getAttribute('aria-label')).toBe(t('incomplete.title'));
    });
  },
);

describe('bottom window: title and strip', () => {
  it.each(['incomplete', 'proposals', 'comments', 'history', 'table'] as const)(
    '%s has its title in the header and no tab',
    (id) => {
      const harness = createHarness(sampleProject());
      const { container } = withContext(
        harness,
        <ToolWindow id={id}>
          <p>content</p>
        </ToolWindow>,
      );
      const title = toolWindowMeta(id).title();
      const heading = screen.getByRole('heading', { level: 2, name: title });
      expect(heading.className).toBe('tool-window-title');
      expect(heading.getAttribute('title')).toBe(title);
      expect(screen.queryByRole('tablist')).toBeNull();
      expect(screen.queryByRole('tab')).toBeNull();
      expect(container.querySelector('[role="tabpanel"]')).toBeNull();
      expect(screen.getByRole('region', { name: title })).toBeTruthy();
    },
  );

  it('the strip has a Table button; opening it presses the icon (no shortcut number)', async () => {
    const harness = createHarness(sampleProject());
    const { container } = withContext(harness, <ToolStrip side="left" />);
    showToolWindow('incomplete');
    const button = container.querySelector<HTMLElement>('[data-strip-window="table"]');
    expect(button).toBeTruthy();
    expect(button!.getAttribute('aria-keyshortcuts')).toBeNull();
    await userEvent.click(button!);
    expect(isToolWindowOpen('table')).toBe(true);
    expect(button!.getAttribute('aria-pressed')).toBe('true');
    hideToolWindow('table');
  });

  it('no strip button has an alert dot after an error (stage #5758, decision 13)', async () => {
    const harness = createHarness(sampleProject());
    const { container } = withContext(harness, <ToolStrip side="left" />);
    reportError('save', new Error('failed'));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(container.querySelectorAll('.icon-button-alert')).toHaveLength(0);
  });
});
