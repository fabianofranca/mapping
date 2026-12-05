import { useRef, useState } from 'preact/hooks';
import { t } from '../i18n';
import type { Project, ProjectIconPack } from '../model';
import {
  convertSvgFiles,
  type SvgFileError,
  type SvgSource,
} from '../store/iconPackActions';
import { Button, IconButton, TextField } from './controls';
import { Dialog } from './Dialog';
import { useEditor } from './EditorContext';
import { messageText } from './modelMessage';

// The Icons tab of the configuration window (stage #4147, TS8, decisions 14 and 31): the project's icon packs (the same
// in every window). A pack is created or grown from SVG files, converted in the browser by `svgToIcon`; a file that
// fails is listed with its reason and the others still go in. Each action is one undo entry.

interface IconPacksPaneProps {
  readonly project: Project;
  readonly readOnly: boolean;
}

/** The text of a file, or why it could not be read. */
function readSource(file: File): Promise<SvgSource> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ file: file.name, text: String(reader.result ?? '') });
    reader.onerror = () =>
      resolve({ file: file.name, text: null, problem: 'could not be read' });
    reader.readAsText(file);
  });
}

/** One file's error in the interface language. */
function errorText(error: SvgFileError): string {
  const message = error.problems?.map(messageText).join('; ') ?? error.message;
  return t('iconWin.errorLine', { file: error.file, message });
}

export function IconPacksPane({ project, readOnly }: IconPacksPaneProps) {
  const { actions } = useEditor();
  const [name, setName] = useState('');
  const [errors, setErrors] = useState<readonly SvgFileError[]>([]);
  const [removing, setRemoving] = useState<ProjectIconPack | null>(null);
  const newInput = useRef<HTMLInputElement>(null);
  const packs = project.iconPacks ?? [];

  const importInto = async (files: FileList | null, pack: ProjectIconPack | null) => {
    if (files === null || files.length === 0) return;
    const sources = await Promise.all([...files].map(readSource));
    const known = pack?.icons?.viewBox;
    const result = convertSvgFiles(sources, known === undefined ? undefined : known);
    setErrors(result.errors);
    if (result.set === null) return;
    if (pack === null) {
      if (actions.createIconPack(name, result.set).ok) setName('');
    } else {
      actions.addIconPackIcons(pack.id, result.set);
    }
  };

  return (
    <div class="icon-packs">
      <p class="muted">{t('iconWin.hint')}</p>
      <div class="icon-pack-new">
        <TextField
          label={t('iconWin.newName')}
          size="sm"
          value={name}
          disabled={readOnly}
          onInput={(e) => setName(e.currentTarget.value)}
        />
        <Button
          disabled={readOnly || name.trim() === ''}
          title={name.trim() === '' ? t('iconWin.nameFirst') : undefined}
          onClick={() => newInput.current?.click()}
        >
          {t('iconWin.importNew')}
        </Button>
        <input
          ref={newInput}
          type="file"
          accept=".svg,image/svg+xml"
          multiple
          hidden
          aria-label={t('iconWin.importNew')}
          onChange={(e) => {
            const input = e.currentTarget;
            const { files } = input;
            void importInto(files, null).then(() => {
              input.value = '';
            });
          }}
        />
      </div>
      {errors.length > 0 && (
        <div class="notice notice-error" role="alert">
          <p>{t('iconWin.errors')}</p>
          <ul>
            {errors.map((error) => (
              <li key={error.file} class="wrap-anywhere">
                {errorText(error)}
              </li>
            ))}
          </ul>
        </div>
      )}
      {packs.length === 0 && <p class="muted">{t('iconWin.empty')}</p>}
      {packs.map((pack) => (
        <PackCard
          key={pack.id}
          pack={pack}
          readOnly={readOnly}
          onImport={(files) => void importInto(files, pack)}
          onDelete={() => setRemoving(pack)}
        />
      ))}
      {removing !== null && (
        <Dialog
          title={t('iconWin.deleteTitle')}
          alert
          onCancel={() => setRemoving(null)}
          actions={
            <>
              <Button onClick={() => setRemoving(null)}>{t('common.cancel')}</Button>
              <Button
                variant="danger"
                onClick={() => {
                  actions.deleteIconPack(removing.id);
                  setRemoving(null);
                }}
              >
                {t('common.delete')}
              </Button>
            </>
          }
        >
          <p>
            {t('iconWin.deleteBody', {
              name: removing.name,
              count: Object.keys(removing.icons?.icons ?? {}).length,
            })}
          </p>
        </Dialog>
      )}
    </div>
  );
}

interface PackCardProps {
  readonly pack: ProjectIconPack;
  readonly readOnly: boolean;
  readonly onImport: (files: FileList | null) => void;
  readonly onDelete: () => void;
}

/** One pack: its name, the icons (each removable), the add-files button and Delete. */
function PackCard({ pack, readOnly, onImport, onDelete }: PackCardProps) {
  const { actions } = useEditor();
  const input = useRef<HTMLInputElement>(null);
  const names = Object.keys(pack.icons?.icons ?? {});
  return (
    <section class="icon-pack" aria-label={pack.name}>
      <div class="icon-pack-head">
        <TextField
          label={t('iconWin.packName')}
          size="sm"
          value={pack.name}
          disabled={readOnly}
          onCommit={(next) => actions.renameIconPack(pack.id, next).ok}
        />
        <code class="muted">{pack.id}</code>
        <Button disabled={readOnly} onClick={() => input.current?.click()}>
          {t('iconWin.add', { name: pack.name })}
        </Button>
        <input
          ref={input}
          type="file"
          accept=".svg,image/svg+xml"
          multiple
          hidden
          aria-label={t('iconWin.add', { name: pack.name })}
          onChange={(e) => {
            onImport(e.currentTarget.files);
            e.currentTarget.value = '';
          }}
        />
        <Button variant="danger" disabled={readOnly} onClick={onDelete}>
          {t('iconWin.delete')}
        </Button>
      </div>
      <ul class="icon-pack-list" aria-label={t('iconWin.icons', { name: pack.name })}>
        {names.map((icon) => (
          <li key={icon} class="icon-pack-item">
            <code>{`${pack.id}:${icon}`}</code>
            <IconButton
              icon="trash"
              size="sm"
              label={t('iconWin.remove', { name: icon })}
              {...(names.length === 1 ? { tooltip: t('iconWin.removeLast') } : {})}
              disabled={readOnly || names.length === 1}
              onClick={() => actions.removeIconPackIcons(pack.id, [icon])}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}
