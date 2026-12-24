import { removedFieldKeys } from './spec';
import { isRecord } from './isRecord';
import { SCHEMA_VERSION } from './types';

/** Name of the first page when the caller gives none (the app passes the text of its language). */
export const DEFAULT_PAGE_NAME = 'Page 1';

/** What a migration can consult besides `mapping.json` itself. */
export interface MigrationContext {
  /** Text of the specialization copies (path in `specs/` → text), as read. */
  readonly specs: ReadonlyMap<string, string>;
  /**
   * Name of the page the v20 → v21 migration creates (and the repair of a project without pages).
   * The model does not translate: the app passes the text of its language. Absent:
   * `DEFAULT_PAGE_NAME`.
   */
  readonly pageName?: string;
}

const NO_CONTEXT: MigrationContext = { specs: new Map() };

/**
 * Converts a JSON of version N to version N + 1. Receives data not yet validated and the
 * reading context (the copies in `specs/`, which v8 → v9 consults; without it, none).
 */
export type Migration = (
  data: Record<string, unknown>,
  context?: MigrationContext,
) => Record<string, unknown>;

function mapItems(
  value: unknown,
  update: (item: Record<string, unknown>) => Record<string, unknown>,
): unknown {
  if (!Array.isArray(value)) return value;
  return value.map((item) => (isRecord(item) ? update(item) : item));
}

/**
 * v1 → v2: images get `name: null`; annotations get `inherit: false` and
 * `parentAnnotationId: null`. Values already present are preserved.
 */
export const migrateFrom1To2: Migration = (data) => ({
  ...data,
  images: mapItems(data.images, (i) => ({ name: null, ...i })),
  annotations: mapItems(data.annotations, (a) => ({
    inherit: false,
    parentAnnotationId: null,
    ...a,
  })),
});

/** v2 → v3: images get `markingColor: null` (marking border in the theme color). */
export const migrateFrom2To3: Migration = (data) => ({
  ...data,
  images: mapItems(data.images, (i) => ({ markingColor: null, ...i })),
});

/**
 * v3 → v4 (specializations): `specializations: []`; layers get `spec: null`;
 * annotations get `type: null` and `values: null`; each entry gets an `id`.
 */
export const migrateFrom3To4: Migration = (data) => ({
  ...data,
  specializations: data.specializations ?? [],
  layers: mapItems(data.layers, (l) => ({ ...l, spec: l.spec ?? null })),
  annotations: mapItems(data.annotations, (a) => ({
    ...a,
    type: a.type ?? null,
    values: a.values ?? null,
    entries: mapItems(a.entries, (e) => ({ id: crypto.randomUUID(), ...e })),
  })),
});

/** v4 → v5 (lock): images and markings get `locked: false`. */
export const migrateFrom4To5: Migration = (data) => ({
  ...data,
  images: mapItems(data.images, (i) => ({ locked: false, ...i })),
  markings: mapItems(data.markings, (m) => ({ locked: false, ...m })),
});

/** v5 → v6 (revision): `revision: 0`. A value already present is preserved. */
export const migrateFrom5To6: Migration = (data) => ({ revision: 0, ...data });

/**
 * v6 → v7 (code references): `platformRepos: {}`. A value already present is
 * preserved. Nothing else changes: the value of a code-type field is already free JSON in
 * `values`.
 */
export const migrateFrom6To7: Migration = (data) => ({ platformRepos: {}, ...data });

/**
 * v7 → v8 (external origin): images and markings get `source: null`. Values already
 * present are preserved.
 */
export const migrateFrom7To8: Migration = (data) => ({
  ...data,
  images: mapItems(data.images, (i) => ({ source: null, ...i })),
  markings: mapItems(data.markings, (m) => ({ source: null, ...m })),
});

