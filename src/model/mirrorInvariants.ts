// Validity of the mirror containers (schema v36, stage #5513, decision 9): `mirrorOf` names a container that is
// not itself a mirror; the mirror has no file, no background and no variant group, and copies the original's size
// and settings. The repairs are in `mirrorRepair.ts`.
import type { InvariantCode } from './invariants';
import type { Project, ProjectContainer } from './types';

export const MIRROR_CODES: readonly InvariantCode[] = [
  'mirror-missing',
  'mirror-self',
  'mirror-of-mirror',
  'mirror-content',
  'mirror-settings',
  'mirror-variant',
];

/** The keys a mirror copies from its original: each one absent when the original's is. */
export const MIRRORED_SETTINGS = [
  'width',
  'height',
  'density',
  'direction',
  'drawingMode',
  'classes',
] as const;

/** The background of a container that stops being a mirror and has no file. */
const UNMIRRORED_BACKGROUND = '#FFFFFF';

type Report = (code: InvariantCode, item: ProjectContainer, otherId?: string) => void;

export function isMirror(c: ProjectContainer): boolean {
  return c.mirrorOf != null;
}

/** The container without `mirrorOf`: it keeps its file, or gets a plain background. */
export function unmirrored(c: ProjectContainer): ProjectContainer {
  const { mirrorOf: _mirrorOf, ...rest } = c;
  void _mirrorOf;
  return {
    ...rest,
    background: c.file === null ? (c.background ?? UNMIRRORED_BACKGROUND) : null,
  };
}

/** `c` with the size and settings of `original` (an absent one is removed). */
export function withSettings(
  c: ProjectContainer,
  original: ProjectContainer,
): ProjectContainer {
  const next: Record<string, unknown> = { ...c };
  for (const key of MIRRORED_SETTINGS) {
    const value = original[key];
    if (value == null) delete next[key];
    else next[key] = typeof value === 'object' ? { ...value } : value;
  }
  return next as unknown as ProjectContainer;
}

/** Same stored setting: maps compare by their entries, in any order; absent equals `null`. */
function sameSetting(a: unknown, b: unknown): boolean {
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) {
    return (a ?? null) === (b ?? null);
  }
  const [x, y] = [a as Record<string, unknown>, b as Record<string, unknown>];
  const keys = Object.keys(x);
  return keys.length === Object.keys(y).length && keys.every((k) => x[k] === y[k]);
}

export function sameSettings(a: ProjectContainer, b: ProjectContainer): boolean {
  return MIRRORED_SETTINGS.every((k) => sameSetting(a[k], b[k]));
}

/** The problems of one mirror, against the container its `mirrorOf` names. */
function validateMirror(
  c: ProjectContainer,
  original: ProjectContainer | undefined,
  report: Report,
): void {
  if (c.mirrorOf === c.id) return report('mirror-self', c);
  if (!original) return report('mirror-missing', c, c.mirrorOf);
  if (isMirror(original)) report('mirror-of-mirror', c, original.id);
  else if (!sameSettings(c, original)) report('mirror-settings', c, original.id);
  if (c.file !== null || c.background !== null) report('mirror-content', c);
  if (c.variantGroup != null) report('mirror-variant', c);
}

/** Costs one pass over the containers when the project has no mirror. */
export function validateMirrors(p: Project, report: Report): void {
  const mirrors = p.containers.filter(isMirror);
  if (mirrors.length === 0) return;
  const containers = new Map(p.containers.map((c) => [c.id, c]));
  for (const c of mirrors)
    validateMirror(c, containers.get(c.mirrorOf as string), report);
}
