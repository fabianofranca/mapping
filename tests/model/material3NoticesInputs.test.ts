// Phase C3 of #5493: the `diverges` notices and the parameters of decision 27 of the Material 3 (Compose) input types.
// Each case draws what a notice claimed (so the notice can go) or what a new field does.
import { describe, expect, it } from 'vitest';
import {
  approximateMeasurer,
  codeBlueprint,
  createDrawingCache,
  layoutAfterOperation,
  type Project,
  type Rect,
} from '../../src/model';
import { buildCatalog, findEntry } from '../../src/model/catalog';
import {
  absoluteBoxes,
  walk,
  type SceneNode,
  type TextNode,
} from '../../src/model/components/scene';
import { base, catalog, put } from '../support/material3Adoption';
import {
  drawIn,
  files,
  plainTokens,
  solid,
  spec,
  typeOf,
} from '../support/material3Library';

const library = buildCatalog(files);
type Values = Record<string, unknown>;
const FIELDS = ['text-field', 'secure-text-field'] as const;

/** The marking `C` of `typeId` in a container `width` wide, laid out as the app does. */
function compose(typeId: string, values: Values, width = 600): Project {
  const empty = base(width);
  const min = typeId === 'search-bar' ? 360 : 280;
  const rect: Rect = { x: 0, y: 0, width: min, height: 64 };
  const p = put(empty, { markingId: 'C', typeId, rect, values: values as never });
  return layoutAfterOperation(empty, p, catalog, approximateMeasurer).project;
}
const rectOf = (p: Project) => p.markings.find((m) => m.id === 'C')!.rect;
const drawing = (p: Project) =>
  createDrawingCache()(p, catalog, approximateMeasurer, 0).get('C')!.root;
const paramsOf = (p: Project) =>
  codeBlueprint(p, 'C', 'compose', {
    drawings: createDrawingCache()(p, catalog, approximateMeasurer, 0),
  }).root.annotations[0]!.params;
const emitted = (typeId: string, values: Values) =>
  Object.fromEntries(paramsOf(compose(typeId, values)).map((a) => [a.name, a]));

/** A component drawn alone in a box of `size` (its declared size without one). */
function alone(id: string, values: Values, size?: { width: number; height: number }) {
  return drawIn(library, findEntry(library, id)!, values as never, 'light', size).root;
}

/** The nodes that are drawn: a hidden node hides its whole subtree. */
function visible(node: SceneNode): SceneNode[] {
  if (!node.visible) return [];
  return [node, ...('children' in node ? node.children.flatMap(visible) : [])];
}
const named = (root: SceneNode, name: string) =>
  visible(root).filter((n) => n.name === name);
const textOf = (root: SceneNode, name: string) =>
  named(root, name)[0] as TextNode | undefined;
const textsNamed = (root: SceneNode, name: string) =>
  named(root, name)
    .flatMap((n) => [...walk(n)])
    .filter((n): n is TextNode => n.type === 'text');
const fillOf = (root: SceneNode, name: string) =>
  solid(named(root, name)[0]!.fills as never);
const strokeOf = (root: SceneNode, name: string) =>
  solid(named(root, name)[0]!.stroke!.paints);
const iconColor = (root: SceneNode, name: string) =>
  solid(
    [...walk(named(root, name)[0]!)].find((n) => n.name === 'icon-path')!.fills as never,
  );
const role = (name: string) => (plainTokens[name] as { light: string }).light;
const topOf = (root: SceneNode, name: string) =>
  absoluteBoxes(root).get(named(root, name)[0]!.id)!.y;

interface Notice {
  message: string;
}
const noticesOf = (typeId: string): Notice[] => {
  const type = typeOf(typeId) as unknown as {
    notices?: Notice[];
    fields: { notices?: Notice[] }[];
  };
  return [...(type.notices ?? []), ...type.fields.flatMap((f) => f.notices ?? [])];
};
const fieldKeys = (typeId: string) => typeOf(typeId).fields.map((f) => f.key);

