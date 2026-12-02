// PI2 (decision 4 of #3286): level 2 of `inherit` — each key is a field of the type that is not a `table` or
// `ref`. Both errors are at `inherit.<key>` of the component file, in both locales. `inherit` does not relax
// `required`: the node still gives a required inner field in its `values`.
import { describe, expect, it } from 'vitest';
import { validateLibrary, type LibraryIssue } from '../../src/model/library';
import { fillTemplate } from '../../src/model/messages';
import { templatePtBR } from '../../src/i18n/modelMessagesTemplatesPtBR';

type Raw = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const SPEC_PATH = 'lib.spec.json';
const OUTER = 'components/outer.json';
const RADIO = 'components/radio.json';

const FIELDS: Raw[] = [
  { key: 'state', type: 'enum', options: ['enabled', 'disabled'], default: 'enabled' },
  { key: 'label', type: 'string', required: true },
  { key: 'rows', type: 'table', columns: [{ key: 'k', type: 'string' }] },
  { key: 'link', type: 'ref', accepts: { free: true } },
];

const text = (field: string): Raw => ({
  type: 'text',
  text: { $field: field },
  font: { size: 10, lineHeight: 12 },
});

const component = (id: string, children: Raw[], over: Raw = {}): Raw => ({
  format: 'mapping-component',
  formatVersion: 4,
  id,
  name: id,
  size: { width: 120, height: 40 },
  template: { type: 'frame', layout: { type: 'column' }, children },
  ...over,
});

/** A radio that draws `state` and `label`, with the given `inherit` at the file root; the outer draws it. */
function build(inherit: unknown, nodeValues: Raw | null = { label: 'L' }) {
  const radio = component('radio', [text('state'), text('label')], { inherit });
  const outer = component(
    'outer',
    [{ type: 'component', id: 'radio', ...(nodeValues ? { values: nodeValues } : {}) }],
    { size: { width: 200, height: 80 } },
  );
  const types = [
    {
      id: 'outer',
      name: 'Outer',
      component: OUTER,
      fields: [{ key: 't', type: 'string' }],
    },
    { id: 'radio', name: 'Radio', component: RADIO, fields: FIELDS },
  ];
  const spec = {
    format: 'mapping-spec',
    formatVersion: 15,
    id: 'lib',
    name: 'Lib',
    version: 1,
    layers: [{ id: 'l', name: 'L', color: '#112233', annotationTypes: types }],
  };
  return validateLibrary({
    specPath: SPEC_PATH,
    files: [
      { path: SPEC_PATH, text: JSON.stringify(spec) },
      { path: OUTER, text: JSON.stringify(outer) },
      { path: RADIO, text: JSON.stringify(radio) },
    ],
  });
}

const brief = (i: LibraryIssue) => [i.file, i.path, i.message];
const errorsAt = (report: ReturnType<typeof build>, file = RADIO) =>
  report.errors.filter((e) => e.file === file).map(brief);

describe('inherit: level 2', () => {
  it('a mapping onto a plain field (string, number, enum, date) is valid', () => {
    const report = build({ state: 'state', label: 'name' });
    expect(report.errors).toEqual([]);
  });

  it('a key that is not a field of the type, at inherit.<key>', () => {
    const report = build({ zzz: 'state' });
    expect(errorsAt(report)).toEqual([
      [RADIO, 'inherit.zzz', 'the type "radio" has no field "zzz"'],
    ]);
    expect(report.errors[0]?.code).toBe('library.inheritNoField');
  });

  it('a table field and a ref field cannot inherit, at inherit.<key>', () => {
    const report = build({ rows: 'rows', link: 'link', state: 'state' });
    expect(errorsAt(report)).toEqual([
      [
        RADIO,
        'inherit.rows',
        'the field "rows" is a table or ref field and cannot inherit',
      ],
      [
        RADIO,
        'inherit.link',
        'the field "link" is a table or ref field and cannot inherit',
      ],
    ]);
    expect(report.errors.map((e) => e.code)).toEqual([
      'library.inheritFieldKind',
      'library.inheritFieldKind',
    ]);
  });

  it('the pt-BR templates exist for both codes and fill with the same parameters', () => {
    const report = build({ zzz: 'state', rows: 'rows' });
    for (const issue of report.errors) {
      const template = (templatePtBR as Record<string, string>)[`model.${issue.code}`];
      expect(template).toBeTypeOf('string');
      const filled = fillTemplate(template as string, issue.params ?? {});
      expect(filled).not.toMatch(/\{/);
      expect(filled).not.toBe(issue.message);
    }
  });

  it('does not relax `required`: the node still gives a required inherited field', () => {
    const report = build({ label: 'name' }, null);
    expect(errorsAt(report, OUTER)).toEqual([
      [OUTER, 'template.children[0].values', 'required field missing in values: label'],
    ]);
  });

  it('a library with no `inherit` has no new issue', () => {
    expect(build(undefined).errors).toEqual([]);
  });
});
