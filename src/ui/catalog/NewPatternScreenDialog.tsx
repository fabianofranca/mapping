import { useState } from 'preact/hooks';
import { t } from '../../i18n';
import {
  MAX_CONTAINER_SIZE,
  appliesInAllows,
  type CatalogPattern,
  type Spec,
} from '../../model';
import type { Project } from '../../model';
import type { NewPatternScreenArgs } from '../../store/project';
import {
  CUSTOM_PRESET,
  DEFAULT_CONTAINER_BACKGROUND,
  parseContainerSide,
  presetColor,
  presetGroups,
  type ContainerPreset,
} from '../containerForm';
import { Button, Choice, Select, TextField } from '../controls';
import { Dialog } from '../Dialog';

// "New screen from a pattern" (stage #3658, A4, decision 19): the size (the library's ready-made ones, those whose
// classes the pattern applies in first, then the others, then Custom), the "Also create the states" checkbox and
// Create. The dialog keeps no project state: Create hands what was chosen to `onCreate` (the store action), and a
// problem it returns shows here while the dialog stays open.

/** What `onCreate` answers: done, or the text of the problem to show. */
export type NewScreenOutcome =
  { readonly ok: true } | { readonly ok: false; readonly message: string };

export interface NewPatternScreenDialogProps {
  readonly pattern: CatalogPattern;
  readonly specId: string;
  readonly spec: Spec | null;
  readonly project: Project | null;
  readonly onCreate: (args: NewPatternScreenArgs) => NewScreenOutcome;
  readonly onClose: () => void;
}

const DEFAULT_WIDTH = 360;
const DEFAULT_HEIGHT = 800;

/** The library's ready-made sizes: those the pattern applies in first, then the others (each group keeps its order). */
export function orderedPresets(
  pattern: CatalogPattern,
  specId: string,
  spec: Spec | null,
): ContainerPreset[] {
  const presets = presetGroups([{ id: specId, spec }]).flatMap((g) => g.presets);
  const fits = (p: ContainerPreset) =>
    appliesInAllows(pattern.pattern.appliesIn, p.classes);
  return [...presets.filter(fits), ...presets.filter((p) => !fits(p))];
}

/** "Also create the states (n)": only a pattern with states has it. */
function StatesChoice({
  count,
  checked,
  onChange,
}: {
  readonly count: number;
  readonly checked: boolean;
  readonly onChange: (checked: boolean) => void;
}) {
  if (count === 0) return null;
  return (
    <Choice
      checked={checked}
      onChange={(e) => onChange(e.currentTarget.checked)}
      label={t('catalog.pattern.newScreen.states', { count })}
    />
  );
}

function FormError({ message }: { readonly message: string | null }) {
  if (message === null) return null;
  return (
    <p class="field-error" role="alert">
      {message}
    </p>
  );
}

/** The action's arguments for the chosen size: a ready-made one brings its color and classes, Custom white and none. */
function screenArgs(
  pattern: CatalogPattern,
  specId: string,
  project: Project | null,
  chosen: ContainerPreset | undefined,
  size: { readonly width: number; readonly height: number },
  states: boolean,
): NewPatternScreenArgs {
  return {
    pattern,
    specId,
    ...size,
    background:
      chosen === undefined ? DEFAULT_CONTAINER_BACKGROUND : presetColor(project, chosen),
    ...(chosen?.classes === undefined ? {} : { classes: chosen.classes }),
    states: states && (pattern.file?.states.length ?? 0) > 0,
  };
}

export function NewPatternScreenDialog({
  pattern,
  specId,
  spec,
  project,
  onCreate,
  onClose,
}: NewPatternScreenDialogProps) {
  const presets = orderedPresets(pattern, specId, spec);
  const first = presets[0];
  const stateCount = pattern.file?.states.length ?? 0;
  const [preset, setPreset] = useState(first?.id ?? CUSTOM_PRESET);
  const [width, setWidth] = useState(String(first?.width ?? DEFAULT_WIDTH));
  const [height, setHeight] = useState(String(first?.height ?? DEFAULT_HEIGHT));
  const [states, setStates] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [invalidSize, setInvalidSize] = useState(false);
  const chosen = presets.find((p) => p.id === preset);

  const choose = (id: string) => {
    setPreset(id);
    const next = presets.find((p) => p.id === id);
    if (next === undefined) return;
    setWidth(String(next.width));
    setHeight(String(next.height));
  };

  const submit = (e: Event) => {
    e.preventDefault();
    const w = parseContainerSide(width);
    const h = parseContainerSide(height);
    if (w === null || h === null) {
      setInvalidSize(true);
      setError(t('container.error.size', { max: MAX_CONTAINER_SIZE }));
      return;
    }
    const outcome = onCreate(
      screenArgs(pattern, specId, project, chosen, { width: w, height: h }, states),
    );
    if (outcome.ok) return onClose();
    setInvalidSize(false);
    setError(outcome.message);
  };

  return (
    <Dialog
      title={t('catalog.pattern.newScreen.title')}
      onCancel={onClose}
      actions={
        <>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" form="pattern-screen-form" variant="primary">
            {t('catalog.pattern.newScreen.create')}
          </Button>
        </>
      }
    >
      <form id="pattern-screen-form" class="container-form" noValidate onSubmit={submit}>
        <p class="muted">
          {t('catalog.pattern.newScreen.intro', { name: pattern.pattern.name })}
        </p>
        <Select
          label={t('container.preset')}
          value={preset}
          onChange={(e) => choose(e.currentTarget.value)}
        >
          {presets.map((p) => (
            <option key={p.id} value={p.id}>
              {`${p.name} · ${t('library.typeSize', { width: p.width, height: p.height })}`}
            </option>
          ))}
          <option value={CUSTOM_PRESET}>{t('container.preset.custom')}</option>
        </Select>
        <div class="container-size">
          <TextField
            label={t('container.width')}
            type="number"
            inputMode="numeric"
            min={1}
            step={1}
            value={width}
            invalid={invalidSize}
            onInput={(e) => {
              setPreset(CUSTOM_PRESET);
              setWidth(e.currentTarget.value);
            }}
          />
          <TextField
            label={t('container.height')}
            type="number"
            inputMode="numeric"
            min={1}
            step={1}
            value={height}
            invalid={invalidSize}
            onInput={(e) => {
              setPreset(CUSTOM_PRESET);
              setHeight(e.currentTarget.value);
            }}
          />
        </div>
        <StatesChoice count={stateCount} checked={states} onChange={setStates} />
        <FormError message={error} />
      </form>
    </Dialog>
  );
}
