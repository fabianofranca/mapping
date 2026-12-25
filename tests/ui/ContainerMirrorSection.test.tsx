import { cleanup, render, screen, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { t } from '../../src/i18n';
import {
  addBackgroundContainer,
  applySpecialization,
  createMirror,
  renameContainer,
  setContainerDrawingAxis,
  type Project,
  type Spec,
} from '../../src/model';
import { locale } from '../../src/store/settings';
import { Icon } from '../../src/ui/icons';
import { MarkingTree } from '../../src/ui/MarkingTree';
import { SelectionPanel } from '../../src/ui/SelectionPanel';
import { createHarness, renderLive } from '../components/harness';
import { pagesProject } from '../store/pageHarness';

// The "Mirror" section of the container Details and what a mirror hides or disables (stage #5513 MI6,
// decision 13).

beforeEach(() => {
  locale.value = 'en-US';
});
afterEach(cleanup);

const SPEC: Spec = {
  format: 'mapping-spec',
  formatVersion: 21,
  id: 'ds',
  name: 'DS',
  version: 1,
  layers: [],
  containerClasses: [
    { id: 'platform', name: 'Platform', classes: [{ id: 'android', name: 'Android' }] },
  ],
};

/** I1 (named "Home") on PG1 with the mirror R beside it and the mirror S on PG2. */
function world(): Project {
  let p = applySpecialization(pagesProject(), SPEC);
  p = renameContainer(p, 'I1', 'Home');
  p = setContainerDrawingAxis(p, 'I1', 'theme', 'dark');
  p = createMirror(p, 'I1', { id: 'R' });
  return createMirror(p, 'I1', { id: 'S', pageId: 'PG2' });
}

function setup(project: Project, id: string, readOnly = false) {
  const harness = createHarness(project, readOnly);
  renderLive(harness, (p) => (
    <SelectionPanel
      project={p}
      image={p.containers.find((c) => c.id === id) ?? null}
      display={undefined}
      readOnly={readOnly}
      busy={false}
      onReplace={() => undefined}
      onDelete={() => undefined}
    />
  ));
  return { harness, user: userEvent.setup() };
}

const section = () => screen.getByRole('region', { name: t('mirror.section') });
const button = (name: string | RegExp) => screen.queryByRole('button', { name });

describe('Details of a mirror', () => {
  it('says what it mirrors and "Go to the original" opens its page and selects it', async () => {
    const { harness, user } = setup(world(), 'S');
    harness.context.session.page.open('PG2');
    const view = within(section());
    expect(
      view.getByText(t('mirror.of', { name: 'Home' }), { exact: false }),
    ).toBeTruthy();
    expect(section().textContent).toContain('Page 1');
    await user.click(view.getByRole('button', { name: t('mirror.goToOriginal') }));
    expect(harness.context.session.page.openId()).toBe('PG1');
    expect(harness.ui.selection.value).toEqual({ kind: 'image', id: 'I1' });
  });

  it('does not name the page when the original is on the same one', () => {
    setup(world(), 'R');
    expect(section().textContent).toContain(t('mirror.of', { name: 'Home' }));
    expect(section().textContent).not.toContain('Page 1');
  });

  it('settings follow the original: the fields read so and are disabled', () => {
    setup(world(), 'R');
    for (const label of [t('density.label'), t('direction.label'), 'theme', 'Platform']) {
      const field = screen.getByRole('combobox', { name: new RegExp(label, 'i') });
      expect((field as HTMLSelectElement).disabled).toBe(true);
      expect(field.textContent).toBe(t('mirror.followsOriginal'));
    }
  });

  it('has no size, background or replace-image controls', () => {
    const background = createMirror(
      addBackgroundContainer(pagesProject(), {
        id: 'B',
        name: 'Card',
        width: 100,
        height: 100,
        background: '#FFFFFF',
      }),
      'B',
      { id: 'BR' },
    );
    for (const [project, id] of [
      [world(), 'R'],
      [background, 'BR'],
    ] as const) {
      setup(project, id);
      expect(screen.queryByLabelText(t('container.width'))).toBeNull();
      expect(screen.queryByLabelText(t('container.background'))).toBeNull();
      expect(screen.queryByText(t('image.size'))).toBeNull();
      expect(button(t('image.replace'))).toBeNull();
      expect(button(t('image.repoint'))).toBeNull();
      cleanup();
    }
  });

  it('does not offer "Link to variant…"', () => {
    setup(world(), 'R');
    expect(button(t('variants.link'))).toBeNull();
  });

  it('is not offered as a variant of another container', async () => {
    const { user } = setup(world(), 'I2');
    await user.click(screen.getByRole('button', { name: t('variants.link') }));
    const names = screen.getAllByRole('menuitem').map((el) => el.textContent);
    expect(names).toHaveLength(2);
  });
});

describe('Details of an original', () => {
  it('lists its mirrors and each one opens its page and selects it', async () => {
    const { harness, user } = setup(world(), 'I1');
    const view = within(section());
    expect(view.getByText(t('mirror.list'))).toBeTruthy();
    const rows = view.getAllByRole('button').filter((el) => el.closest('li'));
    expect(rows.map((el) => el.textContent)).toEqual([
      t('canvas.mirrorTitle', { name: 'Home' }),
      t('variants.onPage', {
        name: t('canvas.mirrorTitle', { name: 'Home' }),
        page: 'Page 2',
      }),
    ]);
    await user.click(rows[1] as HTMLElement);
    expect(harness.context.session.page.openId()).toBe('PG2');
    expect(harness.ui.selection.value).toEqual({ kind: 'image', id: 'S' });
  });

  it('a container without mirrors has no section', () => {
    setup(world(), 'I2');
    expect(screen.queryByRole('region', { name: t('mirror.section') })).toBeNull();
  });
});

// The panel is given the project in view, which is cut to the open page.
describe('the project in view, cut to the open page', () => {
  function setupCut(id: string, pageId: string) {
    const harness = createHarness(world());
    harness.context.session.page.open(pageId);
    renderLive(harness, () => {
      const shown = harness.context.review.derived.shownProject.value!;
      return (
        <SelectionPanel
          project={shown}
          image={shown.containers.find((c) => c.id === id) ?? null}
          display={undefined}
          readOnly={false}
          busy={false}
          onReplace={() => undefined}
          onDelete={() => undefined}
        />
      );
    });
    return { harness, user: userEvent.setup() };
  }

  it('a mirror names the original of another page and goes there', async () => {
    const { harness, user } = setupCut('S', 'PG2');
    expect(section().textContent).toContain(
      t('mirror.of', {
        name: t('variants.onPage', { name: 'Home', page: 'Page 1' }),
      }),
    );
    await user.click(button(t('mirror.goToOriginal')) as HTMLElement);
    expect(harness.context.session.page.openId()).toBe('PG1');
    expect(harness.ui.selection.value).toEqual({ kind: 'image', id: 'I1' });
  });

  it('an original lists the mirrors of every page', () => {
    setupCut('I1', 'PG1');
    const rows = within(section())
      .getAllByRole('button')
      .filter((el) => el.closest('li'));
    expect(rows.map((el) => el.textContent)).toEqual([
      t('canvas.mirrorTitle', { name: 'Home' }),
      t('variants.onPage', {
        name: t('canvas.mirrorTitle', { name: 'Home' }),
        page: 'Page 2',
      }),
    ]);
  });
});

describe('read-only', () => {
  it('keeps the navigation', async () => {
    const { harness, user } = setup(world(), 'R', true);
    await user.click(button(t('mirror.goToOriginal')) as HTMLElement);
    expect(harness.ui.selection.value).toEqual({ kind: 'image', id: 'I1' });
  });
});

describe('Marking tree', () => {
  it('the row of a mirror carries the mirror icon, the others do not', () => {
    const icon = render(<Icon name="mirror" />).container.innerHTML;
    cleanup();
    const harness = createHarness(world());
    renderLive(harness, (p) => (
      <MarkingTree project={p} selection={null} onSelect={() => undefined} />
    ));
    const rows = [...document.querySelectorAll('button.tree-image')];
    const marked = rows.filter((row) => row.innerHTML.includes(icon));
    // R and S; I1, I2 and I3 carry none.
    expect(marked).toHaveLength(2);
    expect(rows).toHaveLength(5);
  });
});
