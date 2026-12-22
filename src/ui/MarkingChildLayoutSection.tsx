import { useState } from 'preact/hooks';
import { t, type TranslationKey } from '../i18n';
import {
  slotFlows,
  type ChildAlign,
  type ChildLayoutPatch,
  type Marking,
  type Project,
  type SlotFlow,
} from '../model';
import type { ActionResult } from '../store/history';
import { Segmented, TextField } from './controls';
import { useChangedOnly } from './DetailsExtension';
import { Section } from './DetailsSection';
import { useEditor } from './EditorContext';
import { markingErrorMessage } from './labels';
import { usePrincipalOnly } from './PerspectivesSection';
import { Property, PropertyGrid } from './PropertyGrid';

// "In the parent" section of the Details (stage #5491, A1, decision 19): the child's own layout in its parent's
// slot (Align, Justify, Weight, Span). Only a materialized child of a laid-out slot shows it, and each field only
// where the slot's layout reads it; what is stored on any other marking is kept and ignored.

type FieldId = 'align' | 'justify' | 'weight' | 'span';

/** The fields the slot's layout reads (decision 19): Weight on a line, Span on a grid, Align and Justify as listed. */
export function childLayoutFields(type: SlotFlow['type']): readonly FieldId[] {
  switch (type) {
    case 'row':
    case 'column':
      return ['align', 'weight'];
    case 'grid':
      return ['align', 'justify', 'span'];
    case 'none':
      return ['align', 'justify'];
  }
}

const ALIGNS: readonly ChildAlign[] = ['start', 'center', 'end', 'stretch'];
const ALIGN_LABELS: Readonly<Record<ChildAlign, TranslationKey>> = {
  start: 'childLayout.alignStart',
  center: 'childLayout.alignCenter',
  end: 'childLayout.alignEnd',
  stretch: 'childLayout.alignStretch',
};
const DEFAULT_ITEM = 'default';

interface FieldProps {
  readonly marking: Marking;
  readonly disabled: boolean;
  readonly save: (patch: ChildLayoutPatch) => boolean;
  readonly fail: (message: string) => void;
}

function AlignField({
  field,
  marking,
  disabled,
  save,
}: FieldProps & { readonly field: 'align' | 'justify' }) {
  const label = t(field === 'align' ? 'childLayout.align' : 'childLayout.justify');
  return (
    <Property
      label={label}
      hint={t(field === 'align' ? 'childLayout.alignHint' : 'childLayout.justifyHint')}
    >
      <Segmented
        label={label}
        disabled={disabled}
        value={marking[field] ?? DEFAULT_ITEM}
        items={[
          { id: DEFAULT_ITEM, label: t('childLayout.default') },
          ...ALIGNS.map((id) => ({ id, label: t(ALIGN_LABELS[id]) })),
        ]}
        onSelect={(id) => save({ [field]: id === DEFAULT_ITEM ? null : id })}
      />
    </Property>
  );
}

function NumberField({
  field,
  marking,
  disabled,
  save,
  fail,
}: FieldProps & { readonly field: 'weight' | 'span' }) {
  const label = t(field === 'weight' ? 'childLayout.weight' : 'childLayout.span');
  const commit = (text: string): boolean => {
    const trimmed = text.trim();
    if (trimmed === '') return save({ [field]: null });
    const value = Number(trimmed);
    const valid =
      Number.isFinite(value) &&
      value > 0 &&
      (field === 'weight' || Number.isInteger(value));
    if (!valid) {
      fail(t(field === 'weight' ? 'childLayout.error.weight' : 'childLayout.error.span'));
      return false;
    }
    return save({ [field]: value });
  };
  return (
    <Property
      label={label}
      hint={t(field === 'weight' ? 'childLayout.weightHint' : 'childLayout.spanHint')}
    >
      <TextField
        size="sm"
        type="number"
        inputMode="decimal"
        step={field === 'weight' ? 'any' : 1}
        min={field === 'weight' ? undefined : 1}
        aria-label={label}
        placeholder={t('childLayout.default')}
        disabled={disabled}
        value={marking[field] === undefined ? '' : String(marking[field])}
        onCommit={commit}
      />
    </Property>
  );
}

const FIELD_LABELS: Readonly<Record<FieldId, TranslationKey>> = {
  align: 'childLayout.align',
  justify: 'childLayout.justify',
  weight: 'childLayout.weight',
  span: 'childLayout.span',
};

function valueLabel(field: FieldId, marking: Marking): string {
  const value = marking[field];
  return typeof value === 'string' ? t(ALIGN_LABELS[value]) : String(value);
}

function summaryOf(marking: Marking, fields: readonly FieldId[]): string {
  const parts = fields.flatMap((field) =>
    marking[field] === undefined
      ? []
      : [`${t(FIELD_LABELS[field])} ${valueLabel(field, marking)}`],
  );
  return parts.length === 0 ? t('childLayout.default') : parts.join(', ');
}

interface MarkingChildLayoutSectionProps {
  readonly project: Project;
  readonly marking: Marking;
  readonly readOnly: boolean;
}

export function MarkingChildLayoutSection({
  project,
  marking,
  readOnly,
}: MarkingChildLayoutSectionProps) {
  const { actions, derived } = useEditor();
  const principalOnly = usePrincipalOnly('child-layout');
  const [error, setError] = useState<string | null>(null);
  const only = useChangedOnly();
  if (marking.parentId === null) return null;
  const flow = slotFlows(project, derived.catalog.value, marking.parentId).get(
    marking.slot ?? '',
  );
  if (flow === undefined) return null;
  const fields = childLayoutFields(flow.type);
  const listed = fields.filter((field) => only.field(marking.id, field));
  const disabled = readOnly || principalOnly;
  const save = (patch: ChildLayoutPatch): boolean => {
    const result: ActionResult = actions.setChildLayout(marking.id, patch);
    setError(result.ok ? null : markingErrorMessage(result.error));
    return result.ok;
  };
  const props = { marking, disabled, save, fail: setError };
  return (
    <Section
      section={{ kind: 'childLayout' }}
      title={t('childLayout.section')}
      summary={summaryOf(marking, fields)}
    >
      <PropertyGrid>
        {listed.map((field) =>
          field === 'weight' || field === 'span' ? (
            <NumberField key={field} field={field} {...props} />
          ) : (
            <AlignField key={field} field={field} {...props} />
          ),
        )}
      </PropertyGrid>
      {error && (
        <p class="field-error" role="alert">
          {error}
        </p>
      )}
    </Section>
  );
}
