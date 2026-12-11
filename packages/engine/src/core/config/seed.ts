// explore.seed.yaml: starting hints for the explorer (docs/ARCHITECTURE.md, sections 7 and 15).
// The explorer reads it strictly. The runner reads only "upload file" from it (workspace.ts),
// so a mistake in a part the runner does not use never stops a run (DECISIONS B-33).
import { existsSync, readFileSync } from 'node:fs';
import { z } from 'zod';
import { hasErrors, SetupError, type Problem } from '../problems.js';
import { parseTarget, type Target } from '../selectors/grammar.js';
import { didYouMean, parseDuration, parseYesNo } from '../text.js';
import { readYaml, type YamlFile } from '../yaml/read.js';

/** One entry of `do not click`. */
export type DoNotClick =
  | { kind: 'label'; label: string; line: number }
  | { kind: 'route'; route: string; line: number }
  | { kind: 'target'; target: Target; line: number };

export interface Seed {
  /** Labels of the top menu items the crawl starts from, in this order. */
  entryPoints: string[];
  doNotClick: DoNotClick[];
  dropdowns: { pickOneAtRandom: string[]; tryEveryOption: string[] };
  limits: { stepsPerJourney: number; optionsToTry: number; rowsPerList: number; totalScreens: number };
  whenStuck: 'ask' | 'park';
  askTimeoutMs: number;
  verifyNewJourneys: boolean;
  otp: string;
  uploadFile: string;
  randomSeed: number;
  /** Words that make a dialog or a page message an error screen (7.15, B-49). */
  errorWords: string[];
}

/** Entries of `do not click` that are always applied and are written only as a reminder. */
const ALWAYS = new Set(['external links', 'links that open a new tab']);

type Check = { addIssue: (issue: { code: 'custom'; message: string }) => void };

const whole = (least: number) =>
  z.string().transform((text, check: Check) => {
    const value = Number(text.trim());
    if (Number.isInteger(value) && value >= least) return value;
    check.addIssue({ code: 'custom', message: `"${text}" must be a whole number of at least ${least}` });
    return z.NEVER;
  });

const yesNo = z.string().transform((text, check: Check) => {
  const value = parseYesNo(text);
  if (value !== undefined) return value;
  check.addIssue({ code: 'custom', message: `"${text}" must be yes or no` });
  return z.NEVER;
});

const duration = z.string().transform((text, check: Check) => {
  const value = parseDuration(text);
  if (value !== undefined) return value;
  check.addIssue({ code: 'custom', message: `"${text}" is not a time. Write it like "5 minutes" or "90 seconds"` });
  return z.NEVER;
});

const words = z.array(z.string().transform((text) => text.trim()));

const doNotClickEntry = z.union([z.string(), z.strictObject({ route: z.string() }), z.strictObject({ target: z.string() })]);

const schema = z.strictObject({
  'entry points': words.optional(),
  'do not click': z.array(doNotClickEntry).optional(),
  dropdowns: z.strictObject({ 'pick one at random': words.optional(), 'try every option': words.optional() }).optional(),
  limits: z
    .strictObject({
      'steps per journey': whole(1).optional(),
      'options to try': whole(1).optional(),
      'rows per list': whole(1).optional(),
      'total screens': whole(1).optional(),
    })
    .optional(),
  'when stuck': z.enum(['ask', 'park']).optional(),
  'ask timeout': duration.optional(),
  'verify new journeys': yesNo.optional(),
  otp: z.string().optional(),
  'upload file': z.string().optional(),
  'random seed': whole(0).optional(),
  'error words': words.optional(),
});

const KNOWN_KEYS = [
  'entry points', 'do not click', 'dropdowns', 'pick one at random', 'try every option', 'limits', 'steps per journey',
  'options to try', 'rows per list', 'total screens', 'when stuck', 'ask timeout', 'verify new journeys', 'otp', 'upload file',
  'random seed', 'error words', 'route', 'target',
];

/** The error words when the seed names none (7.15, B-49). */
export const DEFAULT_ERROR_WORDS = [
  'Something went wrong',
  'Try again later',
  'Unable to',
  'An error occurred',
  'An error has occurred',
  'Service unavailable',
  'Temporarily unavailable',
  'Page not found',
];

/** An error word as it is matched: blanks tidied, a trailing "…" or "..." dropped. Empty when nothing is left. */
export function cleanErrorWord(word: string): string {
  return word.replace(/\s+/g, ' ').trim().replace(/(\u2026|\.\.\.)$/, '').trim();
}

export const SEED_DEFAULTS: Seed = {
  entryPoints: [],
  doNotClick: [],
  dropdowns: { pickOneAtRandom: [], tryEveryOption: [] },
  limits: { stepsPerJourney: 25, optionsToTry: 10, rowsPerList: 1, totalScreens: 600 },
  whenStuck: 'ask',
  askTimeoutMs: 5 * 60_000,
  verifyNewJourneys: true,
  otp: '123456',
  uploadFile: 'fixtures/sample-upload.pdf',
  randomSeed: 20261206,
  errorWords: DEFAULT_ERROR_WORDS,
};