describe('#39 and #104: the hint shows as Compose shows it', () => {
  it.each(FIELDS)('%s: unfocused and empty, the label is expanded and no hint', (id) => {
    const root = alone(id, { label: 'Name', placeholder: 'Jane' });
    expect(named(root, 'hint')).toEqual([]);
    expect(textOf(root, 'label')!.style.fontSize).toBe(16);
  });

  it.each(FIELDS)('%s: focused and empty, the label is minimized with the hint', (id) => {
    const values = { label: 'Name', placeholder: 'Jane', interaction: 'focused' };
    const root = alone(id, values);
    expect(textOf(root, 'hint')!.text).toBe('Jane');
    expect(textOf(root, 'label')!.style.fontSize).toBe(12);
  });
});

describe('#40 and #104: the supporting text wraps and grows the field', () => {
  const LONG = 'At least eight characters, one of them a digit. '.repeat(3);
  it.each(FIELDS)('%s', (id) => {
    const short = compose(id, { label: 'Name', supportingText: 'Short' });
    const long = compose(id, { label: 'Name', supportingText: LONG });
    const support = textOf(drawing(long), 'support')!;
    expect(support.height).toBeGreaterThan(16);
    expect(rectOf(long).height).toBe(rectOf(short).height + support.height - 16);
    expect(rectOf(long).width).toBe(rectOf(short).width);
    expect(noticesOf(id)).toEqual([]);
  });
});

describe('#105 and decision 29: `initialText` draws one bullet per character', () => {
  const bullets = (values: Values) =>
    textsNamed(alone('secure-text-field', { label: 'P', ...values }), 'bullet').map(
      (n) => n.text,
    );

  it('draws 5 bullets for 5 characters, and the text with `Visible`', () => {
    expect(bullets({ initialText: 'abcde' })).toEqual(Array(5).fill('\u2022'));
    const shown = { initialText: 'abcde', textObfuscationMode: 'Visible' };
    expect(bullets(shown)).toEqual([]);
    expect(
      textOf(alone('secure-text-field', { label: 'P', ...shown }), 'value')!.text,
    ).toBe('abcde');
  });

  it('takes `textObfuscationCharacter`, with `Hidden` and `RevealLastTyped`', () => {
    for (const textObfuscationMode of ['Hidden', 'RevealLastTyped']) {
      const values = { initialText: 'abc', textObfuscationCharacter: '*' };
      expect(bullets({ ...values, textObfuscationMode })).toEqual(['*', '*', '*']);
    }
  });

  it('`hasText` leaves with a `remove-field` step and the code passes no text', () => {
    expect(fieldKeys('secure-text-field')).not.toContain('hasText');
    const to27 = spec.migrations!.filter((m) => m.to === 27);
    expect(to27).toHaveLength(4);
    for (const migration of to27) {
      expect(migration.steps).toContainEqual({
        op: 'remove-field',
        type: 'secure-text-field',
        field: 'hasText',
      });
    }
    const params = emitted('secure-text-field', { initialText: 'abc' });
    expect(Object.values(params).map((a) => a.value)).not.toContain('abc');
  });
});

