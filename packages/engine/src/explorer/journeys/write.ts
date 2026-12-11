// Writes the planned journeys to journeys/generated/ (docs/ARCHITECTURE.md, 7.14): one file per
// signature, kept under the same name from crawl to crawl, rewritten only when its text
// changes, replayed once before it is trusted, retired when the app no longer has it. One that
// reaches an error screen goes to _errors/ (7.15, B-49). Nothing under journeys/manual/ is ever
// written, moved or read for writing.
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { formatJourney, LOGIN_FLOW, readJourneyFile, toWrittenSteps, type Workspace, type WrittenStep } from '../../core/index.js';
import { ERROR_KIND_WORDS, type CrawlState, type JourneyOutcome } from '../graph/model.js';
import { isFilledSnapshot, type PlannedJourney } from './plan.js';
import type { Verifier } from './verify.js';

/** Which file each journey signature is written to, relative to journeys/generated/, with `/`. */
export interface JourneyIndex {
  version: 1;
  journeys: Record<string, string>;
}

export const RETIRED = '_retired';
export const UNVERIFIED = '_unverified';
/** Journeys that end on an error screen or go through one: `run` skips them (B-49). */
export const ERRORS = '_errors';

/** The index lives beside the crawl state, not inside it, so a new crawl keeps it. */
export function journeyIndexFile(stateFolder: string): string {
  return path.join(stateFolder, 'journeys.json');
}

export function loadJourneyIndex(file: string): JourneyIndex {
  if (!existsSync(file)) return { version: 1, journeys: {} };
  try {
    const data = JSON.parse(readFileSync(file, 'utf8')) as Partial<JourneyIndex>;
    if (data.version === 1 && data.journeys && typeof data.journeys === 'object') return { version: 1, journeys: { ...data.journeys } };
  } catch {
    // A damaged index is rebuilt: names are planned again, in the same stable order.
  }
  return { version: 1, journeys: {} };
}

const ABOUT = 'Written by autoexplore from its crawl. To change it, copy it to the same place under journeys/manual/: that copy is run instead, and is never touched.';

function aboutOf(journey: PlannedJourney): string {
  if (!journey.error) return ABOUT;
  const { kind, phrase, route } = journey.error;
  return `Written by autoexplore from its crawl. It reaches an error screen (${ERROR_KIND_WORDS[kind]} on ${route}${phrase ? `: ${phrase}` : ''}), so autoexplore run skips it. Once the app or its mock is fixed, a new crawl writes it to journeys/generated/ again.`;
}

/**
 * The name a file written before B-50 gets now: `main-happy.yaml` becomes `main.yaml`,
 * `main-happy-2.yaml` becomes `main-2.yaml`. Null for a name without `-happy`.
 */
export function nameWithoutHappy(relative: string): string | null {
  const match = /^(.*)-happy(-\d+)?\.yaml$/.exec(relative);
  return match ? `${match[1]}${match[2] ?? ''}.yaml` : null;
}

/**
 * The ignore lines of the snapshots of a journey file that was written before, in order: the
 * plain ones, and apart from them those of filled forms, so that adding the filled snapshots
 * moves no line to another picture (B-52).
 */
interface KeptIgnores {
  plain: string[][];
  filled: string[][];
}

function keptIgnores(file: string | null): KeptIgnores {
  const kept: KeptIgnores = { plain: [], filled: [] };
  if (file === null || !existsSync(file)) return kept;
  const parsed = readJourneyFile(file).journey;
  if (!parsed) return kept;
  for (const step of toWrittenSteps(parsed)) {
    if (step.command !== 'snapshot') continue;
    (isFilledSnapshot(step) ? kept.filled : kept.plain).push(step.ignore ?? []);
  }
  return kept;
}

