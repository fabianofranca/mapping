import { t } from '../i18n';
import {
  isChildStep,
  projectIndex,
  type JsonValue,
  type MigrationLoss,
  type CopyFieldWhen,
  type MigrationStepReport,
  type Project,
  type SpecMigrationStep,
  type SpecUpdateImpact,
} from '../model';
import { markingPath } from './labels';
import { specIssueText } from './specIssueText';
import { annotationDisplayName } from './typedText';

/** Losses listed per step; the rest becomes "+N". */
const MAX_LOSSES_PER_STEP = 5;
const MAX_VALUE_CHARS = 40;

type RoleStep = Extract<
  SpecMigrationStep,
  { op: 'rename-role' | 'remove-role' | 'set-role' }
>;

const isRoleStep = (step: SpecMigrationStep): step is RoleStep =>
  step.op === 'rename-role' || step.op === 'remove-role' || step.op === 'set-role';

/** Label of the link's role steps. */
function roleStepLabel(step: RoleStep): string {
  switch (step.op) {
    case 'rename-role':
      return t('spec.impact.op.renameRole', {
        type: step.type,
        from: step.from,
        to: step.to,
      });
    case 'remove-role':
      return t(
        step.mode === 'unlink'
          ? 'spec.impact.op.removeRoleUnlink'
          : 'spec.impact.op.removeRoleClear',
        { type: step.type, role: step.role },
      );
    case 'set-role':
      return step.childType === undefined
        ? t('spec.impact.op.setRole', { type: step.type, role: step.role })
        : t('spec.impact.op.setRoleOf', {
            type: step.type,
            role: step.role,
            child: step.childType,
          });
  }
}

type StepOf<Op extends SpecMigrationStep['op']> = Extract<SpecMigrationStep, { op: Op }>;

type FieldStep = Extract<
  SpecMigrationStep,
  { op: 'rename-field' | 'remove-field' | 'add-field' }
>;

/** Label of the steps that name a field. */
function fieldStepLabel(step: FieldStep): string {
  switch (step.op) {
    case 'rename-field':
      return t('spec.impact.op.renameField', {
        type: step.type,
        from: step.from,
        to: step.to,
      });
    case 'remove-field':
      return t('spec.impact.op.removeField', { type: step.type, field: step.field });
    case 'add-field':
      return t('spec.impact.op.addField', { type: step.type, field: step.field });
  }
}

/** `key = value` pairs of a `copy-field` `when` (a list reads `a | b`). */
function whenText(when: CopyFieldWhen): string {
  return Object.entries(when)
    .map(([key, v]) => `${key} = ${Array.isArray(v) ? v.join(' | ') : String(v)}`)
    .join(', ');
}

function copyFieldLabel(step: Extract<SpecMigrationStep, { op: 'copy-field' }>): string {
  const { type, from, to, when } = step;
  return t(when ? 'spec.impact.op.copyFieldWhen' : 'spec.impact.op.copyField', {
    type,
    from,
    to,
    condition: when ? whenText(when) : '',
  });
}

/** Label of the steps that rename or remove a type. */
function typeStepLabel(step: StepOf<'rename-type' | 'remove-type'>): string {
  if (step.op === 'rename-type') {
    return t('spec.impact.op.renameType', { from: step.from, to: step.to });
  }
  return t(
    step.mode === 'convert'
      ? 'spec.impact.op.removeTypeConvert'
      : 'spec.impact.op.removeTypeDelete',
    { type: step.type },
  );
}

/** Label of the steps that change the values of a field. */
function valueStepLabel(step: StepOf<'map-values' | 'fill-field'>): string {
  if (step.op === 'fill-field') {
    return t('spec.impact.op.fillField', {
      type: step.type,
      field: step.field,
      value: String(step.default),
    });
  }
  return t('spec.impact.op.mapValues', {
    type: step.type,
    field: step.field,
    pairs: Object.entries(step.values)
      .map(([a, b]) => `${a} → ${b}`)
      .join(', '),
  });
}