/**
 * v8 → v9 (stage 9): the values of the fields of the removed type (`REMOVED_FIELD_TYPE`, where
 * the instance was implemented) leave `values`. Each field's type comes from the copy of the
 * applied specialization (`context.specs`, read raw, unvalidated): only the keys it declares
 * with that type, in its types, are removed. Without the copy (missing, unreadable JSON or of
 * another id), there is no way to know which keys were of that type and the values stay; with
 * the copy back, they appear as "key that does not exist in the type". Nothing else changes.
 */
export const migrateFrom8To9: Migration = (data, context = NO_CONTEXT) => {
  /** `specId` → `typeId` → removed keys. */
  const removed = new Map<string, Map<string, Set<string>>>();
  for (const ref of Array.isArray(data.specializations) ? data.specializations : []) {
    if (!isRecord(ref) || typeof ref.id !== 'string' || typeof ref.file !== 'string') {
      continue;
    }
    const text = context.specs.get(ref.file);
    if (text === undefined) continue;
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      // Unreadable copy: the reading warns (`SpecFileWarning`); the values stay.
      continue;
    }
    if (!isRecord(raw) || raw.id !== ref.id) continue;
    const keys = removedFieldKeys(raw);
    if (keys.size > 0) removed.set(ref.id, keys);
  }
  if (removed.size === 0) return data;
  return {
    ...data,
    annotations: mapItems(data.annotations, (a) => {
      const { type, values } = a;
      if (!isRecord(type) || !isRecord(values)) return a;
      const specId = typeof type.specId === 'string' ? type.specId : '';
      const typeId = typeof type.typeId === 'string' ? type.typeId : '';
      const keys = removed.get(specId)?.get(typeId);
      if (!keys || !Object.keys(values).some((k) => keys.has(k))) return a;
      return {
        ...a,
        values: Object.fromEntries(Object.entries(values).filter(([k]) => !keys.has(k))),
      };
    }),
  };
};

/**
 * v9 → v10 (container without a file): images get `background: null` (an image with a file has
 * no background color). A value already present is preserved.
 */
export const migrateFrom9To10: Migration = (data) => ({
  ...data,
  images: mapItems(data.images, (i) => ({ background: null, ...i })),
});

/** What the migration to schema 11 discards from a `platformRepos` entry. */
export interface DiscardedUrlTemplate {
  readonly platform: string;
  readonly urlTemplate: string;
}

/**
 * The non-empty `urlTemplate`s of `platformRepos` of a v10 or earlier JSON, in object order:
 * what the v10 → v11 migration discards (the file address became the specialization's). Reads
 * the raw JSON, unvalidated; without a valid `platformRepos`, an empty list.
 */
export function discardedOnMigrationTo11(
  data: Record<string, unknown>,
): readonly DiscardedUrlTemplate[] {
  const repos = data.platformRepos;
  if (!isRecord(repos)) return [];
  return Object.entries(repos).flatMap(([platform, repo]) => {
    const raw = isRecord(repo) ? repo.urlTemplate : undefined;
    const urlTemplate = typeof raw === 'string' ? raw.trim() : '';
    return urlTemplate === '' ? [] : [{ platform, urlTemplate }];
  });
}

/**
 * v10 → v11 (instantiation code): the repository moves to the specialization
 * (`platforms[].repo`) and `platformRepos[x]` keeps only `localPath`. The `urlTemplate` is
 * discarded; an entry left without `localPath` (it only had `urlTemplate`, or a null or empty
 * `localPath`) is removed. Without `platformRepos` (or something that is not an object),
 * nothing changes.
 */
export const migrateFrom10To11: Migration = (data) => {
  const repos = data.platformRepos;
  if (!isRecord(repos)) return data;
  const kept: Record<string, unknown> = {};
  for (const [platform, repo] of Object.entries(repos)) {
    const localPath = isRecord(repo) ? repo.localPath : undefined;
    if (typeof localPath === 'string' && localPath.trim() !== '') {
      kept[platform] = { localPath };
    }
  }
  return { ...data, platformRepos: kept };
};

