// The object section in Details (stage #4557, OB6, decisions 25 and 26): an `object` field is a collapsible section
// with the field-group look, its inner fields edited in place, a nested object as a nested section, the inner
// `visibleWhen` hiding fields (a polymorphic `variant`), a pending subfield only while it is shown, and one undo entry
// per edit.
import { act, cleanup, screen, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setFieldValue, type Project } from '../../src/model';
import { locale } from '../../src/store/settings';
import { focusedPropertyTarget } from '../../src/app/itemClipboard';
import { sectionKey } from '../../src/store/ui';
import { AnnotationEditor } from '../../src/ui/AnnotationEditor';
import { objectProject } from '../model/objectFixtures';
import { annotationOf, createHarness, renderLive } from './harness';

beforeEach(() => {
  locale.value = 'en-US';
});
afterEach(cleanup);

function setup(annotationId = 'A') {
  const harness = createHarness(objectProject());
  renderLive(harness, (p) => (
    <AnnotationEditor
      project={p}
      annotation={annotationOf(p, annotationId)}
      onGoToAnnotation={() => undefined}
      readOnly={false}
    />
  ));
  return { harness, user: userEvent.setup() };
}

const valueOf = (h: ReturnType<typeof createHarness>, key: string) =>
  annotationOf(h.project(), 'A').values?.[key];

