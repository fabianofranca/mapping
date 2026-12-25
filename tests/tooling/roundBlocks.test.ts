// @vitest-environment node
// Stage #424 (PL1, decision 2): the full round runs in parallel blocks (5, stage #841, RB4; 6 since stage #2024; 7 since stage #2625). The blocks table
// of docs/TESTING-NUVEM.md is checked against the steps of docs/TESTING.md: a new test script (R27)
// or a new step outside the table makes this test fail until it is put in a block.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * Stage #841 (decision 6): the generated guide of each block has up to 200 thousand characters. TE1 (#1557)
 * raised the ceiling by 500 (to 200,500): the additions of R23.12 and R23.13 (dark theme) took
 * block 5 to 200.2 thousand, and the five blocks of that time were already stuck to the ceiling. Stage #824 (ID8, English
 * translation plus the new steps R8.6 and R11.15) left it as it was: the largest block, 3, measures 200,463. CL1 of #1134
 * (#2012) raised it by another 500 (to 201,000): the text fixes of R3.19, R11.4, R17.32, R17.59 and R29.10 took block 5 to 200.7 thousand. TX1 of #2081 raised it by 6,000 (to 207,000): the `texto` type of the notes library (R12.45 to R12.53) took block 3 from 199.5 to 207.0 thousand. TX2 raised it by another 6,000 (to 213,000): the update steps R12.54 to R12.56 took block 3 to 210.6 thousand. Stage #2193 (BR1) rebalanced the blocks instead of raising the ceiling again: five scripts changed block and the largest block measures 207,328; the sync SM1 with #1881 (R43) moved R40 and R2 and left it at 211,398. AF7 of #2035 raised it by another 7,000 (to 220,000): script R44 (the `measured` library as a `dom` format, 18 steps) took block 4 from 211.0 to 219.2 thousand, and no other block had the room. Stage #2625 (RH1) went to seven blocks so that R25's block keeps room to grow: six scripts changed block and, with R44 in block 3, the largest block measures 206,061 (R25's).
 */
// DM5 of #2826 raised the ceiling by 1,000 (220,000 -> 221,000): the notes package at version 7 rewrote steps in block 3 (220,045).
// SM1 of #2913 raised the ceiling by 1,000 (221,000 -> 222,000): R54 (14,622) and R52 (12,121) did not fit the 7 blocks of 221,000 (block 2 with R52 measures 221,569).
// VR3 of #2034 raised it by 10,000 (222,000 -> 232,000): R53 (11.4 thousand) did not fit any of the 7 blocks of 222,000 (block 5 with R53 measures 231,050).
// TZ1 of #2810 raised it by 1,000 (232,000 -> 233,000): R12.31b (Tree and Alt+↑/↓ keep the zoom) took block 3 to 232,762.
// WH1 of #2810 raised it by 2,000 (233,000 -> 235,000): R12.31c (wheel and two fingers pan, Ctrl/⌘+wheel zooms) took block 3 from 232,762 to 233,810.
// MG5 of #3220 raised the ceiling by 6,000 (232,000 -> 238,000): R65 (about 17.4 thousand) did not fit any of the 7 blocks of 232,000 (block 7, the one with the most room, with R65 measures 237,200).
// SM1 of #3220 raised it by 2,000 (238,000 -> 240,000): after merging main (the R12.31b/c and guide edits from main) block 7 with R65 measures 239,433.
// GH5 of #3219 added R84 (14 steps, about 13 thousand characters) to block 8, the one with the most room (228,245 before it); the ceiling stays at 245,000.
// MZ9 of #3136 raised it by 10,000 (235,000 -> 245,000): R58 (22.5 thousand) did not fit any of the 7 blocks of 235,000 (block 7, the roomiest, with R58 measures 244.5 thousand).
// SM1 of #3220 (merge of main into the epic of #3136): both ceilings were raised; the table is checked again below.
// SM2 of #3436 (merge of main into the epic of #3436) raised it by 3,000 (245,000 -> 248,000): R74 (about 12 thousand, from main) and R76 (from the epic) did not fit together in block 8, and with R74 the roomiest block, 1, measures 247,294.
// SM3 of #3436 (second merge of main into the epic of #3436, after epic/compare-source-pairing) raised it by 2,000 (248,000 -> 250,000): the new step of block 1 from main took it, with R74, from 247,294 to 249,314.
// SM1 of #3219 (merge of main into the epic of #3219) raised it by 5,000 (250,000 -> 255,000): with R75 and R76 from main, R84 did not fit any block of 250,000 (block 8 measured 254,877, block 5 253,221); R84 moved to block 5.
// SM2 of #3219 (second merge of main into the epic of #3219, after epic/screen-playbook) raised it by 3,000 (255,000 -> 258,000): R79 and R75 from main took the blocks that had room, and with R84 the roomiest, block 6, measures 256,218; R84 moved to block 6.
// RS4 of #3750 added R85 (6 steps, about 8 thousand characters) to block 7, the roomiest that keeps its base under the base ceiling (block 3 has more room but its base goes to 47,071 with R85); the ceiling stays at 258,000.
// SM4 of #3585 (merge of main into the epic of #3585) raised it by 4,000 (258,000 -> 262,000): R78 (from the epic) and R79 (from main) did not fit with R85 in block 7 or together in block 3; R79 moved to block 2, the roomiest, which measures about 260 thousand with it.
// SM2 of #3088 (merge of main into the epic of #3088): R88 (from the epic, about 36 thousand characters) did not fit in blocks 2, 3, 4, 5 or 8 after main grew them; it went to block 7 and R85 moved to block 5, the roomiest.
// PF4 of #2966 raised the ceiling by 3,000 (262,000 -> 265,000): R37.31 to R37.33 (3 steps, the fit with the package's fonts and the package images of a batch and of a proposal) took block 6 to 264,848.
// FC5 of #3588 raised the ceiling by 12,000 (265,000 -> 277,000): the new script R81 (14 steps, about 21 thousand characters) did not fit any block (block 3, the one with the most room, with R81 measures 276,818).
// PE2 of #3283 raised the ceiling by 7,000 (265,000 -> 272,000): R37.34 to R37.37 (4 steps, the reserve of a replaced container read from the disk, `ambiguous-path` and the preview's `project-mismatch`) took block 6 to 270,740; R37 (about 39 thousand characters) fits no other block (the roomiest, block 3, measures 255,790).
// HR3 of #3742 raised it by 3,000 (265,000 -> 268,000): R84.20 to R84.22 (3 steps, about 3 thousand characters) took block 6 to 267,282; with R84 (about 19 thousand characters) no block fits under 265,000 (block 6 without it measures 247,868 and the others 256 to 260 thousand), so block 6, the roomiest, keeps R84.
// RL5 of #2861 raised the ceiling by 9,000 (265,000 -> 274,000): R90 (12 steps, about 17.7 thousand characters) did not fit any of the 8 blocks of 265,000 (block 7 and block 3, the roomiest, measured 273,405 and 273,500 with it); R90 went to block 7.
// SM1 of #3590 (merge of main into the epic of #3590) raised it by 10,000 (265,000 -> 275,000): R77 (from the epic, 10 steps, about 19 thousand characters) did not fit any block of 265,000 after R88, R89 and R37.31 to R37.33 from main grew them; it went to block 3, the roomiest, which measures 274,890 with it (block 8 would measure 276,241).
// Closing of #3590 reconciled the two: the epic needs the larger one (275,000), which also fits what RL5 needs.
// PD1 of #4072 added R12.12b (1 step) to block 3, which measured 275,869 and fits under the 277,000 ceiling that main raised (SM1 of #3283); the ceiling stays at main's.
// SM1 of #3283 (merge of main into the epic of #3283) raised the ceiling by 2,000 (275,000 -> 277,000): R90 (from main) joined block 7 with the epic's growth of R88 and took it to 276,443; block 7 now has 196 steps.
// SM1 of #3588 (merge of main into the epic of #3588) raised the ceiling by 4,000 (277,000 -> 281,000): R77 (from main) took block 3 to its limit, so R81 (from the epic) did not fit there; no block of 277,000 holds R81, and block 5, the roomiest, measures 280,104 with it.
// SM2 of #3742 (second merge of main into the epic of #3742, at the closing) keeps the 277,000 of main: it covers the 268,000 that HR3 needed; block 6 with R37.34 to R37.37 from main and R84.20 to R84.22 from the epic is checked by the table test below.
// SM2 of #3587/#3596 (merge of main into the epic of #3587) (second merge of main into the epic of #3596, at the closing) raised the ceiling by 4,000 (281,000 -> 285,000): block 5 holds R75 (from the epic, which grew it by 3 steps) and R81 (from main) and measures 284,133; no other block of 281,000 holds either. R80 (from the epic of #3587) joined block 8 (block 2 with it passed the base ceiling), which measures 286,384, so the ceiling went up by 2,000 in all (287,000).
// PE8 of #4146 raised the ceiling by 11,000 (285,000 -> 296,000): the new script R95 (17 steps, about 11 thousand characters) went to block 5, as the stage's decision 20 says, and the block measures 295,151 with it; no other block of 285,000 holds it either.
// SM1 of #4146 (merge of main into the epic of #4146, at the closing) kept 296,000: R87 (from main, 14 steps) joined block 2, the roomiest, instead of block 5, which with R87 and R95 together measured 309,134; block 2 measures 291,121 with it after the second merge (R93, from the epic of #4118, also sits there).
// SM1 of #4147 (merge of main into the epic of #4147, at the closing) raised the ceiling by 4,000 (296,000 -> 300,000): R96 (from the epic, 18 steps) went to block 3, the roomiest after R87, R93 and R99 grew the others, and the block measures 299,994 with it; no other block of 296,000 holds it either.
// SM3 of #4118 (second merge of main into the epic of #4118, at the closing, after epic/design-audit) raised it by 1,000 (287,000 -> 288,000): the epic's growth of R64 (TW6 and CL1) and R80 (from main) both sit in block 8, which measures 287,354.
// SM2 of #4338 (merge of main into the epic of #4338) raised it by 3,000 (300,000 -> 303,000): R104 (from the epic, 14 steps) and R101 (from main) did not fit together in block 8, and no block of 300,000 holds R104; block 2, the roomiest, measures 302,493 with it.
// CP5 of #4351 raised it by 4,000 (303,000 -> 307,000): the new script R102 (16 steps, about 13 thousand characters) went to block 7, the roomiest, which measures 306,138 with it; no other block of 303,000 holds it either.
// SF4 of #4378 raised it by 1,000 (303,000 -> 304,000): the `data-shared-status` line of appendix A (358 characters, in the base every block reads) took block 2, the roomiest, from 302,984 to 303,342.
// SF7 of #4378 raised it by 8,000 (304,000 -> 312,000): the new script R106 (18 steps, about 18.5 thousand characters) fits no block of 304,000; block 7, the roomiest (293,256), measures 311,762 with it.
// SM of #4378 (merge of main into the epic of #4378, at the closing) kept the ceiling at 312,000: R102 (from main, 16 steps) and R106 (from the epic, 18 steps) together took block 7 to 325,534; R102 went to block 5 (310,009) and R106 stayed in block 7 (311,886).
// Closing of #4119 (merge of main into the epic of #4119) raised it by 14,000 (312,000 -> 326,000): R94 (17 steps, about 26,800 characters, from the epic) and R102 (16 steps) together took block 5 to 336,746; R94 went to block 4, the roomiest (298,227), which measures 324,964 with it, and block 5 went back to 310,009.
// Closing of #4355 (merge of main into the epic of #4355): R110 (from main) stayed in block 6, which measures 331,086 with R105 and exceeds 326,000; R105 (17 steps, from the epic) went to block 1, which measures 316,000 with it and keeps its base under the base ceiling (blocks 2 and 3 pass 50,000 with it).
// AT1 of #4525 (before the merge of main) had raised it by 2,000 (312,000 -> 314,000) for the bullet of the `**Automated:**` mark (1.1 thousand characters in the introduction of section 8, in every guide); the merge of main (326,000) holds it.
// MN9 of #4149 raised it by 2,000 (326,000 -> 328,000): the new script R97 (21 steps) went to block 5, the smallest at the detailing, which measures 327,825 with it; no other block of 326,000 holds it either.
// Closing of #4306 (merge of main into the epic): R118 (12 steps, from the epic, about 15,000 characters) and R119 (13 steps, from main) both sit in block 6, which measures 351,394 with them and exceeds 337,000; the ceiling went up by 15,000 (337,000 -> 352,000), the smallest round figure that holds it.
// FX1 of #4168 had raised it by 2,000 (337,000 -> 339,000) for the corrected steps of R4, R5 and R121; the closing of #4306 (above) holds it, so the ceiling stays 352,000 at the closing of #4168 (R121 in block 8, which measures 337,921).
// BR6 of #5063 raised it by 2,000 (352,000 -> 354,000): R123 (18 steps, about 35,000 characters, from the epic) took block 7 to 354,031 and block 5, the smallest, to 353,540; it sits in block 5.
// CL1 of #5222 raised it by 2,000 (352,000 -> 354,000): the corrected steps of R126 (real command lines and longer expected results, from the epic) took block 5 from about 351,550 to 353,334.
// SM of #5100 (merge of main into the epic, at the closing): R123 (from main) took block 5 to about 353,500, so R126 (from the epic) went to block 2, the roomiest (359,698 with it); with R126 block 5 had measured 379,860, block 3 363,180 and block 4 363,305. The ceiling went up by 6,000 (354,000 -> 360,000).
// RV8 of #5229 raised it by 1,000 (360,000 -> 361,000): the corrected step R107.11 (the no-conflict merge now offers Review first and Merge directly) took block 2, where R107 sits, from 359,9xx to about 360,7xx.
// RV10 of #5229 raised it by 7,000 (361,000 -> 368,000): the new script R132 (21 steps, about 35,000 characters) went to block 7, the lightest, which measures 367,042 with it.
// R127 of #5128 (library format requests, 36 steps, about 43 thousand characters) went to block 5, the smallest (about 353,500): it measures 396,754 with it, so the ceiling went up by 29,000 (368,000 -> 397,000).
// Closing of #5128, after bringing `main` in: block 5 measures 397,359 with the guide text of `main`, so the ceiling went up by 1,000 (397,000 -> 398,000).
// INT of #5319 (the new script R134, Material 3 v23, 30 steps, about 51,500 characters) went to block 3, the one with the fewest steps and, with block 4, the lightest (338,047 before), next to R120, which it extends: it measures 384,257 with it, so the ceiling stays 398,000.
// INT of #5493, after bringing `main` in (R93 moved to block 4 there): R147 (8 thousand characters) fits no block of 398,000; it stays in block 4, which measures 405,409 with it, so the ceiling went up by 8,000 (398,000 -> 406,000).
// MI8 of #5513: R148 (27 steps, about 21,500 characters) went to block 6 and R60 (independent, about 11,200 characters) left block 6 for block 3, so the ceiling stays 406,000.
const MAX_BLOCK_GUIDE_CHARS = 406_000;

/**
 * Stage #1533 (TE1, decisions 3 and 5): the limit above measures what the tester reads, the block's guide without the
 * on-demand sections (`mandatoryOnly`: the mandatory base plus the test scripts), and the base of each block
 * (without the test scripts, which come out through `passo`) has up to 45 thousand characters (the largest base, block 2, measures 42,922 after the seventh block of #2625).
 */
// VE5 of #3201 raised the base ceiling by 1,000 (45,000 -> 46,000): the View | Edit convention, the section 5 map and the `data-editing` line of appendix A took block 2's base from 44,955 to 45,633.
// GH5 of #3219 raised the base ceiling by 1,000 (46,000 -> 47,000): the History window and History bar in the section 5 map and the `data-history-*` line of appendix A took block 2's base from 45,901 to 46,354.
// SM4 of #3585 raised the base ceiling by 1,000 (47,000 -> 48,000): R79 in block 2 (its guide items belong to the base) took the base to 47,058.
// SM2 of #3587 raised the base ceiling by 1,000 (48,000 -> 49,000): R80 (from the epic) in block 8 (its guide items belong to the base) took the base to 48,050.
// SM2 of #4338 raised it by 1,000 (49,000 -> 50,000): R104 (from the epic) in block 2 took the base to 49,189.
// Closing of #4557 (merge of main into the epic of #4557) raised it by 1,000 (50,000 -> 51,000): R111 (from the epic, 16 steps) went to block 3, the roomiest for it (325,142 of 326,000), and its guide items belong to the base, which measures 50,175.
// AT1 of #4525 had raised it by 1,000 (50,000 -> 51,000) for the convention of the `**Automated:**` mark (one bullet of 1.1 thousand characters in the introduction of section 8, which every base carries); the same 51,000 holds both separately.
// Closing of #4525 (second merge of main into the epic) raised it by 1,000 (51,000 -> 52,000): R111 (from main, 16 steps) in block 3 and the `**Automated:**` bullet in every base together took block 3's base to 51,337.
// GW6 of #4763 raised it by 1,000 (52,000 -> 53,000): the new script R107 (21 steps) went to block 2, the lightest, and its guide items (the setup bullet and the interface-map paragraph of the History strip) belong to the base, which measures 52,790.
// T6 of #4733 raised it by 2,000 (52,000 -> 54,000): R113 (from the epic, 16 steps) in block 2, the lightest (about 233,500 of 326,000 characters), and the touch recipe of appendix A in every base took block 2 to 53,070.
// A4 of #4300 raised it by 1,000 (52,000 -> 53,000): R100 (14 steps) in block 2, the lightest, took the base to 52,720.
// B4 of #4300 raised it by 1,000 again (53,000 -> 54,000): R109 (10 steps) in block 2, still the lightest, took the base to 53,590.
// Closing of #4300 (merge of main into the epic) raised it by 2,000 (54,000 -> 56,000): the epic's R100 and R109 (24 steps) and main's R113 (16 steps) both live in block 2, the lightest, which took the base to 55,127.
// Closing of #4763 (merge of main into the epic) raised it by 1,000 (56,000 -> 57,000): the epic's R107 (21 steps) joins main's R100, R109 and R113 in block 2, still the lightest, which took the base to 56,207.
// A3 of #3609 raised it by 1,000 (52,000 -> 53,000): R114 (from the epic, 11 steps) went to block 2, as the stage's phase says, and its guide items (the row of the start table and the work-folder bullet) took block 2's base to 52,525.
// B4 of #3609 raised it by 1,000 (53,000 -> 54,000): R115 (from the epic, 12 steps) joined R114 in block 2, as the stage's decision 30 says, and its introduction, setup block and bullet took block 2's base past 53,000.
// Closing of #3609 (merge of main into the epic) raised it by 2,000 (57,000 -> 59,000): the epic's R114 and R115 (23 steps) join main's R107, R109, R113 and R100 in block 2, still the lightest, which took the base to 57,959.
// A3 of #4134 raised it by 1,000 (56,000 -> 57,000): the new script R119 (13 steps) went to block 2, the lightest, and its guide items belong to the base, which took it to 56,100.
// Closing of #4134 (merge of main into the epic) keeps main's 59,000 base ceiling; R119 (13 steps, about 21,500 characters) fits no block of 328,000 (block 2 with it measures 348,868), so it went to block 6, the roomiest, and the stage raised the ceiling by 9,000 (328,000 -> 337,000): block 6 with it measures about 336,500 and block 2, with the epic's R112.9a, 328,322.
// SM of #5100 (merge of main into the epic, at the closing): R126 (from the epic) joined block 2, which took the base to 59,543; the base ceiling went up by 1,000 (59,000 -> 60,000).
const MAX_BLOCK_BASE_CHARS = 60_000;

const GUIDE = readFileSync('docs/TESTING.md', 'utf8');
const CLOUD = readFileSync('docs/TESTING-NUVEM.md', 'utf8');

const STEP_RE = /^\|\s*(?:\*\*)?(R\d+\.\d+[a-z]?)(?:\*\*)?[^|]*\|/;

const { automatedMark } = (await import('../../scripts/testing/round-guide.mjs')) as {
  automatedMark: (line: string) => unknown;
};
/** The steps with the `**Automated:**` mark (stage #4525, decision 6): the Steps column does not count them. */
const automatedSteps = new Set<string>();

/** The steps of the main test scripts (R0 to R148), in the order of the guide, outside the on-demand test scripts. */
function guideSteps(): string[] {
  const lines = GUIDE.split('\n');
  const start = lines.findIndex((l) => /^## 8\. Test scripts/.test(l));
  const end = lines.findIndex((l, i) => i > start && /^### On-demand scripts/.test(l));
  const steps: string[] = [];
  let inFence = false;
  for (const line of lines.slice(start, end)) {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      continue;
    }
    const m = inFence ? null : STEP_RE.exec(line);
    if (m) steps.push(m[1] as string);
    if (m && automatedMark(line)) automatedSteps.add(m[1] as string);
  }
  return steps;
}

interface Block {
  n: number;
  /** The steps of the block (R0 included). */
  steps: string[];
  /** The test scripts the block's round guide needs (R6 comes in through R6.3 and R6.8a). */
  scripts: string[];
  /** The items `round-guide.mjs` receives: the whole test script or the step range (`R6.3-R6.7`) the table gives the block. */
  guideItems: string[];
  section6: boolean;
  visual: boolean;
  declared: number;
}

const scriptOf = (step: string): string => step.split('.')[0] as string;

/** Expands a table item ("R7", "R6.3 to R6.7") into steps, in the order of the guide. */
function expand(token: string, steps: string[]): string[] {
  const range = /^(R\d+\.\d+[a-z]?) to (R\d+\.\d+[a-z]?)$/.exec(token);
  if (range) {
    const from = steps.indexOf(range[1] as string);
    const to = steps.indexOf(range[2] as string);
    if (from < 0 || to < from) throw new Error(`invalid range: ${token}`);
    return steps.slice(from, to + 1);
  }
  if (/^R\d+\.\d+[a-z]?$/.test(token)) {
    if (!steps.includes(token)) throw new Error(`nonexistent step: ${token}`);
    return [token];
  }
  if (/^R\d+$/.test(token)) {
    const all = steps.filter((s) => scriptOf(s) === token);
    if (all.length === 0) throw new Error(`nonexistent test script: ${token}`);
    return all;
  }
  return [];
}

/** Reads the table of the "Full round in blocks" section of docs/TESTING-NUVEM.md. */
function readBlocks(steps: string[]): Block[] {
  const lines = CLOUD.split('\n');
  const start = lines.findIndex((l) => /^## Full round in blocks\s*$/.test(l));
  if (start < 0) return [];
  const end = lines.findIndex((l, i) => i > start && /^## /.test(l));
  const blocks: Block[] = [];
  for (const line of lines.slice(start, end < 0 ? lines.length : end)) {
    const m = /^\|\s*(\d+)\s*\|([^|]*)\|\s*(\d+)\s*\|/.exec(line);
    if (!m) continue;
    const cell = (m[2] as string).trim();
    const items = cell
      .replace(/ and the visual pass$/, ', visual pass')
      .split(/,\s*| and /)
      .map((t) => t.trim())
      .filter(Boolean);
    const own = items.flatMap((t) => expand(t, steps));
    blocks.push({
      n: Number(m[1]),
      steps: own,
      scripts: [...new Set(own.map(scriptOf))],
      guideItems: items
        .filter((t) => /^R\d+/.test(t))
        .map((t) => t.replace(/^(R\d+\.\d+[a-z]?) to (R\d+\.\d+[a-z]?)$/, '$1-$2')),
      section6: items.includes('section 6'),
      visual: items.includes('visual pass'),
      declared: Number(m[3]),
    });
  }
  return blocks;
}

const steps = guideSteps();
const blocks = readBlocks(steps);
const blockOf = (step: string): number[] =>
  blocks.filter((b) => b.steps.includes(step)).map((b) => b.n);

describe('split of the full round into blocks (stages #424, #841, #2024 and #2625)', () => {
  it('the guide has the steps from R0 to R148 and the table has 8 blocks numbered 1 to 8', () => {
    expect(steps.length).toBeGreaterThan(200);
    expect(steps.some((s) => s.startsWith('R17.'))).toBe(true);
    expect(steps.some((s) => s.startsWith('R27.'))).toBe(true);
    expect(blocks.map((b) => b.n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it('docs/TESTING.md has a single "On-demand scripts" heading, so no main script falls below it (finding 3 of #3314)', () => {
    const headings = GUIDE.split('\n').filter((l) => /^### On-demand scripts/.test(l));
    expect(headings).toHaveLength(1);
    expect(steps.filter((s) => s.startsWith('R60.'))).toHaveLength(9);
    expect(steps.filter((s) => s.startsWith('R59.'))).toHaveLength(13);
    expect(steps.filter((s) => s.startsWith('R74.'))).toHaveLength(17);
    expect(steps.filter((s) => s.startsWith('R75.'))).toHaveLength(16);
    expect(steps.filter((s) => s.startsWith('R77.'))).toHaveLength(10);
    expect(steps.filter((s) => s.startsWith('R79.'))).toHaveLength(9);
    expect(steps.filter((s) => s.startsWith('R80.'))).toHaveLength(15);
    expect(steps.filter((s) => s.startsWith('R84.'))).toHaveLength(22);
    // R81 and R127 lost the steps of `search_components` and R134 two of its purpose questions (#5409, C2).
    expect(steps.filter((s) => s.startsWith('R81.'))).toHaveLength(8);
    // R83 went to block 7 with no raise of the block ceiling.
    expect(steps.filter((s) => s.startsWith('R83.'))).toHaveLength(10);
    expect(steps.filter((s) => s.startsWith('R85.'))).toHaveLength(6);
    expect(steps.filter((s) => s.startsWith('R96.'))).toHaveLength(18);
    expect(steps.filter((s) => s.startsWith('R97.'))).toHaveLength(22);
    expect(steps.filter((s) => s.startsWith('R102.'))).toHaveLength(16);
    expect(steps.filter((s) => s.startsWith('R104.'))).toHaveLength(14);
    expect(steps.filter((s) => s.startsWith('R94.'))).toHaveLength(17);
    expect(steps.filter((s) => s.startsWith('R106.'))).toHaveLength(18);
    expect(steps.filter((s) => s.startsWith('R110.'))).toHaveLength(16);
    expect(steps.filter((s) => s.startsWith('R111.'))).toHaveLength(16);
    expect(steps.filter((s) => s.startsWith('R112.'))).toHaveLength(17);
    expect(steps.filter((s) => s.startsWith('R107.'))).toHaveLength(22);
    expect(steps.filter((s) => s.startsWith('R114.'))).toHaveLength(11);
    expect(steps.filter((s) => s.startsWith('R115.'))).toHaveLength(12);
    expect(steps.filter((s) => s.startsWith('R100.'))).toHaveLength(14);
    expect(steps.filter((s) => s.startsWith('R109.'))).toHaveLength(10);
    expect(steps.filter((s) => s.startsWith('R108.'))).toHaveLength(13);
    expect(steps.filter((s) => s.startsWith('R113.'))).toHaveLength(16);
    expect(steps.filter((s) => s.startsWith('R105.'))).toHaveLength(17);
    expect(steps.filter((s) => s.startsWith('R116.'))).toHaveLength(12);
    expect(steps.filter((s) => s.startsWith('R117.'))).toHaveLength(9);
    expect(steps.filter((s) => s.startsWith('R118.'))).toHaveLength(12);
    expect(steps.filter((s) => s.startsWith('R120.'))).toHaveLength(10);
    // R121 (who decided, #4168 DB5): 13 steps (R121.13 of RV4, #5233), in block 8.
    expect(steps.filter((s) => s.startsWith('R121.'))).toHaveLength(13);
    expect(steps.filter((s) => s.startsWith('R122.'))).toHaveLength(12);
    // R124 (XP5 of #3869, 13 steps) is block 7's, beside R117.
    expect(steps.filter((s) => s.startsWith('R124.'))).toHaveLength(13);
    // R125 (authorship of markings, #4196): 12 steps, in block 1.
    expect(steps.filter((s) => s.startsWith('R125.'))).toHaveLength(12);
    // R123 (switch and delete branches, #5063 BR6): 18 steps, in block 5.
    expect(steps.filter((s) => s.startsWith('R123.'))).toHaveLength(18);
    expect(blockOf('R123.1')).toEqual([5]);
    expect(blockOf('R123.18')).toEqual([5]);
    // R126 (notes 13: columns, tags and the Look, #5100): 33 steps, in block 2.
    expect(steps.filter((s) => s.startsWith('R126.'))).toHaveLength(33);
    expect(blockOf('R126.1')).toEqual([2]);
    expect(blockOf('R126.35')).toEqual([2]);
    // R127 (library format requests, #5128): 33 steps, in block 5.
    expect(steps.filter((s) => s.startsWith('R127.'))).toHaveLength(33);
    expect(blockOf('R127.1')).toEqual([5]);
    expect(blockOf('R127.33')).toEqual([5]);
    // R132 (review by origin, #5229 RV10): 21 steps, in block 7.
    expect(steps.filter((s) => s.startsWith('R132.'))).toHaveLength(21);
    expect(blockOf('R132.1')).toEqual([7]);
    expect(blockOf('R132.21')).toEqual([7]);
    // R133 (the agent build loop, #4002 INT; #5393 INT added R133.41 to R133.46): 46 steps, in block 3.
    expect(steps.filter((s) => s.startsWith('R133.'))).toHaveLength(46);
    expect(blockOf('R133.1')).toEqual([3]);
    expect(blockOf('R133.40')).toEqual([3]);
    // R134 (Material 3 v23, #5319 INT): 28 steps in four parts, in block 4 (SM1 of #4002: R133 from main took block 3 to 431,349, so R134 moved to block 4).
    expect(steps.filter((s) => s.startsWith('R134.'))).toHaveLength(28);
    expect(blockOf('R134.1')).toEqual([4]);
    expect(blockOf('R134.28')).toEqual([4]);
    // R135 (arrows around the screens, #5409 INT): 14 steps in three parts, in block 8, the lightest in steps (246 -> 260; 362,310 characters, base 54,264).
    expect(steps.filter((s) => s.startsWith('R135.'))).toHaveLength(14);
    expect(blockOf('R135.1')).toEqual([8]);
    expect(blockOf('R135.14')).toEqual([8]);
    // R136 (reference fidelity, #5441 INT): 19 steps in five parts, in block 6, the lightest in steps (258 -> 277).
    expect(steps.filter((s) => s.startsWith('R136.'))).toHaveLength(19);
    expect(blockOf('R136.1')).toEqual([6]);
    expect(blockOf('R136.19')).toEqual([6]);
    // R137 (layer markers, #5127 LM8): 16 steps in one sequence, in block 6, the lightest in steps (277 -> 293).
    expect(steps.filter((s) => s.startsWith('R137.'))).toHaveLength(16);
    expect(blockOf('R137.1')).toEqual([6]);
    expect(blockOf('R137.16')).toEqual([6]);
    // R138 (M3 review gaps, #5492 INT): 18 steps in six parts (shell, `jq`, ImageMagick and the MCP, no app), in block 1, the lightest in steps (243 -> 261).
    expect(steps.filter((s) => s.startsWith('R138.'))).toHaveLength(18);
    expect(blockOf('R138.1')).toEqual([1]);
    expect(blockOf('R138.17')).toEqual([1]);
    expect(blockOf('R138.18')).toEqual([1]);
    // R139 (Material 3 fidelity fixes, #5511 INT): 12 steps in two parts (shell, `jq`, ImageMagick and the MCP, no app), in block 7, the lightest that fits the size caps (268 -> 280).
    expect(steps.filter((s) => s.startsWith('R139.'))).toHaveLength(12);
    expect(blockOf('R139.1')).toEqual([7]);
    expect(blockOf('R139.12')).toEqual([7]);
    // R140 (agent reading texts, #5509 P3): 8 steps in one sequence, in block 8, the lightest in steps (260 -> 268).
    expect(steps.filter((s) => s.startsWith('R140.'))).toHaveLength(8);
    expect(blockOf('R140.1')).toEqual([8]);
    expect(blockOf('R140.8')).toEqual([8]);
    // R141 (child layout, #5491 INT): 18 steps in one sequence (16 in the shell and the MCP, two in the app; R141.9b from #5702), in block 8 (285 -> 286).
    expect(steps.filter((s) => s.startsWith('R141.'))).toHaveLength(18);
    expect(blockOf('R141.1')).toEqual([8]);
    expect(blockOf('R141.17')).toEqual([8]);
    // R142 (the column cuts the height, #5611 HC3): 5 steps in one sequence (shell, `jq`, ImageMagick and the MCP, no app), in block 1, the lightest in steps (261 -> 266).
    expect(steps.filter((s) => s.startsWith('R142.'))).toHaveLength(5);
    expect(blockOf('R142.1')).toEqual([1]);
    expect(blockOf('R142.5')).toEqual([1]);
    // R143 (the weight fill, #5622 WF5): 10 steps (nine in the shell and the MCP, one in the app), in block 1, next to R142, one of the two that stay under the size caps with it (266 -> 276).
    expect(steps.filter((s) => s.startsWith('R143.'))).toHaveLength(10);
    expect(blockOf('R143.1')).toEqual([1]);
    expect(blockOf('R143.10')).toEqual([1]);
    // R144 (merge review in its own words, #5731 INT): 28 steps in one sequence (shell and the app), in block 1, the only one that stays under the size caps with it (276 -> 304).
    expect(steps.filter((s) => s.startsWith('R144.'))).toHaveLength(28);
    expect(blockOf('R144.1')).toEqual([1]);
    expect(blockOf('R144.28')).toEqual([1]);
    // R145 (the bottom panel and the comments, #5780 INT): 22 steps in one sequence (shell and the app), in block 2, the one with the most room left (262 -> 284).
    expect(steps.filter((s) => s.startsWith('R145.'))).toHaveLength(22);
    expect(blockOf('R145.1')).toEqual([2]);
    expect(blockOf('R145.22')).toEqual([2]);
    // R146 (Type and Theme, the list of sizes and the Playground, #5789 INT): 32 steps in one sequence, in block 2, with R145; R93 went to block 4, or block 2 would pass the guide and base ceilings.
    expect(steps.filter((s) => s.startsWith('R146.'))).toHaveLength(32);
    expect(blockOf('R146.1')).toEqual([2]);
    expect(blockOf('R146.32')).toEqual([2]);
    // R147 (Material 3 like Compose, #5493 INT): 33 steps in four parts (shell, `jq`, ImageMagick and the MCP, no app), in block 4, the only one that holds it under the size caps (288 -> 321).
    expect(steps.filter((s) => s.startsWith('R147.'))).toHaveLength(33);
    expect(blockOf('R147.1')).toEqual([4]);
    expect(blockOf('R147.33')).toEqual([4]);
    // R148 (mirror containers, #5513 MI8): 27 steps in four parts (shell, `jq`, ImageMagick, the MCP and the app), in block 6 (R60 moved to block 3 to keep the ceiling).
    expect(steps.filter((s) => s.startsWith('R148.'))).toHaveLength(27);
    expect(blockOf('R148.1')).toEqual([6]);
    expect(blockOf('R148.27')).toEqual([6]);
  });

  it('every step from R0 to R148 is in exactly one block, and R0 in all of them', () => {
    for (const s of steps) {
      const where = blockOf(s);
      if (scriptOf(s) === 'R0') expect(where, s).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
      else expect(where, `${s} must be in a single block`).toHaveLength(1);
    }
  });

  it('the dependencies of section 8 stay in the same block', () => {
    const together = (group: string[]): void => {
      const ids = group.flatMap((t) => expand(t, steps));
      const where = new Set(ids.map((s) => blockOf(s)[0]));
      expect(where.has(undefined), `${group.join(', ')} outside the table`).toBe(false);
      expect([...where], group.join(', ')).toHaveLength(1);
    };
    together(['R1', 'R3', 'R5', 'R6.3 to R6.7', 'R6.12 to R6.13', 'R7', 'R8']);
    together(['R4', 'R6.8a to R6.11']);
    together(['R9', 'R10']);
  });

  it('each chain of the directed round in groups (TR4, decision 16) exists in the guide and stays in a single block', async () => {
    const mod: { CHAINS: { name: string; items: string[] }[] } =
      await import('../../scripts/testing/round-guide.mjs');
    expect(mod.CHAINS.length).toBeGreaterThan(2);
    for (const chain of mod.CHAINS) {
      const ids = chain.items.flatMap((t) => expand(t.replace('-', ' to '), steps));
      expect(ids.length, chain.name).toBeGreaterThan(0);
      const where = new Set(ids.map((s) => blockOf(s)[0]));
      expect(where.has(undefined), `${chain.name} outside the table`).toBe(false);
      expect([...where], chain.name).toHaveLength(1);
    }
  });

  it('section 6 is in every block with R3, R5, R9, R12, R16 or R17', () => {
    for (const b of blocks) {
      const needs = b.scripts.some((r) =>
        ['R3', 'R5', 'R9', 'R12', 'R16', 'R17'].includes(r),
      );
      if (needs) expect(b.section6, `block ${b.n}`).toBe(true);
    }
  });

  it('the Steps column of each block is the real count of the unmarked steps (R0 included)', () => {
    for (const b of blocks) {
      const real = b.steps.filter((step) => !automatedSteps.has(step)).length;
      expect(b.declared, `block ${b.n}`).toBe(real);
    }
  });

  it('the visual pass is in exactly one block, the one the table says', () => {
    const visual = blocks.filter((b) => b.visual);
    expect(visual).toHaveLength(1);
    const owner = visual[0] as Block;
    // Stage #482 (GT3, decision 7): it leaves block 1, the `principal` chain, which is the slowest.
    expect(owner.n).not.toBe(1);
    // The block needs what the default list opens: the leave-review dialog, through R4.
    expect(owner.scripts).toContain('R4');
    // The "Why" line and the messages cite the same block, never block 1.
    expect(CLOUD).toMatch(new RegExp(`The visual pass stays in block ${owner.n}\\b`));
    expect(CLOUD).toMatch(
      new RegExp(`only \\*\\*block ${owner.n}\\*\\* does the visual pass`),
    );
    for (const [name, text] of [
      ['TESTING-NUVEM', CLOUD],
      ['FLOW', readFileSync('docs/FLOW.md', 'utf8')],
      ['PROCESS', readFileSync('docs/PROCESS.md', 'utf8')],
      ['CLAUDE', readFileSync('CLAUDE.md', 'utf8')],
    ] as const) {
      expect(text, name).not.toMatch(/visual pass[^.\n]{0,40}only[^.\n]{0,20}block 1/i);
      expect(text, name).not.toMatch(/in block 1[^.\n]{0,40}visual pass/i);
      expect(text, name).not.toMatch(/(goes|does) only in block 1/);
    }
  });

  it('the "What to run" line names every block except the one with the visual pass (stage #2193)', () => {
    const owner = blocks.find((b) => b.visual) as Block;
    const m =
      /in blocks ([\d, and]+), the report says "Visual pass: in block (\d+)"/.exec(CLOUD);
    expect(m, 'the "Full round in blocks" line of "What to run"').not.toBeNull();
    expect(Number((m as RegExpExecArray)[2])).toBe(owner.n);
    const named = ((m as RegExpExecArray)[1] as string).match(/\d+/g)?.map(Number);
    expect(named).toEqual(blocks.map((b) => b.n).filter((n) => n !== owner.n));
  });

  it('the block that docs/FLOW.md names in "only block N has R21" holds R21 (stage #2193)', () => {
    const flow = readFileSync('docs/FLOW.md', 'utf8');
    const m = /only block (\d+) has R21/.exec(flow);
    expect(m, 'the "only block N has R21" sentence of docs/FLOW.md').not.toBeNull();
    const block = blocks.find((b) => b.n === Number((m as RegExpExecArray)[1]));
    expect(block?.scripts).toContain('R21');
  });

  it('the test scripts of each block are accepted by round-guide.mjs', async () => {
    const mod: {
      buildRoundGuide: (
        md: string,
        scripts: string[],
        o?: { commit?: string; mandatoryOnly?: boolean },
      ) => string;
      buildGuideBase: (md: string, scripts: string[], o?: { commit?: string }) => string;
    } = await import('../../scripts/testing/round-guide.mjs');
    expect(blocks.length).toBe(8);
    for (const b of blocks) {
      // As in item 1 of "modo completo, bloco k de n": the test script that the table splits between blocks comes in only
      // through the block's step range (`R6.3-R6.7`), without the rest of the test script.
      const out = mod.buildRoundGuide(GUIDE, b.guideItems, {
        commit: 'abc1234',
        mandatoryOnly: true,
      });
      for (const r of b.scripts)
        expect(out, `block ${b.n}`).toMatch(new RegExp(`^### ${r} `, 'm'));
      expect(out.length, `block ${b.n}`).toBeLessThanOrEqual(MAX_BLOCK_GUIDE_CHARS);
      const base = mod.buildGuideBase(GUIDE, b.guideItems, { commit: 'abc1234' });
      expect(base.length, `base of block ${b.n}`).toBeLessThanOrEqual(
        MAX_BLOCK_BASE_CHARS,
      );
    }
  });
});
