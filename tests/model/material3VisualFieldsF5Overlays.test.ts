// F5 (stage #5492, decisions 45 to 48): the visual fields of Material 3's `bottom-sheet`, `alert-dialog` and `dropdown-menu`
// change the drawing like Compose's `ModalBottomSheet`/`BottomSheetScaffold`, `AlertDialog` and `DropdownMenu`, and an empty
// field draws exactly what the component drew before.
import { describe, expect, it } from 'vitest';
import { GitUnavailableError, gitShowAtHead } from '../support/gitBaseline';
import { buildCatalog, findEntry } from '../../src/model/catalog';
import type { SceneNode } from '../../src/model/components/scene';
import { validateLibrary } from '../../src/model/library';
import { SPEC_FILE, drawIn, files, solid, typeOf } from '../support/material3Library';
import { resolveTokens } from '../../src/model/components/tokens';
import { resolveWeightLimits } from '../../src/model/components/sizingResolve';
import { defaultValues } from '../../src/model/libraryDrawing';

const catalog = buildCatalog(files);
type Mode = 'light' | 'dark';
type Values = Record<string, unknown>;
const IDS = ['bottom-sheet', 'alert-dialog', 'dropdown-menu'];

const draw = (
  id: string,
  values: Values,
  mode: Mode = 'light',
  size?: { width: number; height: number },
) => drawIn(catalog, findEntry(catalog, id)!, values as never, mode, size);
const tokens = (mode: Mode = 'light') => resolveTokens(catalog.library!.tokens, {}, mode);
const kebab = (s: string) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/** The catalog of the library as the component files were before F5 (`git show HEAD:`), or null without git. */
function beforeCatalog() {
  try {
    return buildCatalog(
      files.map((f) => {
        const id = IDS.find((x) => f.path === `components/${x}.json`);
        if (id === undefined) return f;
        const text = gitShowAtHead(`libraries/material3-compose/components/${id}.json`);
        return { ...f, text };
      }),
    );
  } catch (error) {
    if (error instanceof GitUnavailableError) return null;
    throw error;
  }
}
const before = beforeCatalog();

function all(node: SceneNode, out: SceneNode[] = []): SceneNode[] {
  out.push(node);
  if ('children' in node) for (const c of node.children) all(c, out);
  return out;
}
const named = (root: SceneNode, name: string) =>
  all(root).filter((n) => n.name === name && n.visible);
const fillOf = (n: SceneNode) => solid((n as unknown as { fills: never[] }).fills ?? []);
const corners = (n: SceneNode) => {
  const r = (n as unknown as { cornerRadius: number | number[] }).cornerRadius;
  return typeof r === 'number' ? [r, r, r, r] : [...r];
};
const shadowsOf = (n: SceneNode) =>
  n.effects.map((e) => ({ y: e.offset.y, blur: e.blur, spread: e.spread ?? 0 }));

/** Drops the invisible nodes and the positional `id`s: the tonal overlay is new, but invisible while the field is empty. */
function visibleOnly(n: unknown): unknown {
  if (Array.isArray(n)) return n.filter((c) => c.visible !== false).map(visibleOnly);
  if (n !== null && typeof n === 'object')
    return Object.fromEntries(
      Object.entries(n as Record<string, unknown>)
        .filter(([k]) => k !== 'id')
        .map(([k, v]) => [k, visibleOnly(v)]),
    );
  return n;
}
function expectSameAsBefore(id: string, values: Values, mode: Mode = 'light') {
  if (before === null) return;
  const old = drawIn(before, findEntry(before, id)!, values as never, mode);
  const now = draw(id, values, mode);
  expect(visibleOnly(now.root), JSON.stringify(values)).toEqual(visibleOnly(old.root));
  expect(now.provides).toEqual(old.provides);
}

