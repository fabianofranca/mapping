export interface BreakdownRow {
  name: string;
  ms: number;
  share: number;
}
export interface CpuProfile {
  nodes: {
    id: number;
    callFrame: { functionName: string };
    children?: number[];
  }[];
  samples?: number[];
  timeDeltas?: number[];
}
export const BREAKDOWN_NAMES: string[];
export function baseName(name: string): string;
export function totalMs(profile: CpuProfile): number;
export function breakdown(profile: CpuProfile, names: string[]): BreakdownRow[];
export function topSelf(profile: CpuProfile, k: number): BreakdownRow[];
