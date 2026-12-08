import { describe, expect, it } from 'vitest';
import {
  ModelError,
  approximateMeasurer,
  createDrawingCache,
  addTableRow,
  addTypedAnnotation,
  applySpecialization,
  codeBlueprint,
  createMarking,
  parseSpec,
  removePlatformRepo,
  removeSpecialization,
  setFieldValue,
  setPlatformRepo,
  setTableCell,
  type BlueprintAnnotation,
  type BlueprintNode,
  type Project,
  type Signature,
} from '../../src/model';
import { addChip, addStyle, chipProject, chipSpec } from './styleFixtures';
import { nestedProject } from './nestedFixtures';
import { objectProject } from './objectFixtures';
import { ANDROID_REPO, codeProject, idGen, layerOf, withSpecRepo } from './specFixtures';
import { a11yMcpLibrary, a11yMcpProject, withAndroid } from '../mcp/a11yProject';
import { slotsLibrary, slotsProject } from '../mcp/slotsProject';
import {
  BUTTON_PATH,
  TEXT_BUTTON_PATH,
  variantsProject,
  variantsSpecJson,
} from './variantsFixtures';

function codeOf(fn: () => unknown): string | null {
  try {
    fn();
    return null;
  } catch (e) {
    if (e instanceof ModelError) return e.code;
    throw e;
  }
}

/** Tree node by marking. */
function nodeOf(root: BlueprintNode, markingId: string): BlueprintNode {
  const found = findNode(root, markingId);
  if (!found) throw new Error(`marking ${markingId} outside the tree`);
  return found;
}

function findNode(root: BlueprintNode, markingId: string): BlueprintNode | null {
  if (root.markingId === markingId) return root;
  for (const child of root.children) {
    const found = findNode(child, markingId);
    if (found) return found;
  }
  return null;
}

/** Summarized shape of the tree: marking › annotations (type and symbol) › linked ones. */
function outline(node: BlueprintNode): unknown {
  const annotation = (a: BlueprintAnnotation): unknown => ({
    [`${a.type}:${a.symbol ?? '-'}`]: a.linked.map(annotation),
  });
  return {
    [node.name ?? node.markingId]: {
      annotations: node.annotations.map(annotation),
      children: node.children.map(outline),
    },
  };
}

/** `codeProject` with an icon inside the Cadastrar button (granddaughter of Formulário). */
function withIcon(): Project {
  let p = createMarking(codeProject(), {
    id: 'MCI',
    containerId: 'I1',
    rect: { x: 120, y: 720, width: 40, height: 40 },
    name: 'Icon',
  });
  p = addTypedAnnotation(p, {
    id: 'AIC',
    markingId: 'MCI',
    layerId: layerOf(p, 'sdui', 'componentes'),
    type: { specId: 'sdui', typeId: 'image' },
  });
  p = setFieldValue(p, 'AIC', 'id', 'img_seta');
  return setFieldValue(p, 'AIC', 'descricao', 'Arrow');
}