/** The journey's steps with extra ignore lines on its snapshots (the n-th plain or filled snapshot gets its entry of `extra`, step `byStep`). */
function withIgnores(steps: readonly WrittenStep[], extra: KeptIgnores, byStep: ReadonlyMap<number, string[]> = new Map()): WrittenStep[] {
  let plain = 0;
  let filled = 0;
  return steps.map((step, index) => {
    if (step.command !== 'snapshot') return step;
    let kept: string[] | undefined;
    if (isFilledSnapshot(step)) {
      kept = extra.filled[filled];
      filled += 1;
    } else {
      kept = extra.plain[plain];
      plain += 1;
    }
    const all = new Set([...(step.ignore ?? []), ...(kept ?? []), ...(byStep.get(index) ?? [])]);
    const ignore = Array.from(all).sort();
    const rest: WrittenStep = { ...step };
    delete rest.ignore;
    return ignore.length > 0 ? { ...rest, ignore } : rest;
  });
}

function textOf(journey: PlannedJourney, steps: WrittenStep[]): string {
  return formatJourney({ kind: 'journey', title: journey.title, about: aboutOf(journey), tags: journey.tags, use: [LOGIN_FLOW], steps });
}

const read = (file: string): string | null => (existsSync(file) ? readFileSync(file, 'utf8') : null);

function put(file: string, text: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text, 'utf8');
}

export interface WriteJourneysOptions {
  workspace: Workspace;
  crawl: CrawlState;
  journeys: readonly PlannedJourney[];
  /** Replays a new or changed journey. Null when `verify new journeys` is no. */
  verify: Verifier | null;
  /** Retire the files of journeys that are gone: only after a finished crawl of the whole app. */
  retire: boolean;
  log: (line: string) => void;
}

