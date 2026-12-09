/**
 * How many levels a table nests: the top-level `table` field is level 1 (decision 11 of stage #4119).
 * Its own module so that the migration checks (read by `spec.ts`) share the one constant.
 */
export const NESTING_MAX_DEPTH = 4;
