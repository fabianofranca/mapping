import { t } from '../i18n';
import {
  createPerson,
  createStyle,
  createTag,
  findSpecType,
  type Annotation,
  type AnnotationTypeRef,
  type Person,
  type Project,
  type SpecAnnotationType,
  type TypedValues,
} from '../model';

// The ready examples of the Catalog Playground (decision 51 of #5789): styles, tags and people for what the project does
// not have. They exist in the scratch project only. The ids are fixed, so a remade copy keeps what was tried on them.

const PREFIX = 'sample-';

export const isSample = (id: string): boolean => id.startsWith(PREFIX);

/** The type's example styles of the library; without any, one empty style. */
function withSampleStyles(
  p: Project,
  ref: AnnotationTypeRef,
  type: SpecAnnotationType,
): Project {
  const examples = type.styles?.length
    ? type.styles
    : [{ name: t('catalog.playground.sample.style'), values: {} }];
  // A style holds no tag, so an example's tags are left out.
  const tagKeys = new Set(
    type.fields.flatMap((f) => (f.type === 'tagSet' ? [f.key] : [])),
  );
  const styleValues = (values: object) =>
    Object.fromEntries(
      Object.entries(values).filter(([key]) => !tagKeys.has(key)),
    ) as TypedValues;
  return examples.reduce(
    (next, example, i) =>
      createStyle(next, {
        id: `${PREFIX}style-${i}`,
        type: ref,
        name: example.name,
        values: styleValues(example.values),
      }),
    p,
  );
}

/** Three tags in each tag set the type reads and `own` has no tag in. */
function withSampleTags(
  p: Project,
  type: SpecAnnotationType,
  own: Project | null,
): Project {
  const taken = new Set((own?.tags ?? []).map((tag) => tag.set));
  const sets = new Set(
    type.fields.flatMap((f) => (f.type === 'tagSet' && !taken.has(f.set) ? [f.set] : [])),
  );
  const names = [
    t('catalog.playground.sample.tagOne'),
    t('catalog.playground.sample.tagTwo'),
    t('catalog.playground.sample.tagThree'),
  ];
  let next = p;
  for (const set of sets) {
    names.forEach((name, i) => {
      next = createTag(next, { id: `${PREFIX}tag-${set}-${i}`, set, name });
    });
  }
  return next;
}

/** `p` with the samples of what the open project (`own`) lacks: styles of this type, tags of each set it reads. */
export function withSamples(
  p: Project,
  ref: AnnotationTypeRef,
  own: Project | null,
): Project {
  const type = findSpecType(p, ref)?.type;
  if (type === undefined) return p;
  const styledType = own?.styles?.some(
    (s) => s.type.specId === ref.specId && s.type.typeId === ref.typeId,
  );
  return withSampleTags(styledType ? p : withSampleStyles(p, ref, type), type, own);
}

/** The annotation without the sample style and tags that `p` no longer has (the project got its own). */
export function withoutGoneSamples(annotation: Annotation, p: Project): Annotation {
  const styles = new Set((p.styles ?? []).map((s) => s.id));
  const tags = new Set((p.tags ?? []).map((tag) => tag.id));
  const gone = (id: unknown, kept: ReadonlySet<string>): boolean =>
    typeof id === 'string' && isSample(id) && !kept.has(id);
  const values = Object.fromEntries(
    Object.entries(annotation.values ?? {}).map(([key, value]) => [
      key,
      Array.isArray(value) ? value.filter((item) => !gone(item, tags)) : value,
    ]),
  ) as TypedValues;
  const { style, ...rest } = annotation;
  return {
    ...rest,
    ...(style === undefined || gone(style, styles) ? {} : { style }),
    ...(annotation.values === null ? {} : { values }),
  };
}

/** Two people of nowhere, for a project that has none. */
export function samplePeople(at: string): readonly Person[] {
  return [
    { name: t('catalog.playground.sample.personOne'), email: 'ada@example.org' },
    { name: t('catalog.playground.sample.personTwo'), email: 'sam@example.org' },
  ].map((person) => createPerson({ ...person, id: crypto.randomUUID(), at }));
}
