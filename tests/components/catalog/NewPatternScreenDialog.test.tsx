import { cleanup, fireEvent, render, screen } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../../src/i18n';
import {
  approximateMeasurer,
  buildCatalog,
  type Catalog,
  type CatalogPattern,
} from '../../../src/model';
import type { NewPatternScreenArgs } from '../../../src/store/project';
import { locale } from '../../../src/store/settings';
import { CatalogView } from '../../../src/ui/catalog/CatalogView';
import {
  NewPatternScreenDialog,
  type NewScreenOutcome,
} from '../../../src/ui/catalog/NewPatternScreenDialog';
import { createCatalogRenderer } from '../../../src/ui/catalog/renderer';
import {
  SCREEN_LIBRARIES,
  libraryFiles,
  type ScreenLibrary,
} from '../../support/screenLibraries';

// A4 (stage #3658, decisions 19 and 20): the "New screen from a pattern" dialog and the page's button, over the `ui`
// fixture library; its ready-made sizes carry a Window class here, so the pattern's order can be seen.

const UI = SCREEN_LIBRARIES.find((l) => l.id === 'ui') as ScreenLibrary;
const plain = buildCatalog(libraryFiles(UI), { proofs: false });
const CLASSES = { phone: 'compact', tablet: 'medium', desktop: 'expanded' } as const;
const spec = {
  ...plain.spec!,
  containers: plain.spec!.containers!.map((c) => ({
    ...c,
    background: '#EEEEEE',
    classes: { window: CLASSES[c.id as keyof typeof CLASSES] },
  })),
};
const catalog: Catalog = { ...plain, spec };
const pattern = (id: string, from: Catalog = catalog): CatalogPattern =>
  from.patterns.find((p) => p.pattern.id === id) as CatalogPattern;

beforeEach(() => {
  locale.value = 'en-US';
});
afterEach(cleanup);

function dialog(
  id: string,
  onCreate: (args: NewPatternScreenArgs) => NewScreenOutcome = () => ({ ok: true }),
  onClose = vi.fn(),
) {
  render(
    <NewPatternScreenDialog
      pattern={pattern(id)}
      specId="ui"
      spec={spec}
      project={null}
      onCreate={onCreate}
      onClose={onClose}
    />,
  );
  return { onClose };
}

const sizeSelect = () =>
  screen.getByLabelText(t('container.preset')) as HTMLSelectElement;
const optionNames = () => [...sizeSelect().options].map((o) => o.textContent ?? '');
const create = () =>
  fireEvent.click(
    screen.getByRole('button', { name: t('catalog.pattern.newScreen.create') }),
  );

describe('the size', () => {
  it('lists the sizes the pattern applies in first, then the others, then Custom', () => {
    dialog('team-list');
    expect(optionNames().map((n) => n.split(' · ')[0])).toEqual([
      'Phone',
      'Tablet',
      'Desktop',
      t('container.preset.custom'),
    ]);
    cleanup();
    dialog('team-list-wide');
    expect(optionNames().map((n) => n.split(' · ')[0])).toEqual([
      'Desktop',
      'Phone',
      'Tablet',
      t('container.preset.custom'),
    ]);
    expect(sizeSelect().value).toBe('ui:desktop');
  });

  it('without ready-made sizes, starts on Custom at 360 × 800', () => {
    render(
      <NewPatternScreenDialog
        pattern={pattern('team-list')}
        specId="ui"
        spec={{ ...spec, containers: [] }}
        project={null}
        onCreate={() => ({ ok: true })}
        onClose={() => undefined}
      />,
    );
    expect(sizeSelect().value).toBe('custom');
    expect((screen.getByLabelText(t('container.width')) as HTMLInputElement).value).toBe(
      '360',
    );
    expect((screen.getByLabelText(t('container.height')) as HTMLInputElement).value).toBe(
      '800',
    );
  });
});

