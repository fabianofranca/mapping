import type { ReadonlySignal } from '@preact/signals';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { t } from '../../i18n';
import {
  type Catalog,
  type CatalogEntry,
  type CatalogMode,
  type PeopleLookup,
  type Project,
  type Signer,
  catalogSurface,
  clampPlaygroundSize,
  entryHugAxes,
  fittedSize,
  playgroundSizeRange,
  rawMessage,
  type ModelMessage,
} from '../../model';
import { resolveSizingFields } from '../../model/components/sizing';
import { createScratchProject, type ScratchProject } from '../../store/scratchProject';
import { drawnArea } from '../../model/components/drawnArea';
import { messageText } from '../modelMessage';
import { Button, TextField } from '../controls';
import { drawWarningText } from './drawWarnings';
import { PlaygroundFields, usePlaygroundPeople } from './PlaygroundFields';
import { PreviewImage } from './PreviewImage';
import { drawScene, playgroundScene, type PlaygroundScene } from './playgroundScene';
import {
  type CatalogImages,
  type CatalogRenderer,
  packageImageOptions,
} from './renderer';

// Catalog Playground: the type's fields, with the controls of Details, next to the drawing, which is redone at
// every change, at most once per frame. It works on a scratch project (`store/scratchProject.ts`),
// draws like the canvas and goes from `minSize` to four times the `size` (decisions 45 to 52 of #5789).

const MAX_SCALE = 4;

/** What the open session gives the Playground. */
export interface PlaygroundHost {
  /** The people's names for the drawing. */
  readonly people?: ReadonlySignal<PeopleLookup>;
  /** The session's person: the scratch marking's author. */
  readonly author?: () => Signer | null;
}

interface PlaygroundProps extends PlaygroundHost {
  readonly catalog: Catalog;
  readonly entry: CatalogEntry;
  readonly renderer: CatalogRenderer;
  /** Changes when the fonts finish loading: redraws. */
  readonly fontsEpoch?: number;
  /** The specialization and its package images (absent = the placeholder). */
  readonly specId?: string;
  readonly images?: CatalogImages;
  /** The drawing mode, a token selection (absent = the default entry of every axis). */
  readonly mode?: CatalogMode;
  /** The open project, copied into the scratch one (absent or `null` = the home screen). */
  readonly project?: Project | null;
}

interface Drawn {
  /** The image and its logical size (the drawn area), or `null` while there is none. */
  readonly image: {
    readonly url: string;
    readonly width: number;
    readonly height: number;
  } | null;
  readonly warnings: readonly ModelMessage[];
}

/** The `number` field each size axis of the scene lands on (none = fixed, computed, `hug`, `fill`…). */
function sizeTargets({
  entry,
  values,
  instance,
}: PlaygroundScene): Partial<Record<'width' | 'height', string>> {
  const found =
    entry.component === null
      ? {}
      : resolveSizingFields(entry.component, values, instance.tokens);
  return Object.fromEntries(
    Object.entries(found).filter(([, key]) =>
      entry.type.fields.some((f) => f.key === key && f.type === 'number'),
    ),
  );
}

/** The scratch project of one Playground, remade when the open project changes. */
function useScratch(
  catalog: Catalog,
  entry: CatalogEntry,
  project: Project | null,
  author: () => Signer | null,
): ScratchProject | null {
  const [scratch] = useState(() =>
    catalog.spec === null
      ? null
      : createScratchProject({
          spec: catalog.spec,
          entry,
          open: project,
          author,
        }),
  );
  useEffect(() => scratch?.sync(project), [scratch, project]);
  return scratch;
}