// pt-BR kept: the names, keys, values and notes asserted here (Formulário, Cadastrar, Componentes, Eventos, texto, estilo, ...) come from specFixtures / variantsFixtures (data of the fixtures)
describe('codeBlueprint', () => {
  it('mirrors the hierarchy of the marking and its descendants, with the linked ones under the owner', () => {
    const blueprint = codeBlueprint(withIcon(), 'MF', 'android');
    expect(blueprint.platform).toEqual({
      id: 'android',
      name: 'Android',
      language: 'kotlin',
      specIds: ['sdui'],
      repos: [{ specId: 'sdui', repo: ANDROID_REPO }],
    });
    expect(outline(blueprint.root)).toEqual({
      Formulário: {
        // Free annotations (User) are left out; types without code come in with symbol null.
        annotations: [{ 'Class:-': [] }, { 'Endpoint:-': [] }, { 'Screen:-': [] }],
        children: [
          {
            Nome: {
              annotations: [{ 'Input:com.app.ds.DSTextField': [] }],
              children: [],
            },
          },
          {
            Idade: {
              annotations: [{ 'Input:com.app.ds.DSTextField': [] }],
              children: [],
            },
          },
          {
            'E-mail': {
              annotations: [
                {
                  'Input:com.app.ds.DSTextField': [
                    { 'onChange:com.app.ds.OnChange': [] },
                  ],
                },
              ],
              children: [],
            },
          },
          {
            Cadastrar: {
              annotations: [
                {
                  'Button:com.app.ds.DSButton': [
                    { 'onClick:com.app.ds.OnClick': [] },
                    { 'onHold:com.app.ds.OnHold': [] },
                  ],
                },
              ],
              children: [
                {
                  Icon: {
                    annotations: [{ 'Image:com.app.ds.DSImage': [] }],
                    children: [],
                  },
                },
              ],
            },
          },
        ],
      },
    });
    expect(nodeOf(blueprint.root, 'MCI').rect).toEqual({
      x: 120,
      y: 720,
      width: 40,
      height: 40,
    });
  });

  it('parameters translated by values (enum), notes and mapping values', () => {
    const { root } = codeBlueprint(codeProject(), 'MF', 'android');
    const [button] = nodeOf(root, 'MC').annotations;
    expect(button).toMatchObject({
      annotationId: 'AB',
      specId: 'sdui',
      typeId: 'button',
      type: 'Button',
      label: null,
      layer: 'Componentes',
      symbol: 'com.app.ds.DSButton',
      path: 'app/src/main/java/com/app/ds/DSButton.kt',
      pathUrl:
        'https://github.com/org/app-android/blob/main/app/src/main/java/com/app/ds/DSButton.kt',
      notes: 'Use o modifier de testTag com o valor do campo id.',
      params: [
        { key: 'texto', name: 'text', value: 'Cadastrar' },
        { key: 'estilo', name: 'style', value: 'ButtonStyle.Primary' },
        { key: 'habilitado', name: 'enabled', value: 'true' },
      ],
      // The id is not a parameter on Android, but the note asks for its value.
      values: {
        id: 'btn_cadastrar',
        texto: 'Cadastrar',
        estilo: 'primary',
        habilitado: 'sim',
      },
    });
    const [onClick, onHold] = button?.linked ?? [];
    expect(onClick).toMatchObject({
      annotationId: 'AOC',
      layer: 'Eventos',
      symbol: 'com.app.ds.OnClick',
      notes: 'Associe o evento ao componente dono por meio do parâmetro onClick.',
      params: [
        { key: 'acao', name: 'action', value: 'submit' },
        { key: 'destino', name: 'target', value: '/usuarios' },
        // table: the mapping value, without the internal `_id`.
        {
          key: 'parametros',
          name: 'params',
          value: [{ nome: 'origem', valor: 'cadastro' }],
        },
      ],
    });
    expect(onHold).toMatchObject({
      symbol: 'com.app.ds.OnHold',
      params: [
        { key: 'acao', name: 'action', value: 'track' },
        { key: 'duracaoMs', name: 'durationMs', value: 500 },
      ],
    });
  });

  it('ref resolved by the label of the target; empty becomes null', () => {
    const { root } = codeBlueprint(codeProject(), 'MF', 'android');
    const input = (markingId: string) => nodeOf(root, markingId).annotations[0];
    expect(input('MN')?.values.dado).toBe('User.name');
    expect(input('MI')?.values.dado).toBe('User.age');
    expect(input('ME')?.values.dado).toBe('Contato.email');
    expect(input('MN')?.params).toEqual([
      { key: 'tipo', name: 'keyboardType', value: 'KeyboardType.Text' },
      { key: 'placeholder', name: 'placeholder', value: null },
      { key: 'obrigatorio', name: 'required', value: 'false' },
      { key: 'maxLength', name: 'maxLength', value: null },
    ]);
    expect(input('ME')?.params[0]).toEqual({
      key: 'tipo',
      name: 'keyboardType',
      value: 'KeyboardType.Email',
    });
  });

  it('ref as a parameter (bff does not pass dado; a type that does receives the label)', () => {
    const p = codeProject();
    const custom: Project = {
      ...p,
      specializations: p.specializations.map((s) => {
        if (s.id !== 'sdui' || !s.spec) return s;
        const spec = structuredClone(s.spec);
        const input = spec.layers[0]?.annotationTypes.find((t) => t.id === 'input');
        const bff = input?.code?.bff;
        if (bff) bff.params = { ...bff.params, dado: 'binding' };
        return { ...s, spec };
      }),
    };
    const { root } = codeBlueprint(custom, 'MF', 'bff');
    const params = nodeOf(root, 'ME').annotations[0]?.params ?? [];
    expect(params.find((x) => x.key === 'dado')).toEqual({
      key: 'dado',
      name: 'binding',
      value: 'Contato.email',
    });
    // A value without a translation in `values` is passed as is (bff does not translate the type).
    expect(params.find((x) => x.key === 'tipo')?.value).toBe('email');
  });

  it('a type without code on the platform comes in with symbol null and only the type values', () => {
    const { root, repo } = codeBlueprint(codeProject(), 'MF', 'android');
    // `url` and `ref` come from the `repo` of the specialization; `localPath`, from the project override.
    expect(repo).toEqual({
      url: 'https://github.com/org/app-android',
      ref: 'v1.2.0',
      localPath: '../../..',
    });
    const screen = root.annotations.find((a) => a.typeId === 'screen');
    expect(screen).toEqual({
      annotationId: 'AS',
      specId: 'sdui',
      typeId: 'screen',
      type: 'Screen',
      label: 'Cadastro',
      layer: 'Telas',
      symbol: null,
      path: null,
      pathUrl: null,
      params: [],
      notes: null,
      values: { nome: 'Cadastro', rota: '/cadastro' },
      linked: [],
      targets: [],
    });
    // Class (specialization v1, without platforms): no code, with the mapping values.
    const classElement = root.annotations.find((a) => a.typeId === 'class');
    expect(classElement).toMatchObject({
      symbol: null,
      params: [],
      label: 'Contato',
      values: {
        name: 'Contato',
        version: 1,
        reviewedAt: '2026-10-02',
        attributes: [
          {
            name: 'email',
            type: 'String',
            required: 'yes',
            example: 'ana@exemplo.com',
          },
        ],
      },
    });
    // No annotation carries a reference to the generated code (the field left the format in stage 9).
    const ios = codeBlueprint(codeProject(), 'MF', 'ios').root.annotations.find(
      (a) => a.typeId === 'screen',
    );
    expect(Object.keys(ios ?? {})).not.toContain('codeRefs');
  });

  it('repo: only from the specialization, only from the local clone, from both or none', () => {
    const blueprint = (p: Project, platform: string) =>
      codeBlueprint(p, 'MF', platform).repo;
    const p = codeProject();
    // iOS: the specialization does not declare `repo` and the project has no clone.
    expect(blueprint(p, 'ios')).toBeNull();
    // Only the local clone.
    expect(blueprint(setPlatformRepo(p, 'ios', { localPath: '../ios' }), 'ios')).toEqual({
      url: null,
      ref: null,
      localPath: '../ios',
    });
    // Only the `repo` of the specialization (no clone), with `ref` absent.
    const onlyUrl = withSpecRepo(removePlatformRepo(p, 'android'), 'sdui', 'android', {
      url: 'https://git.internal/app',
    });
    expect(blueprint(onlyUrl, 'android')).toEqual({
      url: 'https://git.internal/app',
      ref: null,
      localPath: null,
    });
    // Two specializations: `url`/`ref` from the first one that declares `repo`.
    const second = applySpecialization(
      removeSpecialization(p, 'data-model', 'convert'),
      {
        format: 'mapping-spec',
        formatVersion: 5,
        id: 'other',
        name: 'Other',
        version: 1,
        platforms: [
          { id: 'android', name: 'Android', repo: { url: 'https://gitlab.com/other' } },
        ],
        layers: [],
      },
      { newId: idGen('LX') },
    );
    expect(blueprint(second, 'android')?.url).toBe('https://github.com/org/app-android');
  });

  it('the path link comes from the repo of the specialization that owns the type, not from the project', () => {
    const p = codeProject();
    const android = nodeOf(codeBlueprint(p, 'MF', 'android').root, 'MC').annotations[0];
    expect(android?.pathUrl).toBe(
      'https://github.com/org/app-android/blob/main/app/src/main/java/com/app/ds/DSButton.kt',
    );
    // Without `urlTemplate` in the `repo`, no link, even with the local clone given.
    const noTemplate = withSpecRepo(p, 'sdui', 'android', {
      url: 'https://git.internal/app',
    });
    expect(
      nodeOf(codeBlueprint(noTemplate, 'MF', 'android').root, 'MC').annotations[0]
        ?.pathUrl,
    ).toBeNull();
  });

  it('the code path comes in the blueprint; without a platform repo in the specialization, no address', () => {
    const android = nodeOf(codeBlueprint(codeProject(), 'MF', 'android').root, 'MC')
      .annotations[0];
    expect(android?.path).toBe('app/src/main/java/com/app/ds/DSButton.kt');
    // OnClick has no path in the example.
    expect(android?.linked[0]).toMatchObject({ path: null, pathUrl: null });
    const ios = nodeOf(codeBlueprint(codeProject(), 'MF', 'ios').root, 'MC')
      .annotations[0];
    expect(ios).toMatchObject({
      path: 'App/DesignSystem/DSButton.swift',
      pathUrl: null,
    });
  });

  it('from an inner marking, only it and its descendants', () => {
    const { root } = codeBlueprint(withIcon(), 'MC', 'ios');
    expect(root.markingId).toBe('MC');
    expect(root.children.map((c) => c.markingId)).toEqual(['MCI']);
    expect(root.annotations[0]).toMatchObject({
      symbol: 'DSButton',
      params: [
        { key: 'texto', name: 'title', value: 'Cadastrar' },
        { key: 'estilo', name: 'style', value: '.primary' },
        { key: 'habilitado', name: 'isEnabled', value: 'true' },
      ],
    });
  });

  it('a nonexistent marking or an undeclared platform fail', () => {
    expect(codeOf(() => codeBlueprint(codeProject(), 'gone', 'android'))).toBe(
      'not-found',
    );
    expect(codeOf(() => codeBlueprint(codeProject(), 'MF', 'web'))).toBe(
      'unknown-platform',
    );
  });
});

