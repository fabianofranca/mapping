import { describe, expect, it } from 'vitest';
import {
  addAnnotation,
  addTableRow,
  addTypedAnnotation,
  compareProposals,
  createMarking,
  setFieldValue,
  setMarkingSource,
  setTableCell,
  type JsonValue,
  type Project,
  type Proposal,
} from '../../src/model';
import { changeOf, propose } from './proposalFixtures';
import { cadastroProject, layerOf } from './specFixtures';
import { nestedProject } from './nestedFixtures';
import { objectProject } from './objectFixtures';

// Comparison between proposals (finding 15 of the 2026-10-11 report): creations without `source`
// (annotations and markings without a source) recreated in the new proposal with other ids. The MCP generates
// new ids on every `propose_changes`, so only the readable path (image › parent › name) matches.

function typed(
  p: Project,
  id: string,
  markingId: string,
  typeId: 'input' | 'button',
  values: Record<string, JsonValue>,
): Project {
  let next = addTypedAnnotation(p, {
    id,
    markingId,
    layerId: layerOf(p, 'sdui', 'componentes'),
    type: { specId: 'sdui', typeId },
    parentAnnotationId: null,
  });
  for (const [key, value] of Object.entries(values)) {
    next = setFieldValue(next, id, key, value);
  }
  return next;
}

/** Password (with a source) in the form, an Input on it and a Button on the sign-up button, with the given ids. */
function password(
  base: Project,
  ids: { marking: string; input: string; button: string },
  input: Record<string, JsonValue>,
): Project {
  let p = createMarking(base, {
    id: ids.marking,
    containerId: 'I1',
    rect: { x: 100, y: 1100, width: 800, height: 100 },
    name: 'Password',
  });
  p = setMarkingSource(p, ids.marking, { system: 'figma', id: '7:1', url: null });
  p = typed(p, ids.input, ids.marking, 'input', input);
  p = typed(p, ids.button, 'MC', 'button', { id: 'btn_entrar', texto: 'Sign in' });
  return p;
}

function rounds(nextInput: Record<string, JsonValue>): {
  first: Proposal;
  second: Proposal;
} {
  const base = cadastroProject();
  const first = propose(
    base,
    password(base, { marking: 'X1', input: 'XA', button: 'XB' }, { id: 'input_senha' }),
    { id: 'P1' },
  );
  const second = propose(
    base,
    password(base, { marking: 'Z1', input: 'ZA', button: 'ZB' }, nextInput),
    { id: 'P2', supersedes: 'P1' },
  );
  return { first, second };
}