/** Label of the steps that turn a table into custom columns and section rows. */
function columnStepLabel(
  step: StepOf<
    | 'custom-columns'
    | 'section-rows'
    | 'field-to-marking'
    | 'rows-to-children'
    | 'fields-to-children'
    | 'fields-to-anchor'
  >,
): string {
  if (isChildStep(step)) return childStepLabel(step);
  if (step.op === 'field-to-marking') {
    return t('spec.impact.op.fieldToMarking', {
      type: step.type,
      field: step.field,
      property: step.property,
    });
  }
  if (step.op === 'section-rows') {
    return t('spec.impact.op.sectionRows', {
      type: step.type,
      field: step.field,
      prefix: step.prefix,
    });
  }
  return t('spec.impact.op.customColumns', {
    type: step.type,
    field: step.field,
    columns: step.columns.map((c) => (typeof c === 'string' ? c : c.key)).join(', '),
  });
}

/** Label of the steps that create child markings. */
function childStepLabel(
  step: StepOf<'rows-to-children' | 'fields-to-children' | 'fields-to-anchor'>,
): string {
  if (step.op === 'rows-to-children') {
    return t('spec.impact.op.rowsToChildren', {
      type: step.type,
      field: step.field,
      child: step.childType,
    });
  }
  if (step.op === 'fields-to-children') {
    return t('spec.impact.op.fieldsToChildren', {
      type: step.type,
      child: step.childType,
      count: step.groups.length,
    });
  }
  return t('spec.impact.op.fieldsToAnchor', {
    type: step.type,
    child: step.childType,
    fields: Object.keys(step.fields).join(', '),
  });
}

/** Readable label of a declared migration step. */
export function stepLabel(step: SpecMigrationStep): string {
  if (isRoleStep(step)) return roleStepLabel(step);
  switch (step.op) {
    case 'rename-type':
    case 'remove-type':
      return typeStepLabel(step);
    case 'rename-field':
    case 'remove-field':
    case 'add-field':
      return fieldStepLabel(step);
    case 'map-values':
    case 'fill-field':
      return valueStepLabel(step);
    case 'copy-field':
      return copyFieldLabel(step);
    default:
      return columnStepLabel(step);
  }
}

function shortValue(value: JsonValue | undefined): string {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return text.length > MAX_VALUE_CHARS ? `${text.slice(0, MAX_VALUE_CHARS)}…` : text;
}

/** Counts of a step ("3 annotations, 5 values"), or the notice that nothing changes. */
function stepCounts(report: MigrationStepReport): string {
  const parts: string[] = [];
  if (report.annotations > 0)
    parts.push(t('spec.impact.annotations', { count: report.annotations }));
  if (report.values > 0) parts.push(t('spec.impact.values', { count: report.values }));
  if (report.converted > 0)
    parts.push(t('spec.impact.converted', { count: report.converted }));
  if (report.deleted > 0) parts.push(t('spec.impact.deleted', { count: report.deleted }));
  if (report.refs > 0) parts.push(t('spec.impact.refs', { count: report.refs }));
  if (report.markings > 0)
    parts.push(t('spec.impact.markings', { count: report.markings }));
  if (report.unlinked > 0)
    parts.push(t('spec.impact.unlinked', { count: report.unlinked }));
  return parts.length > 0 ? parts.join(', ') : t('spec.impact.nothing');
}

/** "Marking › Annotation" of the loss's annotation, with the labels the rest of the UI uses. */
function lossTarget(project: Project, loss: MigrationLoss): string {
  const index = projectIndex(project);
  if (loss.styleId !== undefined) {
    const name = index.styles.get(loss.styleId)?.name ?? loss.styleId;
    return t('spec.impact.lossStyle', { name });
  }
  const annotation = index.annotations.get(loss.annotationId);
  const marking = index.markings.get(loss.markingId);
  const name = annotation
    ? annotationDisplayName(project, annotation)
    : loss.annotationId;
  return marking
    ? t('spec.impact.lossTarget', { marking: markingPath(project, marking), name })
    : name;
}

function lossText(project: Project, loss: MigrationLoss): string {
  const target = lossTarget(project, loss);
  if (loss.reason === 'removed-type') {
    return t('spec.impact.lossDeleted', { target });
  }
  if (loss.reason === 'cleared-role' || loss.reason === 'unlinked') {
    return t(
      loss.reason === 'unlinked'
        ? 'spec.impact.lossUnlinked'
        : 'spec.impact.lossClearedRole',
      { target, role: loss.role ?? '' },
    );
  }
  return t(
    loss.reason === 'removed-field'
      ? 'spec.impact.lossRemovedField'
      : loss.reason === 'replaced-value'
        ? 'spec.impact.lossReplaced'
        : 'spec.impact.lossOverwritten',
    { target, field: loss.field ?? '', value: shortValue(loss.value) },
  );
}

