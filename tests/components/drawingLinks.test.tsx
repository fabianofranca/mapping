import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ptBR } from '../../src/i18n/pt-BR';
import { formatRef, shortCodes } from '../../src/model';
import { locale } from '../../src/store/settings';
import { openDrawingLink } from '../../src/ui/drawingLinks';
import { sampleProject } from '../model/fixtures';
import { createHarness } from './harness';

// RN4 (#4200, decision 12 of #4150): what a click on a drawing's link does in the app. The harness folder is 'projeto'.

beforeEach(() => {
  localStorage.clear();
  locale.value = 'en-US';
});
afterEach(() => vi.restoreAllMocks());

const codeOf = (h: ReturnType<typeof createHarness>, id: string) => {
  const project = h.store.committed.peek();
  if (!project) throw new Error('no project');
  const code = shortCodes(project, 'm').get(id);
  if (code === undefined) throw new Error(`no code for ${id}`);
  return code;
};

describe('openDrawingLink', () => {
  it('an external address opens in a new tab, without opener or referrer', () => {
    const h = createHarness(sampleProject());
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    openDrawingLink(h.context, 'https://example.com/a?b=1');
    expect(open).toHaveBeenCalledExactlyOnceWith(
      'https://example.com/a?b=1',
      '_blank',
      'noopener,noreferrer',
    );
    expect(h.ui.toast.peek()).toBeNull();
  });

  it('a mapping:// reference of this project selects the item and opens nothing', () => {
    const h = createHarness(sampleProject());
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const href = formatRef({ project: 'projeto', kind: 'm', code: codeOf(h, 'M2') });
    openDrawingLink(h.context, href);
    expect(h.ui.selection.value).toEqual({ kind: 'marking', id: 'M2' });
    expect(open).not.toHaveBeenCalled();
    expect(h.ui.toast.peek()).toBeNull();
  });

  it('a reference to another project shows the toast and selects nothing', () => {
    const h = createHarness(sampleProject());
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const href = formatRef({ project: 'other', kind: 'm', code: codeOf(h, 'M2') });
    h.ui.selection.value = null;
    openDrawingLink(h.context, href);
    expect(h.ui.toast.peek()).toBe(
      'This link points to an item that is not in this project.',
    );
    expect(h.ui.selection.peek()).toBeNull();
    expect(open).not.toHaveBeenCalled();
  });

  it('a reference that resolves to nothing shows the toast too', () => {
    const h = createHarness(sampleProject());
    openDrawingLink(
      h.context,
      formatRef({ project: 'projeto', kind: 'm', code: 'zzzzzz' }),
    );
    expect(h.ui.toast.peek()).toBe(
      'This link points to an item that is not in this project.',
    );
  });

  it('the toast follows the language', () => {
    locale.value = 'pt-BR';
    const h = createHarness(sampleProject());
    openDrawingLink(h.context, 'mapping://other/m/abc');
    expect(h.ui.toast.peek()).toBe(ptBR['drawingLink.elsewhere']);
    expect(ptBR['drawingLink.elsewhere']).not.toBe(
      'This link points to an item that is not in this project.',
    );
  });

  it('anything else is ignored', () => {
    const h = createHarness(sampleProject());
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    openDrawingLink(h.context, 'javascript:alert(1)');
    openDrawingLink(h.context, '#anchor');
    openDrawingLink(h.context, '');
    expect(open).not.toHaveBeenCalled();
    expect(h.ui.toast.peek()).toBeNull();
  });
});