describe('codeBlueprint with variants (formatVersion 9)', () => {
  const annotationOf = (blueprint: ReturnType<typeof codeBlueprint>, id: string) => {
    const found = blueprint.root.annotations.find((a) => a.annotationId === id);
    if (found) return found;
    for (const child of blueprint.root.children) {
      const inChild = child.annotations.find((a) => a.annotationId === id);
      if (inChild) return inChild;
    }
    throw new Error(`annotation ${id} outside the tree`);
  };

  const blueprintOf = (markingId: string) =>
    codeBlueprint(variantsProject(), markingId, 'compose');

  it('the default value (no value) uses the base; outlined returns the OutlinedButton', () => {
    const filled = annotationOf(blueprintOf('MBF'), 'BF');
    expect(filled.symbol).toBe('androidx.compose.material3.Button');
    expect(filled.path).toBe(BUTTON_PATH);
    expect(filled.notes).toBe('content = { Text(label) }');

    const outlined = annotationOf(blueprintOf('MBO'), 'BO');
    expect(outlined.symbol).toBe('androidx.compose.material3.OutlinedButton');
    expect(outlined.path).toBe(BUTTON_PATH);
    expect(outlined.pathUrl).toBe(
      `https://github.com/androidx/androidx/blob/main/${BUTTON_PATH}`,
    );
    expect(outlined.params).toEqual([{ key: 'label', name: 'text', value: 'Outlined' }]);
  });

  it('the case swaps symbol, path and notes', () => {
    const text = annotationOf(blueprintOf('MBT'), 'BT');
    expect(text.symbol).toBe('androidx.compose.material3.TextButton');
    expect(text.path).toBe(TEXT_BUTTON_PATH);
    expect(text.pathUrl).toBe(
      `https://github.com/androidx/androidx/blob/main/${TEXT_BUTTON_PATH}`,
    );
    expect(text.notes).toBe('sem fundo');
  });

  it('the case params and values add to the base ones and translate the enum', () => {
    const tonal = annotationOf(blueprintOf('MBN'), 'BN');
    expect(tonal.symbol).toBe('androidx.compose.material3.FilledTonalButton');
    expect(tonal.params).toEqual([
      { key: 'label', name: 'text', value: 'Tonal' },
      // `size` is only in the case params; `large` is translated by the case values.
      { key: 'size', name: 'sizeHint', value: 'XL' },
    ]);
    // The mapping value stays the mapping one.
    expect(tonal.values).toMatchObject({ style: 'tonal', size: 'large' });
  });

  describe('with the case sheets (a case no longer inherits base params its sheet lacks)', () => {
    // The tonal case gets its own sheet, which has `sizeHint` but not the base's `text`.
    const json = JSON.parse(JSON.stringify(variantsSpecJson(16))) as Doc;
    json.layers[0].annotationTypes[0].code.compose.variants.cases.tonal.signature =
      'tonal.json';
    const parsed = parseSpec(json);
    if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
    const project = variantsProject(parsed.spec);
    const sheet: Signature = {
      format: 'mapping-signature',
      formatVersion: 1,
      source: {
        kind: 'code',
        platform: 'compose',
        language: 'kotlin',
        symbol: 'androidx.compose.material3.FilledTonalButton',
        path: BUTTON_PATH,
        extractor: 'agent',
      },
      params: [{ name: 'sizeHint', role: 'value', type: 'String' }],
    };
    const signatures = (specId: string, ref: string): Signature | null =>
      specId === 'm3' && ref === 'tonal.json' ? sheet : null;

    it('the case annotation, with the field filled, has no arg for the inherited param', () => {
      const tonal = annotationOf(
        codeBlueprint(project, 'MBN', 'compose', { signatures }),
        'BN',
      );
      expect(tonal.params).toEqual([{ key: 'size', name: 'sizeHint', value: 'XL' }]);
      expect(tonal.values).toMatchObject({ label: 'Tonal' });
    });

    it('without the option, the arg is there', () => {
      const tonal = annotationOf(codeBlueprint(project, 'MBN', 'compose'), 'BN');
      expect(tonal.params).toEqual([
        { key: 'label', name: 'text', value: 'Tonal' },
        { key: 'size', name: 'sizeHint', value: 'XL' },
      ]);
    });

    it('an annotation of the base (no case) still has the arg', () => {
      const filled = annotationOf(
        codeBlueprint(project, 'MBF', 'compose', { signatures }),
        'BF',
      );
      expect(filled.params).toEqual([{ key: 'label', name: 'text', value: 'Filled' }]);
    });
  });

  it('a type without variants does not change', () => {
    const card = annotationOf(blueprintOf('MCD'), 'CD');
    expect(card.symbol).toBe('androidx.compose.material3.Card');
    expect(card.params).toEqual([]);
  });
});