/**
 * v11 → v12 (container): the `images` collection becomes `containers` and the marking swaps
 * `imageId` for `containerId`. It only renames keys; nothing is deleted or changes value. A
 * value already present under the new key is preserved (the old one is discarded).
 */
export const migrateFrom11To12: Migration = (data) => {
  const { images, ...rest } = data;
  return {
    ...rest,
    containers: data.containers ?? images,
    markings: mapItems(data.markings, (m) => {
      const { imageId, ...marking } = m;
      return { ...marking, containerId: marking.containerId ?? imageId };
    }),
  };
};

/** An annotation that had `inherit: true` and lost the inheritance in the migration to schema 13. */
export interface DiscardedInherit {
  readonly annotationId: string;
  readonly markingId: string;
  /** The marking's name, when it has one and the JSON carries it (the app shows the id without a name). */
  readonly markingName: string | null;
}

/**
 * The annotations with `inherit: true` of a v12 or earlier JSON, in array order: what the
 * v12 → v13 migration stops inheriting (inheritance left the format; the annotation stays on its
 * own marking). Reads the raw JSON, unvalidated; without a valid `annotations`, an empty list.
 */
export function discardedOnMigrationTo13(
  data: Record<string, unknown>,
): readonly DiscardedInherit[] {
  if (!Array.isArray(data.annotations)) return [];
  const names = new Map<string, string | null>();
  if (Array.isArray(data.markings)) {
    for (const m of data.markings as unknown[]) {
      if (isRecord(m) && typeof m.id === 'string') {
        names.set(m.id, typeof m.name === 'string' && m.name !== '' ? m.name : null);
      }
    }
  }
  return (data.annotations as unknown[]).flatMap((a) =>
    isRecord(a) &&
    a.inherit === true &&
    typeof a.id === 'string' &&
    typeof a.markingId === 'string'
      ? [
          {
            annotationId: a.id,
            markingId: a.markingId,
            markingName: names.get(a.markingId) ?? null,
          },
        ]
      : [],
  );
}

/**
 * v12 → v13 (no inheritance and containment by geometry): the annotation loses `inherit`
 * ("applies to all descendants of the marking"); each marking gets `floating: false` and each
 * container `parentId: null`, and the project gets `arrows: []` (the arrows collection, ME4: the
 * migration never creates arrows). No annotation is deleted; each one stays on its own marking
 * (which ones had inheritance on goes to Diagnostics, `discardedOnMigrationTo13`). It does not
 * settle: the marking's `parentId` stays as it is and the containers', `null` (no canvas marking
 * exists in v12); containment is only redone on the next geometry operation. Values already
 * present are preserved (a v13 from ME0 does not have the new fields).
 */
export const migrateFrom12To13: Migration = (data) => ({
  ...data,
  arrows: data.arrows ?? [],
  containers: mapItems(data.containers, (c) => ({ parentId: null, ...c })),
  markings: mapItems(data.markings, (m) => ({ floating: false, ...m })),
  annotations: mapItems(data.annotations, (a) => {
    const { inherit, ...annotation } = a;
    void inherit;
    return annotation;
  }),
});

/**
 * v13 → v14 (roles on the link and external documents): every annotation gets `parentRole: null`
 * (existing links stay without a role; if an owner's type gains `childRoles`, the children show
 * `missing-role`) and the project gets `docRepos: {}`. Values already present are preserved.
 */
export const migrateFrom13To14: Migration = (data) => ({
  docRepos: {},
  ...data,
  annotations: mapItems(data.annotations, (a) => ({ parentRole: null, ...a })),
});

/**
 * v14 → v15 (link between annotations of the same layer): only the version changes. The file
 * format is the same; the new version exists so that an earlier app (which would refuse the link
 * in the same layer) opens the file read-only.
 */
export const migrateFrom14To15: Migration = (data) => data;

