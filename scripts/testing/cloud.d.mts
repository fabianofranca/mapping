// Type declarations of `cloud.mjs` (plain JS) for whoever imports it from TypeScript
// (e.g. tests/tooling/cloudHelpers.test.ts). The Playwright parameters (`page`, `browser`) are
// left as `unknown`: whoever really uses them already has the value with the right type coming
// from `connect()`.
export interface ConnectOptions {
  /** Default timeout of page actions (ms); 5000. */
  timeoutMs?: number;
  /** Default timeout of navigations (ms); 15000. */
  navigationTimeoutMs?: number;
  /** The app's origin; `http://localhost:8080`. */
  origin?: string;
  /** Injectable for tests: in place of `chromium.connectOverCDP`. */
  connectOverCDP?: (cdpUrl: string) => Promise<unknown>;
}
export function connect(
  apoioDir: string,
  cdpUrl?: string,
  options?: ConnectOptions,
): Promise<{ browser: unknown; page: unknown }>;
export function connectGuide(
  apoioDir: string,
  cdpUrl?: string,
  options?: ConnectOptions,
): Promise<{ browser: unknown; page: unknown }>;
export const OPEN_DIALOG_TITLES: string[];
export interface X11Window {
  id: string;
  name: string;
}
export function pickAutocompletePopup(
  windows: X11Window[],
  geometryOf: (id: string) => { HEIGHT: number },
  dialogWindowId: string,
): { window: X11Window; geometry: { HEIGHT: number } } | null;
export const CHROME_CANDIDATES: string[];
export function resolveChromeBin(
  env?: Record<string, string | undefined>,
  exists?: (file: string) => boolean,
): string;
export function openButtonPoints(geometry: {
  X: number;
  Y: number;
  WIDTH: number;
  HEIGHT: number;
}): { x: number; y: number }[];
export interface PageInfo {
  url: string;
  title?: string;
  [key: string]: unknown;
}
export function pickAppPage<T extends PageInfo>(
  pages: T[],
  options?: { origin?: string },
): T;
export function parseEnvFile(text: string): Record<string, string>;
export function loadEnv(
  apoioDir: string,
  env?: Record<string, string | undefined>,
): Record<string, string | undefined>;
export function diffJson(
  before: unknown,
  after: unknown,
  options?: { limit?: number },
): string[];
export interface TesterState {
  title: string;
  url: string;
  /** Where the open project is saved (status bar `title`): `Pasta`, `Neste dispositivo`, `Folder` or `On this device`; `null` on the home screen. */
  origin?: string | null;
  dialogs: string[];
  notices: string[];
  saveStatus: string | null;
  focus: { role: string; name: string } | null;
  /** What is selected (`data-selection`); `name` only with `mapping.json` read. */
  selection?: { type: string; id: string; name?: string } | null;
  /** `data-editing` of the canvas: `true` in Edit, `false` in View; absent without a canvas. */
  editing?: boolean;
  windows: string[];
  project?: {
    revision: number | null;
    changes: string[] | null;
    dir?: string;
    error?: string;
  } | null;
}
export function formatState(state: TesterState): string;
export function state(
  page: unknown,
  apoioDir: string,
  options?: { projectDir?: string | null },
): Promise<TesterState>;
export function clickNoWait(
  page: unknown,
  name: string,
  options?: { scope?: unknown; exact?: boolean },
): Promise<void>;
export function edit(page: unknown): Promise<void>;
export function waitForWindow(
  names: string[],
  options?: {
    timeoutMs?: number;
    stepMs?: number;
    find?: (names: string[]) => string | null | undefined;
    activeTitle?: () => string;
  },
): Promise<string>;
export function selectFolder(
  apoioDir: string,
  targetPath: string,
  options?: { timeoutMs?: number; cancel?: (apoioDir: string) => Promise<unknown> },
): Promise<{ hadAutocomplete: boolean; permission: string }>;
export function openFile(
  apoioDir: string,
  targetPath: string,
  options?: { timeoutMs?: number; cancel?: (apoioDir: string) => Promise<unknown> },
): Promise<{ hadAutocomplete: boolean }>;
export function saveFile(
  apoioDir: string,
  targetPath: string,
  options?: { timeoutMs?: number; cancel?: (apoioDir: string) => Promise<unknown> },
): Promise<void>;
export function cancelDialog(
  apoioDir: string,
  options?: { timeoutMs?: number },
): Promise<void>;
export function allowPermission(apoioDir: string): Promise<string>;
export function screenshot(apoioDir: string, name: string): Promise<string>;
export function windowShortcut(page: unknown, n: number): Promise<void>;
export function makeCadastroPng(dest: string): Promise<void>;
export function mark(apoioDir: string, roteiro: string, fase: 'start' | 'end'): void;

export interface TempoItem {
  nome: string;
  /** Duration from the first `start` to the last `end`; `null` when a mark is missing (time not measured). */
  segundos: number | null;
  /** With `runs.log`: the `run`s and checks recorded between the script's `start` and `end`. */
  runs?: number;
  checks?: number;
}
export interface Tempos {
  itens: TempoItem[];
  avisos: string[];
  totalSegundos: number;
  totalRuns?: number;
  totalChecks?: number;
}
export function temposFromLog(text: string, runsText?: string): Tempos;
export function temposFromDir(apoioDir: string): Tempos;
/** The `apoio/` of the most recent round in `~/mapping-testes`, or `null` (used when `APOIO` is not exported). */
export function defaultApoioDir(home?: string): string | null;
export function formatTempos(tempos: Tempos): string;