// The named slots (stage #1080, SL5, decision 11): with the `drawings` option the child markings go into the
// slot argument of the mother's annotation, out of the node's `children`; the default-content fields of a
// filled slot leave the params.
type Doc = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

describe('codeBlueprint with named slots', () => {
  const options = {
    tweak: (spec: Doc) => {
      spec.platforms = [{ id: 'compose', name: 'Compose', language: 'kotlin' }];
      const types: Doc[] = spec.layers[0].annotationTypes;
      types.find((t) => t.id === 'bar')!.code = {
        compose: {
          symbol: 'demo.Bar',
          params: { title: 'title', navLabel: 'navLabel', actionLabel: 'actionLabel' },
          slots: { actions: 'trailingContent' },
        },
      };
      types.find((t) => t.id === 'pin')!.code = {
        compose: { symbol: 'demo.Pin', params: { label: 'label' } },
      };
    },
  };
  const project = slotsProject((add) => {
    add('bar', 'bar', {
      name: 'bar',
      rect: { x: 100, y: 100, width: 360, height: 56 },
      values: { navLabel: 'Back', actionLabel: 'More' },
    });
    add('p1', 'pin', { name: 'p1', parentId: 'mk-bar', slot: 'navigationIcon' });
    add('p2', 'pin', { name: 'p2', parentId: 'mk-bar', slot: 'actions' });
    add('p3', 'pin', { name: 'p3', parentId: 'mk-bar', slot: 'actions' });
    add('lone', 'bar', {
      name: 'lone',
      rect: { x: 100, y: 300, width: 360, height: 56 },
      values: { navLabel: 'Back' },
    });
  }, options);
  const { catalog } = slotsLibrary(options);
  const drawings = createDrawingCache()(project, catalog, approximateMeasurer, 0);

  it('puts the children in the slot arguments, in the template order, out of children', () => {
    const root = codeBlueprint(project, 'mk-bar', 'compose', { drawings }).root;
    const bar = root.annotations[0]!;
    expect(bar.slotArgs!.map((a) => [a.slot, a.name])).toEqual([
      ['navigationIcon', 'navigationIcon'],
      ['actions', 'trailingContent'],
    ]);
    expect(bar.slotArgs!.map((a) => a.children.map((n) => n.name))).toEqual([
      ['p1'],
      ['p2', 'p3'],
    ]);
    expect(root.children).toEqual([]);
    // The node inside the argument is the usual node (annotations of its own).
    expect(bar.slotArgs![0]!.children[0]!.annotations[0]!.symbol).toBe('demo.Pin');
  });

  it('drops the default-content fields of the filled slots from the params', () => {
    const bar = codeBlueprint(project, 'mk-bar', 'compose', { drawings }).root
      .annotations[0]!;
    expect(bar.params.map((a) => a.key)).toEqual(['title']);
    // The mapping values keep everything.
    expect(bar.values).toMatchObject({ navLabel: 'Back', actionLabel: 'More' });
  });

  it('without the drawings, or with the slots empty, the answer is the one of before', () => {
    const plain = codeBlueprint(project, 'mk-bar', 'compose').root;
    expect(plain.annotations[0]!.slotArgs).toBeUndefined();
    expect(plain.children.map((n) => n.name)).toEqual(['p1', 'p2', 'p3']);
    expect(plain.annotations[0]!.params.map((a) => a.key)).toEqual([
      'title',
      'navLabel',
      'actionLabel',
    ]);
    const lone = codeBlueprint(project, 'mk-lone', 'compose', { drawings }).root;
    expect(lone).toEqual(codeBlueprint(project, 'mk-lone', 'compose').root);
  });
});