describe('object section in Details', () => {
  it('an object field is a section with its inner fields, not an empty row', () => {
    setup();
    const toggle = screen.getByRole('button', { name: 'Show or hide variant' });
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    // `kind` is a three-option enum: segmented buttons named by the field.
    const kind = screen.getByRole('group', { name: 'kind' });
    expect(within(kind).getByRole('button', { name: 'initial' })).toBeTruthy();
    // The polymorphic fields of `initial` show, the one of `photo` does not.
    expect(screen.getByLabelText('label')).toBeTruthy();
    expect(screen.queryByLabelText('url')).toBeNull();
    expect(screen.queryByText(/hidden fields?/)).toBeNull();
    expect(screen.queryByRole('button', { name: /^(Show|Hide)$/ })).toBeNull();
  });

  it('a nested object is a nested section', () => {
    setup();
    expect(screen.getByRole('button', { name: 'Show or hide meta' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Show or hide deep' })).toBeTruthy();
    expect(screen.getByLabelText('note')).toBeTruthy();
  });

  it('choosing photo shows url as a pending item; switching back hides it and keeps its value', async () => {
    const { harness, user } = setup();
    await user.click(
      within(screen.getByRole('group', { name: 'kind' })).getByRole('button', {
        name: 'photo',
      }),
    );
    expect(valueOf(harness, 'variant')).toMatchObject({ kind: 'photo' });
    const url = screen.getByLabelText('url') as HTMLInputElement;
    expect(url.getAttribute('aria-invalid')).toBe('true');
    const row = url.closest('[data-field]') as HTMLElement;
    expect(within(row).getByText('required and empty')).toBeTruthy();
    // `label` is hidden now: it is no longer a pending item.
    expect(screen.queryByLabelText('label')).toBeNull();

    await user.type(url, 'http://x/y.png');
    await user.tab();
    expect(valueOf(harness, 'variant')).toMatchObject({
      kind: 'photo',
      url: 'http://x/y.png',
    });
    expect(within(row).queryByText('required and empty')).toBeNull();

    await user.click(
      within(screen.getByRole('group', { name: 'kind' })).getByRole('button', {
        name: 'initial',
      }),
    );
    expect(screen.queryByLabelText('url')).toBeNull();
    // The hidden value stays stored (decision 2).
    expect(valueOf(harness, 'variant')).toMatchObject({
      kind: 'initial',
      url: 'http://x/y.png',
    });
  });

  it('a pending subfield counts only while it is shown', () => {
    const { harness } = setup();
    // `label` is required while `initial` (the default) and empty: the field of the section is pending.
    expect(harness.context.derived.issues.value.get('A')?.map((i) => i.key)).toContain(
      'variant.label',
    );
    act(() => {
      harness.actions.setFieldValue('A', ['variant', 'kind'], 'icon');
    });
    const keys = harness.context.derived.issues.value.get('A')?.map((i) => i.key) ?? [];
    expect(keys).not.toContain('variant.label');
    expect(keys).not.toContain('variant.url');
  });

  it('each edit is one undo entry and Undo / Redo restore the value', async () => {
    const { harness, user } = setup();
    const before = valueOf(harness, 'variant');
    const label = screen.getByLabelText('label');
    await user.type(label, 'AB');
    await user.tab();
    const after = valueOf(harness, 'variant');
    expect(after).toMatchObject({ label: 'AB' });
    act(() => {
      harness.store.undo();
    });
    expect(valueOf(harness, 'variant')).toEqual(before);
    expect(harness.store.canUndo.value).toBe(false);
    act(() => {
      harness.store.redo();
    });
    expect(valueOf(harness, 'variant')).toEqual(after);
  });

  it('the store action sets a path in one undo entry (a key or a list of keys)', () => {
    const harness = createHarness(objectProject());
    act(() => {
      harness.actions.setFieldValue('A', ['meta', 'deep', 'note'], 'hi');
    });
    expect(valueOf(harness, 'meta')).toMatchObject({ deep: { note: 'hi' } });
    act(() => {
      harness.actions.setFieldValue('A', 'variant.size', 20);
    });
    expect(valueOf(harness, 'variant')).toMatchObject({ size: 20 });
    act(() => {
      harness.store.undo();
    });
    expect(valueOf(harness, 'variant')).toMatchObject({ size: 12 });
    expect(valueOf(harness, 'meta')).toMatchObject({ deep: { note: 'hi' } });
    // A top-level key behaves as before.
    act(() => {
      harness.actions.setFieldValue('A', 'title', 'T');
    });
    expect(valueOf(harness, 'title')).toBe('T');
    expect(setFieldValue).toBeTypeOf('function');
  });

  it('collapsing the section hides its fields, with no undo entry', async () => {
    const { harness, user } = setup();
    await user.click(screen.getByRole('button', { name: 'Show or hide variant' }));
    expect(screen.queryByLabelText('label')).toBeNull();
    expect(
      harness.ui.collapsed.value.has(
        sectionKey({ kind: 'fieldGroup', id: 'objects/avatar/object:variant' }),
      ),
    ).toBe(true);
    expect(harness.store.canUndo.value).toBe(false);
    await user.click(screen.getByRole('button', { name: 'Show or hide variant' }));
    expect(screen.getByLabelText('label')).toBeTruthy();
  });

  it('no line offers the hidden subfields; a hidden value comes back with its field', async () => {
    const { harness } = setup();
    expect(screen.queryByText(/hidden fields?/)).toBeNull();
    expect(screen.queryByRole('button', { name: /^(Show|Hide)$/ })).toBeNull();
    const set = (kind: string) =>
      act(() => void harness.actions.setFieldValue('A', ['variant', 'kind'], kind));
    act(() => void harness.actions.setFieldValue('A', ['variant', 'label'], 'AB'));
    set('photo');
    expect(screen.queryByLabelText('label')).toBeNull();
    set('initial');
    expect(screen.getByLabelText('label')).toHaveProperty('value', 'AB');
  });

  it('going to a subfield inside a collapsed section expands the section', async () => {
    const { harness, user } = setup();
    await user.click(screen.getByRole('button', { name: 'Show or hide variant' }));
    expect(screen.queryByLabelText('label')).toBeNull();
    act(() => {
      harness.ui.focusField.value = 'variant.label';
      harness.ui.focusAnnotation.value = 'A';
    });
    expect(screen.getByLabelText('label')).toBeTruthy();
  });

  it('Ctrl+C on a focused subfield targets its dotted key; on a section header, the object', () => {
    setup();
    screen.getByLabelText('label').focus();
    expect(focusedPropertyTarget()).toMatchObject({
      kind: 'field',
      annotationId: 'A',
      key: 'variant.label',
    });
    screen.getByRole('button', { name: 'Show or hide variant' }).focus();
    expect(focusedPropertyTarget()).toMatchObject({ kind: 'field', key: 'variant' });
  });

  /** The project with raw values on `A` (a value the model refuses to write, as an external edit leaves it). */
  function withValues(project: Project, values: Record<string, unknown>): Project {
    return {
      ...project,
      annotations: project.annotations.map((a) =>
        a.id === 'A'
          ? { ...a, values: { ...a.values, ...values } as typeof a.values }
          : a,
      ),
    };
  }

  function renderRaw(project: Project) {
    const harness = createHarness(project);
    renderLive(harness, (p) => (
      <AnnotationEditor
        project={p}
        annotation={annotationOf(p, 'A')}
        onGoToAnnotation={() => undefined}
        readOnly={false}
      />
    ));
  }

  it('a hidden top-level object stays listed while a subfield inside it is pending (review finding)', () => {
    const base = objectProject((raw) => {
      const fields = raw.layers[0].annotationTypes[0].fields;
      fields.find((f: { key: string }) => f.key === 'meta').visibleWhen = {
        title: 'show',
      };
    });
    // `meta.deep` is not an object (an invalid value is pending even while hidden); `title` is empty, so the
    // condition hides `meta`.
    renderRaw(withValues(base, { meta: { owner: null, deep: 'x' } }));
    expect(screen.getByRole('button', { name: 'Show or hide meta' })).toBeTruthy();
  });

  it('a hidden subfield with a pending item of its own stays listed (review finding)', () => {
    // `label` only shows for `initial`; its invalid value (a number) is pending while `kind` is `photo`.
    renderRaw(
      withValues(objectProject(), { variant: { kind: 'photo', label: 5, url: 'u' } }),
    );
    expect(screen.getByLabelText('label')).toBeTruthy();
  });
});