const RADIUS: Record<string, number> = {
  none: 0,
  extraSmall: 4,
  small: 8,
  medium: 12,
  large: 16,
  extraLarge: 28,
};
const opacity = (dp: number) => (4.5 * Math.log(dp + 1) + 2) / 100;
const optionsOf = (id: string, key: string): string[] => {
  const field = typeOf(id).fields.find((f) => f.key === key) as unknown as {
    options: (string | { value: string })[];
  };
  return field.options.map((o) => (typeof o === 'string' ? o : o.value));
};
/** The two shadows (point, ambient) of the elevation level that Compose's dp falls in (the level tokens of the library). */
const LEVELS = {
  1: [
    { y: 1, blur: 2, spread: 0 },
    { y: 1, blur: 3, spread: 1 },
  ],
  2: [
    { y: 1, blur: 2, spread: 0 },
    { y: 2, blur: 6, spread: 2 },
  ],
  3: [
    { y: 1, blur: 3, spread: 0 },
    { y: 4, blur: 8, spread: 3 },
  ],
  4: [
    { y: 2, blur: 3, spread: 0 },
    { y: 6, blur: 10, spread: 4 },
  ],
  5: [
    { y: 4, blur: 4, spread: 0 },
    { y: 8, blur: 12, spread: 6 },
  ],
} as const;

/** One color field per case: every role, in both modes, fills the node. */
function colorCases(
  id: string,
  field: string,
  values: Values,
  target: (values: Values, mode: Mode) => string | undefined,
) {
  for (const mode of ['light', 'dark'] as const)
    for (const role of optionsOf(id, field))
      it(`${field} ${role} in ${mode}`, () => {
        expect(target({ ...values, [field]: role }, mode)).toBe(
          tokens(mode)[kebab(role)],
        );
      });
}

// ---------------------------------------------------------------- bottom-sheet
const SHEET = {
  title: 'Share',
  items: [
    { label: 'Favorites', icon: 'favorite' },
    { label: 'Edit', icon: 'edit' },
  ],
};
const sheetRoot = (values: Values, mode: Mode = 'light') =>
  draw('bottom-sheet', { ...SHEET, ...values }, mode).root;
const sheetTitle = (values: Values, mode: Mode = 'light') =>
  named(sheetRoot(values, mode), 'title').find((n) => n.type === 'text')!;
/** The field pair each style reads: the modal one (`ModalBottomSheet`) and the standard one (`BottomSheetScaffold`). */
const SHEET_STYLES = [
  {
    style: 'ModalBottomSheet',
    shape: 'shape',
    container: 'containerColor',
    content: 'contentColor',
    tonal: 'tonalElevation',
  },
  {
    style: 'BottomSheetScaffold',
    shape: 'sheetShape',
    container: 'sheetContainerColor',
    content: 'sheetContentColor',
    tonal: 'sheetTonalElevation',
  },
];

describe('bottom-sheet containerColor and sheetContainerColor', () => {
  for (const s of SHEET_STYLES) {
    describe(s.style, () => {
      colorCases('bottom-sheet', s.container, { composable: s.style }, (v, m) =>
        fillOf(sheetRoot(v, m)),
      );
      it('empty keeps surface-container-low', () => {
        expect(fillOf(sheetRoot({ composable: s.style }))).toBe(
          tokens()['surface-container-low'],
        );
      });
    });
  }
  it("a style does not read the other style's field", () => {
    expect(
      fillOf(sheetRoot({ composable: 'ModalBottomSheet', sheetContainerColor: 'error' })),
    ).toBe(tokens()['surface-container-low']);
    expect(
      fillOf(sheetRoot({ composable: 'BottomSheetScaffold', containerColor: 'error' })),
    ).toBe(tokens()['surface-container-low']);
  });
});

