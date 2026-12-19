import { cleanup, render, screen, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../src/i18n';
import { setLayerIcon } from '../../src/model';
import { locale } from '../../src/store/settings';
import { EditorContext } from '../../src/ui/EditorContext';
import { LayerIconPicker } from '../../src/ui/LayerIconPicker';
import { createHarness } from './harness';
import {
  MARKS_SET,
  contextWithCatalog,
  freeLayer,
  iconProject,
} from './layerIconFixture';

// "Ícone…" of a free layer (stage #5127, LM3, decision 25).

beforeEach(() => {
  locale.value = 'pt-BR';
});
afterEach(cleanup);

function open(
  options: Parameters<typeof iconProject>[0] = {},
  start = null as null | { spec: string; name: string },
) {
  let p = iconProject(options);
  if (start) p = setLayerIcon(p, 'F1', start);
  const harness = createHarness(p);
  const onDone = vi.fn();
  render(
    <EditorContext.Provider
      value={contextWithCatalog(harness, options.specs === false ? undefined : MARKS_SET)}
    >
      <LayerIconPicker layer={freeLayer(p)} project={p} onDone={onDone} />
    </EditorContext.Provider>,
  );
  return { harness, onDone, user: userEvent.setup() };
}

describe('LayerIconPicker', () => {
  it('has Nenhum and a section per source, the specialization and the pack', () => {
    open();
    expect(screen.getByRole('option', { name: t('typed.iconNone') })).toBeTruthy();
    const spec = screen.getByRole('group', { name: 'Marcadores' });
    expect(within(spec).getAllByRole('option')).toHaveLength(2);
    const pack = screen.getByRole('group', {
      name: t('typed.iconPackSection', { name: 'Brand' }),
    });
    expect(within(pack).getAllByRole('option')).toHaveLength(1);
  });

  it('the search filters both sections', async () => {
    const { user } = open();
    await user.type(screen.getByRole('searchbox'), 'he');
    expect(screen.queryByRole('group', { name: 'Marcadores' })).toBeNull();
    expect(screen.getAllByRole('option', { name: 'heart' })).toHaveLength(1);
  });

  it('picks with the click: setLayerIcon with the source and closes', async () => {
    const { harness, onDone, user } = open();
    await user.click(screen.getByRole('option', { name: 'star' }));
    expect(freeLayer(harness.project()).icon).toEqual({ spec: 'marks', name: 'star' });
    expect(onDone).toHaveBeenCalled();
  });

  it('picks a pack icon', async () => {
    const { harness, user } = open();
    await user.click(screen.getByRole('option', { name: 'heart' }));
    expect(freeLayer(harness.project()).icon).toEqual({ pack: 'brand', name: 'heart' });
  });

  it('arrows move and Enter picks', async () => {
    const { harness, user } = open();
    await user.click(screen.getByRole('searchbox'));
    await user.keyboard('{ArrowDown}{ArrowDown}{Enter}');
    expect(freeLayer(harness.project()).icon).toEqual({ spec: 'marks', name: 'bolt' });
  });

  it('Nenhum clears the icon', async () => {
    const { harness, user } = open({}, { spec: 'marks', name: 'bolt' });
    await user.click(screen.getByRole('option', { name: t('typed.iconNone') }));
    expect(freeLayer(harness.project()).icon).toBeUndefined();
  });

  it('Esc closes without change', async () => {
    const { harness, onDone, user } = open();
    await user.keyboard('{Escape}');
    expect(onDone).toHaveBeenCalled();
    expect(freeLayer(harness.project()).icon).toBeUndefined();
  });

  it('with no source shows only Nenhum and the empty line', () => {
    open({ specs: false, packs: false });
    expect(screen.getAllByRole('option')).toHaveLength(1);
    expect(screen.getByText(t('layer.iconNoSources'))).toBeTruthy();
  });

  it('shows a dangling stored name as not found', () => {
    open({}, { spec: 'marks', name: 'gone' });
    expect(screen.getByText(t('layer.iconNotFound', { name: 'gone' }))).toBeTruthy();
  });
});