describe('text fields: the parameters of decision 27', () => {
  const typed = (id: string) =>
    id === 'text-field' ? { value: 'abc' } : { initialText: 'abc' };
  const inputOf = (root: SceneNode, id: string) =>
    textsNamed(root, id === 'text-field' ? 'value' : 'bullet')[0]!;

  it.each(FIELDS)('%s: `textStyle` styles the input and grows the field', (id) => {
    const values = { label: 'L', ...typed(id), textStyle: 'headlineLarge' };
    const p = compose(id, values);
    expect(inputOf(drawing(p), id).style.fontSize).toBe(32);
    // 32 of padding and label around the 40 high line.
    expect(rectOf(p).height).toBe(72);
    expect(rectOf(compose(id, { label: 'L', ...typed(id) })).height).toBe(56);
    expect(emitted(id, values).textStyle!.value).toBe(
      'MaterialTheme.typography.headlineLarge',
    );
  });

  describe.each(FIELDS)('%s: `labelPosition` Above', (id) => {
    const outlined =
      id === 'text-field' ? 'OutlinedTextField' : 'OutlinedSecureTextField';
    const filled = id === 'text-field' ? 'TextField' : 'SecureTextField';

    it.each([filled, outlined])('%s draws the label above the box', (composable) => {
      const values = {
        label: 'Name',
        placeholder: 'Jane',
        composable,
        labelPosition: 'Above',
        // A new marking is born with the component's preview text.
        ...(id === 'text-field' ? { value: '' } : { initialText: '' }),
      };
      const p = compose(id, values);
      const root = drawing(p);
      expect(rectOf(p).height).toBe(76);
      expect(named(root, 'label')).toEqual([]);
      expect(named(root, 'minimized label')).toEqual([]);
      expect(textOf(root, 'above label')!.style.fontSize).toBe(12);
      expect(topOf(root, 'container')).toBe(20);
      expect(textOf(root, 'hint')!.text).toBe('Jane');
    });

    it('writes TextFieldLabelPosition, and nothing when empty', () => {
      const value = (v: Values) => emitted(id, v).labelPosition?.value ?? null;
      expect(value({ labelPosition: 'Above' })).toBe('TextFieldLabelPosition.Above()');
      expect(value({ labelPosition: 'Attached' })).toBe(
        'TextFieldLabelPosition.Attached()',
      );
      expect(value({})).toBeNull();
    });
  });

  it('text-field: `visualTransformation` masks the value, not the prefix', () => {
    const values = {
      label: 'P',
      value: 'abcde',
      prefix: '$',
      visualTransformation: 'PasswordVisualTransformation',
    };
    const root = alone('text-field', values);
    expect(textOf(root, 'value')!.text).toBe('\u2022'.repeat(5));
    expect(textOf(root, 'prefix')!.text).toBe('$');
    expect(emitted('text-field', values).visualTransformation!.value).toBe(
      'PasswordVisualTransformation()',
    );
    const plain = { ...values, visualTransformation: 'None' };
    expect(textOf(alone('text-field', plain), 'value')!.text).toBe('abcde');
    expect(emitted('text-field', plain).visualTransformation!.value).toBe(
      'VisualTransformation.None',
    );
  });

  it('secure-text-field: the obfuscation arguments reach the code', () => {
    const params = emitted('secure-text-field', {
      textObfuscationMode: 'Hidden',
      textObfuscationCharacter: '*',
    });
    expect(params.textObfuscationMode!.value).toBe('TextObfuscationMode.Hidden');
    expect(params.textObfuscationCharacter!.value).toBe("'*'");
    expect(
      emitted('secure-text-field', {}).textObfuscationMode?.value ?? null,
    ).toBeNull();
  });
});

type Case = [state: string, values: Values, prefix: string];
const STATES: Case[] = [
  ['unfocused', {}, 'unfocused'],
  ['hovered', { interaction: 'hovered' }, 'unfocused'],
  ['focused', { interaction: 'focused' }, 'focused'],
  ['disabled', { enabled: 'false', interaction: 'focused' }, 'disabled'],
  ['error', { isError: 'true', interaction: 'focused' }, 'error'],
];

