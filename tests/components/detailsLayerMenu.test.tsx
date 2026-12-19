import { act, cleanup, fireEvent, screen, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { t } from '../../src/i18n';
import type { Project } from '../../src/model';
import { locale } from '../../src/store/settings';
import { MarkingPanel } from '../../src/ui/MarkingPanel';
import { sampleProject } from '../model/fixtures';
import { cadastroProject } from '../model/specFixtures';
import { createHarness, renderLive } from './harness';

// Details: cards only for layers with annotations, the "+" menu with New layer…, the free card's ⋮ and
// "No annotation." (stage #3180, L4, decisions 8 to 11, 14, 32 to 34 and 37).

beforeEach(() => {
  locale.value = 'en-US';
});
afterEach(cleanup);

function render(markingId: string, project: Project, readOnly = false) {
  const harness = createHarness(project, readOnly);
  renderLive(harness, (p) => {
    const marking = p.markings.find((m) => m.id === markingId);
    const image = p.containers.find((i) => i.id === marking?.containerId);
    if (!marking || !image) return null;
    return (
      <MarkingPanel
        project={p}
        marking={marking}
        image={image}
        readOnly={readOnly}
        onDelete={() => undefined}
        onGoToAnnotation={() => undefined}
      />
    );
  });
  return { harness, user: userEvent.setup() };
}

const plus = () => screen.getByRole('button', { name: t('annotation.addMenu') });
const cards = () => [...document.querySelectorAll<HTMLElement>('.layer-group')];

describe('Details — the cards', () => {
  it('only the layers with annotations have a card', () => {
    // M1 has annotations in L1 and L2; M2 only in L1.
    render('M2', sampleProject());
    expect(cards().map((c) => c.dataset.layer)).toEqual(['L1']);
  });

  it('a marking without annotations says so and offers Add annotation…', async () => {
    const { user } = render('M3', sampleProject());
    expect(cards()).toHaveLength(0);
    expect(screen.getByText(t('annotation.none'))).toBeTruthy();
    await user.click(screen.getByRole('button', { name: t('annotation.addNone') }));
    expect(screen.getByRole('menu')).toBeTruthy();
  });

  it('no card has its own + and the old empty text is gone', () => {
    render('M1', sampleProject());
    expect(screen.queryByRole('button', { name: /^Add annotation to layer/ })).toBeNull();
    expect(screen.queryByText('No annotation in this layer.')).toBeNull();
  });
});

describe('Details — the + menu', () => {
  it('lists Free first, then the specializations by name, with "has N"', async () => {
    const { user } = render('MC', cadastroProject());
    await user.click(plus());
    const menu = screen.getByRole('menu');
    const groups = within(menu)
      .getAllByRole('group')
      .map((g) => g.getAttribute('aria-label'));
    expect(groups[0]).toBe(t('annotation.groupFree'));
    expect(groups.length).toBeGreaterThan(1);
    const rest = groups.slice(1);
    expect(rest).toEqual([...rest].sort((a, b) => (a ?? '').localeCompare(b ?? '')));
  });

  it('shows "has N" on a layer the marking already uses', async () => {
    const { user } = render('M1', sampleProject());
    await user.click(plus());
    const menu = screen.getByRole('menu');
    expect(
      within(menu).getAllByText(t('annotation.layerHas', { count: 1 })),
    ).toHaveLength(2);
  });

  it('a free layer creates a free annotation', async () => {
    const { harness, user } = render('M3', sampleProject());
    await user.click(plus());
    await user.click(screen.getByRole('menuitem', { name: /Lataria/ }));
    expect(
      harness.project().annotations.filter((a) => a.markingId === 'M3'),
    ).toHaveLength(1);
  });

  it('a specialization layer opens the type step', async () => {
    const { user } = render('MC', cadastroProject());
    await user.click(plus());
    const menu = screen.getByRole('menu');
    const item = within(menu)
      .getAllByRole('menuitem')
      .find((el) => /Events|Eventos/.test(el.textContent ?? ''));
    expect(item).toBeTruthy();
    await user.click(item as HTMLElement);
    expect(await screen.findByRole('dialog', { hidden: true })).toBeTruthy();
  });

  it('read-only disables the +', () => {
    render('M1', sampleProject(), true);
    expect((plus() as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('Details — New layer…', () => {
  async function openForm() {
    const ctx = render('M3', sampleProject());
    await ctx.user.click(plus());
    await ctx.user.click(screen.getByRole('menuitem', { name: t('layer.newInMenu') }));
    return ctx;
  }
  const create = () =>
    screen.getByRole('button', { name: t('common.create') }) as HTMLButtonElement;

  it('Create is disabled while the name is empty', async () => {
    await openForm();
    expect(create().disabled).toBe(true);
  });

  it('the dot shows the next color and the palette changes it', async () => {
    const { harness, user } = await openForm();
    const dot = screen.getByRole('button', { name: t('layer.newColor') });
    expect(dot.getAttribute('data-color')).toBe('#2E7D32');
    await user.click(dot);
    await user.click(screen.getByRole('button', { name: '#E65100' }));
    expect(
      screen
        .getByRole('button', { name: t('layer.newColor') })
        .getAttribute('data-color'),
    ).toBe('#E65100');
    await user.type(screen.getByRole('textbox', { name: t('layer.name') }), 'Questions');
    await user.click(create());
    expect(harness.project().layers.at(-1)?.color).toBe('#E65100');
  });

  it('Enter creates the layer and the annotation; one undo removes both', async () => {
    const { harness, user } = await openForm();
    await user.type(
      screen.getByRole('textbox', { name: t('layer.name') }),
      'Questions{Enter}',
    );
    const layer = harness.project().layers.at(-1);
    expect(layer?.name).toBe('Questions');
    expect(harness.project().annotations.some((a) => a.layerId === layer?.id)).toBe(true);
    act(() => {
      harness.store.undo();
    });
    expect(harness.project().layers.some((l) => l.name === 'Questions')).toBe(false);
    expect(
      harness.project().annotations.filter((a) => a.markingId === 'M3'),
    ).toHaveLength(0);
  });

  it('Enter on the color dot or a palette swatch opens the palette and picks the color, it does not create the layer', async () => {
    const { harness, user } = await openForm();
    const before = harness.project().layers.length;
    await user.type(screen.getByRole('textbox', { name: t('layer.name') }), 'Questions');
    const dot = screen.getByRole('button', { name: t('layer.newColor') });
    dot.focus();
    await user.keyboard('{Enter}');
    expect(harness.project().layers).toHaveLength(before);
    const swatch = screen.getByRole('button', { name: '#E65100' });
    swatch.focus();
    await user.keyboard('{Enter}');
    expect(harness.project().layers).toHaveLength(before);
    expect(
      screen
        .getByRole('button', { name: t('layer.newColor') })
        .getAttribute('data-color'),
    ).toBe('#E65100');
    await user.click(create());
    expect(harness.project().layers.at(-1)?.color).toBe('#E65100');
  });

  it('Esc goes back to the list, then closes with focus on the +', async () => {
    const { user } = await openForm();
    await user.keyboard('{Escape}');
    expect(screen.getByRole('menuitem', { name: t('layer.newInMenu') })).toBeTruthy();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(plus());
  });
});

describe('Details — the free card ⋮', () => {
  it('has Rename, Color…, Icon… and Comment, in that order', async () => {
    const { user } = render('M1', sampleProject());
    await user.click(
      screen.getByRole('button', { name: t('layer.more', { name: 'Lataria' }) }),
    );
    const items = within(screen.getByRole('menu')).getAllByRole('menuitem');
    expect(items.map((i) => i.textContent)).toEqual([
      t('layer.rename'),
      t('layer.colorMenu'),
      t('layer.iconMenu'),
      t('comments.layer'),
    ]);
  });

  it('Icon… opens the picker below the header; Icon… is disabled in a read-only project', async () => {
    const { user } = render('M1', sampleProject());
    await user.click(
      screen.getByRole('button', { name: t('layer.more', { name: 'Lataria' }) }),
    );
    await user.click(screen.getByRole('menuitem', { name: t('layer.iconMenu') }));
    expect(screen.getByRole('listbox', { name: t('typed.iconList') })).toBeTruthy();
    cleanup();
    const ro = render('M1', sampleProject(), true);
    await ro.user.click(
      screen.getByRole('button', { name: t('layer.more', { name: 'Lataria' }) }),
    );
    expect(
      screen
        .getByRole('menuitem', { name: t('layer.iconMenu') })
        .hasAttribute('disabled'),
    ).toBe(true);
  });

  it('Rename turns the name into a field; Enter renames', async () => {
    const { harness, user } = render('M1', sampleProject());
    await user.click(
      screen.getByRole('button', { name: t('layer.more', { name: 'Lataria' }) }),
    );
    await user.click(screen.getByRole('menuitem', { name: t('layer.rename') }));
    const field = screen.getByRole('textbox', { name: t('layer.name') });
    fireEvent.input(field, { target: { value: 'Body' } });
    await user.type(field, '{Enter}');
    expect(harness.project().layers.find((l) => l.id === 'L1')?.name).toBe('Body');
  });

  it('Comment keeps the marking selected', async () => {
    const { harness, user } = render('M1', sampleProject());
    harness.ui.selection.value = { kind: 'marking', id: 'M1' };
    await user.click(
      screen.getByRole('button', { name: t('layer.more', { name: 'Lataria' }) }),
    );
    await user.click(screen.getByRole('menuitem', { name: t('comments.layer') }));
    expect(harness.ui.selection.value).toEqual({ kind: 'marking', id: 'M1' });
    expect(harness.ui.conversation.value?.kind).toBe('new');
  });

  it('a specialization card has no ⋮', () => {
    render('MC', cadastroProject());
    for (const card of cards()) {
      if (card.querySelector('.tag')) {
        expect(within(card).queryByRole('button', { name: /^More actions/ })).toBeNull();
      }
    }
  });
});

describe('Details — New layer… popover placement (1.2 / 2.5)', () => {
  const original = {
    rect: Element.prototype.getBoundingClientRect,
    width: Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth'),
    ro: globalThis.ResizeObserver,
  };
  afterEach(() => {
    Element.prototype.getBoundingClientRect = original.rect;
    if (original.width)
      Object.defineProperty(HTMLElement.prototype, 'offsetWidth', original.width);
    globalThis.ResizeObserver = original.ro;
  });

  for (const viewport of [1591, 1600]) {
    it(`the form grows the panel and it stays inside a ${viewport}px window`, async () => {
      Object.defineProperty(globalThis, 'innerWidth', {
        value: viewport,
        configurable: true,
      });
      let notify: () => void = () => undefined;
      globalThis.ResizeObserver = class {
        constructor(callback: () => void) {
          notify = callback;
        }
        observe() {}
        unobserve() {}
        disconnect() {}
      } as unknown as typeof ResizeObserver;
      // Details docked on the right: the + sits at the window's right edge.
      Element.prototype.getBoundingClientRect = function (this: Element) {
        return this.classList.contains('popover-host')
          ? ({
              top: 100,
              bottom: 118,
              left: viewport - 30,
              right: viewport - 12,
            } as DOMRect)
          : original.rect.call(this);
      };
      // A fixed panel is as wide as its content, shrunk to the room right of its `left`.
      Object.defineProperty(HTMLElement.prototype, 'offsetWidth', {
        configurable: true,
        get(this: HTMLElement) {
          if (!this.classList.contains('popover')) return 0;
          const wanted = this.querySelector('.new-layer-form') ? 345 : 120;
          return Math.min(wanted, viewport - (Number.parseFloat(this.style.left) || 0));
        },
      });
      const { user } = render('M3', sampleProject());
      await user.click(plus());
      await user.click(screen.getByRole('menuitem', { name: t('layer.newInMenu') }));
      act(() => notify());
      const panel = document.querySelector<HTMLElement>('.popover')!;
      const left = Number.parseFloat(panel.style.left);
      expect(left).toBeGreaterThanOrEqual(8);
      expect(left + 345).toBeLessThanOrEqual(viewport - 8);
    });
  }
});