// The accessibility of the annotations (stage #1128, A3, decision 9 of #1081): `accessibility` comes in the node only
// when the type declares it and has something to say; the parts a slot child takes over are not there.
describe('codeBlueprint with accessibility', () => {
  const options = { tweak: withAndroid };
  const project = a11yMcpProject((add) => {
    add('btn', 'button', {
      name: 'btn',
      rect: { x: 100, y: 100, width: 360, height: 132 },
    });
    add('bar', 'bar', {
      name: 'bar',
      rect: { x: 100, y: 400, width: 800, height: 168 },
    });
    add('full', 'bar', {
      name: 'full',
      rect: { x: 100, y: 800, width: 800, height: 168 },
    });
    add('close', 'icon-button', {
      name: 'close',
      parentId: 'mk-full',
      slot: 'actions',
      values: { contentDescription: 'Close' },
    });
  }, options);
  const { catalog } = a11yMcpLibrary(options);
  const drawings = createDrawingCache()(project, catalog, approximateMeasurer, 0);
  const first = (markingId: string, withDrawings = true) =>
    codeBlueprint(project, markingId, 'android', withDrawings ? { drawings } : {}).root
      .annotations[0]!;

  it('carries the role and the label of the type, and the parts of the annotation', () => {
    expect(first('mk-btn').accessibility).toEqual({ role: 'button', label: 'Button' });
    expect(first('mk-bar').accessibility).toEqual({
      parts: [
        {
          id: 'action1',
          name: 'First action',
          role: 'button',
          label: null,
          missing: true,
        },
        {
          id: 'action2',
          name: 'Second action',
          role: 'button',
          label: null,
          missing: true,
        },
      ],
    });
  });

  it('a part whose field a slot child fills in is not there: the bar has no accessibility and the child has its own', () => {
    const bar = first('mk-full');
    expect(bar.accessibility).toBeUndefined();
    expect(bar.slotArgs![0]!.children[0]!.annotations[0]!.accessibility).toEqual({
      role: 'button',
      label: 'Close',
    });
    // Without the drawings nothing says that a child fills the slot: the parts are audited as before.
    expect(first('mk-full', false).accessibility!.parts).toHaveLength(2);
  });

  it('a type that declares no accessibility keeps the node as it was (no key at all)', () => {
    const plain = codeBlueprint(withIcon(), 'MCI', 'android').root.annotations[0]!;
    expect('accessibility' in plain).toBe(false);
  });
});