describe('bottom-sheet shape and sheetShape', () => {
  for (const s of SHEET_STYLES) {
    for (const [option, radius] of Object.entries(RADIUS))
      it(`${s.style} ${s.shape} ${option} rounds the four corners with ${radius}`, () => {
        expect(corners(sheetRoot({ composable: s.style, [s.shape]: option }))).toEqual([
          radius,
          radius,
          radius,
          radius,
        ]);
      });
    it(`${s.style} empty keeps the top corners of 28`, () => {
      expect(corners(sheetRoot({ composable: s.style }))).toEqual([28, 28, 0, 0]);
    });
  }
  it("a style does not read the other style's field", () => {
    expect(
      corners(sheetRoot({ composable: 'ModalBottomSheet', sheetShape: 'none' })),
    ).toEqual([28, 28, 0, 0]);
    expect(
      corners(sheetRoot({ composable: 'BottomSheetScaffold', shape: 'none' })),
    ).toEqual([28, 28, 0, 0]);
  });
});

describe('bottom-sheet contentColor and sheetContentColor (the title)', () => {
  for (const s of SHEET_STYLES) {
    describe(s.style, () => {
      colorCases('bottom-sheet', s.content, { composable: s.style }, (v, m) =>
        fillOf(sheetTitle(v, m)),
      );
      it('empty keeps on-surface; a container color alone gives its content color', () => {
        expect(fillOf(sheetTitle({ composable: s.style }))).toBe(tokens()['on-surface']);
        expect(
          fillOf(sheetTitle({ composable: s.style, [s.container]: 'primary' })),
        ).toBe(tokens()['on-primary']);
        expect(
          fillOf(
            sheetTitle({
              composable: s.style,
              [s.container]: 'primary',
              [s.content]: 'error',
            }),
          ),
        ).toBe(tokens()['error']);
      });
    });
  }
});

describe('bottom-sheet tonalElevation and sheetTonalElevation', () => {
  for (const s of SHEET_STYLES) {
    const overlay = (values: Values, mode: Mode = 'light') =>
      named(sheetRoot({ composable: s.style, ...values }, mode), 'tonal elevation')[0];
    describe(s.style, () => {
      for (const dp of [1, 3, 8])
        it(`${dp} dp over a surface container draws the surface tint at Compose's opacity`, () => {
          for (const mode of ['light', 'dark'] as const) {
            const node = overlay({ [s.container]: 'surface', [s.tonal]: dp }, mode)!;
            expect(node.opacity).toBeCloseTo(opacity(dp), 4);
            expect(fillOf(node)).toBe(tokens(mode)['surface-tint']);
          }
        });
      it('rounds like the sheet', () => {
        const node = overlay({
          [s.container]: 'surface',
          [s.tonal]: 3,
          [s.shape]: 'small',
        })!;
        expect(corners(node)).toEqual([8, 8, 8, 8]);
      });
      it('another container color, or empty or 0, draws none', () => {
        expect(overlay({ [s.container]: 'primary', [s.tonal]: 3 })).toBeUndefined();
        expect(overlay({ [s.tonal]: 3 })).toBeUndefined();
        expect(overlay({ [s.container]: 'surface' })).toBeUndefined();
        expect(overlay({ [s.container]: 'surface', [s.tonal]: 0 })).toBeUndefined();
      });
    });
  }
});

describe('bottom-sheet sheetShadowElevation (the standard sheet)', () => {
  const shadows = (values: Values) =>
    shadowsOf(sheetRoot({ composable: 'BottomSheetScaffold', ...values }));
  it('empty keeps the level 1 shadows', () => {
    expect(shadows({})).toEqual(LEVELS[1]);
  });
  for (const [dp, level] of [
    [1, 1],
    [3, 2],
    [6, 3],
    [8, 4],
    [12, 5],
  ] as const)
    it(`${dp} dp draws the level ${level} shadows`, () => {
      expect(shadows({ sheetShadowElevation: dp })).toEqual(LEVELS[level]);
    });
  it('0 draws no shadow', () => {
    expect(shadows({ sheetShadowElevation: 0 })).toEqual([]);
  });
  it('the modal sheet has no shadow field and stays without a shadow', () => {
    expect(
      shadowsOf(sheetRoot({ composable: 'ModalBottomSheet', sheetShadowElevation: 8 })),
    ).toEqual(shadowsOf(sheetRoot({ composable: 'ModalBottomSheet' })));
  });
});

