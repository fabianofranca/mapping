// Material 3 still has visual fields only the code uses until F2 to F5 of #5492 draw them (the exact list is pinned
// by `tests/model/material3VisualFields.test.ts`): a test about something else drops those warnings and keeps the rest.
export const FIELD_ONLY_IN_CODE = 'library.fieldOnlyInCode';

/** The MCP's issue has no `code`: it is told by its text. */
const TEXT = /is used only by the code; draw it in /;

export function isFieldOnlyInCode(warning: unknown): boolean {
  const w = warning as { code?: unknown; message?: unknown } | null;
  return (
    w?.code === FIELD_ONLY_IN_CODE ||
    (typeof w?.message === 'string' && TEXT.test(w.message))
  );
}

export function withoutFieldOnlyInCode<T>(warnings: readonly T[] | undefined): T[] {
  return (warnings ?? []).filter((w) => !isFieldOnlyInCode(w));
}