export function containerScreenPoint(args: {
  mapping: {
    markings?: {
      id: string;
      name: string;
      containerId: string | null;
      rect: { x: number; y: number };
    }[];
    containers?: {
      id: string;
      name: string;
      placement: { x: number; y: number; scale: number };
    }[];
    perspectives?: { name: string; items: { root: string; x: number; y: number }[] }[];
  };
  container: string;
  x: number;
  y: number;
  viewport: string;
  host: { x: number; y: number };
  perspective?: string;
  marking?: boolean;
  /** The text of `data-container-boxes` (or the `Map` already read): the drawn position. */
  boxes?: string | Map<string, ContainerBox> | null;
  warn?: (message: string) => void;
}): { x: number; y: number };
export interface ContainerBox {
  x: number;
  y: number;
  width: number;
  height: number;
  scale: number;
}
export function parseContainerBoxes(
  text: string | null | undefined,
): Map<string, ContainerBox>;
export function ponto(
  page: unknown,
  projectDir: string,
  container: string,
  x: number,
  y: number,
  options?: { perspective?: string; marking?: boolean; warn?: (message: string) => void },
): Promise<{ x: number; y: number }>;
export function onCanvas(
  page: unknown,
  point: { x: number; y: number },
): Promise<{ ok: boolean; element: string }>;
export function viewCenter(
  page: unknown,
): Promise<{ x: number; y: number; canvas: { x: number; y: number } }>;
export function parseArrowHandles(
  text: string | null | undefined,
  host: { x: number; y: number },
): Record<string, { x: number; y: number }>;
export function arrowHandlesOf(
  page: unknown,
): Promise<Record<string, { x: number; y: number }> | null>;

export interface Candidate {
  role: string;
  name: string;
  region: string;
}
export function settle(
  page: unknown,
  options?: { timeoutMs?: number; warn?: (message: string) => void },
): Promise<string | null>;
export const TOOL_WINDOW_IDS: string[];
export function openWindow(page: unknown, id: string): Promise<void>;
export function closeWindow(page: unknown, id: string): Promise<void>;
export function nearHandle(
  box: { x: number; y: number; width: number; height: number },
  point: { x: number; y: number },
  options?: { container?: boolean },
): string | null;
export function paletteDrag(
  page: unknown,
  tipo: string,
  to: { x: number; y: number },
  options?: {
    capture?: string;
    steps?: number;
    grupo?: string;
    projectDir?: string;
    waitMs?: number;
  },
): Promise<{ via: 'nativo' | 'sintetico' }>;
export const TOUCH_HOLD_MS: number;
export function touchTap(
  page: unknown,
  point: { x: number; y: number },
  options?: { count?: number },
): Promise<void>;
export function touchHold(
  page: unknown,
  point: { x: number; y: number },
  options?: { holdMs?: number; to?: { x: number; y: number }; steps?: number },
): Promise<void>;
export function touchDrag(
  page: unknown,
  de: { x: number; y: number },
  to: { x: number; y: number },
  options?: { steps?: number; holdMs?: number },
): Promise<void>;
export function touchPinch(
  page: unknown,
  center: { x: number; y: number },
  options?: { from?: number; to?: number; steps?: number },
): Promise<void>;
export function drag(
  page: unknown,
  de: { x: number; y: number },
  to: { x: number; y: number },
  options?: {
    select?: boolean;
    steps?: number;
    warn?: (message: string) => void;
    allowOffCanvas?: boolean;
  },
): Promise<void>;
export function setViewport(
  page: unknown,
  largura: number,
  altura: number,
): Promise<void>;
export function find(page: unknown, texto: string): Promise<Candidate[]>;
export function formatCandidates(candidates: Candidate[], texto: string): string;
export function locatorTextFromError(message: string): string | null;

export interface HelpEntry {
  sig: string;
  desc: string;
}
export const HELP: Record<string, HelpEntry>;
export function formatHelp(): string;
export function runStep(
  body: string,
  options?: {
    apoioDir?: string;
    projectDir?: string;
    prazoSeconds?: number;
    connectFn?: (apoioDir?: string) => Promise<{ browser: unknown; page: unknown }>;
    ctx?: Record<string, unknown>;
    io?: { log: (message: string) => void; error: (message: string) => void };
  },
): Promise<number>;
export function startRunServer(options: {
  apoioDir: string;
  connectFn?: (apoioDir?: string) => Promise<{ browser: unknown; page: unknown }>;
  onExit?: () => void;
}): Promise<{ close: () => Promise<void> }>;
export function runViaServer(
  body: string,
  options: {
    apoioDir: string;
    projectDir?: string;
    prazoSeconds?: number;
    novo?: boolean;
    socketWaitMs?: number;
    spawnServer?: (apoioDir: string) => unknown;
    connectFn?: (apoioDir?: string) => Promise<{ browser: unknown; page: unknown }>;
    io?: { log: (message: string) => void; error: (message: string) => void };
  },
): Promise<number>;
export function report(page: unknown): Promise<string>;