export function Playground({
  catalog,
  entry,
  renderer,
  fontsEpoch = 0,
  specId = '',
  images,
  mode,
  project: open = null,
  people: peopleSignal,
  author,
}: PlaygroundProps) {
  const surface = catalogSurface(catalog, mode);
  const component = entry.component;
  // A remote image that finishes loading (or the consent that changes) redraws the preview.
  const imagesEpoch = renderer.imagesEpoch.value + (images?.epoch ?? 0);
  const imageSource = images?.source;
  const known = usePlaygroundPeople(peopleSignal);
  // With nobody in the project, the first sample person also signs the scratch marking.
  const signer = () => {
    const person = known.sampled.peek() ? known.list.peek()[0] : undefined;
    return author?.() ?? (person ? { name: person.name, email: person.email } : null);
  };
  const scratch = useScratch(catalog, entry, open, signer);
  const project = scratch?.project.value;
  const people = known.names.value;
  const scene = useMemo(
    () =>
      scratch === null || project === undefined
        ? null
        : playgroundScene(project, scratch.annotationId, entry, {
            people,
            ...(mode === undefined ? {} : { mode }),
          }),
    [scratch, project, entry, people, mode],
  );
  // Axes the user pinned by typing; the `hug` ones outside this follow the content.
  const [manual, setManual] = useState<{ width?: number; height?: number }>({});
  const hug = useMemo(
    () =>
      scene === null
        ? { width: false, height: false }
        : entryHugAxes(scene.entry, scene.values),
    [scene],
  );
  const autoWidth = hug.width && manual.width === undefined;
  const autoHeight = hug.height && manual.height === undefined;
  const size = useMemo(
    () =>
      scene === null
        ? { width: 1, height: 1 }
        : fittedSize(scene.entry, scene.values, renderer.measure, {
            base: {
              width: manual.width ?? component?.size.width ?? 1,
              height: manual.height ?? component?.size.height ?? 1,
            },
            auto: { width: autoWidth, height: autoHeight },
            maxScale: MAX_SCALE,
            instance: scene.instance,
          }),
    // `fontsEpoch`: the loaded fonts change the text measurement.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [scene, component, manual, autoWidth, autoHeight, renderer, fontsEpoch],
  );
  const [drawn, setDrawn] = useState<Drawn>({ image: null, warnings: [] });

  useEffect(() => {
    if (scene === null) return;
    const frame = requestAnimationFrame(() => {
      try {
        const drawing = drawScene(scene, renderer.measure, size);
        if (drawing === null) {
          setDrawn({ image: null, warnings: [] });
          return;
        }
        const renderWarnings: ModelMessage[] = [];
        const url = renderer.rasterize(drawing.root, {
          ...packageImageOptions(specId, imageSource),
          onWarnings: (found) =>
            renderWarnings.push(...found.map((w) => rawMessage(drawWarningText(w)))),
        });
        const area = drawnArea(drawing.root);
        setDrawn({
          image: {
            url,
            width: Math.max(1, area.width),
            height: Math.max(1, area.height),
          },
          warnings: [...drawing.warnings, ...renderWarnings],
        });
      } catch {
        setDrawn({
          image: null,
          warnings: [rawMessage(t('catalog.playground.drawFailed'))],
        });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [scene, size, renderer, fontsEpoch, imagesEpoch, specId, imageSource]);

  const range = useMemo(
    () => (component === null ? null : playgroundSizeRange(component, MAX_SCALE)),
    [component],
  );

  // The number field each axis lands on with the values drawn: Width and Height, below the list, are the
  // one place for it. A field the size only computes with, or reads in another branch, stays listed.
  const targets = useMemo(() => (scene === null ? {} : sizeTargets(scene)), [scene]);
  const sizeFields = useMemo(() => new Set(Object.values(targets)), [targets]);

  // The page mounts the Playground only for a type with a component (`catalogPageLayout`).
  if (component === null || range === null || scratch === null) return null;

  /** Writes the size into the number field the axis lands on with the values drawn, if it is one. */
  const writeSizeField = (dimension: 'width' | 'height', value: number) => {
    const key = targets[dimension];
    if (key !== undefined) scratch.write(key, value);
  };
  const setDimension = (dimension: 'width' | 'height') => (text: string) => {
    const n = Number(text);
    if (text.trim() === '' || !Number.isFinite(n)) return false;
    const typed = { ...size, [dimension]: n };
    const fixed = clampPlaygroundSize(component, typed, MAX_SCALE)[dimension];
    setManual((current) => ({ ...current, [dimension]: fixed }));
    writeSizeField(dimension, fixed);
    return true;
  };
  const reset = () => {
    scratch.restore(entry);
    setManual({});
  };

  return (
    <div class="catalog-playground">
      <div class="catalog-playground-form">
        <PlaygroundFields
          scratch={scratch}
          catalog={catalog}
          entry={entry}
          people={known}
          hasProject={open !== null}
          sizeFields={sizeFields}
        />
        <div class="catalog-playground-size">
          <TextField
            type="number"
            label={t('catalog.playground.width')}
            value={String(size.width)}
            min={range.min.width}
            max={range.max.width}
            onCommit={setDimension('width')}
          />
          <TextField
            type="number"
            label={t('catalog.playground.height')}
            value={String(size.height)}
            min={range.min.height}
            max={range.max.height}
            onCommit={setDimension('height')}
          />
        </div>
        {(autoWidth || autoHeight) && (
          <p class="muted catalog-playground-auto">
            {[
              autoWidth ? t('catalog.playground.autoWidth') : null,
              autoHeight ? t('catalog.playground.autoHeight') : null,
            ]
              .filter((text) => text !== null)
              .join(' · ')}
          </p>
        )}
        <p class="muted catalog-playground-range">
          {t('catalog.playground.range', {
            minWidth: range.min.width,
            minHeight: range.min.height,
            maxWidth: range.max.width,
            maxHeight: range.max.height,
          })}
        </p>
        <Button size="sm" onClick={reset}>
          {t('catalog.playground.reset')}
        </Button>
      </div>
      <div class="catalog-playground-stage">
        {drawn.image !== null ? (
          <PreviewImage
            url={drawn.image.url}
            width={drawn.image.width}
            height={drawn.image.height}
            title={entry.type.name}
            alt={t('catalog.playground.alt', { name: entry.type.name })}
            surface={surface}
          />
        ) : (
          <div class="catalog-image-frame catalog-image-frame-empty">
            <span class="muted">{t('catalog.playground.drawing')}</span>
          </div>
        )}
        {drawn.warnings.length > 0 && (
          <ul class="catalog-warnings" aria-label={t('catalog.playground.warnings')}>
            {drawn.warnings.map((warning, i) => (
              <li key={i}>{messageText(warning)}</li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
