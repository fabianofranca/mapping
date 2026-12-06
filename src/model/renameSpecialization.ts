import { fail } from './errors';
import { getSpecialization } from './specLookup';
import type { Project } from './types';

// Changing the id of an applied specialization (stage #3136, MZ5, decision 28: the built-in notes
// library moved from `notas` to `notes`). No migration step changes an id, so the project's
// citations move here, in one pure step, before the version chain runs.

/** The copy's file after the id change: `specs/<from>/<from>.spec.json` → `specs/<to>/<to>.spec.json`. */
function renamedFile(file: string, from: string, to: string): string {
  const dir = `specs/${from}/`;
  if (!file.startsWith(dir)) return file;
  const rest = file.slice(dir.length);
  const name = rest === `${from}.spec.json` ? `${to}.spec.json` : rest;
  return `specs/${to}/${name}`;
}

/**
 * Renames the applied specialization `from` to `to`: its entry (`id`, `file` and the parsed copy's
 * `id`), each layer's `spec.specId` (and its `layerId` when it equals `from`, the library's own
 * layer) and each annotation's and each style's `type.specId`. Annotations of other
 * specializations and free ones keep their identity. `spec-already-applied` if `to` is already
 * applied, `not-found` if `from` is not; nothing changes then.
 */
export function renameSpecialization(p: Project, from: string, to: string): Project {
  const current = getSpecialization(p, from) ?? fail('not-found', from);
  if (from === to) return p;
  if (getSpecialization(p, to)) fail('spec-already-applied', to);
  return {
    ...p,
    specializations: p.specializations.map((s) =>
      s.id !== from
        ? s
        : {
            ...s,
            id: to,
            file: renamedFile(current.file, from, to),
            spec: s.spec === null ? null : { ...s.spec, id: to },
          },
    ),
    layers: p.layers.map((l) =>
      l.spec?.specId === from
        ? {
            ...l,
            // A layer named like its library (the notes library's `notas` layer) follows the id.
            spec: { specId: to, layerId: l.spec.layerId === from ? to : l.spec.layerId },
          }
        : l,
    ),
    annotations: p.annotations.map((a) =>
      a.type?.specId === from ? { ...a, type: { ...a.type, specId: to } } : a,
    ),
    // The type styles of its types follow the id (v30); the annotations cite a style by its own id.
    ...(p.styles === undefined
      ? {}
      : {
          styles: p.styles.map((st) =>
            st.type.specId === from ? { ...st, type: { ...st.type, specId: to } } : st,
          ),
        }),
  };
}