describe('comparison of creations without source (finding 15)', () => {
  it('the three creations recreated with other ids are present in the new one', () => {
    const { first, second } = rounds({ id: 'input_senha', placeholder: 'Your password' });
    const result = compareProposals(first, second);
    expect(result.get(changeOf(first, 'marking', 'X1').id)).toBe('same');
    // The Input gained a `placeholder`: same point, different result.
    expect(result.get(changeOf(first, 'annotation', 'XA').id)).toBe('different');
    // The Button is equal, although its marking exists and only the annotation is new.
    expect(result.get(changeOf(first, 'annotation', 'XB').id)).toBe('same');
    expect(result.size).toBe(first.changes.length);
    expect([...result.values()].filter((v) => v === 'missing')).toEqual([]);
  });

  it('recreated identical: all the same', () => {
    const { first, second } = rounds({ id: 'input_senha' });
    expect([...compareProposals(first, second).values()]).toEqual([
      'same',
      'same',
      'same',
    ]);
  });

  it('what the new one does not recreate stays "missing"', () => {
    const base = cadastroProject();
    const first = propose(
      base,
      password(base, { marking: 'X1', input: 'XA', button: 'XB' }, { id: 'input_senha' }),
    );
    // The new one only recreates the marking (with another id) and the Input on another marking.
    let b = createMarking(base, {
      id: 'Z1',
      containerId: 'I1',
      rect: { x: 100, y: 1100, width: 800, height: 100 },
      name: 'Password',
    });
    b = setMarkingSource(b, 'Z1', { system: 'figma', id: '7:1', url: null });
    b = typed(b, 'ZA', 'MN', 'input', { id: 'input_senha' });
    const second = propose(base, b, { id: 'P2' });
    const result = compareProposals(first, second);
    expect(result.get(changeOf(first, 'marking', 'X1').id)).toBe('same');
    expect(result.get(changeOf(first, 'annotation', 'XA').id)).toBe('missing');
    expect(result.get(changeOf(first, 'annotation', 'XB').id)).toBe('missing');
  });

  it('markings without source match by path (image › parent › name), children of created ones included', () => {
    const base = cadastroProject();
    const build = (prefix: string, childName: string) => {
      let p = createMarking(base, {
        id: `${prefix}1`,
        containerId: 'I1',
        rect: { x: 50, y: 1500, width: 900, height: 300 },
        name: 'Footer',
      });
      p = createMarking(p, {
        id: `${prefix}2`,
        containerId: 'I1',
        rect: { x: 60, y: 1510, width: 100, height: 50 },
        name: childName,
      });
      p = addAnnotation(p, {
        id: `${prefix}A`,
        markingId: `${prefix}2`,
        layerId: 'LM',
        entries: [{ id: `${prefix}E`, key: 'note', value: 'link' }],
      });
      return p;
    };
    const first = propose(base, build('X', 'Help'));
    const same = propose(base, build('Z', 'Help'), { id: 'P2' });
    expect([...compareProposals(first, same).values()]).toEqual(['same', 'same', 'same']);
    // Another name on the child: the child and its annotation are missing (the path is different).
    const renamed = propose(base, build('Z', 'Support'), { id: 'P2' });
    const result = compareProposals(first, renamed);
    expect(result.get(changeOf(first, 'marking', 'X1').id)).toBe('same');
    expect(result.get(changeOf(first, 'marking', 'X2').id)).toBe('missing');
    expect(result.get(changeOf(first, 'annotation', 'XA').id)).toBe('missing');
  });

  it('references between creations count by path, not by generated id', () => {
    const base = cadastroProject();
    const build = (prefix: string, value: string) => {
      let p = addAnnotation(base, {
        id: `${prefix}U`,
        markingId: 'MF',
        layerId: 'LM',
        name: 'Password',
        entries: [{ id: `${prefix}E`, key: 'password', value }],
      });
      p = typed(p, `${prefix}I`, 'MI', 'input', {
        id: 'input_idade',
        dado: { annotationId: `${prefix}U`, entryId: `${prefix}E` },
      });
      return p;
    };
    const first = propose(base, build('X', 'string'));
    expect([
      ...compareProposals(
        first,
        propose(base, build('Z', 'string'), { id: 'P2' }),
      ).values(),
    ]).toEqual(['same', 'same']);
    const result = compareProposals(
      first,
      propose(base, build('Z', 'text'), { id: 'P2' }),
    );
    expect(result.get(changeOf(first, 'annotation', 'XU').id)).toBe('different');
    expect(result.get(changeOf(first, 'annotation', 'XI').id)).toBe('same');
  });

  it('repeated creations on the same path match one by one, in order', () => {
    const base = cadastroProject();
    const build = (prefix: string, widths: number[]) => {
      let p = base;
      widths.forEach((width, i) => {
        p = createMarking(p, {
          id: `${prefix}${i}`,
          containerId: 'I1',
          rect: { x: 10 + i * 30, y: 1900, width, height: 50 },
        });
      });
      return p;
    };
    const first = propose(base, build('X', [20, 20]));
    const second = propose(base, build('Z', [20]), { id: 'P2' });
    const result = compareProposals(first, second);
    expect(result.get(changeOf(first, 'marking', 'X0').id)).toBe('same');
    expect(result.get(changeOf(first, 'marking', 'X1').id)).toBe('missing');
  });
});

describe('the same source in several changes (#3396)', () => {
  const SOURCE = { system: 'figma', id: '7:1', url: null };
  const PROMO_A = { x: 100, y: 100, width: 300, height: 80 };
  const PROMO_B = { x: 100, y: 300, width: 300, height: 80 };

  function addPromo(
    p: Project,
    id: string,
    name: string,
    rect: { x: number; y: number; width: number; height: number },
  ): Project {
    const withMarking = createMarking(p, { id, containerId: 'I1', rect, name });
    return setMarkingSource(withMarking, id, SOURCE);
  }

  it('one new for two old: pairs the first and leaves the second missing', () => {
    const base = cadastroProject();
    let prevProject = addPromo(base, 'X1', 'Promo A', PROMO_A);
    prevProject = addPromo(prevProject, 'X2', 'Promo B', PROMO_B);
    const previous = propose(base, prevProject, { id: 'P1' });

    const nextProject = addPromo(base, 'Z1', 'Promo A', PROMO_A);
    const next = propose(base, nextProject, { id: 'P2', supersedes: 'P1' });

    const result = compareProposals(previous, next);
    expect(result.get(changeOf(previous, 'marking', 'X1').id)).toBe('same');
    expect(result.get(changeOf(previous, 'marking', 'X2').id)).toBe('missing');
  });

  it('two new for two old: pairs one by one, in order', () => {
    const base = cadastroProject();
    let prevProject = addPromo(base, 'X1', 'Promo A', PROMO_A);
    prevProject = addPromo(prevProject, 'X2', 'Promo B', PROMO_B);
    const previous = propose(base, prevProject, { id: 'P1' });

    let nextProject = addPromo(base, 'Z1', 'Promo A', PROMO_A);
    nextProject = addPromo(nextProject, 'Z2', 'Promo B', PROMO_B);
    const next = propose(base, nextProject, { id: 'P2', supersedes: 'P1' });

    const result = compareProposals(previous, next);
    expect(result.get(changeOf(previous, 'marking', 'X1').id)).toBe('same');
    expect(result.get(changeOf(previous, 'marking', 'X2').id)).toBe('same');
  });

  it('when the source twin is already taken, falls through to the readable path', () => {
    const base = cadastroProject();
    let prevProject = addPromo(base, 'X1', 'Promo A', PROMO_A);
    prevProject = addPromo(prevProject, 'X2', 'Promo B', PROMO_B);
    const previous = propose(base, prevProject, { id: 'P1' });

    let nextProject = addPromo(base, 'Z1', 'Promo A', PROMO_A);
    nextProject = createMarking(nextProject, {
      id: 'Z2',
      containerId: 'I1',
      rect: PROMO_B,
      name: 'Promo B',
    });
    const next = propose(base, nextProject, { id: 'P2', supersedes: 'P1' });

    const result = compareProposals(previous, next);
    expect(result.get(changeOf(previous, 'marking', 'X1').id)).toBe('same');
    expect(result.get(changeOf(previous, 'marking', 'X2').id)).toBe('different');
  });

  it('entity-and-field lookup skips a change already paired by source', () => {
    const base = cadastroProject();
    let prevProject = addPromo(base, 'X1', 'Promo A', PROMO_A);
    prevProject = addPromo(prevProject, 'Z1', 'Promo B', PROMO_B);
    const previous = propose(base, prevProject, { id: 'P1' });

    const nextProject = addPromo(base, 'Z1', 'Promo B', PROMO_B);
    const next = propose(base, nextProject, { id: 'P2', supersedes: 'P1' });

    const result = compareProposals(previous, next);
    expect(result.get(changeOf(previous, 'marking', 'X1').id)).toBe('different');
    expect(result.get(changeOf(previous, 'marking', 'Z1').id)).toBe('different');
  });
});