/** Writes the journeys and keeps the index. Answers what happened to each, for the coverage report. */
export async function writeJourneys(options: WriteJourneysOptions): Promise<JourneyOutcome[]> {
  const { workspace, journeys, verify, log } = options;
  const { paths } = workspace;
  const indexFile = journeyIndexFile(paths.state);
  const index = loadJourneyIndex(indexFile);
  const before = JSON.stringify(index);
  const inGenerated = (relative: string, folder = ''): string => path.join(paths.generated, folder, ...relative.split('/'));
  const inManual = (relative: string): string => path.join(paths.manual, ...relative.split('/'));
  const shown = (file: string): string => path.relative(paths.root, file).split(path.sep).join('/');

  // Files written before B-50 lose "-happy": renamed in place, with the index, so the same
  // journey keeps its file. A person's copy in manual/ under the old name keeps the old name
  // (it would no longer stand in for the file), and so does a new name that is taken.
  const inIndex = new Set(Object.values(index.journeys));
  let renamedCount = 0;
  for (const [signature, relative] of Object.entries(index.journeys).sort(([a], [b]) => a.localeCompare(b))) {
    const renamed = nameWithoutHappy(relative);
    if (renamed === null || existsSync(inManual(relative)) || inIndex.has(renamed)) continue;
    const folders = ['', UNVERIFIED, ERRORS];
    if (folders.some((folder) => existsSync(inGenerated(renamed, folder))) || existsSync(inManual(renamed))) continue;
    for (const folder of folders) {
      const from = inGenerated(relative, folder);
      if (existsSync(from)) renameSync(from, inGenerated(renamed, folder));
    }
    index.journeys[signature] = renamed;
    inIndex.delete(relative);
    inIndex.add(renamed);
    renamedCount += 1;
  }
  if (renamedCount > 0) log(`  ${renamedCount} journey ${renamedCount === 1 ? 'file was' : 'files were'} renamed: generated names no longer end in "-happy".`);

  // Names: a journey keeps the file its signature had; a new one gets the first free name.
  const names = new Map<string, string>();
  const taken = new Set(Object.values(index.journeys));
  for (const journey of journeys) {
    const known = index.journeys[journey.signature];
    if (known !== undefined) names.set(journey.signature, known);
  }
  for (const journey of [...journeys].filter((entry) => !names.has(entry.signature)).sort((a, b) => a.signature.localeCompare(b.signature))) {
    const base = `${journey.area}/${journey.flow}/${journey.variant}`;
    let relative = `${base}.yaml`;
    for (let count = 2; taken.has(relative); count += 1) relative = `${base}-${count}.yaml`;
    taken.add(relative);
    names.set(journey.signature, relative);
  }

  const outcomes: JourneyOutcome[] = [];
  let replayed = 0;
  for (const journey of journeys) {
    const relative = names.get(journey.signature) as string;
    index.journeys[journey.signature] = relative;
    const file = inGenerated(relative);
    const parked = inGenerated(relative, UNVERIFIED);
    const errored = inGenerated(relative, ERRORS);
    const screens: string[] = [];
    for (const checkpoint of journey.checkpoints) {
      const screen = options.crawl.screens[options.crawl.states[checkpoint.state]?.screen ?? ''];
      const words = screen ? `${screen.kind} ${screen.route}` : '';
      if (words !== '' && screens[screens.length - 1] !== words) screens.push(words);
    }
    const outcome = (status: JourneyOutcome['status'], where: string, reason?: string): void => {
      outcomes.push({ signature: journey.signature, title: journey.title, file: shown(where), status, ...(reason !== undefined ? { reason } : {}), ends: journey.ends, screens });
    };
    const manual = inManual(relative);
    if (existsSync(manual)) {
      outcome('kept in manual', manual);
      continue;
    }

    const old = read(file);
    const oldParked = read(parked);
    const oldErrored = read(errored);
    const kept = keptIgnores(old !== null ? file : oldParked !== null ? parked : oldErrored !== null ? errored : null);
    const steps = withIgnores(journey.steps, kept);
    const text = textOf(journey, steps);
    if (journey.error) {
      // It reaches an error screen: kept apart in _errors/, not replayed, since it cannot pass (B-49).
      if (text !== oldErrored) put(errored, text);
      rmSync(file, { force: true });
      rmSync(parked, { force: true });
      outcome('error screen', errored, `It reaches an error screen: ${ERROR_KIND_WORDS[journey.error.kind]} on ${journey.error.route}${journey.error.phrase ? ` ("${journey.error.phrase}")` : ''}.`);
      continue;
    }
    // Planned without the error now: out of _errors/, and written as any new journey.
    if (oldErrored !== null) rmSync(errored, { force: true });
    if (text === old) {
      outcome('unchanged', file);
      continue;
    }
    if (text === oldParked) {
      outcome('unverified', parked, 'Its replay failed on an earlier crawl, and nothing changed since.');
      continue;
    }
    if (verify) {
      replayed += 1;
      log(`  Replaying ${relative} from a fresh login`);
      const result = await verify({ ...journey, steps });
      if (!result.ok) {
        put(parked, text);
        outcome('unverified', parked, result.reason);
        log(`    did not pass: ${result.reason}`);
        continue;
      }
      put(file, textOf(journey, withIgnores(steps, { plain: [], filled: [] }, result.ignores)));
    } else {
      put(file, text);
    }
    if (oldParked !== null) rmSync(parked, { force: true });
    outcome(old === null ? 'new' : 'changed', file);
  }

  if (options.retire) {
    const planned = new Set(journeys.map((journey) => journey.signature));
    for (const [signature, relative] of Object.entries(index.journeys).sort(([a], [b]) => a.localeCompare(b))) {
      if (planned.has(signature)) continue;
      delete index.journeys[signature];
      for (const folder of ['', UNVERIFIED, ERRORS]) {
        const from = inGenerated(relative, folder);
        if (!existsSync(from)) continue;
        const to = inGenerated(relative, RETIRED);
        mkdirSync(path.dirname(to), { recursive: true });
        renameSync(from, to);
        outcomes.push({ signature, title: relative, file: shown(to), status: 'retired' });
      }
    }
  }

  if (JSON.stringify(index) !== before) {
    mkdirSync(path.dirname(indexFile), { recursive: true });
    writeFileSync(indexFile, `${JSON.stringify(index, null, 2)}\n`, 'utf8');
  }
  if (replayed > 0) log(`  ${replayed} ${replayed === 1 ? 'journey was' : 'journeys were'} replayed.`);
  return outcomes;
}
