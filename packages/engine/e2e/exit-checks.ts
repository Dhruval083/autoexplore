// The exit checks of Phases 2 to 5 (docs/PLAN.md), run against the sample bank in a real browser.
// Checks A to N are Phase 2 (the runner). Checks O to U are Phase 3 (the recorder and probe).
// Checks V to Y are Phase 4 (the crawl). Check Z is Phase 5.1 (forms), AA and AB are 5.2
// (journeys), AC is 5.3 (help from a person). AI is mocks (B-65) and what they bring (B-66).
//
// Run with: npm run e2e                 every check, about twenty-five minutes
//           npm run e2e -- B D          only the checks with these letters
//           npm run e2e -- --keep       keep the scratch folder, to look at its reports
//
// What it does:
// - Builds and serves the sample bank itself, on its own port (3210, or AUTOEXPLORE_E2E_PORT),
//   first in English and then in Chinese. A sample bank already running on port 3000 is left alone.
// - Works in copies of workspaces/mock-bank in a scratch folder. The real workspace is never
//   written to. The only change in a copy is the port in "base url".
// - Drives the real `autoexplore` command, the same way a person does, and reads what it wrote.
// - Uses the browser named in the workspace config (the installed Chrome). The run with a
//   visible window uses xvfb-run on a Linux machine with no screen.
// - Nobody clicks while it runs. For the recorder a script plays the person (e2e/drivers/):
//   it clicks and types in the recorder's own browser window, and the recorder hears it the
//   way it hears a person (DECISIONS B-27).
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser } from 'playwright';
import { parseJourneyText, type Step } from '../src/core/index.js';
import type { JourneyResult, RunRecord, StepResult } from '../src/report/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '..', '..', '..');
const bin = path.join(repo, 'packages', 'engine', 'bin', 'autoexplore.js');
const bankDir = path.join(repo, 'apps', 'mock-bank');
const sampleWorkspace = path.join(repo, 'workspaces', 'mock-bank');
const fixtures = path.join(here, 'fixtures');
const drivers = path.join(here, 'drivers');

const PORT = Number(process.env['AUTOEXPLORE_E2E_PORT'] ?? 3210);
const BASE = `http://localhost:${PORT}`;
const argv = process.argv.slice(2);
const keep = argv.includes('--keep');
const only = new Set(argv.filter((arg) => !arg.startsWith('--')).flatMap((arg) => arg.toUpperCase().split(',')));
const scratch = mkdtempSync(path.join(tmpdir(), 'autoexplore-exit-checks-'));

/** The login of the sample bank, which is public. It must never show up in a report. */
const DEMO_PASSWORD = 'Demo@1234';

// ---------------------------------------------------------------- small helpers

class CheckFailed extends Error {}

function expect(condition: unknown, message: string): asserts condition {
  if (!condition) throw new CheckFailed(message);
}

function expectEqual<T>(actual: T, expected: T, what: string): void {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a !== b) throw new CheckFailed(`${what}\n      expected: ${b}\n      found:    ${a}`);
}

