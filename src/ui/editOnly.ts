import { t } from '../i18n';

/**
 * The hint of an Edit-only control that View blocks (stage #3181, decision 21): only when View is
 * the reason, not a locked or read-only project (those keep their own text).
 */
export function editOnlyTitle(editOnly: boolean, readOnly: boolean): string | undefined {
  return editOnly && !readOnly ? t('editor.editOnly') : undefined;
}