describe('the states checkbox', () => {
  it('shows only with states and starts unchecked', () => {
    dialog('team-list');
    const box = screen.getByLabelText(
      t('catalog.pattern.newScreen.states', {
        count: pattern('team-list').file!.states.length,
      }),
    ) as HTMLInputElement;
    expect(box.checked).toBe(false);
    cleanup();
    dialog('team-list-wide');
    expect(document.querySelector('.choice-input')).toBeNull();
  });
});

describe('Create', () => {
  it('calls the action with the chosen size, background and classes, and closes', () => {
    const onCreate = vi.fn<(args: NewPatternScreenArgs) => NewScreenOutcome>(() => ({
      ok: true,
    }));
    const { onClose } = dialog('team-list', onCreate);
    fireEvent.change(sizeSelect(), { target: { value: 'ui:tablet' } });
    fireEvent.click(document.querySelector('.choice-input') as Element);
    create();
    expect(onCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        width: 768,
        height: 1024,
        background: '#EEEEEE',
        classes: { window: 'medium' },
        states: true,
      }),
    );
    expect(onClose).toHaveBeenCalled();
  });

  it('Custom sends no classes and the typed size', () => {
    const onCreate = vi.fn<(args: NewPatternScreenArgs) => NewScreenOutcome>(() => ({
      ok: true,
    }));
    dialog('team-list', onCreate);
    fireEvent.input(screen.getByLabelText(t('container.width')), {
      target: { value: '500' },
    });
    expect(sizeSelect().value).toBe('custom');
    create();
    const args = onCreate.mock.calls[0]![0] as Record<string, unknown>;
    expect(args).toMatchObject({ width: 500, height: 800, states: false });
    expect(args).not.toHaveProperty('classes');
  });

  it('a returned problem shows and the dialog stays open', () => {
    const { onClose } = dialog('team-list', () => ({ ok: false, message: 'Boom' }));
    create();
    expect(screen.getByRole('alert').textContent).toBe('Boom');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('an invalid size is refused before the action runs', () => {
    const onCreate = vi.fn<(args: NewPatternScreenArgs) => NewScreenOutcome>(() => ({
      ok: true,
    }));
    dialog('team-list', onCreate);
    fireEvent.input(screen.getByLabelText(t('container.width')), {
      target: { value: '0' },
    });
    create();
    expect(onCreate).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toBeTruthy();
  });
});

describe('the button of the pattern page', () => {
  const renderer = () => createCatalogRenderer(approximateMeasurer, () => 'data:fake');
  function view(props: object = {}, from: Catalog = catalog) {
    render(
      <CatalogView
        catalog={from}
        specId="ui"
        version={1}
        layout="split"
        renderer={renderer()}
        {...props}
      />,
    );
    fireEvent.click(
      document.querySelector('button[data-type-id="pattern:team-list"]') as Element,
    );
  }
  const button = () =>
    screen.queryByRole('button', {
      name: t('catalog.pattern.newScreen'),
    }) as HTMLButtonElement | null;

  it('is absent without onNewScreen (the home Catalog)', () => {
    view();
    expect(button()).toBeNull();
  });

  it('is enabled and opens the dialog', () => {
    view({ onNewScreen: () => ({ ok: true }) });
    expect(button()!.disabled).toBe(false);
    fireEvent.click(button()!);
    expect(screen.getByText(t('catalog.pattern.newScreen.title'))).toBeTruthy();
  });

  it('is disabled with the reason as its title', () => {
    view({
      onNewScreen: () => ({ ok: true }),
      newScreenDisabledReason: t('library.readOnly'),
    });
    expect(button()!.disabled).toBe(true);
    expect(button()!.title).toBe(t('library.readOnly'));
  });

  it('is disabled when the pattern file has a problem', () => {
    const broken: Catalog = {
      ...catalog,
      patterns: catalog.patterns.map((p) =>
        p.pattern.id === 'team-list' ? { ...p, file: null } : p,
      ),
    };
    view({ onNewScreen: () => ({ ok: true }) }, broken);
    expect(button()!.disabled).toBe(true);
    expect(button()!.title).toBe(t('catalog.pattern.newScreen.noFile'));
  });
});