/** Turns the address of a page into the way it is compared: no trailing slash, "/" alone kept. */
export function cleanRoute(route: string): string {
  return route.trim().split(/[?#]/)[0]!.replace(/\/+$/, '') || '/';
}

export interface LoadedSeed {
  seed?: Seed;
  problems: Problem[];
}

export function parseSeed(yaml: YamlFile): LoadedSeed {
  const problems: Problem[] = [...yaml.problems];
  if (hasErrors(problems)) return { problems };
  const raw: unknown = yaml.document.toJS() ?? {};
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    problems.push({ file: yaml.file, line: 1, severity: 'error', message: 'the seed file is not a list of settings.', hint: 'Run "autoexplore init" in an empty folder to see a starter file.' });
    return { problems };
  }
  const result = schema.safeParse(raw);
  if (!result.success) {
    for (const issue of result.error.issues) {
      const path = issue.path.map((part) => (typeof part === 'number' ? part : String(part)));
      const name = path.filter((part) => typeof part === 'string').join(' > ');
      if (issue.code === 'unrecognized_keys') {
        for (const key of issue.keys) problems.push({ file: yaml.file, line: yaml.lineOfKey(path, key), severity: 'error', message: `unknown setting "${key}".${didYouMean(key, KNOWN_KEYS)}` });
      } else if (path[0] === 'do not click') {
        problems.push({ file: yaml.file, line: yaml.lineAt(path.slice(0, 2)), severity: 'error', message: 'each entry of "do not click" is a label, "route: /address" or "target: <target>".' });
      } else {
        problems.push({ file: yaml.file, line: yaml.lineAt(path), severity: 'error', message: `setting "${name}": ${issue.message}.` });
      }
    }
    return { problems };
  }

  const data = result.data;
  const doNotClick: DoNotClick[] = [];
  (data['do not click'] ?? []).forEach((entry, index) => {
    const line = yaml.lineAt(['do not click', index]);
    if (typeof entry === 'string') {
      const label = entry.trim().replace(/\s+/g, ' ');
      if (label === '') problems.push({ file: yaml.file, line, severity: 'error', message: 'an entry of "do not click" is empty.' });
      else if (!ALWAYS.has(label.toLowerCase())) doNotClick.push({ kind: 'label', label, line });
    } else if ('route' in entry) {
      if (!entry.route.trim().startsWith('/')) problems.push({ file: yaml.file, line, severity: 'error', message: `"${entry.route}" must be an address inside the app that starts with "/".` });
      else doNotClick.push({ kind: 'route', route: cleanRoute(entry.route), line });
    } else {
      const parsed = parseTarget(entry.target);
      if (!parsed.ok) problems.push({ file: yaml.file, line, severity: 'error', message: `target "${entry.target}": ${parsed.message}` });
      else doNotClick.push({ kind: 'target', target: parsed.target, line });
    }
  });
  if (hasErrors(problems)) return { problems };

  const limits = data.limits ?? {};
  const seed: Seed = {
    entryPoints: (data['entry points'] ?? []).filter((entry) => entry !== ''),
    doNotClick,
    dropdowns: {
      pickOneAtRandom: data.dropdowns?.['pick one at random'] ?? [],
      tryEveryOption: data.dropdowns?.['try every option'] ?? [],
    },
    limits: {
      stepsPerJourney: limits['steps per journey'] ?? SEED_DEFAULTS.limits.stepsPerJourney,
      optionsToTry: limits['options to try'] ?? SEED_DEFAULTS.limits.optionsToTry,
      rowsPerList: limits['rows per list'] ?? SEED_DEFAULTS.limits.rowsPerList,
      totalScreens: limits['total screens'] ?? SEED_DEFAULTS.limits.totalScreens,
    },
    whenStuck: data['when stuck'] ?? SEED_DEFAULTS.whenStuck,
    askTimeoutMs: data['ask timeout'] ?? SEED_DEFAULTS.askTimeoutMs,
    verifyNewJourneys: data['verify new journeys'] ?? SEED_DEFAULTS.verifyNewJourneys,
    otp: data.otp ?? SEED_DEFAULTS.otp,
    uploadFile: data['upload file'] ?? SEED_DEFAULTS.uploadFile,
    randomSeed: data['random seed'] ?? SEED_DEFAULTS.randomSeed,
    errorWords: data['error words'] ? data['error words'].map(cleanErrorWord).filter((word) => word !== '') : SEED_DEFAULTS.errorWords,
  };
  return { seed, problems };
}

/** Reads the seed file of a workspace. A missing file gives the defaults. */
export function loadSeed(seedFile: string): Seed {
  if (!existsSync(seedFile)) return SEED_DEFAULTS;
  const loaded = parseSeed(readYaml(readFileSync(seedFile, 'utf8'), seedFile));
  if (!loaded.seed || hasErrors(loaded.problems)) throw new SetupError('The seed file has mistakes.', loaded.problems);
  return loaded.seed;
}