/**
 * v15 → v16 (perspectives): the project gets `project.id` (a new UUID; the identity keys what
 * stays in the browser, such as the open perspective and the "Only me" ones), `perspectives: []`
 * and `arrivals: []`. The migration never creates a perspective: the Main one is implicit and
 * shows everything, as before. Values already present are preserved (an already saved id is
 * never replaced).
 */
export const migrateFrom15To16: Migration = (data) => {
  const project = isRecord(data.project) ? data.project : {};
  return {
    ...data,
    project: { id: crypto.randomUUID(), ...project },
    perspectives: data.perspectives ?? [],
    arrivals: data.arrivals ?? [],
  };
};

/**
 * v16 → v17 (whole-annotation ref): only the version changes. The `ref` gains the
 * `{ annotationId }` format for the whole annotation; the new version exists so that an earlier
 * app opens the file read-only, instead of showing broken `ref`s.
 */
export const migrateFrom16To17: Migration = (data) => data;

/**
 * v17 → v18 (drawing mode): only the version changes. The project's and the container's
 * `drawingMode` is optional and absent means the first mode of each specialization; the new
 * version exists so that an earlier app opens the file read-only, instead of discarding the mode
 * on save.
 */
export const migrateFrom17To18: Migration = (data) => data;

/**
 * v18 → v19 (density): only the version changes. `containers[].density` is optional and absent
 * means 1; the new version exists so that an earlier app opens the file read-only, instead of
 * discarding the density on save.
 */
export const migrateFrom18To19: Migration = (data) => data;

/**
 * v19 → v20 (reading direction): only the version changes. `direction` (of the project and the
 * container) is optional and absent means `ltr`; the new version exists so that an earlier app
 * opens the file read-only, instead of discarding the direction on save.
 */
export const migrateFrom19To20: Migration = (data) => data;

/**
 * v20 → v21 (pages): the project gets one page (a new UUID and the name `context.pageName`, default
 * `DEFAULT_PAGE_NAME`) and `pageId` goes on every container and every canvas marking (`null` on the
 * markings of a container: their page is the container's). Values already present are preserved:
 * a file that already has `pages` keeps them and the items without `pageId` go to the first one.
 */
export const migrateFrom20To21: Migration = (data, context = NO_CONTEXT) => {
  const existing = Array.isArray(data.pages) ? (data.pages as unknown[]) : [];
  const first = existing.find(isRecord);
  const page = { id: crypto.randomUUID(), name: context.pageName ?? DEFAULT_PAGE_NAME };
  const keep = first !== undefined && typeof first.id === 'string';
  const pageId = keep ? first.id : page.id;
  return {
    ...data,
    pages: keep ? existing : [page],
    containers: mapItems(data.containers, (c) => ({ pageId, ...c })),
    markings: mapItems(data.markings, (m) => ({
      pageId: m.containerId === null ? pageId : null,
      ...m,
    })),
  };
};

/**
 * v21 → v22 (corner alignment): only the version changes. The anchor's `align` gains `corner-start` and
 * `corner-end`; the new version exists so that an earlier app opens the file read-only, instead of
 * failing to read (or discarding) a corner value.
 */
export const migrateFrom21To22: Migration = (data) => data;

/**
 * v22 → v23 (container classes): only the version changes. `containers[].classes` is optional; the new
 * version exists so that an earlier app opens a file with a choice read-only, instead of discarding
 * the choice when writing.
 */
export const migrateFrom22To23: Migration = (data) => data;

/**
 * v23 → v24 (drawing mode as a map): a string `s` in the project's or a container's `drawingMode` becomes
 * `{ "mode": s }` (the axis `mode` of a specialization with `modes`); a string the name pattern refuses is dropped; `null`, an absent key and everything else stay.
 */