describe('bottom-sheet sheetMaxWidth', () => {
  const entry = findEntry(catalog, 'bottom-sheet')!;
  /** The widest the sheet gets: the root's `maxWidth` ceiling, evaluated with the instance's values. */
  const ceiling = (values: Values) =>
    resolveWeightLimits(
      entry.component!,
      { ...defaultValues(entry.type), ...SHEET, ...values } as never,
      'width',
    ).max;
  for (const style of ['ModalBottomSheet', 'BottomSheetScaffold']) {
    it(`${style}: empty keeps 640`, () => {
      expect(ceiling({ composable: style })).toBe(640);
    });
    it(`${style}: a smaller value narrows the sheet`, () => {
      expect(ceiling({ composable: style, sheetMaxWidth: 500 })).toBe(500);
    });
    it(`${style}: a larger value widens it`, () => {
      expect(ceiling({ composable: style, sheetMaxWidth: 800 })).toBe(800);
    });
  }
});

// ---------------------------------------------------------------- alert-dialog
const DIALOG = {
  title: 'Discard draft?',
  text: 'The draft will be deleted.',
  confirmButton: 'Discard',
  dismissButton: 'Cancel',
  icon: 'delete',
};
const dialogRoot = (values: Values, mode: Mode = 'light') =>
  draw('alert-dialog', { ...DIALOG, ...values }, mode).root;
const textNode = (values: Values, name: string, mode: Mode = 'light') =>
  named(dialogRoot(values, mode), name).find((n) => n.type === 'text')!;
const iconColor = (values: Values, mode: Mode = 'light') => {
  const frame = named(dialogRoot(values, mode), 'icon').find((n) => n.type === 'frame')!;
  return fillOf(all(frame).find((n) => n.type === 'path')!);
};

describe('alert-dialog containerColor', () => {
  colorCases('alert-dialog', 'containerColor', {}, (v, m) => fillOf(dialogRoot(v, m)));
  it('empty keeps surface-container-high', () => {
    expect(fillOf(dialogRoot({}))).toBe(tokens()['surface-container-high']);
  });
});

describe('alert-dialog shape', () => {
  for (const [option, radius] of Object.entries(RADIUS))
    it(`${option} rounds the dialog with ${radius}`, () => {
      expect(corners(dialogRoot({ shape: option }))).toEqual([
        radius,
        radius,
        radius,
        radius,
      ]);
    });
  it('empty keeps 28', () => {
    expect(corners(dialogRoot({}))).toEqual([28, 28, 28, 28]);
  });
});

describe('alert-dialog iconContentColor, titleContentColor and textContentColor', () => {
  colorCases('alert-dialog', 'iconContentColor', {}, (v, m) => iconColor(v, m));
  colorCases('alert-dialog', 'titleContentColor', {}, (v, m) =>
    fillOf(textNode(v, 'title', m)),
  );
  colorCases('alert-dialog', 'textContentColor', {}, (v, m) =>
    fillOf(textNode(v, 'text', m)),
  );
  it('empty keeps secondary, on-surface and on-surface-variant', () => {
    expect(iconColor({})).toBe(tokens()['secondary']);
    expect(fillOf(textNode({}, 'title'))).toBe(tokens()['on-surface']);
    expect(fillOf(textNode({}, 'text'))).toBe(tokens()['on-surface-variant']);
  });
  it('a container color does not change the content colors (Compose keeps the defaults)', () => {
    expect(fillOf(textNode({ containerColor: 'primary' }, 'title'))).toBe(
      tokens()['on-surface'],
    );
  });
  it('the title hint without a title keeps its own color', () => {
    expect(
      fillOf(
        textNode(
          {
            title: '',
            text: '',
            confirmButton: '',
            dismissButton: '',
            titleContentColor: 'error',
          },
          'title',
        ),
      ),
    ).toBe(tokens()['on-surface-variant']);
  });
});

