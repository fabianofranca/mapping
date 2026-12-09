/**
 * What a file format's plugin sees: the whole project, one container or one marking and its descendants
 * (`marking`: `formatVersion` 37, stage #4555). Kept in a file of its own, with no imports, so the
 * declarations of the modules that only name it (the Catalog, the library reader, the plugin contract)
 * do not reach the specialization's schema code.
 */
export type FileFormatScope = 'project' | 'container' | 'marking';