export const migrateFrom23To24: Migration = (data) => {
  const out: Record<string, unknown> = { ...data };
  if (typeof out.drawingMode === 'string') {
    const mode = modeMap(out.drawingMode);
    if (mode === undefined) delete out.drawingMode;
    else out.drawingMode = mode;
  }
  if ('containers' in out) {
    out.containers = mapItems(out.containers, (c) =>
      typeof c.drawingMode === 'string'
        ? { ...c, drawingMode: modeMap(c.drawingMode) ?? null }
        : c,
    );
  }
  return out;
};

/** `{ mode: s }`, or `undefined` for a text the entry-name pattern refuses (v23 only checked it was not empty): the file opens with the default. */
function modeMap(text: string): { mode: string } | undefined {
  return /^[a-z0-9][a-z0-9-]*$/.test(text) ? { mode: text } : undefined;
}

/**
 * v24 → v25 (decorative marking): only the version changes. `markings[].decorative` is optional (absent
 * reads as `false`) and is written only when `true`; the new version exists so that an earlier app
 * opens a file with a decorative marking read-only, instead of dropping the key when writing. It
 * settles nothing.
 */
export const migrateFrom24To25: Migration = (data) => data;

/**
 * v25 → v26 (variants of a screen): only the version changes. `containers[].variantGroup` is optional
 * (absent or `null` = no link); the new version exists so that an earlier app opens a file with variants
 * read-only, instead of dropping the key when writing. It settles nothing.
 */
export const migrateFrom25To26: Migration = (data) => data;

/**
 * v26 → v27 (stored structure): only the version changes. `markings[].slot` is optional (absent reads as
 * no slot) and is written only when set; the new version exists so that an earlier app opens a file with a
 * stored slot read-only, instead of dropping the key when writing. It settles nothing.
 */
export const migrateFrom26To27: Migration = (data) => data;

/**
 * v27 → v28 (arrow layout per perspective): only the version changes. `perspectives[].arrows` is optional (absent reads
 * as no layouts of its own) and is written only when not empty; the new version exists so that an earlier app opens a
 * file with those layouts read-only, instead of dropping the key when writing. It settles nothing.
 */
export const migrateFrom27To28: Migration = (data) => data;

/**
 * v28 → v29 (perspectives without layers): each perspective loses `hiddenLayers` and every free layer
 * (`spec: null`) that no annotation uses is removed (a specialization layer stays, empty or not). A
 * conversation anchored on a removed layer becomes an orphan: the migration never reads `comments/`.
 */
export const migrateFrom28To29: Migration = (data) => {
  const used = new Set<string>();
  if (Array.isArray(data.annotations)) {
    for (const a of data.annotations) {
      if (isRecord(a) && typeof a.layerId === 'string') used.add(a.layerId);
    }
  }
  const layers = Array.isArray(data.layers)
    ? data.layers.filter(
        (l) =>
          !isRecord(l) ||
          (l.spec !== null && l.spec !== undefined) ||
          used.has(String(l.id)),
      )
    : data.layers;
  const perspectives = mapItems(data.perspectives, (x) => {
    const { hiddenLayers: _hidden, ...rest } = x;
    void _hidden;
    return rest;
  });
  return { ...data, layers, perspectives };
};

/**
 * v29 → v30 (type styles and icon packs): only the version changes. `styles`, `iconPacks` and an annotation's `style` are
 * optional (absent reads as none) and are written only when not empty; the new version exists so that an earlier app
 * opens a file that uses them read-only, instead of dropping the keys when writing. It adds nothing.
 */
export const migrateFrom29To30: Migration = (data) => data;

/**
 * v30 → v31 (authorship): only the version changes. `created` and `edited` on a marking and on an arrow are optional
 * (absent reads as unknown) and are written only by the app's store; the new version exists so that an earlier app opens
 * a file that holds them read-only, instead of dropping the keys when writing. It adds nothing.
 */
export const migrateFrom30To31: Migration = (data) => data;