describe('alert-dialog tonalElevation', () => {
  const overlay = (values: Values, mode: Mode = 'light') =>
    named(dialogRoot(values, mode), 'tonal elevation')[0];
  for (const dp of [1, 3, 8])
    it(`${dp} dp over a surface container draws the surface tint at Compose's opacity`, () => {
      for (const mode of ['light', 'dark'] as const) {
        const node = overlay({ containerColor: 'surface', tonalElevation: dp }, mode)!;
        expect(node.opacity).toBeCloseTo(opacity(dp), 4);
        expect(fillOf(node)).toBe(tokens(mode)['surface-tint']);
      }
    });
  it('rounds like the dialog', () => {
    const node = overlay({
      containerColor: 'surface',
      tonalElevation: 3,
      shape: 'small',
    })!;
    expect(corners(node)).toEqual([8, 8, 8, 8]);
  });
  it('another container color, or empty or 0, draws none', () => {
    expect(overlay({ containerColor: 'primary', tonalElevation: 3 })).toBeUndefined();
    expect(overlay({ tonalElevation: 3 })).toBeUndefined();
    expect(overlay({ containerColor: 'surface' })).toBeUndefined();
    expect(overlay({ containerColor: 'surface', tonalElevation: 0 })).toBeUndefined();
  });
});

// ---------------------------------------------------------------- dropdown-menu
const ITEMS = [{ text: 'Edit' }, { text: 'Copy', leadingIcon: 'edit' }];
const menuRoot = (values: Values, mode: Mode = 'light') =>
  draw('dropdown-menu', { composable: 'DropdownMenu', items: ITEMS, ...values }, mode)
    .root;
const menuNode = (values: Values, mode: Mode = 'light') =>
  named(menuRoot(values, mode), 'menu').find((n) => n.type === 'frame')!;

describe('dropdown-menu containerColor', () => {
  colorCases('dropdown-menu', 'containerColor', {}, (v, m) => fillOf(menuNode(v, m)));
  it('empty keeps surface-container', () => {
    expect(fillOf(menuNode({}))).toBe(tokens()['surface-container']);
  });
  it('also fills the menu of the exposed style', () => {
    expect(
      fillOf(menuNode({ composable: 'ExposedDropdownMenu', containerColor: 'error' })),
    ).toBe(tokens()['error']);
  });
});

describe('dropdown-menu shape', () => {
  for (const [option, radius] of Object.entries(RADIUS))
    it(`${option} rounds the menu with ${radius}`, () => {
      expect(corners(menuNode({ shape: option }))).toEqual([
        radius,
        radius,
        radius,
        radius,
      ]);
    });
  it('empty keeps 4', () => {
    expect(corners(menuNode({}))).toEqual([4, 4, 4, 4]);
  });
});

describe('dropdown-menu tonalElevation', () => {
  const overlay = (values: Values, mode: Mode = 'light') =>
    named(menuRoot(values, mode), 'tonal elevation')[0];
  for (const dp of [1, 3, 8])
    it(`${dp} dp over a surface container draws the surface tint at Compose's opacity`, () => {
      for (const mode of ['light', 'dark'] as const) {
        const node = overlay({ containerColor: 'surface', tonalElevation: dp }, mode)!;
        expect(node.opacity).toBeCloseTo(opacity(dp), 4);
        expect(fillOf(node)).toBe(tokens(mode)['surface-tint']);
      }
    });
  it('rounds like the menu', () => {
    const node = overlay({
      containerColor: 'surface',
      tonalElevation: 3,
      shape: 'large',
    })!;
    expect(corners(node)).toEqual([16, 16, 16, 16]);
  });
  it('another container color, or empty or 0, draws none', () => {
    expect(overlay({ containerColor: 'primary', tonalElevation: 3 })).toBeUndefined();
    expect(overlay({ tonalElevation: 3 })).toBeUndefined();
    expect(overlay({ containerColor: 'surface' })).toBeUndefined();
    expect(overlay({ containerColor: 'surface', tonalElevation: 0 })).toBeUndefined();
  });
});