/**
 * Impact of a specialization update: additive (one line), with migration (steps,
 * counts, highlighted losses and pending items) or refused (what is left to migrate).
 */
export function UpdateImpact({
  project,
  impact,
  current,
  next,
}: {
  readonly project: Project;
  readonly impact: SpecUpdateImpact;
  readonly current: number;
  readonly next: number;
}) {
  const lostAnnotations = impact.losses.filter((l) => l.reason === 'removed-type').length;
  const lostLinks = impact.losses.filter((l) => l.reason === 'unlinked').length;
  const lostValues = impact.losses.length - lostAnnotations - lostLinks;
  const additive = impact.additive && impact.steps.length === 0;
  return (
    <>
      <p>{t('spec.updateMessage', { current, next })}</p>
      {additive && <p>{t('spec.impact.additive')}</p>}
      {impact.addedLayers.length > 0 && (
        <p>
          {t('spec.updateAdded', {
            names: impact.addedLayers.map((l) => l.name).join(', '),
          })}
        </p>
      )}
      {impact.freedLayers.length > 0 && (
        <p>
          {t('spec.updateFreed', {
            names: impact.freedLayers.map((l) => l.name).join(', '),
          })}
        </p>
      )}
      {!additive &&
        impact.addedLayers.length === 0 &&
        impact.freedLayers.length === 0 && <p>{t('spec.updateNoLayerChange')}</p>}
      {impact.skipped.length > 0 && (
        <p class="muted">
          {t('spec.impact.skipped', {
            ranges: impact.skipped.map((r) => `${r.from} → ${r.to}`).join(', '),
          })}
        </p>
      )}
      {impact.refused && (
        <div class="notice notice-error" role="alert">
          <p>{t('spec.impact.refused')}</p>
          <ul>
            {impact.missingMigrations.map((m, i) => (
              <li key={i} class="wrap-anywhere">
                {specIssueText({
                  code: m.messageCode,
                  params: m.messageParams,
                  message: m.message,
                })}
              </li>
            ))}
          </ul>
        </div>
      )}
      {!impact.refused && impact.steps.length > 0 && (
        <>
          <p>
            <strong>{t('spec.impact.stepsTitle')}</strong>
          </p>
          <ol class="spec-impact-steps">
            {impact.steps.map((report) => (
              <li key={`${report.from}-${report.index}`}>
                <div>{stepLabel(report.step)}</div>
                <small class="muted">{stepCounts(report)}</small>
                {report.losses.length > 0 && (
                  <ul>
                    {report.losses.slice(0, MAX_LOSSES_PER_STEP).map((loss, i) => (
                      <li key={i} class="wrap-anywhere">
                        {lossText(project, loss)}
                      </li>
                    ))}
                    {report.losses.length > MAX_LOSSES_PER_STEP && (
                      <li>
                        {t('spec.impact.lossMore', {
                          count: report.losses.length - MAX_LOSSES_PER_STEP,
                        })}
                      </li>
                    )}
                  </ul>
                )}
              </li>
            ))}
          </ol>
        </>
      )}
      {!impact.refused && impact.losses.length > 0 && (
        <p class="notice notice-error" role="alert">
          {t(lostLinks > 0 ? 'spec.impact.lossTotalLinks' : 'spec.impact.lossTotal', {
            values: lostValues,
            annotations: lostAnnotations,
            links: lostLinks,
          })}
        </p>
      )}
      {!impact.refused && impact.pending.length > 0 && (
        <p>{t('spec.impact.pending', { count: impact.pending.length })}</p>
      )}
      {!additive &&
        !impact.refused &&
        impact.losses.length === 0 &&
        impact.steps.length === 0 && <p class="muted">{t('spec.updateKeep')}</p>}
      {impact.brokenRefs > 0 && (
        <p class="notice notice-error">
          {t('spec.updateBroken', { count: impact.brokenRefs })}
        </p>
      )}
    </>
  );
}