describe('codeBlueprint with type styles', () => {
  const codeSpec = () =>
    chipSpec((spec) => {
      spec.platforms = [{ id: 'web', name: 'Web', language: 'typescript' }];
      const chip = spec.layers[0].annotationTypes[0];
      chip.code = {
        web: {
          symbol: 'Chip',
          path: 'src/Chip.ts',
          params: { weight: 'weight', size: 'size' },
        },
      };
    });
  const build = (override?: boolean) => {
    let p = addStyle(chipProject(codeSpec()), 'S1', { weight: 7, size: 'm' });
    p = addChip(p, 'A1', { style: 'S1' });
    if (override) p = setFieldValue(p, 'A1', 'weight', 9);
    const { root } = codeBlueprint(p, 'M1', 'web');
    return root.annotations[0]!;
  };

  it('the arguments and values carry what the style gives a linked field', () => {
    const a = build();
    expect(a.params.map((x) => [x.key, x.value])).toEqual([
      ['size', 'm'],
      ['weight', 7],
    ]);
    expect(a.values).toMatchObject({ weight: 7, size: 'm' });
  });

  it('an override wins over the style', () => {
    const a = build(true);
    expect(a.params.find((x) => x.key === 'weight')?.value).toBe(9);
    expect(a.values.weight).toBe(9);
  });
});