describe('text fields: the `colors` arguments', () => {
  const all = {
    label: 'L',
    leadingIcon: 'search',
    trailingIcon: 'close',
    prefix: 'p',
    suffix: 's',
    supportingText: 'help',
    placeholder: 'hint',
  };
  const texts = (id: string) =>
    id === 'text-field' ? { value: 'v' } : { initialText: 'v' };

  describe.each(FIELDS)('%s', (id) => {
    const input = id === 'text-field' ? 'value' : 'bullet';
    const outlined =
      id === 'text-field' ? 'OutlinedTextField' : 'OutlinedSecureTextField';

    it.each(STATES)('%s draws the colors of its state', (_state, state, prefix) => {
      const values = {
        ...all,
        ...texts(id),
        ...state,
        [`${prefix}TextColor`]: 'primary',
        [`${prefix}ContainerColor`]: 'secondary',
        [`${prefix}IndicatorColor`]: 'tertiary',
        [`${prefix}LeadingIconColor`]: 'error',
        [`${prefix}TrailingIconColor`]: 'inversePrimary',
        [`${prefix}LabelColor`]: 'scrim',
        [`${prefix}SupportingTextColor`]: 'tertiaryContainer',
        [`${prefix}PrefixColor`]: 'secondaryContainer',
        [`${prefix}SuffixColor`]: 'primaryContainer',
      };
      const root = alone(id, values);
      const colorOf = (name: string) => solid(textsNamed(root, name)[0]!.fills);
      expect(colorOf(input)).toBe(role('primary'));
      expect(fillOf(root, 'background')).toBe(role('secondary'));
      expect(strokeOf(root, 'indicator')).toBe(role('tertiary'));
      const icon = (name: string) => iconColor(root, name);
      expect(icon('search')).toBe(role('error'));
      expect(icon('close')).toBe(role('inverse-primary'));
      expect(colorOf('label')).toBe(role('scrim'));
      expect(colorOf('support')).toBe(role('tertiary-container'));
      expect(colorOf('prefix')).toBe(role('secondary-container'));
      expect(colorOf('suffix')).toBe(role('primary-container'));
    });

    it.each(STATES)('%s: the hint color', (_state, state, prefix) => {
      const root = alone(id, {
        ...all,
        ...state,
        labelPosition: 'Above',
        [`${prefix}PlaceholderColor`]: 'primary',
        [`${prefix}LabelColor`]: 'secondary',
      });
      expect(solid(textOf(root, 'hint')!.fills)).toBe(role('primary'));
      expect(solid(textOf(root, 'above label')!.fills)).toBe(role('secondary'));
    });

    it('outlined: the border and the container', () => {
      const root = alone(id, {
        ...all,
        ...texts(id),
        composable: outlined,
        unfocusedBorderColor: 'primary',
        unfocusedContainerColor: 'secondary',
        unfocusedLabelColor: 'tertiary',
      });
      expect(strokeOf(root, 'outline')).toBe(role('primary'));
      expect(fillOf(root, 'outline')).toBe(role('secondary'));
      expect(solid(textOf(root, 'minimized label')!.fills)).toBe(role('tertiary'));
    });

    it('go inside the `colors` factory of the case', () => {
      for (const [composable, factory, border] of [
        [undefined, 'TextFieldDefaults.colors', 'focusedIndicatorColor'],
        [outlined, 'OutlinedTextFieldDefaults.colors', 'focusedBorderColor'],
      ] as const) {
        const values = { focusedTextColor: 'primary', [border]: 'error', composable };
        const colors = emitted(id, values).colors!;
        expect(colors.call).toBe(`androidx.compose.material3.${factory}`);
        expect(colors.args!.map((a) => [a.name, a.value])).toEqual([
          ['focusedTextColor', 'MaterialTheme.colorScheme.primary'],
          [border, 'MaterialTheme.colorScheme.error'],
        ]);
      }
    });
  });
});

describe('search-bar', () => {
  const values = {
    query: 'jazz',
    leadingIcon: 'search',
    trailingIcon: 'close',
  };

  it.each([
    ['unfocused', {}],
    ['focused', { interaction: 'focused' }],
  ])('draws the %s `inputFieldColors`', (prefix, state) => {
    const colors = {
      [`${prefix}TextColor`]: 'primary',
      [`${prefix}LeadingIconColor`]: 'error',
      [`${prefix}TrailingIconColor`]: 'tertiary',
    };
    const root = alone('search-bar', { ...values, ...state, ...colors });
    expect(solid(textOf(root, 'query')!.fills)).toBe(role('primary'));
    const icon = (name: string) => iconColor(root, name);
    expect(icon('search')).toBe(role('error'));
    expect(icon('close')).toBe(role('tertiary'));
    const empty = alone('search-bar', {
      ...state,
      [`${prefix}PlaceholderColor`]: 'secondary',
    });
    expect(solid(textOf(empty, 'hint')!.fills)).toBe(role('secondary'));
    const args = emitted('search-bar', { ...state, ...colors }).inputFieldColors!;
    expect(args.call).toBe(
      'androidx.compose.material3.SearchBarDefaults.inputFieldColors',
    );
    expect(args.args!.map((a) => a.name)).toEqual(Object.keys(colors));
  });

  it('#78: the laid out bar takes the 720 and 360 width limits', () => {
    const fill = { width: 'fillMaxWidth' };
    expect(rectOf(compose('search-bar', fill, 1000)).width).toBe(720);
    const docked = { ...fill, composable: 'DockedSearchBar' };
    expect(rectOf(compose('search-bar', docked, 1000)).width).toBe(360);
    expect(rectOf(compose('search-bar', fill, 500)).width).toBe(500);
    expect(noticesOf('search-bar').map((n) => n.message)).toEqual([
      expect.stringContaining('status bar'),
    ]);
  });
});