function expectIncludes(text: string, part: string, what: string): void {
  if (!text.includes(part)) throw new CheckFailed(`${what}\n      looked for: ${part}\n      in:\n${text.split('\n').map((line) => `        ${line}`).join('\n')}`);
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function filesUnder(folder: string): string[] {
  if (!existsSync(folder)) return [];
  const found: string[] = [];
  for (const name of readdirSync(folder).sort()) {
    const full = path.join(folder, name);
    if (statSync(full).isDirectory()) found.push(...filesUnder(full));
    else found.push(full);
  }
  return found;
}

function checksum(file: string): string {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

/** One checksum for a whole folder: file names and contents. */
function folderChecksum(folder: string): string {
  const hash = createHash('sha256');
  for (const file of filesUnder(folder)) hash.update(path.relative(folder, file).split(path.sep).join('/')).update(readFileSync(file));
  return hash.digest('hex');
}

// ---------------------------------------------------------------- the sample bank

let bank: ChildProcess | undefined;
let bankOutput = '';

async function stopBank(): Promise<void> {
  const child = bank;
  bank = undefined;
  if (!child || child.exitCode !== null) return;
  const gone = new Promise<void>((resolve) => child.once('exit', () => resolve()));
  child.kill();
  await Promise.race([gone, sleep(5000)]);
  if (child.exitCode === null) child.kill('SIGKILL');
}

/**
 * Builds the sample bank in one language and serves that build. A build is used, not the
 * development server, so this script can run while "npm run mock" is open in another terminal
 * (Vite allows one development server per project) and so nothing is compiled mid-journey.
 */
async function startBank(language: 'en' | 'zh'): Promise<void> {
  await stopBank();
  // Vite's own start script, found through its package file so no shell and no npx is needed.
  const vite = path.join(path.dirname(createRequire(path.join(bankDir, 'package.json')).resolve('vite/package.json')), 'bin', 'vite.js');
  const built = path.join(scratch, `sample-bank-${language}`);
  if (!existsSync(built)) {
    const build = spawnSync(process.execPath, [vite, 'build', '--outDir', built, '--emptyOutDir', '--logLevel', 'error'], {
      cwd: bankDir,
      env: { ...process.env, VITE_DEFAULT_LANGUAGE: language },
      encoding: 'utf8',
    });
    if (build.status !== 0) throw new Error(`The sample bank could not be built.\n${build.stdout}${build.stderr}`);
  }
  bankOutput = '';
  const child = spawn(process.execPath, [vite, 'preview', '--outDir', built, '--port', String(PORT), '--strictPort'], {
    cwd: bankDir,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  bank = child;
  child.stdout?.on('data', (chunk: Buffer) => (bankOutput += chunk.toString()));
  child.stderr?.on('data', (chunk: Buffer) => (bankOutput += chunk.toString()));
  const deadline = Date.now() + 60_000;
  for (;;) {
    if (child.exitCode !== null) throw new Error(`The sample bank did not start on port ${PORT}. Is the port in use? Set AUTOEXPLORE_E2E_PORT to another one.\n${bankOutput}`);
    try {
      const reply = await fetch(`${BASE}/`, { signal: AbortSignal.timeout(2000) });
      if (reply.ok) break;
    } catch {
      // Not up yet.
    }
    if (Date.now() > deadline) throw new Error(`The sample bank did not answer on ${BASE} within a minute.\n${bankOutput}`);
    await sleep(250);
  }
}

let helper: Browser | undefined;

/** A browser for the script's own use: reading one page and comparing pictures. */
async function helperBrowser(): Promise<Browser> {
  helper ??= await chromium.launch({ channel: 'chrome', headless: true }).catch(() => chromium.launch({ headless: true }));
  return helper;
}

/** The words on the Log in button, to see which language the sample bank shows. Also warms the server up. */
async function loginButtonWords(): Promise<string> {
  const browser = await helperBrowser();
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await page.goto(`${BASE}/auth/`, { waitUntil: 'load' });
    return (await page.locator('#loginButton').innerText({ timeout: 30_000 })).trim();
  } finally {
    await context.close();
  }
}

// ---------------------------------------------------------------- workspaces and the command

let workspaceCount = 0;

/** A fresh copy of the sample workspace, pointed at the sample bank this script started. */
function newWorkspace(name: string): string {
  workspaceCount += 1;
  const folder = path.join(scratch, `${String(workspaceCount).padStart(2, '0')}-${name}`);
  cpSync(sampleWorkspace, folder, {
    recursive: true,
    filter: (source) => !['reports', '.autoexplore'].includes(path.basename(source)),
  });
  const configFile = path.join(folder, 'autoexplore.config.yaml');
  const config = readFileSync(configFile, 'utf8');
  const changed = config.replace(/^(\s*base url:\s*)\S+/m, `$1${BASE}`);
  if (changed === config) throw new Error('Could not set "base url" in the copy of the workspace.');
  writeFileSync(configFile, changed, 'utf8');
  return folder;
}

function addFixture(workspace: string, from: string, to: string): string {
  const target = path.join(workspace, to);
  mkdirSync(path.dirname(target), { recursive: true });
  cpSync(path.join(fixtures, from), target, { recursive: true });
  return target;
}

interface CliResult {
  code: number;
  out: string;
}

interface CliOptions {
  env?: Record<string, string>;
  /** Give the command a screen. On Linux with no display this wraps it in xvfb-run. */
  screen?: boolean;
  /** Called with everything printed so far, each time more arrives. */
  watch?: (out: string, child: ChildProcess) => void;
  /** Give the command a keyboard to read from: `child.stdin` can then be written to. */
  keyboard?: boolean;
}

const needsVirtualScreen = process.platform === 'linux' && !process.env['DISPLAY'];
const hasXvfb = needsVirtualScreen && spawnSync('xvfb-run', ['--help'], { stdio: 'ignore' }).error === undefined;

function cli(workspace: string, args: string[], options: CliOptions = {}): Promise<CliResult> {
  return new Promise((resolve, reject) => {
    const wrap = options.screen && needsVirtualScreen;
    const child = spawn(wrap ? 'xvfb-run' : process.execPath, [...(wrap ? ['-a', process.execPath] : []), bin, ...args], {
      cwd: workspace,
      env: { ...process.env, AUTOEXPLORE_NO_OPEN: '1', ...options.env },
      stdio: [options.keyboard ? 'pipe' : 'ignore', 'pipe', 'pipe'],
    });
    let out = '';
    const more = (chunk: Buffer): void => {
      out += chunk.toString();
      options.watch?.(out, child);
    };
    child.stdout?.on('data', more);
    child.stderr?.on('data', more);
    child.on('error', reject);
    child.on('close', (code, signal) => resolve({ code: code ?? (signal === 'SIGKILL' ? 137 : 1), out }));
  });
}

/** The saved record of the run a command just reported. */
function recordOf(workspace: string, out: string): RunRecord {
  const id = /Run (\S+) (?:finished|is paused|was stopped)/.exec(out)?.[1];
  expect(id, `The command did not say which run it was:\n${out}`);
  return JSON.parse(readFileSync(path.join(workspace, 'reports', id, 'results.json'), 'utf8')) as RunRecord;
}

/** The newest run record in the tool's own state folder, for a run that was killed. */
function stateOf(workspace: string): RunRecord {
  const runs = path.join(workspace, '.autoexplore', 'runs');
  const newest = readdirSync(runs).sort().at(-1);
  expect(newest, 'No run was saved.');
  return JSON.parse(readFileSync(path.join(runs, newest, 'run.json'), 'utf8')) as RunRecord;
}

function resultsOf(run: RunRecord): JourneyResult[] {
  return run.plan.map((entry) => run.results[entry.id]).filter((result): result is JourneyResult => result !== undefined);
}

/** What a run did, without times: each journey, its result, and each of its own steps. */
function outline(run: RunRecord): string[] {
  return resultsOf(run).map((result) => {
    const steps = result.steps.filter((step) => step.flow === undefined).map((step) => `${step.label}=${step.status}`);
    return `${result.id}: ${result.status} | ${steps.join(' | ')}`;
  });
}

function stepOf(result: JourneyResult | undefined, label: string): StepResult {
  const step = result?.steps.find((entry) => entry.label === label);
  expect(step, `The step "${label}" is not in the result of ${result?.id ?? 'the journey'}.`);
  return step;
}

function expectAllPassed(run: RunRecord, journeys: number, what: string): void {
  const results = resultsOf(run);
  expectEqual(results.map((result) => `${result.id}: ${result.status}`), run.plan.map((entry) => `${entry.id}: passed`), `${what}: every journey must pass`);
  expectEqual(results.length, journeys, `${what}: number of journeys`);
}

function expectNoSecret(workspace: string, run: RunRecord): void {
  const folder = path.join(workspace, 'reports', run.id);
  for (const file of [path.join(folder, 'index.html'), path.join(folder, 'results.json'), path.join(workspace, '.autoexplore', 'runs', run.id, 'run.json')]) {
    expect(existsSync(file), `${file} was not written.`);
    expect(!readFileSync(file, 'utf8').includes(DEMO_PASSWORD), `${path.relative(workspace, file)} contains the login password.`);
  }
}

interface PictureComparison {
  pictures: number;
  identical: number;
  /** Pictures that differ only by rounding: no channel of any pixel is off by more than 2 of 255. */
  close: Array<{ picture: string; pixels: number; worst: number }>;
  different: Array<{ picture: string; why: string }>;
}

interface PixelDifference {
  /** Set when the two pictures do not have the same size. */
  size: string;
  /** How many pixels differ at all. */
  pixels: number;
  /** The largest difference in one colour channel of one pixel, out of 255. */
  worst: number;
}

/** Runs inside the page: decodes two pictures and compares them pixel by pixel. */
async function pixelDifference(urls: string[]): Promise<PixelDifference> {
  const read = async (url: string): Promise<ImageData> => {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = new OffscreenCanvas(image.naturalWidth, image.naturalHeight);
    const pen = canvas.getContext('2d');
    if (!pen) throw new Error('no canvas');
    pen.drawImage(image, 0, 0);
    return pen.getImageData(0, 0, canvas.width, canvas.height);
  };
  const [x, y] = await Promise.all([read(urls[0] ?? ''), read(urls[1] ?? '')]);
  if (x.width !== y.width || x.height !== y.height) return { size: `${x.width}x${x.height} and ${y.width}x${y.height}`, pixels: 0, worst: 0 };
  let pixels = 0;
  let worst = 0;
  for (let at = 0; at < x.data.length; at += 4) {
    const off = Math.max(
      Math.abs((x.data[at] ?? 0) - (y.data[at] ?? 0)),
      Math.abs((x.data[at + 1] ?? 0) - (y.data[at + 1] ?? 0)),
      Math.abs((x.data[at + 2] ?? 0) - (y.data[at + 2] ?? 0)),
    );
    if (off > 0) pixels += 1;
    if (off > worst) worst = off;
  }
  return { size: '', pixels, worst };
}

async function comparePictures(folderA: string, folderB: string): Promise<PictureComparison> {
  const names = (folder: string): string[] => filesUnder(folder).map((file) => path.relative(folder, file).split(path.sep).join('/'));
  const result: PictureComparison = { pictures: 0, identical: 0, close: [], different: [] };
  const all = Array.from(new Set([...names(folderA), ...names(folderB)])).sort();
  const context = await (await helperBrowser()).newContext();
  const page = await context.newPage();
  try {
    for (const name of all) {
      result.pictures += 1;
      const a = path.join(folderA, name);
      const b = path.join(folderB, name);
      if (!existsSync(a) || !existsSync(b)) {
        result.different.push({ picture: name, why: 'only one of the two runs saved it' });
        continue;
      }
      if (checksum(a) === checksum(b)) {
        result.identical += 1;
        continue;
      }
      const urls = [a, b].map((file) => `data:image/png;base64,${readFileSync(file).toString('base64')}`);
      // Sent to the page as text. The first line stands in for a helper that the TypeScript
      // loader adds around named functions, and which does not exist inside the page.
      const script = `(() => { const __name = (fn) => fn; return (${pixelDifference.toString()})(${JSON.stringify(urls)}); })()`;
      const diff = (await page.evaluate(script)) as PixelDifference;
      if (diff.size) result.different.push({ picture: name, why: `the sizes differ: ${diff.size}` });
      else if (diff.worst <= 2 && diff.pixels <= 200) result.close.push({ picture: name, pixels: diff.pixels, worst: diff.worst });
      else result.different.push({ picture: name, why: `${diff.pixels} pixels differ, by up to ${diff.worst} of 255` });
    }
  } finally {
    await context.close();
  }
  return result;
}

// ---------------------------------------------------------------- recordings

const noScreen = needsVirtualScreen && !hasXvfb;
const NO_SCREEN = 'SKIPPED: this machine has no screen and no xvfb-run, so a visible window cannot be opened.';

/** Runs `autoexplore record` with a script in the place of the person. */
function record(workspace: string, driver: string, args: string[]): Promise<CliResult> {
  return cli(workspace, ['record', ...args], { screen: true, env: { AUTOEXPLORE_RECORD_DRIVER: path.join(drivers, `${driver}.ts`) } });
}

function journeyText(workspace: string, relative: string): string {
  const file = path.join(workspace, 'journeys', `${relative}.yaml`);
  expect(existsSync(file), `journeys/${relative}.yaml was not saved.`);
  return readFileSync(file, 'utf8');
}

function stepsIn(text: string, what: string): Step[] {
  const parsed = parseJourneyText(text, `${what}.yaml`);
  const errors = parsed.problems.filter((problem) => problem.severity === 'error').map((problem) => `line ${problem.line}: ${problem.message}`);
  expectEqual(errors, [], `${what}: the saved file must read back without mistakes`);
  expect(parsed.journey, `${what}: the saved file could not be read.`);
  return parsed.journey.steps;
}

/** One step as a short line: `fill Amount (SGD) @ testid=paynow-amount [with=25.00]`. */
function stepLine(step: Step): string {
  const details = Object.entries(step.details).map(([key, value]) => `${key}=${value}`);
  return `${step.command}${step.name ? ` ${step.name}` : ''}${step.targets.length > 0 ? ` @ ${step.targets.map((entry) => entry.target.raw).join(' | ')}` : ''}${details.length > 0 ? ` [${details.join(', ')}]` : ''}`;
}

/** What every recording must hold to, whatever was recorded (docs/PLAN.md, the exit of Phase 3). */
function expectSoundRecording(text: string, kind: 'journey' | 'flow', what: string): Step[] {
  const steps = stepsIn(text, what);
  const NEEDS_NONE = ['on screen', 'snapshot', 'press', 'open', 'scroll to the bottom'];
  for (const step of steps) {
    const targets = step.targets.map((entry) => entry.target.raw);
    if (!NEEDS_NONE.includes(step.command)) expect(targets.length > 0, `${what}: the step "${stepLine(step)}" has no target.`);
    // Text is a last resort: never the first target, and never anywhere but the end of the list.
    expect(!targets[0]?.startsWith('text='), `${what}: "${stepLine(step)}" is found by its visible text first.`);
    expect(targets.slice(0, -1).every((target) => !target.startsWith('text=')), `${what}: "${stepLine(step)}" has a text target that is not the last one.`);
    expectEqual(new Set(targets).size, targets.length, `${what}: "${stepLine(step)}" must not carry the same target twice`);
  }
  const last = steps.at(-1);
  expectEqual(last?.command, kind === 'journey' ? 'snapshot' : 'on screen', `${what}: the last step of a recorded ${kind}`);
  expect(!text.includes(DEMO_PASSWORD), `${what}: the saved file contains the login password.`);
  return steps;
}

const count = (steps: Step[], command: string): number => steps.filter((step) => step.command === command).length;

/** Workspaces that hold recordings made in English, for the replay in the second language. */
const recorded: Array<{ workspace: string; folder: string; journeys: number }> = [];

// ---------------------------------------------------------------- the probe report

/** Every word and value of the sample bank that must never show up in a probe report. */
function sampleBankContent(): { testIds: string[]; texts: string[]; data: string[] } {
  const source = filesUnder(path.join(bankDir, 'src')).filter((file) => /\.tsx?$/.test(file));
  const testIds = new Set<string>();
  for (const file of source) {
    for (const match of readFileSync(file, 'utf8').matchAll(/(?:data-testid|[tT]estId)=["'`{]*([a-z][\w]*(?:-[\w]+)+)/g)) testIds.add(match[1] as string);
  }
  const strings = readFileSync(path.join(bankDir, 'src', 'i18n', 'strings.ts'), 'utf8');
  const texts = new Set<string>();
  for (const match of strings.matchAll(/\[\s*'((?:[^'\\]|\\.)*)'\s*,\s*'((?:[^'\\]|\\.)*)'\s*\]/g)) {
    const english = (match[1] as string).replace(/\\'/g, "'").replace(/\{\w+\}/g, '').trim();
    // Single common words such as "Date" are also words of the report itself. Sentences are not.
    if (english.split(/\s+/).length >= 2 && english.length >= 8) texts.add(english);
  }
  const data = new Set<string>();
  for (const match of readFileSync(path.join(bankDir, 'src', 'data', 'mockData.ts'), 'utf8').matchAll(/'((?:[^'\\]|\\.){6,})'/g)) {
    const value = match[1] as string;
    // Keys of the text table, such as country.sg, are not shown on the page.
    if (!/^[a-z]+(\.[a-zA-Z]+)+$/.test(value)) data.add(value);
  }
  return { testIds: Array.from(testIds), texts: Array.from(texts), data: Array.from(data) };
}

// ---------------------------------------------------------------- the crawl (Phase 4)

/** The parts of the saved crawl state that the checks read (src/explorer/graph/model.ts). */
interface SavedAction {
  label: string;
  kind?: string;
  status: string;
  note?: string;
  form?: { fields: string[]; variant?: { field: string; label: string; option: string; shown: string }; steps?: Array<{ command?: string; label: string; details?: Record<string, string> }> };
}

interface SavedDecision {
  label: string;
  kind: string;
  options: number;
  treatment: string;
  groups: number[][];
  variants: number[];
}

interface SavedCrawl {
  status: string;
  reason: string;
  area: string | null;
  screens: Record<string, { id: string; kind: string; route: string; name: string; actions: Record<string, SavedAction>; form?: { choices?: SavedDecision[] } }>;
  stuck: Array<{ screen: string; action: string; why: string; fields: Array<{ label: string; kind: string; tried: string[] }>; picture?: string }>;
  journeys?: Array<{ signature: string; title: string; file: string; status: string; reason?: string; ends?: string; screens?: string[] }>;
  whitePages: Array<{ route: string; path: Array<{ label: string }> }>;
  skipped: Array<{ screen: string; label: string; why: string }>;
  newTabLinks: Array<{ screen: string; label: string }>;
  counters: { actions: number; freshLogins: number };
}

function crawlOf(workspace: string): SavedCrawl {
  return JSON.parse(readFileSync(path.join(workspace, '.autoexplore', 'explore', 'crawl.json'), 'utf8')) as SavedCrawl;
}

function actionLogOf(workspace: string): Array<{ number: number; screen: string; action: string; outcome: string }> {
  const file = path.join(workspace, '.autoexplore', 'explore', 'actions.log');
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as { number: number; screen: string; action: string; outcome: string });
}

interface TruthRow {
  name: string;
  section: string;
  address: string;
  kind: string;
  behindForm: boolean;
}

/** The screens of GROUND_TRUTH.md, section 2, read from its tables. */
function groundTruth(): { pages: string[]; overlays: Map<string, number>; white: string[]; rows: TruthRow[] } {
  const text = readFileSync(path.join(bankDir, 'GROUND_TRUTH.md'), 'utf8');
  const part = text.slice(text.indexOf('## 2. Screens'), text.indexOf('## 3.'));
  const rows: TruthRow[] = [];
  let section = '';
  for (const line of part.split('\n')) {
    if (line.startsWith('### ')) section = line.slice(4).trim();
    const cells = line.split('|').map((cell) => cell.trim());
    if (cells.length < 6 || cells[1] === 'Screen' || cells[1]?.startsWith('---')) continue;
    rows.push({ name: cells[1] ?? '', section, address: (cells[2] ?? '').replace(/`/g, ''), kind: cells[3] ?? '', behindForm: cells[5] === 'yes' });
  }
  // The login page and the logged-out page are not part of the crawl: it starts after login and never logs out.
  const reachable = rows.filter((row) => !row.behindForm && row.section !== 'Login');
  const pages = reachable.filter((row) => row.kind === 'page').map((row) => row.address);
  const overlays = new Map<string, number>();
  for (const row of reachable.filter((entry) => entry.kind === 'dialog')) overlays.set(row.address, (overlays.get(row.address) ?? 0) + 1);
  const white = reachable.filter((row) => row.kind.startsWith('white')).map((row) => row.address);
  // 21 pages: 19 before B-63 plus Bond portfolio and Bond transactions. Subscription received
  // (bond portfolio) is the end of a flow, behind its Subscribe request, like Ready to subscribe.
  expectEqual([pages.length, Array.from(overlays.values()).reduce((a, b) => a + b, 0), white.length], [21, 4, 12], 'GROUND_TRUTH.md must list 21 pages, 4 dialogs and menus and 12 white pages reachable without a form');
  return { pages, overlays, white, rows };
}

/** How many of the screens GROUND_TRUTH.md lists as reachable without a form the crawl found: pages by address, dialogs and menus per address. */
function crawlScore(crawl: SavedCrawl): { found: number; total: number; missing: string[]; extra: string[] } {
  const truth = groundTruth();
  const screens = Object.values(crawl.screens);
  const pages = new Set(screens.filter((screen) => screen.kind === 'page').map((screen) => screen.route));
  const missing: string[] = [];
  let found = 0;
  for (const page of truth.pages) {
    if (pages.has(page)) found += 1;
    else missing.push(page);
  }
  for (const [address, count] of truth.overlays) {
    const here = screens.filter((screen) => (screen.kind === 'dialog' || screen.kind === 'menu') && screen.route === address).length;
    found += Math.min(here, count);
    if (here < count) missing.push(`${count - here} dialog or menu on ${address}`);
  }
  const extra = Array.from(pages).filter((page) => !truth.pages.includes(page));
  return { found, total: truth.pages.length + Array.from(truth.overlays.values()).reduce((a, b) => a + b, 0), missing, extra };
}

/** The positive journeys of GROUND_TRUTH.md, section 3: name, screens in order, how many journeys with variants. */
function truthJourneys(): Array<{ name: string; screens: string[]; count: number }> {
  const text = readFileSync(path.join(bankDir, 'GROUND_TRUTH.md'), 'utf8');
  const part = text.slice(text.indexOf('## 3. Positive journeys'), text.indexOf('## 4.'));
  const found: Array<{ name: string; screens: string[]; count: number }> = [];
  for (const line of part.split('\n')) {
    const cells = line.split('|').map((cell) => cell.trim());
    if (cells.length < 8 || cells[1] === 'Journey' || cells[1]?.startsWith('---')) continue;
    found.push({ name: cells[1] ?? '', screens: (cells[3] ?? '').split('→').map((name) => name.trim()), count: Number(cells[5]) });
  }
  // 28 positive journeys: 27 before B-63 plus Subscribe to a bond from the Subscribe tab.
  expectEqual(found.reduce((sum, journey) => sum + journey.count, 0), 28, 'GROUND_TRUTH.md must list 28 positive journeys, variants counted');
  return found;
}

/**
 * Where a positive journey of GROUND_TRUTH.md shows itself in a written journey: the last screen
 * of its path that it did not pass before (a result page, or the form that brings it back to a
 * list), as kind and address. A screen that is not behind a form counts only for a journey that
 * ends with a commit, so a visit without filling the form does not count.
 */
function anchorOf(journey: { screens: string[] }, rows: TruthRow[]): { key: string; commit: boolean } {
  let index = journey.screens.length - 1;
  while (index > 0 && journey.screens.slice(0, index).includes(journey.screens[index] as string)) index -= 1;
  const name = journey.screens[index] as string;
  const row = rows.find((entry) => entry.name === name);
  expect(row, `GROUND_TRUTH.md names the screen "${name}" in a journey but not in its list of screens`);
  return { key: `${row.kind === 'dialog' ? 'dialog' : 'page'} ${row.address}`, commit: !row.behindForm };
}

/** The screens of a crawl as kind and address, sorted: what two crawls are compared by. */
function screenList(crawl: SavedCrawl): string[] {
  return Object.values(crawl.screens)
    .filter((screen) => screen.kind !== 'shell')
    .map((screen) => `${screen.kind} ${screen.route}`)
    .sort();
}

/** The screens the full crawl of check V found, for check X to compare with. */
let fullCrawlScreens: string[] | undefined;
/** The workspace of check V's full crawl, which fills every form: checks Z to AB read it instead of crawling again. */
let fullCrawlWorkspace: string | undefined;

/** Check V's crawled workspace, or a new full crawl when V did not run in this process. */
async function crawledWorkspace(notes: string[]): Promise<string> {
  if (fullCrawlWorkspace) return fullCrawlWorkspace;
  const workspace = newWorkspace('forms');
  const { code, out } = await cli(workspace, ['explore', '--headless']);
  expectEqual(code, 0, `explore must answer 0:\n${out}`);
  expectIncludes(out, 'Nothing is left to click.', 'the crawl must say it finished');
  notes.push('check V did not run, so the sample bank was crawled for this check');
  fullCrawlWorkspace = workspace;
  return workspace;
}

function seedFileOf(workspace: string): string {
  return path.join(workspace, 'explore.seed.yaml');
}

function changeSeed(workspace: string, from: RegExp, to: string): void {
  const file = seedFileOf(workspace);
  const text = readFileSync(file, 'utf8');
  const changed = text.replace(from, to);
  if (changed === text) throw new Error(`Could not change ${String(from)} in the copy of the seed.`);
  writeFileSync(file, changed, 'utf8');
}

/** A crawl report must never hold the sample bank's password. */
function expectNoPassword(workspace: string): void {
  for (const name of ['coverage.md', 'testid-worklist.md']) {
    const text = readFileSync(path.join(workspace, 'reports', name), 'utf8');
    expect(!text.includes(DEMO_PASSWORD), `reports/${name} must not hold the password`);
  }
  expect(!readFileSync(path.join(workspace, '.autoexplore', 'explore', 'crawl.json'), 'utf8').includes(DEMO_PASSWORD), 'the saved crawl must not hold the password');
}

// ---------------------------------------------------------------- the checks

interface Check {
  id: string;
  title: string;
  language: 'en' | 'zh';
  run: () => Promise<string[]>;
}

/** The outline of the plain English run of all five journeys, which later checks compare with. */
let englishOutline: string[] | undefined;
const SHIPPED = ['pay-and-transfer/own-account/tomorrow-happy', 'pay-and-transfer/paynow/mobile-happy', 'services/change-password/neg-confirm-mismatch', 'services/notifications/bills-by-email-happy', 'wealth/srs/contribute-happy'];

const checks: Check[] = [
  {
    id: 'A',
    title: 'lint finds nothing wrong in the sample workspace, and every step that touches an element has a target',
    language: 'en',
    run: async () => {
      const workspace = newWorkspace('lint');
      const { code, out } = await cli(workspace, ['lint']);
      expectEqual(code, 0, `lint must answer 0:\n${out}`);
      expectIncludes(out, '7 files checked: 0 errors, 0 warnings.', 'lint must find nothing');
      return ['7 files, 0 errors, 0 warnings'];
    },
  },
  {
    id: 'B',
    title: 'five journeys pass with one login, and nothing moves by address, back or reload after login',
    language: 'en',
    run: async () => {
      const workspace = newWorkspace('english');
      const { code, out } = await cli(workspace, ['run', '--all', '--headless']);
      expectEqual(code, 0, `the run must answer 0:\n${out}`);
      const run = recordOf(workspace, out);
      expectAllPassed(run, 5, 'English run');
      expectEqual(run.plan.map((entry) => entry.id), SHIPPED, 'the journeys of the run');
      expectEqual(run.logins, 1, 'number of logins in a run of five journeys');
      expectEqual(resultsOf(run).map((result) => result.login), ['fresh', 'reused', 'reused', 'reused', 'reused'], 'how each journey got its login');
      expectIncludes(out, '5 journeys: 5 passed. Logged in 1 time.', 'the summary line');

      const steps = resultsOf(run).flatMap((result) => result.steps);
      expect(steps.every((step) => step.status === 'passed'), 'every step must pass');
      const moves = steps.filter((step) => ['open', 'go back', 'reload'].includes(step.command));
      expectEqual(moves.map((step) => `${step.command} in ${step.flow ?? 'a journey'}`), ['open in common/login'], 'the only typed address is the first step of the login flow');
      const home = steps.filter((step) => step.flow === 'common/go-home' && step.command === 'click');
      expectEqual(home.length, 4, 'the way home between journeys is a click, once per later journey');

      const pictures = filesUnder(path.join(workspace, 'reports', run.id, 'pictures'));
      expect(pictures.length >= 13, `the run must save its snapshots, found ${pictures.length}`);
      expect(existsSync(path.join(workspace, 'reports', 'testid-worklist.md')), 'the test-id worklist must be written');
      expectNoSecret(workspace, run);
      englishOutline = outline(run);
      return [`5 passed, 1 login, ${steps.length} steps, ${pictures.length} pictures`];
    },
  },
  {
    id: 'D',
    title: 'journeys broken on purpose give the right failure reason, and the next journey logs in again',
    language: 'en',
    run: async () => {
      const workspace = newWorkspace('broken');
      addFixture(workspace, 'broken', 'journeys/manual/broken');
      const { code, out } = await cli(workspace, ['run', 'journeys/manual/broken', '--headless']);
      expectEqual(code, 1, `a run with failures must answer 1:\n${out}`);
      const run = recordOf(workspace, out);
      const wanted: Array<[string, string]> = [
        ['broken/1-not-found', 'Element not found'],
        ['broken/2-wrong-screen', 'Wrong screen'],
        ['broken/3-disabled', 'Element disabled'],
        ['broken/4-validation', 'Unexpected validation error'],
        ['broken/5-blank', 'Blank page'],
        ['broken/6-check', 'Check failed'],
        ['broken/7-app-error', 'Blank page'],
      ];
      expectEqual(resultsOf(run).map((result) => [result.id, result.failure?.reason ?? result.status]), wanted, 'the reason of each failure');
      expectEqual(resultsOf(run).map((result) => result.login), wanted.map(() => 'fresh'), 'every journey after a failed one must log in again');
      expectEqual(run.logins, 7, 'number of logins');
      for (const result of resultsOf(run)) {
        const failure = result.failure;
        expect(failure, `${result.id} has no failure`);
        expect(failure.screenshot && existsSync(path.join(workspace, 'reports', run.id, failure.screenshot)), `${result.id}: the failure screenshot was not saved`);
        expect(failure.trace && existsSync(path.join(workspace, 'reports', run.id, failure.trace)), `${result.id}: the trace was not saved`);
        expect(failure.step.line > 0 && failure.step.file.endsWith('.yaml'), `${result.id}: the failing step has no file and line`);
      }
      expectIncludes(out, 'Step "click: PayNow" (journeys/manual/broken/1-not-found.yaml, line 12)', 'the failing step is named with its file and line');
      const detail = (id: string): string => [run.results[id]?.failure?.message ?? '', ...(run.results[id]?.failure?.detail ?? [])].join('\n');
      expectIncludes(detail('broken/1-not-found'), 'card-paynow', 'a missing test id is answered with the closest ones on the page');
      expectIncludes(detail('broken/4-validation'), 'name=mobileNumber', 'the field the app marked as invalid is named');
      expectIncludes(detail('broken/7-app-error'), 'The app reported:', 'an error the app threw is quoted under the blank page');
      expectNoSecret(workspace, run);
      return wanted.map(([id, reason]) => `${id.replace('broken/', '')}: ${reason}`);
    },
  },
  {
    id: 'E',
    title: 'a step whose first target is gone passes as "healed", and the report gives the file and line',
    language: 'en',
    run: async () => {
      const workspace = newWorkspace('healed');
      addFixture(workspace, 'checks/healed.yaml', 'journeys/manual/checks/healed.yaml');
      const { code, out } = await cli(workspace, ['run', 'journeys/manual/checks/healed.yaml', '--headless']);
      expectEqual(code, 0, `the run must answer 0:\n${out}`);
      const run = recordOf(workspace, out);
      expectAllPassed(run, 1, 'healed journey');
      const step = stepOf(run.results['checks/healed'], 'click: PayNow');
      expectEqual(step.healed, { firstTarget: 'testid=card-paynow-before-the-rename', workedTarget: 'testid=card-paynow', byText: false }, 'what the step says about being healed');
      expectEqual(step.line, 13, 'the line of the healed step');
      expectIncludes(out, 'Healed: "click: PayNow" (journeys/manual/checks/healed.yaml, line 13) passed on testid=card-paynow', 'the terminal names the healed step');
      expectIncludes(out, '1 healed step', 'the summary counts it');
      const page = readFileSync(path.join(workspace, 'reports', run.id, 'index.html'), 'utf8');
      expectIncludes(page, 'journeys/manual/checks/healed.yaml, line 13', 'the report gives the file and line');
      expectIncludes(page, 'testid=card-paynow-before-the-rename', 'the report names the target that no longer matches');
      return ['healed on testid=card-paynow, reported with journeys/manual/checks/healed.yaml, line 13'];
    },
  },
  {
    id: 'F',
    title: 'an element found only by its visible text is reported, warned about by lint, and listed first in the worklist',
    language: 'en',
    run: async () => {
      const workspace = newWorkspace('text');
      addFixture(workspace, 'checks/found-by-text.yaml', 'journeys/manual/checks/found-by-text.yaml');
      addFixture(workspace, 'checks/healed-by-text.yaml', 'journeys/manual/checks/healed-by-text.yaml');
      const lint = await cli(workspace, ['lint', 'journeys/manual/checks']);
      expectEqual(lint.code, 0, `warnings alone must not fail lint:\n${lint.out}`);
      expectIncludes(lint.out, 'journeys/manual/checks/found-by-text.yaml, line 14: warning: "text=To my accounts" works only in the language it was recorded in.', 'lint warns about the text target');
      expectIncludes(lint.out, '2 files checked: 0 errors, 2 warnings.', 'lint counts both warnings');

      const { code, out } = await cli(workspace, ['run', 'journeys/manual/checks', '--headless']);
      expectEqual(code, 0, `the run must answer 0:\n${out}`);
      const run = recordOf(workspace, out);
      expectAllPassed(run, 2, 'text journeys');
      const found = stepOf(run.results['checks/found-by-text'], 'click: To my accounts');
      expect(found.foundByText === true && found.tier === 6 && found.healed === undefined, 'the step with only a text target must be marked "found by text"');
      const healed = stepOf(run.results['checks/healed-by-text'], 'click: To my accounts');
      expectEqual(healed.healed, { firstTarget: 'testid=card-own-account-before-the-rename', workedTarget: 'text=To my accounts', byText: true }, 'the step that fell back to text');
      expectIncludes(out, 'Found by text: "click: To my accounts" (journeys/manual/checks/found-by-text.yaml, line 13)', 'the terminal names the step found by text');
      expectIncludes(out, 'Healed by text: "click: To my accounts" (journeys/manual/checks/healed-by-text.yaml, line 13)', 'the terminal names the step healed by text');

      const worklist = readFileSync(path.join(workspace, 'reports', 'testid-worklist.md'), 'utf8');
      const sections = worklist.split('\n').filter((line) => line.startsWith('## '));
      expectEqual(sections[0], '## Found only by visible text (1)', 'the first section of the worklist');
      expectIncludes(worklist, '`text=To my accounts`', 'the worklist lists the element');
      expect(worklist.indexOf('`text=To my accounts`') < worklist.indexOf('## Found by position on the screen'), 'the element found by text comes before those found by position');
      const page = readFileSync(path.join(workspace, 'reports', run.id, 'index.html'), 'utf8');
      expectIncludes(page.toLowerCase(), 'by text', 'the report mentions it');
      return ['found by text and healed by text both reported; lint warns; the worklist starts with "Found only by visible text (1)"'];
    },
  },
  {
    id: 'G',
    title: 'lint reports a step that touches an element but has no target, and such a file is not run',
    language: 'en',
    run: async () => {
      const workspace = newWorkspace('no-target');
      addFixture(workspace, 'checks/no-target.yaml', 'journeys/manual/checks/no-target.yaml');
      const lint = await cli(workspace, ['lint']);
      expectEqual(lint.code, 1, `lint must answer 1:\n${lint.out}`);
      expectIncludes(lint.out, 'journeys/manual/checks/no-target.yaml, line 9: step "click: Pay & transfer" has no target.', 'lint names the step, its file and its line');
      expectIncludes(lint.out, 'Add a "target:" line under it', 'lint says how to fix it');
      const { code, out } = await cli(workspace, ['run', 'journeys/manual/checks/no-target.yaml', '--headless']);
      expectEqual(code, 1, `the run must answer 1:\n${out}`);
      const run = recordOf(workspace, out);
      expectEqual(run.results['checks/no-target']?.failure?.reason, 'Journey file error', 'the reason when a file with mistakes is run');
      expectEqual(run.logins, 0, 'no login is spent on a file that cannot run');
      return ['lint: line 9, step "click: Pay & transfer" has no target; run: Journey file error'];
    },
  },
  {
    id: 'H',
    title: 'retarget changes one target everywhere, leaves manual/ alone unless asked, and writes nothing with --dry-run',
    language: 'en',
    run: async () => {
      const workspace = newWorkspace('retarget');
      const a = addFixture(workspace, 'renamed/a.yaml', 'journeys/generated/renamed/a.yaml');
      const b = addFixture(workspace, 'renamed/b.yaml', 'journeys/generated/renamed/b.yaml');
      const c = addFixture(workspace, 'renamed/c.yaml', 'journeys/manual/renamed/c.yaml');
      const before = [a, b, c].map((file) => readFileSync(file, 'utf8'));
      const journeysBefore = folderChecksum(path.join(workspace, 'journeys'));
      const args = ['retarget', '--from', 'testid=card-paynow-old', '--to', 'testid=card-paynow'];

      const dry = await cli(workspace, [...args, '--dry-run']);
      expectEqual(dry.code, 0, `retarget --dry-run must answer 0:\n${dry.out}`);
      expectEqual(folderChecksum(path.join(workspace, 'journeys')), journeysBefore, '--dry-run must not change any file');
      expectIncludes(dry.out, 'Would change: journeys/generated/renamed/a.yaml, line 15', '--dry-run lists the lines');
      expectIncludes(dry.out, 'Left alone (journeys/manual belongs to people): journeys/manual/renamed/c.yaml, line 15', '--dry-run names the manual file it would leave alone');
      expectIncludes(dry.out, 'Would change 2 steps in 2 files. Nothing was written (--dry-run).', 'the --dry-run summary');

      const real = await cli(workspace, args);
      expectEqual(real.code, 0, `retarget must answer 0:\n${real.out}`);
      const renamed = (text: string): string => text.replace('target: testid=card-paynow-old', 'target: testid=card-paynow');
      expectEqual(readFileSync(a, 'utf8'), renamed(before[0] ?? ''), 'a.yaml: only the target changed, comments and spacing kept');
      expectEqual(readFileSync(b, 'utf8'), renamed(before[1] ?? ''), 'b.yaml: only the target changed');
      expectEqual(readFileSync(c, 'utf8'), before[2], 'the file in journeys/manual must be left alone');

      const manual = await cli(workspace, [...args, '--include-manual']);
      expectEqual(manual.code, 0, `retarget --include-manual must answer 0:\n${manual.out}`);
      expectEqual(readFileSync(c, 'utf8'), renamed(before[2] ?? ''), 'c.yaml is changed with --include-manual');
      expectIncludes(manual.out, 'Changed 1 step in 1 file.', 'the second pass changes only what is left');

      const { code, out } = await cli(workspace, ['run', 'journeys/generated/renamed', 'journeys/manual/renamed', '--headless']);
      expectEqual(code, 0, `the retargeted journeys must pass:\n${out}`);
      expectAllPassed(recordOf(workspace, out), 3, 'retargeted journeys');
      return ['dry run wrote nothing; 2 generated files changed; manual file changed only with --include-manual; all 3 then pass'];
    },
  },
  {
    id: 'I',
    title: 'a journey run alone logs in first, and --fresh-login logs in every time, with the same results',
    language: 'en',
    run: async () => {
      const workspace = newWorkspace('logins');
      const alone = await cli(workspace, ['run', 'journeys/manual/pay-and-transfer/paynow/mobile-happy.yaml', '--headless']);
      expectEqual(alone.code, 0, `the single journey must pass:\n${alone.out}`);
      const single = recordOf(workspace, alone.out);
      expectAllPassed(single, 1, 'a journey run alone');
      expectEqual([single.logins, resultsOf(single)[0]?.login], [1, 'fresh'], 'a journey run alone logs in first');

      const fresh = await cli(workspace, ['run', '--all', '--fresh-login', '--headless']);
      expectEqual(fresh.code, 0, `the run with --fresh-login must pass:\n${fresh.out}`);
      const run = recordOf(workspace, fresh.out);
      expectAllPassed(run, 5, '--fresh-login run');
      expectEqual(run.logins, 5, 'number of logins with --fresh-login');
      expectEqual(resultsOf(run).map((result) => result.login), ['fresh', 'fresh', 'fresh', 'fresh', 'fresh'], 'how each journey got its login');
      const notes = ['alone: 1 login; --fresh-login: 5 logins for 5 journeys'];
      if (englishOutline) {
        expectEqual(outline(run), englishOutline, 'the results with --fresh-login must equal those with one shared login');
        expectEqual(outline(single), englishOutline.filter((line) => line.startsWith('pay-and-transfer/paynow/mobile-happy:')), 'the result of the journey run alone must equal its result in the full run');
        notes.push('results equal to the run with one shared login, step by step');
      }
      return notes;
    },
  },
  {
    id: 'J',
    title: 'doctor reports correctly that reload, back and a typed address log the sample bank out',
    language: 'en',
    run: async () => {
      const workspace = newWorkspace('doctor');
      const good = await cli(workspace, ['doctor', '--headless']);
      expectEqual(good.code, 0, `doctor must answer 0 on the sample workspace:\n${good.out}`);
      for (const line of ['A reload: logs the session out.', 'The back button: logs the session out.', 'A typed address: logs the session out.', '"back and reload log out: yes" in the config is right for this app.', 'Everything the tool needs is in place.']) {
        expectIncludes(good.out, line, 'doctor on the sample workspace');
      }
      expect(!good.out.includes(DEMO_PASSWORD), 'doctor must not print the login password');

      const configFile = path.join(workspace, 'autoexplore.config.yaml');
      writeFileSync(configFile, readFileSync(configFile, 'utf8').replace('back and reload log out: yes', 'back and reload log out: no'), 'utf8');
      const wrong = await cli(workspace, ['doctor', '--headless']);
      expectEqual(wrong.code, 2, `doctor must answer 2 when the config is wrong:\n${wrong.out}`);
      expectIncludes(wrong.out, 'Fix: Set "back and reload log out: yes" in autoexplore.config.yaml.', 'doctor says what to change');

      // The output is made to be photographed and passed on: no word of the page may be in it,
      // also not when a flow fails on a step that is full of them.
      const content = sampleBankContent();
      const leakedIn = (out: string): string[] => [...content.testIds, ...content.texts, ...content.data, 'demo.user', DEMO_PASSWORD].filter((word) => out.includes(word));
      expectEqual(leakedIn(good.out), [], 'page content found in the doctor output');
      const sentence = content.texts.find((text) => /^[A-Za-z]+( [A-Za-z]+){2,}$/.test(text));
      const testId = content.testIds[0];
      expect(sentence !== undefined && testId !== undefined, 'the sample bank has a sentence and a test id to try with');
      const broken = newWorkspace('doctor-broken');
      const loginFile = path.join(broken, 'journeys', 'common', 'login.yaml');
      const brokenLogin = readFileSync(loginFile, 'utf8').replace('  - click: Log in\n    target: id=loginButton', `  - click: ${sentence}\n    target: testid=${testId}-gone`);
      expectIncludes(brokenLogin, `testid=${testId}-gone`, 'the login flow broken for this check');
      writeFileSync(loginFile, brokenLogin, 'utf8');
      const brokenLine = brokenLogin.split('\n').findIndex((line) => line.includes(`click: ${sentence}`)) + 1;
      writeFileSync(path.join(broken, 'journeys', 'common', 'go-home.yaml'), `flow: Go to the home screen\nsteps:\n  - click: ${sentence}\n`, 'utf8');

      const failing = await cli(broken, ['doctor', '--headless']);
      expectEqual(failing.code, 2, `doctor must answer 2 when the login flow fails:\n${failing.out}`);
      expectIncludes(failing.out, 'journeys/common/go-home.yaml has a mistake on line 3. "autoexplore lint journeys/common/go-home.yaml" says what.', 'doctor says where a flow file is wrong');
      expectIncludes(failing.out, 'The login flow failed. Reason: Element not found.', 'doctor gives the reason from the fixed list');
      expectIncludes(failing.out, `Failing step: journeys/common/login.yaml, line ${brokenLine}, command "click".`, 'doctor gives the file, the line and the command');
      expectIncludes(failing.out, 'autoexplore doctor --details', 'doctor says how to read more');
      expect(!failing.out.includes('detail:'), `doctor prints no detail lines unless asked:\n${failing.out}`);
      expectEqual(leakedIn(failing.out), [], 'page content found in the doctor output of a failed login');

      const detailed = await cli(broken, ['doctor', '--headless', '--details']);
      expectEqual(detailed.code, 2, `doctor --details must answer 2 as well:\n${detailed.out}`);
      expectIncludes(detailed.out, 'To pass the result on, run "autoexplore doctor" without --details.', 'doctor --details says it is not for sharing');
      expectIncludes(detailed.out, `detail: the step as written is "click: ${sentence}".`, 'doctor --details shows the step');
      expectIncludes(detailed.out, `testid=${testId}-gone`, 'doctor --details shows the target that was not found');
      expect(!detailed.out.includes(DEMO_PASSWORD), 'doctor --details must not print the login password');
      return ['all three log out; a config that says otherwise is reported with the fix', 'a failed login is reported by reason, file, line and command; words of the page come only with --details'];
    },
  },
  {
    id: 'K',
    title: 'a paused run, a stopped run and a killed run all resume and finish, with one report and no journey run twice',
    language: 'en',
    run: async () => {
      const notes: string[] = [];
      const afterTwo = (act: (child: ChildProcess) => void): ((out: string, child: ChildProcess) => void) => {
        let done = false;
        return (out, child) => {
          if (done || !out.includes('[2/5]')) return;
          done = true;
          act(child);
        };
      };
      const finishAndCompare = async (workspace: string, early: RunRecord, what: string): Promise<void> => {
        const kept = Object.fromEntries(Object.entries(early.results).map(([id, result]) => [id, result.startedAt]));
        const { code, out } = await cli(workspace, ['run', '--resume', '--headless']);
        expectEqual(code, 0, `${what}: --resume must finish with 0:\n${out}`);
        expectIncludes(out, `Continuing run ${early.id}: ${Object.keys(kept).length} of 5 journeys already have a result.`, `${what}: --resume says where it continues`);
        const run = recordOf(workspace, out);
        expectEqual([run.id, run.status], [early.id, 'finished'], `${what}: the same run is finished`);
        expectAllPassed(run, 5, `${what}, after --resume`);
        for (const [id, startedAt] of Object.entries(kept)) expectEqual(run.results[id]?.startedAt, startedAt, `${what}: ${id} was finished before and must not run again`);
        const reports = readdirSync(path.join(workspace, 'reports')).filter((name) => statSync(path.join(workspace, 'reports', name)).isDirectory());
        expectEqual(reports, [early.id], `${what}: one report for the whole run`);
        const again = await cli(workspace, ['run', '--resume', '--headless']);
        expectEqual(again.code, 2, `${what}: with nothing left, --resume must say so:\n${again.out}`);
        expectIncludes(again.out, 'There is no paused, stopped or interrupted run to continue.', `${what}: nothing left to resume`);
        notes.push(`${what}: ${Object.keys(kept).length} journeys done before, ${5 - Object.keys(kept).length} run by --resume, one report`);
      };

      if (process.platform === 'win32') {
        notes.push('pause: not checked here. Windows cannot send Ctrl+C to another program from a script. Press Ctrl+C in the terminal instead.');
      } else {
        const paused = newWorkspace('pause');
        const first = await cli(paused, ['run', '--all', '--headless'], { watch: afterTwo((child) => child.kill('SIGINT')) });
        expectEqual(first.code, 130, `a paused run must answer 130:\n${first.out}`);
        expectIncludes(first.out, 'Pausing after the journey in progress.', 'the run says it is pausing');
        const early = recordOf(paused, first.out);
        expectEqual(early.status, 'paused', 'the state of the run after Ctrl+C');
        const done = Object.keys(early.results).length;
        expect(done >= 2 && done < 5, `the run must stop midway, it has ${done} results`);
        expect(Object.values(early.results).every((result) => result.status === 'passed'), 'the journey in progress must be finished, not cut off');
        await finishAndCompare(paused, early, 'paused');

        // Ctrl+C twice: stop at once. The journey in progress is cut off and gets no result.
        const stopped = newWorkspace('stop');
        const second = await cli(stopped, ['run', '--all', '--headless'], {
          watch: afterTwo((child) => {
            child.kill('SIGINT');
            setTimeout(() => child.kill('SIGINT'), 300);
          }),
        });
        expectEqual(second.code, 130, `a stopped run must answer 130:\n${second.out}`);
        expectIncludes(second.out, 'Stopping now.', 'the run says it is stopping');
        const cutOff = recordOf(stopped, second.out);
        expectEqual([cutOff.status, Object.keys(cutOff.results).length], ['stopped', 2], 'the state of the run after Ctrl+C twice, and its results');
        await finishAndCompare(stopped, cutOff, 'stopped');
      }

      const killed = newWorkspace('kill');
      const cut = await cli(killed, ['run', '--all', '--headless'], { watch: afterTwo((child) => child.kill('SIGKILL')) });
      expect(cut.code !== 0, 'the killed run must not answer 0');
      const early = stateOf(killed);
      expectEqual(early.status, 'running', 'a killed run is left marked as running');
      expectEqual(Object.keys(early.results).length, 2, 'results saved before the run was killed');
      await finishAndCompare(killed, early, 'killed');
      return notes;
    },
  },
  {
    id: 'L',
    title: 'the same run with --headless and with --headed gives the same results and the same pictures',
    language: 'en',
    run: async () => {
      if (needsVirtualScreen && !hasXvfb) return ['SKIPPED: this machine has no screen and no xvfb-run, so a visible window cannot be opened.'];
      const workspace = newWorkspace('headed');
      const hidden = await cli(workspace, ['run', '--all', '--headless']);
      expectEqual(hidden.code, 0, `the headless run must pass:\n${hidden.out}`);
      const shown = await cli(workspace, ['run', '--all', '--headed'], { screen: true });
      expectEqual(shown.code, 0, `the headed run must pass:\n${shown.out}`);
      const a = recordOf(workspace, hidden.out);
      const b = recordOf(workspace, shown.out);
      expectEqual([a.headless, b.headless], [true, false], 'which run had a window');
      expectEqual(outline(b), outline(a), 'the results with a window must equal those without');
      const pictures = await comparePictures(path.join(workspace, 'reports', a.id, 'pictures'), path.join(workspace, 'reports', b.id, 'pictures'));
      expectEqual(pictures.different, [], 'pictures that differ between the two runs');
      expect(pictures.pictures >= 13, `both runs must save their snapshots, found ${pictures.pictures}`);
      const notes = [`${pictures.pictures} pictures: ${pictures.identical} identical byte for byte`];
      for (const close of pictures.close) notes.push(`${close.picture}: ${close.pixels} pixels differ by ${close.worst} of 255 (rounding at the edge of a shape, not visible)`);
      return notes;
    },
  },
  {
    id: 'M',
    title: 'a shared flow that fails three times in a row stops the run, and --failed runs what did not pass',
    language: 'en',
    run: async () => {
      const workspace = newWorkspace('blocked');
      const wrongPassword = 'Wrong-Pass-0000';
      const blocked = await cli(workspace, ['run', '--all', '--headless'], { env: { AUTOEXPLORE_LOGIN_PASSWORD: wrongPassword } });
      expectEqual(blocked.code, 1, `the run must answer 1:\n${blocked.out}`);
      const run = recordOf(workspace, blocked.out);
      expectEqual(resultsOf(run).map((result) => result.status), ['blocked', 'blocked', 'blocked', 'skipped', 'skipped'], 'the state of each journey');
      expectEqual(resultsOf(run).slice(0, 3).map((result) => result.failure?.reason), ['Shared flow failed', 'Shared flow failed', 'Shared flow failed'], 'the reason of the blocked journeys');
      expectIncludes(blocked.out, 'A shared flow failed 3 times in a row', 'the run says why it stopped');
      const folder = path.join(workspace, 'reports', run.id);
      for (const file of ['index.html', 'results.json']) {
        expect(!readFileSync(path.join(folder, file), 'utf8').includes(wrongPassword), `${file} contains the password that was given through the environment`);
      }
      expect(!blocked.out.includes(wrongPassword), 'the terminal shows the password that was given through the environment');

      const again = await cli(workspace, ['run', '--failed', '--headless']);
      expectEqual(again.code, 0, `--failed must pass once the login works again:\n${again.out}`);
      const second = recordOf(workspace, again.out);
      expectAllPassed(second, 5, '--failed after a blocked run');
      expectEqual(second.logins, 1, 'number of logins in the second run');

      addFixture(workspace, 'broken/1-not-found.yaml', 'journeys/manual/broken/1-not-found.yaml');
      const mixed = await cli(workspace, ['run', '--all', '--headless']);
      expectEqual(mixed.code, 1, `the run with one broken journey must answer 1:\n${mixed.out}`);
      const onlyFailed = await cli(workspace, ['run', '--failed', '--headless']);
      const third = recordOf(workspace, onlyFailed.out);
      expectEqual(third.plan.map((entry) => entry.id), ['broken/1-not-found'], '--failed plans only the journey that did not pass');
      expectEqual(onlyFailed.code, 1, 'the broken journey still fails');
      return ['3 blocked, 2 skipped, the password from the environment is masked', '--failed then ran the 5 that had not passed; later, only the 1 that failed'];
    },
  },
  {
    id: 'N',
    title: 'init, commands and report work from the command line',
    language: 'en',
    run: async () => {
      const folder = path.join(scratch, 'new-app');
      const init = await cli(scratch, ['init', folder]);
      expectEqual(init.code, 0, `init must answer 0:\n${init.out}`);
      expectIncludes(init.out, 'created  autoexplore.config.yaml', 'init lists what it created');
      const lint = await cli(folder, ['lint']);
      expectEqual(lint.code, 0, `the starter files must pass lint:\n${lint.out}`);
      expect(existsSync(path.join(folder, '.env.example')), 'init writes the sample .env.example (B-51)');
      const doctor = await cli(folder, ['doctor', '--headless']);
      expectEqual(doctor.code, 2, `doctor must answer 2 while the secrets hold their sample values (B-51):\n${doctor.out}`);
      expectIncludes(doctor.out, 'secrets.local.yaml: login.username still holds its sample value.', 'doctor names the secret still at its sample value');
      const second = await cli(scratch, ['init', folder]);
      expectIncludes(second.out, 'kept     autoexplore.config.yaml (it was already there)', 'init never overwrites');

      const list = await cli(scratch, ['commands']);
      expectEqual(list.code, 0, 'commands must answer 0');
      expectIncludes(list.out, 'pick date', 'commands lists the commands');
      const later = await cli(scratch, ['guide']);
      expectEqual(later.code, 2, 'a command that is not built yet answers 2');
      expectIncludes(later.out, 'is not built yet', 'and says so');

      const workspace = newWorkspace('report');
      const none = await cli(workspace, ['report']);
      expectEqual(none.code, 2, 'report with no run answers 2');
      const run = await cli(workspace, ['run', 'journeys/manual/services/change-password', '--headless']);
      expectEqual(run.code, 0, `the run must pass:\n${run.out}`);
      const report = await cli(workspace, ['report']);
      expectEqual(report.code, 0, 'report must answer 0');
      expectIncludes(report.out, path.join('reports', recordOf(workspace, run.out).id, 'index.html'), 'report prints the path of the page');
      const nothing = await cli(workspace, ['run']);
      expectEqual(nothing.code, 2, 'run with nothing to run answers 2');
      expectIncludes(nothing.out, 'Say what to run', 'and says what is missing');
      return ['init creates and never overwrites; commands lists; report prints the page; setup mistakes answer 2'];
    },
  },
  {
    id: 'O',
    title: 'the PayNow journey recorded through the real command has a target on every step, uses text only as a last resort, ends with a snapshot and replays',
    language: 'en',
    run: async () => {
      if (noScreen) return [NO_SCREEN];
      const workspace = newWorkspace('record-paynow');
      const { code, out } = await record(workspace, 'paynow', ['--name', 'recorded/paynow/mobile-happy']);
      expectEqual(code, 0, `record must answer 0:\n${out}`);
      expectIncludes(out, 'Saved journeys/manual/recorded/paynow/mobile-happy.yaml', 'record says where it saved');
      expect(!out.includes(DEMO_PASSWORD), 'record must not print the login password');
      const text = journeyText(workspace, 'manual/recorded/paynow/mobile-happy');
      expectIncludes(text, 'journey: Mobile happy\ntags: [recorded, paynow, positive]\nuse: common/login\n\nsteps:\n', 'the head of the saved file');
      const steps = expectSoundRecording(text, 'journey', 'PayNow');

      // Typing is one step per field, a dropdown is one step, and the six boxes of the one-time password are one field.
      const fills = steps.filter((step) => step.command === 'fill').map(stepLine);
      expectEqual(fills, [
        'fill Mobile number @ name=mobileNumber [with=+6581234567]',
        'fill Amount (SGD) @ testid=paynow-amount [with=25.00]',
        fills[2],
        'fill One-time password @ dialog > otp[1] [with=123456]',
      ], 'the fill steps');
      expect(/^fill .+ @ form > textbox\[3\] \[with=Test transfer\]$/.test(fills[2] ?? ''), `the field with no test id and no name is found by its place in the form: ${fills[2]}`);
      expectEqual(steps.filter((step) => step.command === 'select').map(stepLine), ['select From @ testid=paynow-from-account [option=value=acc-1]'], 'the dropdown is one step, by the value of the option');
      const screens = steps.filter((step) => step.command === 'on screen').map((step) => step.details['route'] ?? step.targets[0]?.target.raw);
      expectEqual(screens, ['/accountsDashboard', '/paymentTransfer', '/payNow', '/reviewAndConfirm/paynow', 'dialog', '/transferResult/paynow'], 'the screens the journey names');
      expectEqual(count(steps, 'snapshot'), screens.length, 'one snapshot for each screen');
      // The home page greets the person by name. Its screen is called "Home" all the same.
      expectEqual(stepLine(steps[0] as Step), 'on screen Home [route=/accountsDashboard]', 'the first step names the home page by its fixed name');
      const byText = steps.filter((step) => step.targets.some((entry) => entry.target.raw.startsWith('text=')));
      expectEqual(byText.map(stepLine), [], 'no step of this journey needs its visible text');

      const lint = await cli(workspace, ['lint', 'journeys/manual/recorded']);
      expectEqual(lint.code, 0, `lint must accept the recording:\n${lint.out}`);
      expectIncludes(lint.out, '0 errors, 0 warnings', 'lint finds nothing in the recording');
      const replay = await cli(workspace, ['run', 'journeys/manual/recorded', '--headless']);
      expectEqual(replay.code, 0, `the recording must replay:\n${replay.out}`);
      expectAllPassed(recordOf(workspace, replay.out), 1, 'replay of the recording');
      recorded.push({ workspace, folder: 'journeys/manual/recorded', journeys: 1 });
      return [`${steps.length} steps: ${count(steps, 'fill')} fill, ${count(steps, 'select')} select, ${count(steps, 'click')} click, ${screens.length} screens each with a snapshot; no text target; replays`];
    },
  },
  {
    id: 'P',
    title: 'recordings of a calendar, radio buttons, a checkbox, an upload, menus, dialogs and keyboard use are written as the right commands and replay',
    language: 'en',
    run: async () => {
      if (noScreen) return [NO_SCREEN];
      const workspace = newWorkspace('record-kinds');
      const notes: string[] = [];
      const made: Record<string, Step[]> = {};
      const played = ['own-transfer', 'other-transfer', 'notifications', 'card-apply', 'upload', 'payees', 'keyboard', 'keyboard-choices'];
      const told: Record<string, string> = {};
      for (const driver of played) {
        const { code, out } = await record(workspace, driver, ['--name', `kinds/${driver}`]);
        expectEqual(code, 0, `record of ${driver} must answer 0:\n${out}`);
        told[driver] = out;
        made[driver] = expectSoundRecording(journeyText(workspace, `manual/kinds/${driver}`), 'journey', driver);
      }
      const lines = (driver: string, command: string): string[] => (made[driver] ?? []).filter((step) => step.command === command).map(stepLine);

      // A day clicked in the calendar is written relative to today, and only the last pick counts.
      expectEqual(lines('own-transfer', 'pick date'), ['pick date When @ form > date[1] [date=tomorrow]'], 'the calendar');
      // The open calendar is part of the date field, not a dialog screen; its month dropdown is not a step (B-35).
      expectEqual(lines('own-transfer', 'on screen').filter((line) => line.includes('@ dialog')), [], 'no dialog screen for the open calendar');
      expectEqual(lines('own-transfer', 'click').filter((line) => /DsDatePicker|month|option/i.test(line)), [], 'no click inside the calendar is written');
      expectEqual(lines('own-transfer', 'select').map((line) => line.replace(/^select \S+ /, '')), ['@ testid=own-from [option=value=acc-1]', '@ form > select[2] [option=value=acc-2]'], 'the two dropdowns of the own transfer');
      // A field with suggestions: picked with the mouse it is a select by position, typed it is fill and keys.
      expectEqual(lines('other-transfer', 'select')[0], 'select Bank or institution @ testid=other-bank [option=2]', 'the suggestion picked with the mouse');
      expectEqual(lines('keyboard', 'press'), ['press ArrowDown @ form > autocomplete[1]', 'press Enter @ form > autocomplete[1]', 'press Enter @ name=accountNumber', 'press Escape'], 'the keys');
      expect(!lines('keyboard', 'click').some((line) => line.includes('payee-save')), 'Enter in the form sends it: the click the browser makes on the Save button is not a step');
      // Radio buttons are a select on the group, by the value of the choice.
      // A link that opens a new tab is not a step: a replay stays in the app's own tab (B-34).
      expectIncludes(told['notifications'] ?? '', '(left out: a click on a link that opens a new tab; a replay stays in the app)', 'record says the footer link was left out');
      expectEqual(lines('notifications', 'click').filter((line) => line.includes('Terms') || line.includes('footer')), [], 'no click on the footer link is written');
      expectEqual(lines('notifications', 'select'), ['select Send alerts by @ main > radio[1] [option=value=EMAIL]', 'select Notify me for amounts above @ main > select[2] [option=value=1000]'], 'the radio group and the stock dropdown');
      expectEqual(lines('card-apply', 'select')[0], 'select Choose a card @ main > radio[1] [option=value=GOLD]', 'the radio group of the card application');
      expectEqual(lines('card-apply', 'check'), ['check I accept the terms and conditions. @ testid=card-terms'], 'the checkbox');
      expectEqual(lines('card-apply', 'fill'), ['fill Yearly income (SGD) @ name=annualIncome [with=60000]'], 'a value typed, removed and typed again is one fill with what the field holds in the end');
      // The click that opens the file window is left out: a replay attaches the file directly.
      expectEqual(lines('upload', 'upload'), ['upload Choose file @ testid=upload-input'], 'the upload');
      expect(!lines('upload', 'click').some((line) => line.includes('Choose file')), 'the click that opened the file window must not be a step');
      // A menu behind an icon button in a table row, and dialogs opened, closed with Escape and confirmed.
      expectEqual(lines('payees', 'click')[1], 'click Payee options @ testid=payee-table > row[1] > icon button[1]', 'the button in the first row of the table');
      expect(lines('payees', 'click').includes('click Edit @ menu > menu item[1] | text=Edit'), `the menu item gets a place first and its text last: ${lines('payees', 'click').join('; ')}`);
      expectEqual(lines('payees', 'press'), ['press Escape', 'press Escape'], 'Escape closes the menu, then a dialog');
      expectEqual(lines('payees', 'on screen').filter((line) => line.includes('@ dialog')).length, 3, 'each dialog is named as a screen');
      // A menu item and two options taken with Enter: the browser makes no click for those, the key is heard.
      expect(lines('keyboard-choices', 'click').includes('click Edit @ menu > menu item[1] | text=Edit'), `Enter on a menu item is written as the click it stands for: ${lines('keyboard-choices', 'click').join('; ')}`);
      expectEqual(lines('keyboard-choices', 'select'), ['select From @ testid=paynow-from-account [option=value=acc-2]', 'select Notify me for amounts above @ main > select[1] [option=value=500]'], 'options chosen with the arrow keys and Enter');
      expectEqual(lines('keyboard-choices', 'press'), ['press Escape'], 'the keys that chose are not written a second time as key presses');

      const lint = await cli(workspace, ['lint', 'journeys/manual/kinds']);
      expectEqual(lint.code, 0, `lint must accept the recordings:\n${lint.out}`);
      const replay = await cli(workspace, ['run', 'journeys/manual/kinds', '--headless']);
      expectEqual(replay.code, 0, `the recordings must replay:\n${replay.out}`);
      const run = recordOf(workspace, replay.out);
      expectAllPassed(run, played.length, 'replay of the recordings');
      expect(resultsOf(run).flatMap((result) => result.steps).every((step) => step.status === 'passed'), 'every step must pass on its first target: nothing healed');
      recorded.push({ workspace, folder: 'journeys/manual/kinds', journeys: played.length });
      const total = Object.values(made).reduce((sum, steps) => sum + steps.length, 0);
      const textOnly = Object.values(made).flat().filter((step) => step.targets.some((entry) => entry.target.raw.startsWith('text='))).length;
      notes.push(`${played.length} recordings, ${total} steps, all replay with no healed step`);
      notes.push(`${textOnly} steps carry a text target, each as the last entry after a text-free one`);
      return notes;
    },
  },
  {
    id: 'Q',
    title: 'a password typed while recording is never written: a known one becomes its name in the secrets file, an unknown one a name to add',
    language: 'en',
    run: async () => {
      if (noScreen) return [NO_SCREEN];
      const NEW_PASSWORD = 'Fresh#2026';
      const workspace = newWorkspace('record-secrets');
      const { code, out } = await record(workspace, 'change-password', ['--name', 'services/change-password/recorded']);
      expectEqual(code, 0, `record must answer 0:\n${out}`);
      const text = journeyText(workspace, 'manual/services/change-password/recorded');
      const steps = expectSoundRecording(text, 'journey', 'change password');
      expectEqual(steps.filter((step) => step.command === 'fill').map(stepLine), [
        'fill Current password @ testid=password-current [with=${login.password}]',
        'fill New password @ name=newPassword [with=${recorded.new-password}]',
        'fill Confirm new password @ form > password[3] [with=${recorded.new-password}]',
      ], 'the three password fields');
      for (const [where, content] of [['the saved file', text], ['what record printed', out]] as const) {
        expect(!content.includes(NEW_PASSWORD) && !content.includes(DEMO_PASSWORD), `${where} contains a password.`);
      }
      expectIncludes(out, 'The password typed into "New password" was not written to the file.', 'record says which password is missing');
      expectIncludes(out, 'Add it to secrets.local.yaml:\n  recorded:\n    new-password: <the password>', 'and how to add it');
      expect(!out.includes('typed into "Current password"') && !out.includes('typed into "Confirm new password"'), 'a known password, and the same password typed twice, are not asked for again');

      const before = await cli(workspace, ['lint', 'journeys/manual/services/change-password/recorded.yaml']);
      expectEqual(before.code, 1, `until the password is added, lint must point at it:\n${before.out}`);
      expectIncludes(before.out, 'recorded.new-password', 'lint names the missing value');
      const secrets = path.join(workspace, 'secrets.local.yaml');
      writeFileSync(secrets, `${readFileSync(secrets, 'utf8')}\nrecorded:\n  new-password: "${NEW_PASSWORD}"\n`, 'utf8');
      const after = await cli(workspace, ['lint', 'journeys/manual/services/change-password/recorded.yaml']);
      expectEqual(after.code, 0, `with the password added, lint must accept the file:\n${after.out}`);
      const replay = await cli(workspace, ['run', 'journeys/manual/services/change-password/recorded.yaml', '--headless']);
      expectEqual(replay.code, 0, `the recording must replay:\n${replay.out}`);
      const run = recordOf(workspace, replay.out);
      expectAllPassed(run, 1, 'replay of the recording');
      expectNoSecret(workspace, run);
      for (const file of [path.join(workspace, 'reports', run.id, 'index.html'), path.join(workspace, 'reports', run.id, 'results.json')]) {
        expect(!readFileSync(file, 'utf8').includes(NEW_PASSWORD), `${path.relative(workspace, file)} contains the new password.`);
      }
      return ['known password written as ${login.password}; unknown one as ${recorded.new-password}, once for both fields; neither is in the file, the output or the report'];
    },
  },
  {
    id: 'R',
    title: 'the login and go-home flows can be recorded in a workspace that has none, a recording can carry on after a journey, and an older file is kept',
    language: 'en',
    run: async () => {
      if (noScreen) return [NO_SCREEN];
      const workspace = newWorkspace('record-flows');
      rmSync(path.join(workspace, 'journeys', 'common'), { recursive: true });

      const login = await record(workspace, 'login', ['--flow', 'common/login']);
      expectEqual(login.code, 0, `record of the login flow must answer 0:\n${login.out}`);
      expect(!login.out.includes(DEMO_PASSWORD), 'record must not print the login password');
      const loginSteps = expectSoundRecording(journeyText(workspace, 'common/login'), 'flow', 'login flow');
      // The two pages the config knows are named "Login" and "Home", not by the greeting on the page.
      expectEqual(loginSteps.map(stepLine), [
        'open /auth/',
        'on screen Login [route=/auth/]',
        'fill Username @ form > textbox[1] [with=${login.username}]',
        'fill Password @ type=password | form > password[1] [with=${login.password}]',
        'click Log in @ id=loginButton',
        'on screen Home [route=/accountsDashboard]',
      ], 'the recorded login flow');

      const home = await record(workspace, 'go-home', ['--flow', 'common/go-home', '--after', 'common/login']);
      expectEqual(home.code, 0, `record of the go-home flow must answer 0:\n${home.out}`);
      const homeSteps = expectSoundRecording(journeyText(workspace, 'common/go-home'), 'flow', 'go-home flow');
      expectEqual(homeSteps.map(stepLine), ['click Accounts @ testid=nav-accounts', 'on screen Home [route=/accountsDashboard]'], 'the recorded go-home flow');

      const doctor = await cli(workspace, ['doctor', '--headless']);
      expectEqual(doctor.code, 0, `doctor must accept the recorded flows:\n${doctor.out}`);
      expectIncludes(doctor.out, 'The login flow works and reaches the home page.', 'doctor logs in with the recorded flow');
      expectIncludes(doctor.out, 'common/go-home leads back to the home page by clicking.', 'doctor goes home with the recorded flow');
      const all = await cli(workspace, ['run', '--all', '--headless']);
      expectEqual(all.code, 0, `the shipped journeys must pass on the recorded flows:\n${all.out}`);
      const run = recordOf(workspace, all.out);
      expectAllPassed(run, 5, 'the shipped journeys on the recorded flows');
      expectEqual(run.logins, 1, 'logins in that run');

      // Carry on where a journey ends: its steps are copied, the new ones follow.
      const args = ['--name', 'recorded/own-then-home', '--after', 'pay-and-transfer/own-account/tomorrow-happy', '--title', 'Own transfer, then home'];
      const more = await record(workspace, 'back-home', args);
      expectEqual(more.code, 0, `record --after a journey must answer 0:\n${more.out}`);
      const text = journeyText(workspace, 'manual/recorded/own-then-home');
      const steps = expectSoundRecording(text, 'journey', 'recording after a journey');
      const original = stepsIn(journeyText(workspace, 'manual/pay-and-transfer/own-account/tomorrow-happy'), 'the journey it carries on from');
      expectIncludes(text, 'journey: Own transfer, then home\n', 'the title given with --title');
      expectEqual(steps.slice(0, original.length).map(stepLine), original.map(stepLine), 'the steps of the journey it carries on from, copied');
      expectEqual(steps.slice(original.length).map(stepLine).map((line) => line.replace(/^on screen .*? \[/, 'on screen [')), ['click Back to accounts @ testid=result-home', 'on screen [route=/accountsDashboard]', 'snapshot'], 'the steps recorded after it');
      const replay = await cli(workspace, ['run', 'journeys/manual/recorded', '--headless']);
      expectEqual(replay.code, 0, `the longer journey must replay:\n${replay.out}`);

      // Recording under a name that is taken keeps the older file.
      const again = await record(workspace, 'back-home', args);
      expectEqual(again.code, 0, `the second recording must answer 0:\n${again.out}`);
      expectIncludes(again.out, 'The file that was there before is kept as journeys/manual/recorded/own-then-home.yaml.bak.', 'record says where the older file is');
      expectEqual(readFileSync(path.join(workspace, 'journeys', 'manual', 'recorded', 'own-then-home.yaml.bak'), 'utf8'), text, 'the older file, unchanged');
      const lint = await cli(workspace, ['lint']);
      expectEqual(lint.code, 0, `lint must accept the workspace, and must not read the .bak file:\n${lint.out}`);
      expectIncludes(lint.out, '8 files checked', 'lint reads the journeys and flows, not the kept copy');

      // What record refuses, and what it does when the person does nothing.
      const hidden = await cli(workspace, ['record', '--name', 'x', '--headless']);
      expectEqual(hidden.code, 2, `record --headless is refused:\n${hidden.out}`);
      const unnamed = await cli(workspace, ['record']);
      expectEqual(unnamed.code, 2, `record with no name is refused:\n${unnamed.out}`);
      const both = await cli(workspace, ['record', '--name', 'x', '--flow', 'common/y']);
      expectEqual(both.code, 2, `record with a name and a flow is refused:\n${both.out}`);
      const lost = await cli(workspace, ['record', '--name', 'x', '--after', 'no/such-journey']);
      expectEqual(lost.code, 2, `record after a journey that does not exist is refused:\n${lost.out}`);
      const idle = await record(workspace, 'nothing', ['--name', 'recorded/nothing']);
      expectEqual(idle.code, 1, `a recording in which nothing was done answers 1:\n${idle.out}`);
      expectIncludes(idle.out, 'Nothing was done in the browser, so no file was saved.', 'and says so');
      expect(!existsSync(path.join(workspace, 'journeys', 'manual', 'recorded', 'nothing.yaml')), 'no file may be saved for a recording in which nothing was done');
      return ['login and go-home recorded from nothing; doctor and the 5 shipped journeys pass on them', 'a recording after a journey copies its steps and replays; the older file is kept as .bak; four wrong uses answer 2; an empty recording saves nothing'];
    },
  },
  {
    id: 'T',
    title: 'probe describes how a page is built in lines of at most 72 characters, opens and closes each popup, and writes no text, value, test id or name of the page',
    language: 'en',
    run: async () => {
      const workspace = newWorkspace('probe');
      addFixture(workspace, 'probe', 'journeys/manual/probe');
      const { code, out } = await cli(workspace, ['probe', '--after', 'probe/open-own-form', '--popups', '--headless']);
      expectEqual(code, 0, `probe must answer 0:\n${out}`);
      expectIncludes(out, 'Saved reports/probe/transferToOwnAccount.txt', 'probe says where it saved');
      expectIncludes(out, 'Popups opened: 3 of 3.', 'probe opened the two dropdowns and the calendar');
      const report = readFileSync(path.join(workspace, 'reports', 'probe', 'transferToOwnAccount.txt'), 'utf8');
      const lines = report.split('\n');
      const long = lines.filter((line) => line.length > 72);
      expectEqual(long, [], 'lines longer than 72 characters');
      const tags = lines.map((line) => /^([SEUP]\d+[a-z]*) /.exec(line)?.[1]).filter((tag): tag is string => tag !== undefined);
      expectEqual(new Set(tags).size, tags.length, 'every numbered line has a tag of its own');
      for (const tag of ['S1', 'S8', 'E1', 'P1', 'P3']) expect(tags.includes(tag), `the report has no line ${tag}:\n${report}`);
      expectIncludes(report, 'S1     React: yes | Material UI: yes | click handlers readable: yes', 'the summary starts with what the page is built with');
      expectIncludes(report, 'select x2: says what it opens: yes (2), value readable: yes (2)', 'the verdict on the dropdowns');
      expectIncludes(report, 'date x1: calendar button: found (1), typing allowed: no (1)', 'the verdict on the date picker');
      expectIncludes(report, 'tool found 2 options, 2 with a value', 'what the tool found in a dropdown');
      expectIncludes(report, 'tool found 31 days', 'what the tool found in the calendar');
      // Like the bank's, the days are options of a list with no date attribute (B-35).
      expect(/most repeated inside, x\d+: div role=option/.test(report), `the days of the calendar are options of a list:\n${report}`);
      expect(!report.includes('data-timestamp'), 'no day carries a data-timestamp');
      expectEqual(report.split('closed with Escape: yes').length - 1, 3, 'popups closed again with Escape');
      expect(!/Ds[A-Z]\w+/.test(report), "the app's own class names are left out unless asked for");

      // Nothing the page shows or holds may be in the report.
      const content = sampleBankContent();
      expect(content.testIds.length >= 40 && content.texts.length >= 100 && content.data.length >= 15, `the sample bank's content could not be read: ${content.testIds.length} test ids, ${content.texts.length} texts, ${content.data.length} values`);
      const leaked = [...content.testIds, ...content.texts, ...content.data, 'acc-1', 'acc-2', 'toAccount', 'demo.user', DEMO_PASSWORD].filter((word) => report.includes(word));
      expectEqual(leaked, [], 'page content found in the probe report');
      expect(!/[一-鿿]/.test(report), 'the report holds no text of the second language either');

      // One kind only, with the app's own class names, saved where asked.
      const custom = path.join(workspace, 'date-picker.txt');
      const only = await cli(workspace, ['probe', '--after', 'probe/open-own-form', '--only', 'date', '--own-classes', '--popups', '--headless', '--out', custom]);
      expectEqual(only.code, 0, `probe --only must answer 0:\n${only.out}`);
      const short = readFileSync(custom, 'utf8');
      expectIncludes(short, 'Only this kind is listed: date', 'the report says it is limited');
      expectIncludes(short, '.DsDatePicker-day', "with --own-classes the app's own class names are listed");
      expect(short.split('\n').length < 70, `a report for one kind is short, this one has ${short.split('\n').length} lines`);
      expect(!short.includes('NOT RECOGNISED') && !/^E2 /m.test(short), 'only the date field is listed');
      expectEqual([...content.testIds, ...content.texts, ...content.data].filter((word) => short.includes(word)), [], 'page content found in the short report');

      // The page reached by hand.
      const notes = [`${lines.length} lines, none over 72 characters, ${tags.length} tagged; 3 popups opened and closed; none of ${content.testIds.length} test ids, ${content.texts.length} texts and ${content.data.length} values of the sample bank is in it`];
      if (noScreen) notes.push('--manual: not checked, because this machine cannot open a visible window');
      else {
        let pressed = false;
        const manual = await cli(workspace, ['probe', '--manual', '--only', 'link'], {
          screen: true,
          keyboard: true,
          watch: (soFar, child) => {
            if (pressed || !soFar.includes('Then press Enter here.')) return;
            pressed = true;
            child.stdin?.write('\n');
          },
        });
        expectEqual(manual.code, 0, `probe --manual must answer 0:\n${manual.out}`);
        expectIncludes(manual.out, 'Saved reports/probe/accountsDashboard-link.txt', 'the page the person was on is described');
        expectIncludes(readFileSync(path.join(workspace, 'reports', 'probe', 'accountsDashboard-link.txt'), 'utf8'), 'Reached: by hand (--manual)', 'the report says how the page was reached');
        notes.push('--manual describes the page the person is on when Enter is pressed');
      }

      // Wrong uses.
      const byAddress = await cli(workspace, ['probe', '/payNow']);
      expectEqual(byAddress.code, 2, `probe by address is refused on an app that logs out on a typed address:\n${byAddress.out}`);
      expectIncludes(byAddress.out, 'Use --after <journey> or --manual.', 'and says what to use');
      expectEqual((await cli(workspace, ['probe'])).code, 2, 'probe with no page is refused');
      expectEqual((await cli(workspace, ['probe', '--manual', '--headless'])).code, 2, 'probe --manual --headless is refused');
      expectEqual((await cli(workspace, ['probe', '--after', 'probe/open-own-form', '--only', 'calendar'])).code, 2, 'probe --only with a word that is no kind is refused');
      notes.push('opening a page by its address is refused; three other wrong uses answer 2');
      return notes;
    },
  },
  {
    id: 'C',
    title: 'the same journey files pass unchanged with the sample bank in the second language',
    language: 'zh',
    run: async () => {
      const words = await loginButtonWords();
      expect(/[一-鿿]/.test(words), `the sample bank must show Chinese, but its login button says "${words}"`);
      const workspace = newWorkspace('chinese');
      expectEqual(folderChecksum(path.join(workspace, 'journeys')), folderChecksum(path.join(sampleWorkspace, 'journeys')), 'the journey files must be the shipped ones, unchanged');
      const { code, out } = await cli(workspace, ['run', '--all', '--headless']);
      expectEqual(code, 0, `the run in the second language must answer 0:\n${out}`);
      const run = recordOf(workspace, out);
      expectAllPassed(run, 5, 'run in the second language');
      expectEqual(run.logins, 1, 'number of logins');
      const notes = [`5 passed with the login button reading "${words}"`];
      if (englishOutline) {
        expectEqual(outline(run), englishOutline, 'the results in the second language must equal the English ones, step by step');
        notes.push('results equal to the English run, step by step');
      }
      return notes;
    },
  },
  {
    id: 'S',
    title: 'the journeys recorded in English replay unchanged with the sample bank in the second language',
    language: 'zh',
    run: async () => {
      if (recorded.length === 0) return ['SKIPPED: this check replays what checks O and P recorded, and they did not run.'];
      const notes: string[] = [];
      for (const { workspace, folder, journeys } of recorded) {
        const { code, out } = await cli(workspace, ['run', folder, '--headless']);
        expectEqual(code, 0, `${folder} must pass in the second language:\n${out}`);
        const run = recordOf(workspace, out);
        expectAllPassed(run, journeys, `${folder} in the second language`);
        const steps = resultsOf(run).flatMap((result) => result.steps);
        expect(steps.every((step) => step.status === 'passed'), `${folder}: every step must pass on its first target, which is text-free`);
        notes.push(`${folder}: ${journeys} of ${journeys} pass, ${steps.length} steps, none healed`);
      }
      return notes;
    },
  },
  {
    id: 'U',
    title: 'a journey recorded in the second language is saved with its own words, passes lint and replays',
    language: 'zh',
    run: async () => {
      if (noScreen) return [NO_SCREEN];
      const workspace = newWorkspace('record-chinese');
      const { code, out } = await record(workspace, 'paynow', ['--name', 'recorded/paynow-zh']);
      expectEqual(code, 0, `record must answer 0:\n${out}`);
      const text = journeyText(workspace, 'manual/recorded/paynow-zh');
      const steps = expectSoundRecording(text, 'journey', 'PayNow in the second language');
      const named = steps.filter((step) => /[一-鿿]/.test(step.name)).length;
      expect(named >= 10, `the steps must carry the words the page shows, ${named} of ${steps.length} do`);
      const lint = await cli(workspace, ['lint', 'journeys/manual/recorded']);
      expectEqual(lint.code, 0, `lint must accept the recording:\n${lint.out}`);
      const replay = await cli(workspace, ['run', 'journeys/manual/recorded', '--headless']);
      expectEqual(replay.code, 0, `the recording must replay:\n${replay.out}`);
      expectAllPassed(recordOf(workspace, replay.out), 1, 'replay of the recording');
      return [`${steps.length} steps, ${named} named in the second language, same targets as the English recording; replays`];
    },
  },
  {
    id: 'V',
    title: 'a full crawl with no window finds at least 95% of the screens reachable without a form and all 12 white pages, logs in again after each, never ends the session, and finishes',
    language: 'en',
    run: async () => {
      const workspace = newWorkspace('explore');
      const started = Date.now();
      const { code, out } = await cli(workspace, ['explore', '--headless']);
      expectEqual(code, 0, `explore must answer 0:\n${out}`);
      expectIncludes(out, 'Nothing is left to click.', 'the crawl must say it finished');
      const crawl = crawlOf(workspace);
      expectEqual(crawl.status, 'finished', 'the saved crawl must be finished');
      const score = crawlScore(crawl);
      expect(score.found / score.total >= 0.95, `at least 95% of ${score.total} screens must be found, ${score.found} were. Missing: ${score.missing.join(', ')}`);

      const truth = groundTruth();
      expectEqual(crawl.whitePages.map((page) => page.route).sort(), [...truth.white].sort(), 'every white page must be listed with its address');
      expect(crawl.whitePages.every((page) => page.path.length > 0), 'every white page must carry the clicks that led to it');
      const coverage = readFileSync(path.join(workspace, 'reports', 'coverage.md'), 'utf8');
      for (const page of crawl.whitePages) expectIncludes(coverage, `| ${page.route} | ${page.path.map((step) => step.label).join(' > ')} |`, 'the coverage report must list each white page with its path');

      const log = actionLogOf(workspace);
      const whiteClicks = log.filter((line) => line.outcome === 'white page').length;
      expect(whiteClicks >= 12, `at least 12 clicks must lead to a white page, ${whiteClicks} did`);
      expect(crawl.counters.freshLogins >= whiteClicks + 1, `a fresh login must follow every white page: ${crawl.counters.freshLogins} logins for ${whiteClicks} white pages`);
      const ended = log.filter((line) => line.outcome === 'ended session' || line.outcome === 'left the app');
      expectEqual(ended, [], 'no click may end the session or leave the app');
      expectNoPassword(workspace);
      fullCrawlScreens = screenList(crawl);
      fullCrawlWorkspace = workspace;
      const failed = log.filter((line) => line.outcome === 'failed').length;
      return [
        `${score.found} of ${score.total} screens reachable without a form${score.missing.length > 0 ? ` (missing: ${score.missing.join(', ')})` : ''}${score.extra.length > 0 ? `; also found ${score.extra.join(', ')}` : ''}`,
        `12 of 12 white pages with their paths; ${crawl.counters.freshLogins} fresh logins; ${log.length} clicks, ${failed} failed; ${Math.round((Date.now() - started) / 1000)} s`,
      ];
    },
  },
  {
    id: 'W',
    title: 'nothing on the do-not-click list is clicked, new-tab links are listed as skipped, and no other tab is opened',
    language: 'en',
    run: async () => {
      const workspace = newWorkspace('do-not-click');
      // A label added for the check: the link to the page that saves a new payee.
      changeSeed(workspace, /^(\s*- Log out\s*)$/m, '$1\n  - Save new payee');
      const { code, out } = await cli(workspace, ['explore', '--headless', '--area', 'Pay & transfer']);
      expectEqual(code, 0, `explore must answer 0:\n${out}`);
      const crawl = crawlOf(workspace);
      const skipped = crawl.skipped.map((entry) => entry.label);
      expect(skipped.includes('Log out'), `Log out must be listed as not clicked: ${skipped.join(', ')}`);
      expect(skipped.includes('Save new payee'), `Save new payee must be listed as not clicked: ${skipped.join(', ')}`);
      const screens = Object.values(crawl.screens);
      expect(!screens.some((screen) => screen.route === '/payeeAdd'), 'the page behind Save new payee must not be found');
      expect(!screens.some((screen) => screen.route.startsWith('/auth')), 'no login or logged-out page may be found');
      const clicked = screens.flatMap((screen) => Object.values(screen.actions)).filter((action) => action.status !== 'untried' && action.status !== 'outside area');
      expect(!clicked.some((action) => ['log out', 'save new payee'].includes(action.label.toLowerCase())), 'nothing on the list may be clicked');
      const coverage = readFileSync(path.join(workspace, 'reports', 'coverage.md'), 'utf8');
      expectIncludes(coverage, '| Top menu | Log out | on the do-not-click list (line 5) |', 'the coverage report must list Log out as not clicked');
      expectIncludes(coverage, '| Pay & transfer | Save new payee | on the do-not-click list (line 6); leads to /payeeAdd |', 'the coverage report must list the added label as not clicked');
      const newTab = crawl.newTabLinks.map((entry) => entry.label).sort();
      expectEqual(newTab, ['Privacy notice', 'Security advisory', 'Terms & conditions'], 'the footer links that open a new tab must be listed as skipped');
      expect(!clicked.some((action) => (action.note ?? '').includes('opened another tab')), 'no click may open another tab');
      return [`not clicked: ${skipped.join(', ')}; new-tab links listed: ${newTab.length}; ${clicked.length} clicks, none opened a tab`];
    },
  },
  {
    id: 'X',
    title: 'a crawl paused with Ctrl+C and one killed outright both resume and finish with the same screens, and no finished click is done twice',
    language: 'en',
    run: async () => {
      const workspace = newWorkspace('explore-resume');
      // Pause after the twelfth click.
      let paused = false;
      const first = await cli(workspace, ['explore', '--headless'], {
        watch: (out, child) => {
          if (!paused && /^\s+12 {2}/m.test(out)) {
            paused = true;
            child.kill('SIGINT');
          }
        },
      });
      expectEqual(first.code, 130, `Ctrl+C must answer 130:\n${first.out}`);
      expectIncludes(first.out, '"autoexplore explore --resume" continues where it stopped.', 'the paused crawl must say how to go on');
      expectEqual(crawlOf(workspace).status, 'paused', 'the saved crawl must be paused');
      const refused = await cli(workspace, ['explore', '--headless']);
      expectEqual(refused.code, 2, `plain explore must be refused while a crawl is unfinished:\n${refused.out}`);

      // Kill the resumed crawl outright after its thirtieth click.
      let killed = false;
      const second = await cli(workspace, ['explore', '--headless', '--resume'], {
        watch: (out, child) => {
          if (!killed && /^\s+30 {2}/m.test(out)) {
            killed = true;
            child.kill('SIGKILL');
          }
        },
      });
      expectEqual(second.code, 137, `the killed crawl must end with the kill:\n${second.out}`);
      expectIncludes(second.out, 'Resuming the crawl of the whole app', 'the resumed crawl must say so');
      const interrupted = crawlOf(workspace);
      expectEqual(interrupted.status, 'running', 'the saved state of a killed crawl must show it was interrupted');

      const third = await cli(workspace, ['explore', '--headless', '--resume']);
      expectEqual(third.code, 0, `the second resume must finish:\n${third.out}`);
      expectIncludes(third.out, 'Nothing is left to click.', 'the crawl must finish');
      const crawl = crawlOf(workspace);
      expectEqual(crawl.status, 'finished', 'the saved crawl must be finished');

      if (fullCrawlScreens) {
        expectEqual(screenList(crawl), fullCrawlScreens, 'the screens must equal those of the crawl of check V');
      } else {
        const score = crawlScore(crawl);
        expect(score.found / score.total >= 0.95, `check V did not run, so at least 95% of the screens must be found; ${score.found} of ${score.total} were`);
        expectEqual(crawl.whitePages.length, 12, 'all 12 white pages must be found');
      }
      const log = actionLogOf(workspace);
      const seen = new Map<string, number>();
      for (const line of log) seen.set(`${line.screen} | ${line.action}`, (seen.get(`${line.screen} | ${line.action}`) ?? 0) + 1);
      const twice = Array.from(seen).filter(([, count]) => count > 1).map(([key]) => key);
      expectEqual(twice, [], 'the action log must show no finished click done twice');
      expectEqual(log.length, crawl.counters.actions, 'the action log must have one line per click');
      return [
        `paused after 12 clicks (exit 130), killed after 30 (exit 137), finished on the second resume`,
        `${log.length} clicks over three sessions, none done twice; ${fullCrawlScreens ? 'same screens as check V' : 'screens checked against GROUND_TRUTH.md'}`,
      ];
    },
  },
  {
    id: 'Y',
    title: '--area, --budget and the total screens limit narrow or stop the crawl and say so; four wrong uses answer 2',
    language: 'en',
    run: async () => {
      const notes: string[] = [];
      const truth = groundTruth();
      const payAndTransfer = new Set(truth.rows.filter((row) => row.section === 'Pay & transfer').map((row) => row.address));

      const workspace = newWorkspace('explore-area');
      const area = await cli(workspace, ['explore', '--headless', '--area', 'pay & TRANSFER']);
      expectEqual(area.code, 0, `explore --area must answer 0:\n${area.out}`);
      expectIncludes(area.out, 'Crawling the area "Pay & transfer"', 'the crawl must name its area as the seed writes it');
      const crawl = crawlOf(workspace);
      expectEqual(crawl.area, 'Pay & transfer', 'the saved crawl must keep its area');
      const outside = Object.values(crawl.screens).filter((screen) => screen.kind !== 'shell' && screen.route !== '/accountsDashboard' && !payAndTransfer.has(screen.route));
      expectEqual(outside.map((screen) => screen.route), [], 'no screen outside Pay & transfer may be found');
      const whites = crawl.whitePages.map((page) => page.route).sort();
      expectEqual(whites, ['/billerManage', '/transferLimits'], 'the white pages of Pay & transfer reached from its own menu item must be found');
      notes.push(`--area: ${Object.values(crawl.screens).filter((screen) => screen.kind !== 'shell').length} screens, all in Pay & transfer or home; white pages ${whites.join(', ')}`);

      const budget = await cli(workspace, ['explore', '--headless', '--budget', '15s']);
      expectEqual(budget.code, 0, `explore --budget must answer 0:\n${budget.out}`);
      expectIncludes(budget.out, 'Stopped at the time budget given with --budget.', 'the crawl must say it stopped at its budget');
      expectIncludes(budget.out, '"autoexplore explore --resume" continues it.', 'the crawl must say how to go on');
      expectEqual(crawlOf(workspace).status, 'stopped', 'the saved crawl must be stopped');
      expect(existsSync(path.join(workspace, '.autoexplore', 'explore-previous', 'crawl.json')), 'the finished crawl must be kept in explore-previous');
      notes.push(`--budget 15s: stopped after ${crawlOf(workspace).counters.actions} clicks, the finished crawl before it kept`);

      const limited = newWorkspace('explore-limit');
      changeSeed(limited, /^(\s*total screens:\s*)\d+/m, '$16');
      const limit = await cli(limited, ['explore', '--headless']);
      expectEqual(limit.code, 0, `explore with a screen limit must answer 0:\n${limit.out}`);
      expectIncludes(limit.out, 'Stopped at the limit of 6 screens ("total screens" in the seed).', 'the crawl must say it stopped at the limit');
      const screens = Object.values(crawlOf(limited).screens).filter((screen) => screen.kind !== 'shell').length;
      expect(screens >= 6 && screens <= 7, `the crawl must stop at about 6 screens, it found ${screens}`);
      notes.push(`total screens 6: stopped with ${screens} screens`);

      const wrong: Array<[string[], string, string]> = [
        [['explore', '--headless'], workspace, 'add --resume to continue it'],
        [['explore', '--headless', '--area', 'Loans'], limited, 'is not one of the entry points'],
        [['explore', '--headless', '--budget', 'soon'], limited, 'is not a length of time'],
        [['explore', '--headless', '--resume'], newWorkspace('explore-nothing'), 'There is no saved crawl to resume.'],
      ];
      for (const [args, folder, words] of wrong) {
        const { code, out } = await cli(folder, args);
        expectEqual(code, 2, `"${args.join(' ')}" must answer 2:\n${out}`);
        expectIncludes(out.toLowerCase(), words.toLowerCase(), `"${args.join(' ')}" must say what is wrong`);
      }
      notes.push('4 wrong uses answer 2: unfinished crawl without --resume, unknown area, bad budget, nothing to resume');
      return notes;
    },
  },
  {
    id: 'Z',
    title: 'the crawl fills and passes every form of the sample bank except the promo code, which is stuck; Purpose and Bank country give 2 variants each, the card type 3; no password is saved',
    language: 'en',
    run: async () => {
      const notes: string[] = [];
      const workspace = await crawledWorkspace(notes);
      const crawl = crawlOf(workspace);
      expectEqual(crawl.status, 'finished', 'the saved crawl must be finished');
      const screens = Object.values(crawl.screens);

      // Every screen that only a passed form leads to was found.
      const truth = groundTruth();
      const behind = truth.rows.filter((row) => row.behindForm && row.kind === 'page').map((row) => row.address);
      const pages = new Set(screens.filter((screen) => screen.kind === 'page').map((screen) => screen.route));
      const missing = behind.filter((address) => !pages.has(address));
      expectEqual(missing, [], 'every page behind a form in GROUND_TRUTH.md must be found');
      expect(screens.some((screen) => screen.kind === 'dialog' && screen.route.startsWith('/reviewAndConfirm/')), 'the one-time password dialog must be found');

      // Every form passed, except the promo code, which is the one entry of the stuck queue.
      const forms = screens.flatMap((screen) => Object.values(screen.actions).filter((action) => action.kind === 'form').map((action) => ({ screen, action })));
      const promo = forms.filter((entry) => entry.screen.route === '/promoRedeem');
      const others = forms.filter((entry) => entry.screen.route !== '/promoRedeem');
      const notPassed = others.filter((entry) => entry.action.status !== 'done').map((entry) => `${entry.screen.route} ${entry.action.label}: ${entry.action.status} ${entry.action.note ?? ''}`.trim());
      expectEqual(notPassed, [], 'every form other than the promo code must pass');
      expectEqual(promo.map((entry) => entry.action.status), ['stuck'], 'the promo code form must be stuck');
      expectEqual(crawl.stuck.map((entry) => crawl.screens[entry.screen]?.route), ['/promoRedeem'], 'the stuck queue must hold the promo code form only');
      const stuck = crawl.stuck[0]!;
      expect(stuck.fields.some((field) => field.tried.length >= 2), `the stuck form must list the values tried: ${JSON.stringify(stuck.fields)}`);
      expect(stuck.why.startsWith('The app showed an error message'), `the stuck form must say the app showed an error message: ${stuck.why}`);
      expect(stuck.picture !== undefined && existsSync(path.join(workspace, stuck.picture)), 'the stuck form must have its picture');
      notes.push(`${others.length} forms passed (variants included); the promo code is stuck: ${stuck.why}`);

      // Variants.
      const decisionOn = (route: string, kind: string): SavedDecision | undefined => screens.find((screen) => screen.route === route)?.form?.choices?.find((decision) => decision.kind === kind && decision.variants.length > 1);
      const purpose = decisionOn('/transferToOtherAccount', 'select');
      const country = decisionOn('/transferOverseas', 'select');
      const card = decisionOn('/cardApply', 'radio');
      expect(purpose?.variants.length === 2, `Purpose must give 2 variants: ${JSON.stringify(purpose)}`);
      expect(country?.variants.length === 2, `Bank country must give 2 variants: ${JSON.stringify(country)}`);
      expect(card?.variants.length === 3 && card.treatment === 'every option', `the card type must give 3 variants, from "try every option": ${JSON.stringify(card)}`);
      const variants = others.filter((entry) => entry.action.form?.variant);
      expect(variants.length >= 4, `at least 4 variant form actions must be added (1 + 1 + 2), ${variants.length} were`);
      notes.push(`variants: Purpose ${purpose.groups.map((group) => group.join(',')).join(' | ')}; Bank country ${country.groups.map((group) => group.join(',')).join(' | ')}; card type ${card.variants.join(', ')}`);

      // The password: only ever ${login.password} in the saved steps, never the value.
      expectNoPassword(workspace);
      const typed = forms.flatMap((entry) => entry.action.form?.steps ?? []).map((step) => step.details?.['with'] ?? '');
      expect(typed.includes('${login.password}'), 'the change password form must type ${login.password}, not the password');
      const coverage = readFileSync(path.join(workspace, 'reports', 'coverage.md'), 'utf8');
      expectIncludes(coverage, '## Forms', 'the coverage report must list the forms');
      expectIncludes(coverage, '## Stuck queue', 'the coverage report must have the stuck queue');
      expectIncludes(coverage, '| Redeem a promo code |', 'the stuck queue must name the promo code screen');
      return notes;
    },
  },
  {
    id: 'AA',
    title: 'the crawl writes journeys for at least 90% of the positive journeys in GROUND_TRUTH.md, each replayed once and lint-clean; "run" on generated/ passes them all; reference numbers and times are under ignore',
    language: 'en',
    run: async () => {
      const notes: string[] = [];
      const workspace = await crawledWorkspace(notes);
      const crawl = crawlOf(workspace);
      const outcomes = crawl.journeys ?? [];
      const written = outcomes.filter((outcome) => ['new', 'changed', 'unchanged'].includes(outcome.status));
      const unverified = outcomes.filter((outcome) => outcome.status === 'unverified').map((outcome) => `${outcome.file}: ${outcome.reason ?? ''}`);
      expectEqual(unverified, [], 'every journey must pass its own replay');
      expect(written.length > 0, 'the crawl must write journeys');

      // The positive journeys of the answer key, found by the screen each one leads to.
      const rows = groundTruth().rows;
      const wanted = new Map<string, { commit: boolean; count: number; names: string[] }>();
      for (const journey of truthJourneys()) {
        const anchor = anchorOf(journey, rows);
        const entry = wanted.get(anchor.key) ?? { commit: anchor.commit, count: 0, names: [] };
        entry.count += journey.count;
        entry.names.push(journey.name);
        wanted.set(anchor.key, entry);
      }
      let found = 0;
      const short: string[] = [];
      for (const [key, entry] of wanted) {
        const matching = written.filter((outcome) => (outcome.screens ?? []).includes(key) && (!entry.commit || outcome.ends === 'commit')).length;
        found += Math.min(matching, entry.count);
        if (matching < entry.count) short.push(`${entry.names.join(' / ')}: ${matching} of ${entry.count}`);
      }
      // B-63: 28 positive journeys now, one more than before.
      expect(found / 28 >= 0.9, `journeys must be written for at least 90% of the 28 positive journeys; ${found} were. Short: ${short.join('; ')}`);
      notes.push(`${found} of 28 positive journeys written${short.length > 0 ? ` (short: ${short.join('; ')})` : ''}; ${written.length} journeys in all, none unverified`);

      const lint = await cli(workspace, ['lint', 'journeys/generated']);
      expectEqual(lint.code, 0, `lint must find nothing wrong in the written journeys:\n${lint.out}`);
      const files = filesUnder(path.join(workspace, 'journeys', 'generated')).filter((file) => file.endsWith('.yaml') && !/[\\/]_(retired|unverified|errors)[\\/]/.test(file));
      expectEqual(files.length, written.length, 'one file per written journey');
      for (const file of files.filter((entry) => readFileSync(entry, 'utf8').includes('route: /transferResult/'))) {
        const text = readFileSync(file, 'utf8');
        expect(text.includes('testid=transfer-reference') && text.includes('testid=transfer-time'), `${path.relative(workspace, file)} must leave the reference number and the time out of its snapshot`);
      }

      const run = await cli(workspace, ['run', 'journeys/generated', '--headless']);
      expectEqual(run.code, 0, `the run of the written journeys must answer 0:\n${run.out}`);
      expectAllPassed(recordOf(workspace, run.out), files.length, 'run of journeys/generated');
      notes.push(`lint finds nothing; "run journeys/generated" passes all ${files.length}`);
      return notes;
    },
  },
  {
    id: 'AB',
    title: 'a second crawl with no change to the app changes no journey file, and a journey a person moved to manual/ is never touched',
    language: 'en',
    run: async () => {
      const notes: string[] = [];
      const workspace = await crawledWorkspace(notes);
      const journeysFolder = path.join(workspace, 'journeys');
      const generated = path.join(journeysFolder, 'generated');
      const first = filesUnder(generated).filter((file) => file.endsWith('.yaml') && !/[\\/]_(retired|unverified|errors)[\\/]/.test(file));
      expect(first.length > 0, 'the first crawl must have written journeys');
      // A person takes one journey over.
      const moved = first[0] as string;
      const relative = path.relative(generated, moved);
      const manual = path.join(journeysFolder, 'manual', relative);
      mkdirSync(path.dirname(manual), { recursive: true });
      renameSync(moved, manual);
      const before = new Map(filesUnder(journeysFolder).map((file) => [file, checksum(file)]));

      const { code, out } = await cli(workspace, ['explore', '--headless']);
      expectEqual(code, 0, `the second crawl must answer 0:\n${out}`);
      expectIncludes(out, 'Nothing is left to click.', 'the second crawl must finish');
      const after = new Map(filesUnder(journeysFolder).map((file) => [file, checksum(file)]));
      const changed = Array.from(new Set([...before.keys(), ...after.keys()]))
        .filter((file) => before.get(file) !== after.get(file))
        .map((file) => path.relative(workspace, file));
      expectEqual(changed, [], 'the second crawl must change no file under journeys/');
      const outcomes = crawlOf(workspace).journeys ?? [];
      const statuses = Array.from(new Set(outcomes.map((outcome) => outcome.status))).sort();
      expectEqual(statuses, ['kept in manual', 'unchanged'], 'every journey must be unchanged, and the moved one kept in manual/');
      expect(!existsSync(moved), 'the journey moved to manual/ must not be written to generated/ again');
      notes.push(`${outcomes.length} journeys unchanged after a second crawl, ${path.relative(journeysFolder, manual)} kept as the person left it`);
      return notes;
    },
  },
  {
    id: 'AC',
    title: 'a form only a person can pass: an unanswered question parks it, --resolve lets a person fill it once and saves the value as a rule, the next crawl passes it alone, and ask mode asks during the crawl',
    language: 'en',
    run: async () => {
      const notes: string[] = [];
      const promoRule = (workspace: string): string => readFileSync(path.join(workspace, 'data-rules.yaml'), 'utf8');
      const promoAction = (crawl: SavedCrawl): SavedAction | undefined =>
        Object.values(crawl.screens)
          .filter((screen) => screen.route === '/promoRedeem')
          .flatMap((screen) => Object.values(screen.actions))
          .find((action) => action.kind === 'form');

      // Nobody answers: the form is parked once the ask timeout is over.
      const workspace = newWorkspace('ask');
      changeSeed(workspace, /^ask timeout:.*$/m, 'ask timeout: 5 seconds');
      const quiet = await cli(workspace, ['explore', '--headed', '--area', 'Services', '--when-stuck', 'ask'], { screen: true, env: { AUTOEXPLORE_ASK_DRIVER: path.join(drivers, 'nothing.ts') } });
      expectEqual(quiet.code, 0, `explore in ask mode must answer 0:\n${quiet.out}`);
      expectIncludes(quiet.out, 'A person is needed on "Redeem a promo code".', 'the crawl must ask for the promo code form');
      expectIncludes(quiet.out, 'Nobody passed the form in time, so it is parked.', 'an unanswered question must park the form');
      const parked = crawlOf(workspace);
      expectEqual(parked.stuck.map((entry) => parked.screens[entry.screen]?.route), ['/promoRedeem'], 'the promo code form must be parked');
      expectIncludes(readFileSync(path.join(workspace, 'reports', 'stuck.md'), 'utf8'), 'autoexplore explore --resolve', 'reports/stuck.md must say how to pass it');
      notes.push('ask mode with nobody answering: parked after 5 seconds, listed in reports/stuck.md');

      // --resolve: the person fills it once; the value becomes a rule for that screen.
      const resolve = await cli(workspace, ['explore', '--resolve'], { screen: true, env: { AUTOEXPLORE_ASK_DRIVER: path.join(drivers, 'promo.ts') } });
      expectEqual(resolve.code, 0, `explore --resolve must answer 0:\n${resolve.out}`);
      expectIncludes(resolve.out, 'Every form in the stuck queue was filled once.', '--resolve must pass the parked form');
      const resolved = crawlOf(workspace);
      expect(resolved.stuck.every((entry) => (entry as { resolved?: boolean }).resolved === true), 'the stuck entry must be marked resolved');
      const rules = promoRule(workspace);
      for (const line of ['on screen: Redeem a promo code', 'field: Promo code', 'use: DEMO-2026']) expectIncludes(rules, line, 'the value must be saved as a rule for that field of that screen');
      expect(!rules.includes(DEMO_PASSWORD), 'data-rules.yaml must not hold the password');
      notes.push('--resolve: the person typed the code once; data-rules.yaml gained the rule for "Promo code" on "Redeem a promo code"');

      // The next crawl passes it alone and writes its journey.
      const again = await cli(workspace, ['explore', '--headless', '--area', 'Services']);
      expectEqual(again.code, 0, `the next crawl must answer 0:\n${again.out}`);
      const next = crawlOf(workspace);
      expectEqual(next.stuck.length, 0, 'the next crawl must leave nothing in the stuck queue');
      expectEqual(promoAction(next)?.status, 'done', 'the next crawl must pass the promo code form by the rule');
      const promoJourney = (next.journeys ?? []).find((journey) => (journey.screens ?? []).includes('page /promoRedeem') && journey.ends === 'commit');
      expect(promoJourney && ['new', 'changed', 'unchanged'].includes(promoJourney.status), `the next crawl must write the promo code journey: ${JSON.stringify(next.journeys?.map((journey) => [journey.file, journey.status]))}`);
      expectIncludes(readFileSync(path.join(workspace, promoJourney.file), 'utf8'), 'with: DEMO-2026', 'the journey must type the code');
      notes.push(`the next crawl passed it alone and wrote ${promoJourney.file}`);

      // Ask mode with someone there: answered during the crawl.
      const asked = newWorkspace('ask-answered');
      const answered = await cli(asked, ['explore', '--headed', '--area', 'Services', '--when-stuck', 'ask'], { screen: true, env: { AUTOEXPLORE_ASK_DRIVER: path.join(drivers, 'promo.ts') } });
      expectEqual(answered.code, 0, `explore in ask mode must answer 0:\n${answered.out}`);
      expectIncludes(answered.out, 'Thank you: the form passed.', 'the person must pass the form during the crawl');
      const crawl = crawlOf(asked);
      expectEqual(crawl.stuck.length, 0, 'a form a person passed must not be parked');
      expectEqual(promoAction(crawl)?.status, 'done', 'the promo code form must count as passed');
      expectIncludes(promoRule(asked), 'use: DEMO-2026', 'the answer must be saved as a rule');
      notes.push('ask mode answered during the crawl: passed, rule saved, nothing parked');
      return notes;
    },
  },
  {
    id: 'AD',
    title: 'B-55: a login that ends on a terms page whose Accept turns on only after its box is scrolled to the end is recorded with "scroll to the bottom", replays, and without that step fails with a hint',
    language: 'en',
    run: async () => {
      if (noScreen) return [NO_SCREEN];
      const workspace = newWorkspace('terms-login');
      rmSync(path.join(workspace, 'journeys', 'common'), { recursive: true });
      const user = { AUTOEXPLORE_LOGIN_USERNAME: 'terms.user' };

      const login = await cli(workspace, ['record', '--flow', 'common/login'], { screen: true, env: { ...user, AUTOEXPLORE_RECORD_DRIVER: path.join(drivers, 'terms-login.ts') } });
      expectEqual(login.code, 0, `record of the login flow as terms.user must answer 0:\n${login.out}`);
      expect(!login.out.includes(DEMO_PASSWORD), 'record must not print the login password');
      expect(!login.out.includes('terms.user'), 'record must not print the login user name');
      const text = journeyText(workspace, 'common/login');
      expect(!text.includes('terms.user'), 'the saved flow must not hold the user name, only ${login.username}');
      const steps = expectSoundRecording(text, 'flow', 'login flow of the terms user').map(stepLine);
      const wanted = [
        'on screen Terms and conditions [route=/termsAndConditions]',
        'scroll to the bottom Terms and conditions',
        'click Accept @ testid=terms-accept',
        'on screen Home [route=/accountsDashboard]',
      ];
      let at = -1;
      for (const line of wanted) {
        const found = steps.indexOf(line, at + 1);
        expect(found > at, `the recorded login must hold "${line}" after step ${at + 1}:\n${steps.join('\n')}`);
        at = found;
      }
      expectIncludes(text, 'with: ${login.username}', 'the user name is written as a name');

      // The recording replays: doctor and one shipped journey log in with it.
      const journey = 'journeys/manual/pay-and-transfer/own-account/tomorrow-happy.yaml';
      const pass = await cli(workspace, ['run', journey, '--headless'], { env: user });
      expectEqual(pass.code, 0, `a shipped journey must pass on the recorded login:\n${pass.out}`);
      const passed = recordOf(workspace, pass.out);
      expectAllPassed(passed, 1, 'a shipped journey on the login that scrolls the terms');
      expectNoSecret(workspace, passed);
      expect(!pass.out.includes(DEMO_PASSWORD), 'run must not print the login password');

      // The same flow without the scroll line: Accept stays off, and the failure says what to add.
      const file = path.join(workspace, 'journeys', 'common', 'login.yaml');
      const without = text.replace(/^\s*- scroll to the bottom.*\n/m, '');
      expect(without !== text, 'the recorded flow had no scroll line to remove');
      writeFileSync(file, without, 'utf8');
      const fail = await cli(workspace, ['run', journey, '--headless'], { env: user });
      expect(fail.code !== 0, `without the scroll step the run must fail:\n${fail.out}`);
      const failed = recordOf(workspace, fail.out);
      expect(resultsOf(failed).every((result) => result.status !== 'passed'), 'no journey may pass without the scroll step');
      const folder = path.join(workspace, 'reports', failed.id);
      const results = readFileSync(path.join(folder, 'results.json'), 'utf8');
      expectIncludes(results, 'A box on this screen is not scrolled to its end', 'results.json holds the hint');
      expectIncludes(results, '- scroll to the bottom', 'results.json names the step to add');
      expectIncludes(readFileSync(path.join(folder, 'index.html'), 'utf8'), 'A box on this screen is not scrolled to its end', 'the report page holds the hint');
      expectNoSecret(workspace, failed);
      expect(!fail.out.includes(DEMO_PASSWORD), 'run must not print the login password');
      return ['the login of terms.user recorded as: terms page, scroll to the bottom (no target), click Accept, home; user name written as ${login.username}', 'a shipped journey passes on it; with the scroll line removed the run fails and the report holds the hint', 'no password in the output, the flow, or the reports'];
    },
  },
  {
    id: 'AE',
    title: 'B-56: the Biller field of Pay bills opens a dialog with a search box; a recording of searching and clicking a biller is one "select" with "search:", nothing inside the dialog, and replays',
    language: 'en',
    run: async () => {
      if (noScreen) return [NO_SCREEN];
      const workspace = newWorkspace('record-biller-picker');
      const { code, out } = await record(workspace, 'bill-picker', ['--name', 'recorded/bills/biller-picker']);
      expectEqual(code, 0, `record of the bill payment must answer 0:\n${out}`);
      expect(!out.includes(DEMO_PASSWORD), 'record must not print the login password');
      const text = journeyText(workspace, 'manual/recorded/bills/biller-picker');
      const steps = expectSoundRecording(text, 'journey', 'Pay bills with the biller picker');

      const selects = steps.filter((step) => step.command === 'select');
      const biller = selects.filter((step) => step.targets.some((entry) => entry.target.raw === 'testid=bills-biller'));
      expectEqual(biller.length, 1, `exactly one select on the Biller field:\n${steps.map(stepLine).join('\n')}`);
      expectEqual(biller[0]?.details['search'], 'Island Water', 'the select holds the full name of the biller picked, not the part typed');
      expectEqual(biller[0]?.details['option'], undefined, 'the biller has no value of its own, so there is no option line');
      expectEqual(selects.length, 2, 'two selects in all: the Biller field and the From field');
      const inside = steps.filter((step) => step.targets.some((entry) => entry.target.raw.startsWith('dialog')));
      expectEqual(inside.map(stepLine), [], 'no step may target the dialog');
      const searchBox = steps.filter((step) => (step.command === 'fill' || step.command === 'clear') && !['Bill reference number', 'Amount'].some((name) => step.name.startsWith(name)));
      expectEqual(searchBox.map(stepLine), [], 'the search box is neither filled nor cleared');
      const screens = steps.filter((step) => step.command === 'on screen').map((step) => step.details['route'] ?? step.targets[0]?.target.raw);
      expect(!screens.includes('dialog'), `the dialog is not a screen of its own: ${screens.join(', ')}`);
      expectEqual(steps.filter((step) => step.command === 'fill').map((step) => step.details['with']), ['12345678', '80'], 'the reference number and the amount are typed');

      const lint = await cli(workspace, ['lint', 'journeys/manual/recorded']);
      expectEqual(lint.code, 0, `lint must accept the recording:\n${lint.out}`);
      const replay = await cli(workspace, ['run', 'journeys/manual/recorded', '--headless']);
      expectEqual(replay.code, 0, `the recording must replay:\n${replay.out}`);
      expectAllPassed(recordOf(workspace, replay.out), 1, 'replay of the bill payment');
      return [`${steps.length} steps: ${stepLine(biller[0] as Step)}; no step in the dialog, no fill of the search box; lint finds nothing; replays`];
    },
  },
  {
    id: 'AF',
    title: 'B-61: Savings bonds asks for three documents, each a link with no address opening a PDF in a new tab; a recording writes three clicks and keeps the tabs, replay notes each tab on its step, and explore opens them before Continue',
    language: 'en',
    run: async () => {
      if (noScreen) return [NO_SCREEN];
      const titles = ['General terms and conditions', 'Subscription terms and conditions', 'Product information memo'];
      const workspace = newWorkspace('record-bonds');
      const { code, out } = await record(workspace, 'bonds', ['--name', 'recorded/wealth/bonds']);
      expectEqual(code, 0, `record of the savings bonds must answer 0:\n${out}`);
      expect(!out.includes(DEMO_PASSWORD), 'record must not print the login password');
      const text = journeyText(workspace, 'manual/recorded/wealth/bonds');
      const steps = expectSoundRecording(text, 'journey', 'Subscribe to savings bonds');
      const clicks = steps.filter((step) => step.command === 'click' && titles.includes(step.name));
      expectEqual(clicks.map((step) => step.name), titles, `one click per document, in order:\n${steps.map(stepLine).join('\n')}`);
      expect(clicks.every((step) => step.targets[0]?.target.raw.startsWith('main > link[')), `each document is found by its place among the links:\n${clicks.map(stepLine).join('\n')}`);
      const names = steps.map((step) => step.name);
      expect(names.lastIndexOf('Continue') > names.lastIndexOf(titles[2] as string), 'Continue is written after the documents');

      const replay = await cli(workspace, ['run', 'journeys/manual/recorded/wealth', '--headless']);
      expectEqual(replay.code, 0, `the recording must replay:\n${replay.out}`);
      const played = recordOf(workspace, replay.out);
      expectAllPassed(played, 1, 'replay of the savings bonds');
      const result = resultsOf(played)[0] as JourneyResult;
      const noted = result.steps.filter((step) => step.remarks.some((remark) => remark.includes('which the tool closed at once')));
      expectEqual(noted.map((step) => step.label), titles.map((title) => `click: ${title}`), 'each document step carries the tab remark');
      expectEqual(result.warnings.filter((warning) => warning.includes('opened another tab')), [], 'no tab warning on the journey');

      const area = newWorkspace('explore-bonds');
      const explore = await cli(area, ['explore', '--headless', '--area', 'Wealth']);
      expectEqual(explore.code, 0, `explore --area Wealth must answer 0:\n${explore.out}`);
      const written = filesUnder(path.join(area, 'journeys', 'generated')).filter((file) => file.endsWith('.yaml') && !/[\\/]_(retired|unverified|errors)[\\/]/.test(file));
      const journey = written.map((file) => readFileSync(file, 'utf8')).find((body) => body.includes('route: /savingsBondsReady'));
      expect(journey !== undefined, `a journey must end on /savingsBondsReady; written: ${written.join(', ')}`);
      const at = titles.map((title) => (journey as string).indexOf(`click: ${title}`));
      expect(at.every((index) => index >= 0) && at[0]! < at[1]! && at[1]! < at[2]!, `the journey holds the three clicks in order:\n${journey}`);
      expect(at[2]! < (journey as string).indexOf('click: Continue'), 'Continue comes after the documents');
      return [`recorded ${steps.length} steps with the three clicks (${clicks.map((step) => step.targets[0]?.target.raw).join(', ')}); replays with a remark on each, no warning`, `explore --area Wealth wrote a journey through Continue to /savingsBondsReady with the three clicks`];
    },
  },
  {
    id: 'AG',
    title: "B-63: explore --area Wealth reaches Subscription received of Bond portfolio by its Subscribe tab, which sits above the page's <main>; the coverage report lists it and the journey it wrote replays",
    language: 'en',
    run: async () => {
      const notes: string[] = [];
      await exploreBondPortfolio(notes);
      return notes;
    },
  },
  {
    id: 'AGZ',
    title: 'B-63: the journey that AG wrote to Subscription received through the Subscribe tab replays with the sample bank in Chinese (explore itself needs the English menu words of "entry points", so it is not run in Chinese)',
    language: 'zh',
    run: async () => {
      expect(bondPortfolioJourney !== undefined, 'AGZ replays the journey that AG wrote: run it as "AG AGZ"');
      const { workspace, file } = bondPortfolioJourney as { workspace: string; file: string };
      const replay = await cli(workspace, ['run', file, '--headless']);
      expectEqual(replay.code, 0, `the journey must replay in Chinese:\n${replay.out}`);
      expectAllPassed(recordOf(workspace, replay.out), 1, 'replay of the bond portfolio journey in Chinese');
      return [`${file} replays with the sample bank in Chinese`];
    },
  },
  {
    id: 'AH',
    title: 'B-64: explore --area Accounts, the area whose menu item leads to the page after login, explores the home page and writes journeys under accounts/ that replay',
    language: 'en',
    run: async () => {
      const workspace = newWorkspace('explore-area-is-home');
      // --max-journeys keeps the check short: the whole area takes several minutes.
      const explore = await cli(workspace, ['explore', '--headless', '--area', 'Accounts', '--max-journeys', '1']);
      expectEqual(explore.code, 0, `B-64: explore --area Accounts must answer 0:\n${explore.out}`);
      expectIncludes(explore.out, 'the top menu item "Accounts" leads to the home page, so the home page is part of the area', 'B-64: the crawl must say that home is part of the area');
      const clicks = crawlOf(workspace).counters.actions;
      expect(clicks > 1, `B-64: the crawl must click more than once, it clicked ${clicks} time(s):\n${explore.out}`);
      const log = actionLogOf(workspace);
      expect(log.some((line) => line.screen === 'page:/accountsDashboard' && line.action.endsWith('"Deposits"')), `B-64: the Deposits tab of the home page must be clicked; clicks: ${log.map((line) => `${line.screen}: ${line.action}`).join(', ')}`);
      const coverage = readFileSync(path.join(workspace, 'reports', 'coverage.md'), 'utf8');
      const listed = coverage.split('\n### Accounts\n')[1]?.split(/\n##/)[0] ?? '';
      expectIncludes(listed, '/accountsDashboard', 'B-64: the coverage report must list the home page under Accounts');
      const generated = path.join(workspace, 'journeys', 'generated');
      const written = filesUnder(generated)
        .filter((file) => file.endsWith('.yaml'))
        .map((file) => path.relative(generated, file).split(path.sep).join('/'))
        .filter((file) => !file.startsWith('_'));
      expect(written.some((file) => file.startsWith('accounts/')), `B-64: a journey must be written under generated/accounts/; written: ${written.join(', ') || '(none)'}`);
      expectEqual(written.filter((file) => !file.startsWith('accounts/')), [], 'B-64: every journey of this crawl starts on the home page, so it belongs to accounts/');
      const replay = await cli(workspace, ['run', 'journeys/generated/accounts', '--headless']);
      expectEqual(replay.code, 0, `B-64: the journeys under accounts/ must replay:\n${replay.out}`);
      const count = written.filter((file) => file.startsWith('accounts/')).length;
      expectAllPassed(recordOf(workspace, replay.out), count, 'B-64: replay of the accounts journeys');
      return [`B-64: ${clicks} clicks, the Deposits tab among them; ${count} journey(s) under accounts/ replay`];
    },
  },
  {
    id: 'AI',
    title: "B-65, B-66: mocks on the sample bank: drafted from the front end's tests, tried and explored by explore --area Services, and played by run after the default data",
    language: 'en',
    run: async () => {
      const workspace = newWorkspace('mocks');
      // The copy stands elsewhere, so the folder written from the workspace is made a full path.
      const configFile = path.join(workspace, 'autoexplore.config.yaml');
      const config = readFileSync(configFile, 'utf8');
      const changed = config.replace(/^(\s*e2e folder:\s*)[^\s#]+/m, `$1${path.join(bankDir, 'dev-tests').split(path.sep).join('/')}`);
      expect(changed !== config, 'B-65: could not set "e2e folder" in the copy of the workspace.');
      writeFileSync(configFile, changed, 'utf8');
      const testsBefore = folderChecksum(path.join(bankDir, 'dev-tests'));

      const drafted = await cli(workspace, ['mocks']);
      expectEqual(drafted.code, 0, `B-65: autoexplore mocks must answer 0:\n${drafted.out}`);
      expectIncludes(drafted.out, '4 mocks found, 4 new', 'B-65: four mocks must be drafted');
      expectIncludes(drafted.out, '1 test could not be drafted', 'B-65: one test must be listed as not drafted');
      expectIncludes(readFileSync(path.join(workspace, 'reports', 'mocks-not-drafted.md'), 'utf8'), 'shows only the sections with a high limit', 'B-65: the list must name the test');
      const names = readFileSync(path.join(workspace, 'mocks.yaml'), 'utf8')
        .split('\n')
        .flatMap((line) => /^([\w-]+):\s*$/.exec(line)?.[1] ?? [])
        .sort();
      const empty = 'notification-settings-empty';
      const failing = 'notification-settings-general-exception';
      const statements = 'notification-settings-statements';
      const paused = 'notification-settings-paused';
      expectEqual(names, [empty, failing, paused, statements], 'B-65: the names of the drafted mocks');

      const explore = await cli(workspace, ['explore', '--headless', '--area', 'Services']);
      expectEqual(explore.code, 0, `B-65: explore --area Services must answer 0:\n${explore.out}`);
      expectIncludes(explore.out, 'Mocks: 4 used by a journey.', 'B-65: all four mocks must be used');
      const generated = path.join(workspace, 'journeys', 'generated');
      const written = filesUnder(generated)
        .filter((file) => file.endsWith('.yaml'))
        .map((file) => ({ file: path.relative(generated, file).split(path.sep).join('/'), text: readFileSync(file, 'utf8') }));
      const playedWith = (mock: string): Array<{ file: string; runWith: string[] }> =>
        written
          .map((journey) => ({ file: journey.file, runWith: /run with: \[([^\]]*)\]/.exec(journey.text)?.[1]?.split(',').map((name) => name.trim()) ?? [] }))
          .filter((journey) => journey.runWith.includes(mock));
      const own = [empty, failing].map((mock) => {
        const found = playedWith(mock);
        expectEqual(found.map((journey) => journey.runWith), [[mock]], `B-65: ${mock} must have a journey of its own; found: ${found.map((journey) => journey.file).join(', ') || '(none)'}\n${explore.out}`);
        expect(found[0]?.file.endsWith(`-with-${mock}.yaml`), `B-65: its file must be named <name>-with-${mock}.yaml: ${found[0]?.file}`);
        return found[0]?.file ?? '';
      });
      // A mock whose journey's steps still work shares it with the default data; what it shows that
      // the bank never shows by itself gets journeys of its own (B-66).
      const users = (mock: string): string => playedWith(mock).map((journey) => `${journey.file} [${journey.runWith.join(', ')}]`).join(', ') || '(none)';
      const shared = playedWith(statements).filter((journey) => journey.runWith.includes('default'));
      expectEqual(shared.map((journey) => journey.runWith), [['default', statements, paused]], `B-65: ${statements} and ${paused} must be in the "run with:" line of one journey; found: ${users(statements)}`);
      const main = (shared[0]?.file ?? '').replace(/\.yaml$/, '');
      const folder = path.posix.dirname(shared[0]?.file ?? '');
      expect(folder.endsWith('manage-notifications'), `B-65: the mocks belong to the Manage notifications page; found in ${folder}`);
      expectEqual(own.map((file) => path.posix.dirname(file)), [folder, folder], 'B-65: the journeys of their own are next to it');
      /** The journey written for one new thing: named after the journey it started from, the mock and the thing. */
      const found = (mock: string, thing: string, button: string, clicks: string[]): string => {
        const file = `${main}-with-${mock}-${thing}.yaml`;
        const journey = written.find((entry) => entry.file === file);
        expect(journey, `B-66: ${file} must be written; ${mock} is used by: ${users(mock)}\n${explore.out}`);
        const text = journey?.text ?? '';
        expectIncludes(text, `run with: [${mock}]`, `B-66: ${file} must be played with its mock only`);
        expectEqual(/^journey: "?(.*?)"?$/m.exec(text)?.[1], `Manage notifications, ${button}`, `B-66: the title of ${file} is the screen and the button`);
        expectEqual([...text.matchAll(/^\s*- click: (.*)$/gm)].map((match) => match[1]), ['Services', 'Manage notifications', ...clicks], `B-66: the clicks of ${file}`);
        return file;
      };
      const resume = found(paused, 'resume-alerts', 'Resume alerts', ['Resume alerts', 'Resume']);
      const later = found(paused, 'remind-me-tomorrow', 'Remind me tomorrow', ['Remind me tomorrow']);
      const fourth = found(statements, 'statements', 'Statements', ['Statements']);
      expectEqual(playedWith(paused).map((journey) => journey.file).sort(), [shared[0]?.file, later, resume].sort(), 'B-66: Cancel of the new dialog gets no journey');
      expect(!written.some((journey) => journey.file.startsWith('_errors/') || journey.file.startsWith('_unverified/')), 'B-65: an error a mock causes on purpose does not go to _errors/');

      const selection = `journeys/generated/${folder}`;
      const run = await cli(workspace, ['run', selection, '--headless']);
      expectEqual(run.code, 0, `B-65: run of ${folder} must pass:\n${run.out}`);
      const record = recordOf(workspace, run.out);
      expectAllPassed(record, 10, `B-65, B-66: run of ${folder}`);
      const plays = record.plan.map((entry) => entry.mock ?? 'default');
      expectEqual(plays, [...plays.filter((mock) => mock === 'default'), ...plays.filter((mock) => mock !== 'default')], 'B-65: every default play must come before the first play with a mock');
      expectEqual(plays.filter((mock) => mock !== 'default').sort(), [empty, failing, paused, paused, paused, statements, statements], 'B-65, B-66: one play for each journey of each mock');

      const without = await cli(workspace, ['run', selection, '--headless', '--no-mocks']);
      expectEqual(without.code, 0, `B-65: run --no-mocks must pass:\n${without.out}`);
      const plain = recordOf(workspace, without.out);
      expectAllPassed(plain, 3, 'B-65: run --no-mocks');
      expectEqual(plain.plan.map((entry) => entry.mock ?? 'default'), ['default', 'default', 'default'], 'B-65: --no-mocks plays only the default data');
      expectEqual(folderChecksum(path.join(bankDir, 'dev-tests')), testsBefore, "B-65: the front end's tests and JSON files are never changed");
      expectNoPassword(workspace);
      return [`B-65: 4 mocks drafted, 1 test listed; ${own.join(' and ')} of their own; ${statements} and ${paused} in ${shared[0]?.file}; B-66: ${resume}, ${later} and ${fourth} written; 10 plays pass, default first; --no-mocks plays 3`];
    },
  },
];

/**
 * B-63: explore --area Wealth on the sample bank reaches "Subscription received" of the Bond
 * portfolio page by its Subscribe tab (the tabs sit above the page's own <main>), lists it in the
 * coverage report, and the journey it wrote replays. Used in both languages.
 */
/** The workspace and journey file that check AG wrote, for AGZ to replay with the sample bank in Chinese. */
let bondPortfolioJourney: { workspace: string; file: string } | undefined;

async function exploreBondPortfolio(notes: string[]): Promise<void> {
  const area = newWorkspace('explore-bond-portfolio');
  const explore = await cli(area, ['explore', '--headless', '--area', 'Wealth']);
  expectEqual(explore.code, 0, `explore --area Wealth must answer 0:\n${explore.out}`);
  const crawl = crawlOf(area);
  const routes = Object.values(crawl.screens).map((screen) => screen.route);
  expect(routes.includes('/bondPortfolio/subscribed'), `the crawl must reach /bondPortfolio/subscribed; found: ${routes.join(', ')}`);
  expect(routes.includes('/bondPortfolio/transactions'), 'the crawl must also reach /bondPortfolio/transactions from the Portfolio tab');
  const coverage = readFileSync(path.join(area, 'reports', 'coverage.md'), 'utf8');
  expectIncludes(coverage, '/bondPortfolio/subscribed', 'the coverage report must list the Subscription received screen');
  const written = filesUnder(path.join(area, 'journeys', 'generated')).filter((file) => file.endsWith('.yaml') && !/[\\/]_(retired|unverified|errors)[\\/]/.test(file));
  const file = written.find((one) => readFileSync(one, 'utf8').includes('route: /bondPortfolio/subscribed'));
  expect(file !== undefined, `a journey must end on /bondPortfolio/subscribed; written: ${written.join(', ')}`);
  const text = readFileSync(file as string, 'utf8');
  const steps = stepsIn(text, 'the bond portfolio journey');
  const tabAt = steps.findIndex((step) => step.command === 'click' && step.targets.some((entry) => entry.target.raw.startsWith('tab[')));
  const lastClick = steps.map((step) => step.command).lastIndexOf('click');
  expect(tabAt >= 0 && tabAt < lastClick, `the journey must click a tab before the Subscribe button:\n${text}`);
  bondPortfolioJourney = { workspace: area, file: path.relative(area, file as string) };
  const replay = await cli(area, ['run', path.relative(area, file as string), '--headless']);
  expectEqual(replay.code, 0, `the journey must replay:\n${replay.out}`);
  expectAllPassed(recordOf(area, replay.out), 1, 'replay of the bond portfolio journey');
  notes.push(`explore --area Wealth reached /bondPortfolio/subscribed by the Subscribe tab; coverage lists it; ${path.relative(area, file as string)} replays`);
}

// ---------------------------------------------------------------- running them

async function main(): Promise<number> {
  const chosen = checks.filter((check) => only.size === 0 || only.has(check.id));
  if (chosen.length === 0) {
    console.log(`No check has the letter ${Array.from(only).join(', ')}. The letters are ${checks.map((check) => check.id).join(', ')}.`);
    return 2;
  }
  console.log(`Exit checks of Phases 2 to 5. Sample bank on ${BASE}. Scratch folder: ${scratch}`);
  const failed: string[] = [];
  let language: 'en' | 'zh' | undefined;
  for (const check of chosen) {
    if (language !== check.language) {
      await startBank(check.language);
      language = check.language;
      const words = await loginButtonWords();
      console.log(`\nSample bank started in ${check.language === 'en' ? 'English' : 'Chinese'} (login button: "${words}").`);
    }
    const started = Date.now();
    process.stdout.write(`\n${check.id}. ${check.title}\n`);
    try {
      const notes = await check.run();
      for (const note of notes) console.log(`   ${note}`);
      console.log(`   ok (${Math.round((Date.now() - started) / 1000)} s)`);
    } catch (error) {
      failed.push(check.id);
      console.log(`   FAILED: ${error instanceof Error ? error.message : String(error)}`);
      if (!(error instanceof CheckFailed) && error instanceof Error && error.stack) console.log(error.stack);
    }
  }
  console.log(`\n${chosen.length - failed.length} of ${chosen.length} checks passed.${failed.length > 0 ? ` Failed: ${failed.join(', ')}.` : ''}`);
  return failed.length === 0 ? 0 : 1;
}

let exitCode = 1;
try {
  exitCode = await main();
} finally {
  await helper?.close().catch(() => undefined);
  await stopBank();
  if (keep || exitCode !== 0) console.log(`The scratch folder was kept: ${scratch}`);
  else rmSync(scratch, { recursive: true, force: true });
}
process.exit(exitCode);