describe('a nested table argument (stage #4119, NT2, decision 28)', () => {
  it('is a nested list: each row an object without `_id`, a nested cell a list of its rows', () => {
    let p = nestedProject((raw) => {
      raw.platforms = [{ id: 'android', name: 'Android' }];
      raw.layers[0].annotationTypes[0].code = {
        android: { symbol: 'com.app.Picker', params: { variations: 'variations' } },
      };
    });
    p = addTableRow(p, 'P', 'variations', 'O1', { rowId: 'V1', column: 'options' });
    p = setTableCell(p, 'P', 'variations', 'O1', 'value', 'Black');
    p = setTableCell(p, 'P', 'variations', 'O1', 'state', 'selected');
    p = addTableRow(p, 'P', 'variations', 'X1', { rowId: 'O1', column: 'extras' });
    p = setTableCell(p, 'P', 'variations', 'X1', 'note', 'dark');
    const { root } = codeBlueprint(p, 'M1', 'android');
    const annotation = nodeOf(root, 'M1').annotations[0];
    expect(annotation?.values.variations).toEqual([
      {
        section: 'Color',
        options: [{ value: 'Black', state: 'selected', extras: [{ note: 'dark' }] }],
      },
      { section: 'Size', options: [] },
    ]);
    expect(JSON.stringify(annotation?.params)).not.toContain('_id');
  });
});

