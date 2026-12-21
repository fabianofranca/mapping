// B4 (delivery #5319, decision 19): the `flow` layer and the arrow-only `transition` type, whose `kind` picks the look of
// the arrow with Material 3's transition patterns (line, end and color token, in light and dark).
import { describe, expect, it } from 'vitest';
import { lookOfType } from '../../src/model/arrowLook';
import { typeAppliesTo } from '../../src/model/spec';
import { validateLibrary } from '../../src/model/library';
import { SPEC_FILE, files, spec, text, types } from '../support/material3Library';
import { withoutFieldOnlyInCode } from '../support/fieldOnlyInCode';

const flow = spec.layers.find((l) => l.id === 'flow');
const transition = types.find((t) => t.id === 'transition');

const KINDS = {
  'forward-backward': { line: 'solid', end: 'arrow', token: 'primary' },
  'container-transform': { line: 'solid', end: 'hollow-diamond', token: 'primary' },
  lateral: { line: 'dashed', end: 'open-arrow', token: 'tertiary' },
  'top-level': { line: 'solid', end: 'dot', token: 'secondary' },
  'enter-exit': { line: 'dashed', end: 'arrow', token: 'outline' },
} as const;

const tokenColor = (name: string, mode: 'light' | 'dark'): string => {
  const entry = (
    spec.tokens as unknown as {
      values: Record<string, { $value: Record<string, string> }>;
    }
  ).values[name];
  return entry!.$value[mode]!.toUpperCase();
};

describe('the Transition type of the Material 3 (Compose) library', () => {
  it('adds the `flow` layer, with a color of its own, holding only the arrow-only `transition` type', () => {
    expect(spec.layers.map((l) => l.id)).toEqual([
      'layout',
      'content',
      'components',
      'flow',
    ]);
    expect(flow?.name).toBe('Flow');
    const others = spec.layers.filter((l) => l.id !== 'flow').map((l) => l.color);
    expect(others).not.toContain(flow?.color);
    expect(flow?.annotationTypes.map((t) => t.id)).toEqual(['transition']);
    expect(transition?.name).toBe('Transition');
    expect(transition?.appliesTo).toEqual(['arrow']);
    expect(transition?.component).toBeUndefined();
    expect(transition?.code).toBeUndefined();
  });

  it('has a `kind` enum with the five kinds, `forward-backward` first and default', () => {
    const kind = transition?.fields.find((f) => f.key === 'kind');
    expect(kind?.type).toBe('enum');
    expect(kind && 'options' in kind ? kind.options : []).toEqual(Object.keys(KINDS));
    expect(kind && 'default' in kind ? kind.default : undefined).toBe('forward-backward');
  });

  it('is offered for arrows and not for markings', () => {
    expect(transition && typeAppliesTo(transition, 'arrow')).toBe(true);
    expect(transition && typeAppliesTo(transition, 'marking')).toBe(false);
  });

  for (const mode of ['light', 'dark'] as const) {
    for (const [kind, expected] of Object.entries(KINDS)) {
      it(`an arrow of kind ${kind} resolves its look in ${mode}`, () => {
        const look = lookOfType(spec, transition!, { kind }, mode as never);
        expect(look.line).toBe(expected.line);
        expect(look.start).toBe('none');
        expect(look.end).toBe(expected.end);
        expect(look.color).toBe(tokenColor(expected.token, mode));
      });
    }
  }

  it('an arrow with no `kind` takes the default one', () => {
    const look = lookOfType(spec, transition!, {}, 'light' as never);
    expect(look.end).toBe('arrow');
    expect(look.color).toBe(tokenColor('primary', 'light'));
  });

  it('declares its own `usage` and a document that cites the transition patterns and the Compose APIs', () => {
    expect(transition?.usage?.when).toBeTruthy();
    expect(transition?.usage?.whenNot).toBeTruthy();
    expect(transition?.doc).toBe('docs/transition.md');
    const doc = text('docs/transition.md');
    expect(doc).toContain(
      'https://m3.material.io/styles/motion/transitions/transition-patterns',
    );
    for (const api of [
      'SharedTransitionLayout',
      'AnimatedContent',
      'NavHost',
      'fadeIn',
      'scaleIn(0.92',
    ])
      expect(doc).toContain(api);
  });

  it('validates with no error or warning', () => {
    const report = validateLibrary({ files, specPath: SPEC_FILE });
    expect(report.errors).toEqual([]);
    expect(withoutFieldOnlyInCode(report.warnings)).toEqual([]);
  }, 30_000);
});
