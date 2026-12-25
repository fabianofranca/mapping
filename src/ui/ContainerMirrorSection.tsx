import { useId } from 'preact/hooks';
import { t } from '../i18n';
import { mirrorsOf, projectIndex, type Project, type ProjectContainer } from '../model';
import { Button, Select } from './controls';
import { Section } from './DetailsSection';
import { useEditor, type EditorContextValue } from './EditorContext';
import { imageLabel } from './labels';
import { navigateTo } from './pageNavigation';
import { Property } from './PropertyGrid';

// "Mirror" section of the container Details (stage #5513, decision 13): a mirror says what it repeats and goes
// there; an original lists its mirrors. Only navigation, so read-only keeps it.

/** The container's page name when it is not the one of `from`. */
function onOtherPage(p: Project, from: ProjectContainer, to: ProjectContainer): string {
  const name = to.name ?? mirrorName(p, to);
  const page = projectIndex(p).pages.get(to.pageId);
  return page === undefined || to.pageId === from.pageId
    ? name
    : t('variants.onPage', { name, page: page.name });
}

/** A mirror without a name is called after its original, as on the canvas; the rest by `imageLabel`. */
function mirrorName(p: Project, c: ProjectContainer): string {
  const original = projectIndex(p).containers.get(c.mirrorOf ?? '');
  return original === undefined
    ? imageLabel(c)
    : t('canvas.mirrorTitle', { name: imageLabel(original) });
}

/** Opens the container's page if needed, selects it and frames it. */
function goTo(editor: EditorContextValue, id: string): void {
  navigateTo(editor, { kind: 'container', id }, () => {
    editor.ui.selection.value = { kind: 'image', id };
  });
}

function OriginalLink({
  project,
  image,
  original,
}: {
  readonly project: Project;
  readonly image: ProjectContainer;
  readonly original: ProjectContainer;
}) {
  const editor = useEditor();
  return (
    <>
      <span class="props-text">
        {t('mirror.of', { name: onOtherPage(project, image, original) })}
      </span>
      <div class="row">
        <Button onClick={() => goTo(editor, original.id)}>
          {t('mirror.goToOriginal')}
        </Button>
      </div>
    </>
  );
}

function MirrorList({
  project,
  image,
  mirrors,
}: {
  readonly project: Project;
  readonly image: ProjectContainer;
  readonly mirrors: readonly ProjectContainer[];
}) {
  const editor = useEditor();
  return (
    <>
      <span class="muted">{t('mirror.list')}</span>
      <ul class="variants-list">
        {mirrors.map((m) => (
          <li key={m.id}>
            <Button
              class="variants-row"
              variant="ghost"
              onClick={() => goTo(editor, m.id)}
            >
              <span class="variants-row-text">{onOtherPage(project, image, m)}</span>
            </Button>
          </li>
        ))}
      </ul>
    </>
  );
}

export function ContainerMirrorSection({
  project,
  image,
}: {
  readonly project: Project;
  readonly image: ProjectContainer;
}) {
  const original = projectIndex(project).containers.get(image.mirrorOf ?? '');
  const mirrors = mirrorsOf(project, image.id);
  if (original === undefined && mirrors.length === 0) return null;
  return (
    // A collapse key of its own without a new section kind: no field group id can be "mirror".
    <Section section={{ kind: 'fieldGroup', id: 'mirror' }} title={t('mirror.section')}>
      <div class="variants-section">
        {original ? (
          <OriginalLink project={project} image={image} original={original} />
        ) : (
          <MirrorList project={project} image={image} mirrors={mirrors} />
        )}
      </div>
    </Section>
  );
}

/** A setting a mirror takes from its original (decision 13): the field reads so and is disabled. */
export function FollowsOriginalField({ label }: { readonly label: string }) {
  const id = useId();
  return (
    <Property label={label} for={id}>
      <Select id={id} size="sm" value="" disabled>
        <option value="">{t('mirror.followsOriginal')}</option>
      </Select>
    </Property>
  );
}