/**
 * v31 → v32 (custom table columns and tags, stage #5100): only the version changes. `columns` on an annotation and on a
 * style, and the project's `tags` (a later phase), are optional (absent reads as none) and are written only when not
 * empty; the new version exists so that an earlier app opens a file that holds them read-only, instead of dropping the
 * keys when writing. It adds nothing.
 */
export const migrateFrom31To32: Migration = (data) => data;

/**
 * v32 → v33 (stage #5127, LM1): a free layer may carry an optional `icon` (`{ spec | pack, name }`). A v32 file has none and
 * the new key is only written when set; the new version exists so that an earlier app opens a file that holds one
 * read-only, instead of dropping the key when writing. It adds nothing.
 */
export const migrateFrom32To33: Migration = (data) => data;

/**
 * v33 → v34 (stage #5491, A1): a marking may carry its own `align`, `justify`, `weight` and `span`. A v33 file has none
 * and the keys are only written when set; the new version exists so that an earlier app opens a file that holds one
 * read-only, instead of dropping the keys when writing. It adds nothing.
 */
export const migrateFrom33To34: Migration = (data) => data;

/**
 * v34 → v35 (stage #5622, WF1): a marking may carry its own `weightFill`. A v34 file has none and the key is only
 * written when set; the new version exists so that an earlier app opens a file that holds one read-only, instead of
 * dropping the key when writing. It adds nothing.
 */
export const migrateFrom34To35: Migration = (data) => data;

/**
 * v35 → v36 (stage #5513, mirror containers): a container may carry `mirrorOf`. A v35 file has none and the key is only
 * written on a mirror; the new version exists so that an earlier app opens a file with a mirror read-only, instead of
 * dropping the key when writing. It adds nothing.
 */
export const migrateFrom35To36: Migration = (data) => data;

/** Migration registry: the key is the source version. */
export const migrations: ReadonlyMap<number, Migration> = new Map([
  [1, migrateFrom1To2],
  [2, migrateFrom2To3],
  [3, migrateFrom3To4],
  [4, migrateFrom4To5],
  [5, migrateFrom5To6],
  [6, migrateFrom6To7],
  [7, migrateFrom7To8],
  [8, migrateFrom8To9],
  [9, migrateFrom9To10],
  [10, migrateFrom10To11],
  [11, migrateFrom11To12],
  [12, migrateFrom12To13],
  [13, migrateFrom13To14],
  [14, migrateFrom14To15],
  [15, migrateFrom15To16],
  [16, migrateFrom16To17],
  [17, migrateFrom17To18],
  [18, migrateFrom18To19],
  [19, migrateFrom19To20],
  [20, migrateFrom20To21],
  [21, migrateFrom21To22],
  [22, migrateFrom22To23],
  [23, migrateFrom23To24],
  [24, migrateFrom24To25],
  [25, migrateFrom25To26],
  [26, migrateFrom26To27],
  [27, migrateFrom27To28],
  [28, migrateFrom28To29],
  [29, migrateFrom29To30],
  [30, migrateFrom30To31],
  [31, migrateFrom31To32],
  [32, migrateFrom32To33],
  [33, migrateFrom33To34],
  [34, migrateFrom34To35],
  [35, migrateFrom35To36],
]);

export type MigrationResult =
  | { readonly ok: true; readonly data: Record<string, unknown> }
  | { readonly ok: false; readonly missingFrom: number };

/** Applies the migrations in sequence, from `from` up to `target`. */
export function migrate(
  data: Record<string, unknown>,
  from: number,
  registry: ReadonlyMap<number, Migration> = migrations,
  target: number = SCHEMA_VERSION,
  context: MigrationContext = NO_CONTEXT,
): MigrationResult {
  let current = data;
  for (let version = from; version < target; version++) {
    const step = registry.get(version);
    if (!step) return { ok: false, missingFrom: version };
    current = { ...step(current, context), schemaVersion: version + 1 };
  }
  return { ok: true, data: current };
}