describe('dropdown-menu shadowElevation', () => {
  const shadows = (values: Values) => shadowsOf(menuNode(values));
  it('empty keeps the level 2 shadows (Compose: 3 dp)', () => {
    expect(shadows({})).toEqual(LEVELS[2]);
  });
  for (const [dp, level] of [
    [1, 1],
    [3, 2],
    [6, 3],
    [8, 4],
    [12, 5],
  ] as const)
    it(`${dp} dp draws the level ${level} shadows`, () => {
      expect(shadows({ shadowElevation: dp })).toEqual(LEVELS[level]);
    });
  it('0 draws no shadow', () => {
    expect(shadows({ shadowElevation: 0 })).toEqual([]);
  });
});

describe('dropdown-menu width and color (Compose: border = BorderStroke(width, color))', () => {
  const stroke = (values: Values, mode: Mode = 'light') =>
    (menuNode(values, mode) as unknown as { stroke?: { width: number; paints: never[] } })
      .stroke;
  it('empty draws no border', () => {
    expect(stroke({})?.width ?? 0).toBe(0);
  });
  it('a width draws a border of that thickness, in outline by default', () => {
    expect(stroke({ borderWidth: 2 })?.width).toBe(2);
    expect(solid(stroke({ borderWidth: 2 })!.paints)).toBe(tokens()['outline']);
  });
  for (const mode of ['light', 'dark'] as const)
    for (const role of optionsOf('dropdown-menu', 'borderColor'))
      it(`color ${role} in ${mode}`, () => {
        expect(solid(stroke({ borderWidth: 1, borderColor: role }, mode)!.paints)).toBe(
          tokens(mode)[kebab(role)],
        );
      });
  it('a color without a width draws no border (Compose needs both)', () => {
    expect(stroke({ borderColor: 'error' })?.width ?? 0).toBe(0);
  });
});

describe('empty fields draw what they drew before', () => {
  const cases: [string, Values][] = [
    ['bottom-sheet', { ...SHEET, composable: 'ModalBottomSheet' }],
    [
      'bottom-sheet',
      { ...SHEET, composable: 'BottomSheetScaffold', sheetPeekHeight: 120 },
    ],
    ['bottom-sheet', { ...SHEET, composable: 'ModalBottomSheet', dragHandle: 'false' }],
    ['bottom-sheet', { composable: 'BottomSheetScaffold' }],
    ['alert-dialog', DIALOG],
    ['alert-dialog', { ...DIALOG, composable: 'BasicAlertDialog' }],
    ['alert-dialog', { confirmButton: 'OK' }],
    ['alert-dialog', {}],
    ['dropdown-menu', { composable: 'DropdownMenu', items: ITEMS }],
    ['dropdown-menu', { composable: 'DropdownMenu', items: ITEMS, expanded: 'false' }],
    [
      'dropdown-menu',
      {
        composable: 'ExposedDropdownMenu',
        items: ITEMS,
        label: 'Country',
        value: 'Brazil',
      },
    ],
    [
      'dropdown-menu',
      {
        composable: 'ExposedDropdownMenu',
        items: ITEMS,
        label: 'Country',
        interaction: 'focused',
      },
    ],
  ];
  for (const [id, values] of cases)
    for (const mode of ['light', 'dark'] as const)
      it(`${id} ${mode} ${JSON.stringify(values).slice(0, 70)}`, () => {
        expectSameAsBefore(id, values, mode);
      });
});

describe('the three types have no visual field left that only the code uses', () => {
  it('validate_library reports no field only in the code (the codeOnly ones are declared)', () => {
    const report = validateLibrary({ files, specPath: SPEC_FILE });
    const left = report.warnings.filter(
      (w) =>
        w.code === 'library.fieldOnlyInCode' && IDS.includes(String(w.params?.typeId)),
    );
    expect(left).toEqual([]);
    expect(report.warnings.filter((w) => w.code === 'library.codeOnlyDrawn')).toEqual([]);
  }, 60000);
});