describe('an object argument (stage #4557, OB2, decision 21)', () => {
  const project = () =>
    objectProject((raw) => {
      raw.platforms = [{ id: 'android', name: 'Android' }];
      const [avatar, list] = raw.layers[0].annotationTypes;
      avatar.code = {
        android: {
          symbol: 'com.app.Avatar',
          params: { variant: 'variant', filters: 'filters', meta: 'meta' },
        },
      };
      list.code = { android: { symbol: 'com.app.List', params: { items: 'items' } } };
    });

  it('is a nested map of the inner values: a table as its rows, hidden subfields left out', () => {
    let p = project();
    p = setFieldValue(p, 'A', ['variant', 'label'], 'AB');
    p = setFieldValue(p, 'A', ['variant', 'kind'], 'photo');
    p = setFieldValue(p, 'A', ['variant', 'url'], 'x.png');
    p = addTableRow(p, 'A', 'filters.chips', 'C1');
    p = setTableCell(p, 'A', 'filters', 'C1', 'label', 'Primary');
    const annotation = nodeOf(codeBlueprint(p, 'M1', 'android').root, 'M1')
      .annotations[0]!;
    // `label` and `category` belong to the initial variant: the photo does not carry them.
    expect(annotation.values.variant).toEqual({ kind: 'photo', url: 'x.png', size: 12 });
    expect(annotation.values.filters).toEqual({
      mode: 'all',
      chips: [{ label: 'Primary', color: null }],
    });
    expect(JSON.stringify(annotation.params)).not.toContain('_id');
    expect(annotation.params.find((x) => x.name === 'variant')?.value).toEqual({
      kind: 'photo',
      url: 'x.png',
      size: 12,
    });
  });

  it('a nested object is a nested map, and an object with nothing in it is not an argument', () => {
    let p = setFieldValue(project(), 'A', ['meta', 'deep', 'note'], 'n');
    let annotation = nodeOf(codeBlueprint(p, 'M1', 'android').root, 'M1').annotations[0]!;
    expect(annotation.values.meta).toEqual({
      owner: null,
      deep: { note: 'n', count: null },
    });
    p = project();
    annotation = nodeOf(codeBlueprint(p, 'M1', 'android').root, 'M1').annotations[0]!;
    expect(annotation.values).not.toHaveProperty('meta');
  });

  it('an object cell of a row is a nested map in the row', () => {
    let p = addTableRow(project(), 'L', 'items', 'R1');
    p = setTableCell(p, 'L', 'items', 'R1', 'price.amount', 5);
    const annotation = nodeOf(codeBlueprint(p, 'M3', 'android').root, 'M3')
      .annotations[0]!;
    expect(annotation.values.items).toEqual([
      { name: null, price: { amount: 5, currency: 'usd', link: null, tiers: [] } },
    ]);
  });

  it('expands a whole-annotation ref inside an object, named by its dotted field path', () => {
    const p = project();
    const withRef = {
      ...p,
      annotations: p.annotations.map((a) =>
        a.id === 'A'
          ? { ...a, values: { ...a.values!, meta: { owner: { annotationId: 'A2' } } } }
          : a,
      ),
    };
    const annotation = nodeOf(codeBlueprint(withRef, 'M1', 'android').root, 'M1')
      .annotations[0]!;
    expect(annotation.targets.map((t) => [t.field, t.row, t.column])).toEqual([
      ['meta.owner', null, null],
    ]);
  });
});
