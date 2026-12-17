import { afterEach, describe, expect, it } from 'vitest';
import { ancestorsOf } from '../../src/model';
import { locale } from '../../src/store/settings';
import { t } from '../../src/i18n';
import {
  arrowEnds,
  arrowText,
  markingErrorMessage,
  markingLabel,
  markingPath,
} from '../../src/ui/labels';
import { createArrow } from '../../src/model';
import { marking, sampleProject } from '../model/fixtures';
import { withNoteInstance } from '../model/notesFixtures';

describe('marking labels', () => {
  afterEach(() => {
    locale.value = 'en-US';
  });

  it('ancestors from the parent up to the root', () => {
    const p = sampleProject();
    expect(ancestorsOf(p, 'M3').map((m) => m.id)).toEqual(['M2', 'M1']);
    expect(ancestorsOf(p, 'M1')).toEqual([]);
  });

  it('full path and default name (pt-BR and en-US)', () => {
    // pt-BR kept: the test checks the default name in both locales
    locale.value = 'pt-BR';
    const p = sampleProject();
    // pt-BR kept: shared fixture data asserted by tests/model (sampleProject names)
    expect(markingPath(p, marking(p, 'M3'))).toBe('Porta › Maçaneta › Fechadura');
    // pt-BR kept: default name of the pt-BR locale
    expect(markingLabel(p, marking(p, 'M4'))).toBe('Marcação sem nome');
    locale.value = 'en-US';
    expect(markingLabel(p, marking(p, 'M4'))).toBe('Unnamed marking');
  });

  it('unnamed component instance: the label is the type name; its own name wins', () => {
    locale.value = 'en-US';
    const p = withNoteInstance(sampleProject());
    const note = marking(p, 'N1');
    expect(markingLabel(p, note)).toBe('Note');
    expect(markingLabel(p, { id: note.id, name: 'My note' })).toBe('My note');
    // An ordinary unnamed marking keeps the default text.
    expect(markingLabel(p, marking(p, 'M4'))).toBe('Unnamed marking');
  });

  it('unnamed instance with a filled labelField reads "<Type> · <label>"', () => {
    locale.value = 'en-US';
    const filled = (title: string) => {
      const p = withNoteInstance(sampleProject());
      return {
        ...p,
        annotations: p.annotations.map((a) =>
          a.id === 'A-N1' ? { ...a, values: { ...a.values, title } } : a,
        ),
      };
    };
    const p = filled('Sign in');
    expect(markingLabel(p, marking(p, 'N1'))).toBe('Note · Sign in');
    // A name still wins, and a blank label field falls back to the type name.
    expect(markingLabel(p, { id: 'N1', name: 'My note' })).toBe('My note');
    const blank = filled('   ');
    expect(markingLabel(blank, marking(blank, 'N1'))).toBe('Note');
    // A long label is cut to 40 characters with an ellipsis.
    const long = filled('x'.repeat(60));
    expect(markingLabel(long, marking(long, 'N1'))).toBe(`Note · ${'x'.repeat(39)}…`);
  });

  it('the arrow and the path use the type name on unnamed ends', () => {
    const p = createArrow(withNoteInstance(sampleProject()), {
      id: 'S1',
      from: 'N1',
      to: 'M1',
    });
    const arrow = p.arrows[0]!;
    // pt-BR kept: shared fixture data asserted by tests/model (sampleProject names)
    expect(arrowEnds(p, arrow)).toMatchObject({ from: 'Note', to: 'Porta' });
    expect(arrowText(p, arrow)).toBe('Note → Porta');
    expect(markingPath(p, marking(p, 'N1'))).toBe('Note');
  });

  it('rectangle error messages', () => {
    locale.value = 'en-US';
    expect(markingErrorMessage('rect-too-small')).toBe(
      'Each side must be at least 8 px.',
    );
    expect(markingErrorMessage('locked')).toBe(t('marking.error.locked'));
    expect(markingErrorMessage('no-project')).toBe('Could not change the marking.');
  });
});