describe('nested rows generated in a proposal (stage #4119, NT2, decision 27)', () => {
  // A picker created in the proposal, with a variation, its options and an option's extra: every `_id` is generated.
  const build = (prefix: string, option: string) => {
    const base = nestedProject();
    let p = addTypedAnnotation(base, {
      id: `${prefix}Q`,
      markingId: 'M1',
      layerId: layerOf(base, 'nested', 'ui'),
      type: { specId: 'nested', typeId: 'picker' },
      name: 'Variations',
    });
    p = addTableRow(p, `${prefix}Q`, 'variations', `${prefix}V`);
    p = addTableRow(p, `${prefix}Q`, 'variations', `${prefix}O1`, {
      rowId: `${prefix}V`,
      column: 'options',
    });
    p = addTableRow(p, `${prefix}Q`, 'variations', `${prefix}O2`, {
      rowId: `${prefix}V`,
      column: 'options',
    });
    p = setTableCell(p, `${prefix}Q`, 'variations', `${prefix}O2`, 'value', option);
    p = addTableRow(p, `${prefix}Q`, 'variations', `${prefix}X`, {
      rowId: `${prefix}O2`,
      column: 'extras',
    });
    return { base, after: p };
  };

  it('the same nested rows under other generated ids are the same change', () => {
    const first = build('X', 'White');
    const second = build('Z', 'White');
    const a = propose(first.base, first.after);
    const b = propose(second.base, second.after, { id: 'P2' });
    expect([...compareProposals(a, b).values()]).toEqual(['same']);
  });

  it('another value in a nested row is a different change', () => {
    const first = build('X', 'White');
    const second = build('Z', 'Ivory');
    const a = propose(first.base, first.after);
    const b = propose(second.base, second.after, { id: 'P2' });
    expect(compareProposals(a, b).get(changeOf(a, 'annotation', 'XQ').id)).toBe(
      'different',
    );
  });
});

describe('objects generated in a proposal (stage #4557, OB2, decision 29)', () => {
  // An avatar created in the proposal, with a chip row in the table inside `filters` and a nested object value: the
  // row `_id` is generated, the object is compared by path.
  const build = (prefix: string, label: string, note = 'n') => {
    const base = objectProject();
    let p = addTypedAnnotation(base, {
      id: `${prefix}Q`,
      markingId: 'M1',
      layerId: layerOf(base, 'objects', 'ui'),
      type: { specId: 'objects', typeId: 'avatar' },
      name: 'Avatar',
    });
    p = addTableRow(p, `${prefix}Q`, 'filters.chips', `${prefix}C`);
    p = setTableCell(p, `${prefix}Q`, 'filters', `${prefix}C`, 'label', label);
    p = setFieldValue(p, `${prefix}Q`, ['meta', 'deep', 'note'], note);
    return { base, after: p };
  };

  it('the same object under other generated row ids is the same change', () => {
    const first = build('X', 'Primary');
    const second = build('Z', 'Primary');
    const a = propose(first.base, first.after);
    const b = propose(second.base, second.after, { id: 'P2' });
    expect([...compareProposals(a, b).values()]).toEqual(['same']);
  });

  it('another value inside the table of an object, or inside a nested object, is a different change', () => {
    const first = build('X', 'Primary');
    const a = propose(first.base, first.after);
    for (const second of [build('Z', 'Other'), build('Z', 'Primary', 'other')]) {
      const b = propose(second.base, second.after, { id: 'P2' });
      expect(compareProposals(a, b).get(changeOf(a, 'annotation', 'XQ').id)).toBe(
        'different',
      );
    }
  });
});
