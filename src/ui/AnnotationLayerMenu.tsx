import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { t } from '../i18n';
import {
  annotationsOf,
  nextLayerColor,
  projectIndex,
  type Layer,
  type Project,
} from '../model';
import { Button, IconButton, TextField } from './controls';
import { useEditor } from './EditorContext';
import { LayerPalette } from './LayerPalette';
import { Popover } from './Popover';

interface AnnotationLayerMenuProps {
  readonly project: Project;
  /** The marking or arrow that receives the annotation. */
  readonly ownerId: string;
  readonly readOnly: boolean;
  /** `plus`: the Annotations header's icon; `button`: the "Add annotation…" of an empty owner. */
  readonly variant: 'plus' | 'button';
  /** A layer was chosen: the caller creates the annotation (a free layer) or opens the type step. */
  readonly onChoose: (layer: Layer) => void;
  /** "New layer…" was confirmed: the caller creates the layer and its annotation. */
  readonly onCreate: (name: string, color: string) => void;
}

interface LayerGroup {
  readonly key: string;
  readonly label: string;
  readonly layers: readonly Layer[];
}

/** "Free" first, then one group per specialization by name, each with its layers in project order. */
export function layerGroups(project: Project): LayerGroup[] {
  const free = project.layers.filter((l) => l.spec === null);
  const bySpec = new Map<string, Layer[]>();
  for (const layer of project.layers) {
    if (layer.spec === null) continue;
    bySpec.set(layer.spec.specId, [...(bySpec.get(layer.spec.specId) ?? []), layer]);
  }
  const index = projectIndex(project);
  const specs = [...bySpec].map(([id, layers]) => ({
    key: id,
    label: index.specializations.get(id)?.spec?.name ?? id,
    layers,
  }));
  specs.sort((a, b) => a.label.localeCompare(b.label));
  const groups: LayerGroup[] = [];
  if (free.length > 0) {
    groups.push({ key: 'free', label: t('annotation.groupFree'), layers: free });
  }
  return [...groups, ...specs];
}

function LayerList({
  project,
  ownerId,
  onChoose,
  onNew,
  close,
}: {
  readonly project: Project;
  readonly ownerId: string;
  readonly onChoose: (layer: Layer) => void;
  readonly onNew: () => void;
  readonly close: () => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  // Back from the form, the list gets focus again (the form's field left with it).
  useLayoutEffect(() => {
    root.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
  }, []);
  return (
    <div class="menu-items" ref={root}>
      {layerGroups(project).map((group) => (
        <div
          key={group.key}
          class="menu-items-group"
          role="group"
          aria-label={group.label}
        >
          <span class="menu-heading" aria-hidden="true">
            {group.label}
          </span>
          {group.layers.map((layer) => {
            const has = annotationsOf(project, ownerId, layer.id).length;
            return (
              <Button
                key={layer.id}
                role="menuitem"
                style={{ '--layer-color': layer.color }}
                onClick={() => {
                  close();
                  onChoose(layer);
                }}
              >
                <span class="layer-dot" aria-hidden="true" />
                {layer.name}
                {has > 0 && (
                  <span class="menu-note">
                    {t('annotation.layerHas', { count: has })}
                  </span>
                )}
              </Button>
            );
          })}
        </div>
      ))}
      <div class="menu-items-group">
        <Button role="menuitem" onClick={onNew}>
          {t('layer.newInMenu')}
        </Button>
      </div>
    </div>
  );
}

/** The "New layer…" form: name, color dot with its palette, Create (or Enter). Esc goes back to the list. */
function NewLayerForm({
  project,
  onCreate,
  onBack,
  close,
}: {
  readonly project: Project;
  readonly onCreate: (name: string, color: string) => void;
  readonly onBack: () => void;
  readonly close: () => void;
}) {
  const [name, setName] = useState('');
  const [color, setColor] = useState(() => nextLayerColor(project));
  const [palette, setPalette] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => input.current?.focus({ preventScroll: true }), []);
  const ready = name.trim() !== '';
  const submit = () => {
    if (!ready) return;
    close();
    onCreate(name.trim(), color);
  };
  return (
    <div
      class="new-layer-form"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onBack();
        } else if (e.key === 'Enter' && e.target === input.current) {
          // Only the name field: Enter on the color dot, a swatch or Create keeps its own action.
          e.preventDefault();
          submit();
        }
      }}
    >
      <div class="new-layer-row" style={{ '--layer-color': color }}>
        <button
          type="button"
          class="layer-swatch"
          data-color={color}
          aria-label={t('layer.newColor')}
          aria-expanded={palette}
          onClick={() => setPalette(!palette)}
        >
          <span class="layer-dot" aria-hidden="true" />
        </button>
        <TextField
          size="sm"
          aria-label={t('layer.name')}
          value={name}
          inputRef={input}
          onInput={(e) => setName(e.currentTarget.value)}
        />
        <Button variant="primary" size="sm" disabled={!ready} onClick={submit}>
          {t('common.create')}
        </Button>
      </div>
      {palette && (
        <LayerPalette
          color={color}
          label={t('layer.newColor')}
          onPick={setColor}
          onDone={() => setPalette(false)}
        />
      )}
    </div>
  );
}

function MenuBody(props: AnnotationLayerMenuProps & { readonly close: () => void }) {
  const [form, setForm] = useState(false);
  if (form) {
    return (
      <NewLayerForm
        project={props.project}
        onCreate={props.onCreate}
        onBack={() => setForm(false)}
        close={props.close}
      />
    );
  }
  return (
    <LayerList
      project={props.project}
      ownerId={props.ownerId}
      onChoose={props.onChoose}
      onNew={() => setForm(true)}
      close={props.close}
    />
  );
}

/**
 * The "+" of the Annotations section (and the "Add annotation…" of an empty owner): the layers
 * grouped by origin, with "has N", and "New layer…" (stage #3180, decisions 9 and 10).
 */
export function AnnotationLayerMenu(props: AnnotationLayerMenuProps) {
  const { store } = useEditor();
  const disabled = props.readOnly || store.reviewing.value;
  const label = t(props.variant === 'plus' ? 'annotation.addMenu' : 'annotation.addNone');
  return (
    <Popover
      class="annotation-layer-menu"
      role="menu"
      align={props.variant === 'plus' ? 'end' : 'start'}
      label={label}
      trigger={({ open, toggle }): ComponentChildren =>
        props.variant === 'plus' ? (
          <IconButton
            icon="plus"
            label={label}
            aria-haspopup="menu"
            aria-expanded={open}
            disabled={disabled}
            onClick={toggle}
          />
        ) : (
          <Button
            aria-haspopup="menu"
            aria-expanded={open}
            disabled={disabled}
            onClick={toggle}
          >
            {label}
          </Button>
        )
      }
    >
      {(close) => <MenuBody {...props} close={close} />}
    </Popover>
  );
}
